import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';

/**
 * Faux fournisseur Google OAuth 2.0 pour les tests d'intégration (aucun appel réel à Google).
 * - Émet des ID tokens RS256 signés avec une clé éphémère et expose son JWKS.
 * - Vérifie le code d'autorisation, le PKCE (S256), le client_id et le client_secret.
 * - Les « consentements » sont enregistrés par l'endpoint de contrôle POST /__control/grant.
 *
 * Le serveur est démarré par le globalSetup Vitest avant le serveur Next.js de test, qui reçoit
 * les variables GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_OAUTH_*_URL pointant vers ce faux Google.
 * Le fichier d'exécution (tests/.tmp/mock-google.json) permet aux fichiers de test de le retrouver.
 */

export const MOCK_GOOGLE_CLIENT_ID = 'itest-google-client-id.apps.googleusercontent.com';
export const MOCK_GOOGLE_CLIENT_SECRET = 'itest-google-client-secret-value';
export const MOCK_GOOGLE_KID = 'bella-itest-key-1';

export function mockGoogleRuntimeFile(): string {
  return path.resolve(process.cwd(), 'tests', '.tmp', 'mock-google.json');
}

export interface MockGoogleRuntime {
  url: string;
  clientId: string;
  clientSecret: string;
}

export function writeMockGoogleRuntime(runtime: MockGoogleRuntime): void {
  const file = mockGoogleRuntimeFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(runtime), 'utf8');
}

export function readMockGoogleRuntime(): MockGoogleRuntime | null {
  try {
    const raw = fs.readFileSync(mockGoogleRuntimeFile(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<MockGoogleRuntime>;
    if (!parsed.url || !parsed.clientId || !parsed.clientSecret) return null;
    return { url: parsed.url, clientId: parsed.clientId, clientSecret: parsed.clientSecret };
  } catch {
    return null;
  }
}

export function clearMockGoogleRuntime(): void {
  try {
    fs.rmSync(mockGoogleRuntimeFile(), { force: true });
  } catch {
    // ignore
  }
}

interface Grant {
  nonce: string;
  codeChallenge: string;
  redirectUri?: string;
  claims: Record<string, unknown>;
  failToken?: boolean;
}

interface TokenRequestLog {
  grantType: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
  clientSecretOk: boolean;
}

export interface MockGoogleServer {
  url: string;
  clientId: string;
  clientSecret: string;
  close: () => Promise<void>;
}

function readBody(req: http.IncomingMessage, limit = 64 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('Corps trop volumineux'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

export async function startMockGoogle(opts: { port?: number } = {}): Promise<MockGoogleServer> {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const publicJwk = await exportJWK(publicKey);
  const jwk = { ...publicJwk, kid: MOCK_GOOGLE_KID, alg: 'RS256', use: 'sig' };
  const grants = new Map<string, Grant>();
  const tokenRequests: TokenRequestLog[] = [];
  let issuer = '';

  const server = http.createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url || '/', issuer || 'http://127.0.0.1');
        if (req.method === 'GET' && url.pathname === '/jwks') {
          return sendJson(res, 200, { keys: [jwk] });
        }
        if (req.method === 'GET' && url.pathname === '/authorize') {
          // Le test ne suit pas la redirection jusqu'ici : il simule le consentement via /__control/grant.
          return sendJson(res, 200, { mock: 'google-authorize', note: 'Utiliser POST /__control/grant puis le callback BELLA.' });
        }
        if (req.method === 'POST' && url.pathname === '/__control/grant') {
          const body = JSON.parse((await readBody(req)) || '{}') as Partial<Grant>;
          if (typeof body.nonce !== 'string' || typeof body.codeChallenge !== 'string') {
            return sendJson(res, 400, { error: 'nonce et codeChallenge requis' });
          }
          const code = crypto.randomBytes(24).toString('base64url');
          grants.set(code, {
            nonce: body.nonce,
            codeChallenge: body.codeChallenge,
            redirectUri: typeof body.redirectUri === 'string' ? body.redirectUri : undefined,
            claims: body.claims && typeof body.claims === 'object' ? body.claims : {},
            failToken: body.failToken === true,
          });
          return sendJson(res, 200, { code });
        }
        if (req.method === 'POST' && url.pathname === '/__control/reset') {
          grants.clear();
          tokenRequests.length = 0;
          return sendJson(res, 200, { ok: true });
        }
        if (req.method === 'GET' && url.pathname === '/__control/token-requests') {
          return sendJson(res, 200, { requests: tokenRequests });
        }
        if (req.method === 'POST' && url.pathname === '/token') {
          const raw = await readBody(req);
          const form = new URLSearchParams(raw);
          const code = form.get('code') || '';
          const clientId = form.get('client_id') || '';
          const clientSecret = form.get('client_secret') || '';
          const codeVerifier = form.get('code_verifier') || '';
          const redirectUri = form.get('redirect_uri') || '';
          tokenRequests.push({
            grantType: form.get('grant_type') || '',
            code,
            codeVerifier,
            redirectUri,
            clientId,
            clientSecretOk: clientSecret === MOCK_GOOGLE_CLIENT_SECRET,
          });
          if (form.get('grant_type') !== 'authorization_code') {
            return sendJson(res, 400, { error: 'unsupported_grant_type' });
          }
          if (clientId !== MOCK_GOOGLE_CLIENT_ID || clientSecret !== MOCK_GOOGLE_CLIENT_SECRET) {
            return sendJson(res, 401, { error: 'invalid_client' });
          }
          const grant = grants.get(code);
          if (!grant) return sendJson(res, 400, { error: 'invalid_grant' });
          // Un code d'autorisation est à usage unique.
          grants.delete(code);
          if (grant.failToken) return sendJson(res, 400, { error: 'invalid_grant', error_description: 'simulated failure' });
          if (grant.redirectUri && grant.redirectUri !== redirectUri) {
            return sendJson(res, 400, { error: 'invalid_grant', error_description: 'redirect_uri mismatch' });
          }
          const challenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
          if (!codeVerifier || challenge !== grant.codeChallenge) {
            return sendJson(res, 400, { error: 'invalid_grant', error_description: 'pkce verification failed' });
          }
          const now = Math.floor(Date.now() / 1000);
          const claims: Record<string, unknown> = {
            iss: issuer,
            aud: MOCK_GOOGLE_CLIENT_ID,
            iat: now,
            exp: now + 3600,
            nonce: grant.nonce,
            ...grant.claims,
          };
          const idToken = await new SignJWT(claims)
            .setProtectedHeader({ alg: 'RS256', kid: MOCK_GOOGLE_KID, typ: 'JWT' })
            .sign(privateKey);
          return sendJson(res, 200, {
            id_token: idToken,
            access_token: 'mock-access-token-not-stored',
            token_type: 'Bearer',
            expires_in: 3600,
            scope: 'openid email profile',
          });
        }
        return sendJson(res, 404, { error: 'not_found' });
      } catch (e) {
        return sendJson(res, 500, { error: 'mock_error', message: e instanceof Error ? e.message : 'unknown' });
      }
    })();
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Adresse du faux Google introuvable');
  issuer = `http://127.0.0.1:${address.port}`;

  return {
    url: issuer,
    clientId: MOCK_GOOGLE_CLIENT_ID,
    clientSecret: MOCK_GOOGLE_CLIENT_SECRET,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}
