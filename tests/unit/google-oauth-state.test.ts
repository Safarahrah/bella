import crypto from 'node:crypto';
import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SignJWT, exportJWK, generateKeyPair, type JWK } from 'jose';
import {
  OAUTH_STATE_TTL_SECONDS,
  normalizeBaseUrl,
  pkceChallenge,
  safeNextPath,
  signOAuthState,
  verifyOAuthState,
  type OAuthStatePayload,
} from '@/lib/oauth-state';

const SECRET = 'secret-de-test-suffisamment-long-pour-hmac-sha256-0123456789';

function samplePayload(overrides: Partial<OAuthStatePayload> = {}, nowMs = Date.now()): OAuthStatePayload {
  return {
    state: crypto.randomBytes(32).toString('base64url'),
    nonce: crypto.randomBytes(32).toString('base64url'),
    codeVerifier: crypto.randomBytes(64).toString('base64url'),
    redirectUri: 'http://localhost:3000/api/auth/google/callback',
    next: '/dashboard',
    exp: Math.floor(nowMs / 1000) + OAUTH_STATE_TTL_SECONDS,
    ...overrides,
  };
}

describe('état OAuth signé (cookie bella_oauth_state)', () => {
  it('signe puis vérifie un état valide sans altération', () => {
    const payload = samplePayload();
    const token = signOAuthState(payload, SECRET);
    expect(token.split('.')).toHaveLength(2);
    expect(verifyOAuthState(token, SECRET)).toEqual(payload);
  });

  it('rejette un état signé avec un autre secret', () => {
    const token = signOAuthState(samplePayload(), SECRET);
    expect(verifyOAuthState(token, `${SECRET}-autre`)).toBeNull();
  });

  it('rejette toute altération du contenu ou de la signature', () => {
    const payload = samplePayload();
    const token = signOAuthState(payload, SECRET);
    const [body, sig] = token.split('.');
    // Charge utile modifiée (nonce changé) mais signature d'origine conservée.
    const forgedBody = Buffer.from(JSON.stringify({ ...payload, nonce: 'nonce-attaquant-0123456789' }), 'utf8').toString('base64url');
    expect(verifyOAuthState(`${forgedBody}.${sig}`, SECRET)).toBeNull();
    // Signature modifiée.
    const badSig = `${sig.slice(0, -2)}${sig.endsWith('AA') ? 'BB' : 'AA'}`;
    expect(verifyOAuthState(`${body}.${badSig}`, SECRET)).toBeNull();
    // Structure invalide.
    expect(verifyOAuthState('', SECRET)).toBeNull();
    expect(verifyOAuthState('pas-un-cookie', SECRET)).toBeNull();
    expect(verifyOAuthState(undefined, SECRET)).toBeNull();
    expect(verifyOAuthState(`${body}.${sig}.extra`, SECRET)).toBeNull();
  });

  it('rejette un état expiré', () => {
    const now = Date.now();
    const expired = samplePayload({}, now - (OAUTH_STATE_TTL_SECONDS + 5) * 1000);
    const token = signOAuthState(expired, SECRET);
    expect(verifyOAuthState(token, SECRET, now)).toBeNull();
    // Encore valable une seconde avant expiration.
    expect(verifyOAuthState(token, SECRET, now - (OAUTH_STATE_TTL_SECONDS + 6) * 1000)).not.toBeNull();
  });

  it('rejette un état signé dont les champs sont incomplets ou incohérents', () => {
    const now = Date.now();
    const sign = (obj: Record<string, unknown>) => signOAuthState(obj as unknown as OAuthStatePayload, SECRET);
    expect(verifyOAuthState(sign({ ...samplePayload(), state: 'court' }), SECRET)).toBeNull();
    expect(verifyOAuthState(sign({ ...samplePayload(), codeVerifier: 'trop-court' }), SECRET)).toBeNull();
    expect(verifyOAuthState(sign({ ...samplePayload(), redirectUri: 'javascript:alert(1)' }), SECRET)).toBeNull();
    expect(verifyOAuthState(sign({ ...samplePayload(), redirectUri: 'http://localhost:3000/?x=1' }), SECRET)).toBeNull();
    expect(verifyOAuthState(sign({ ...samplePayload(), exp: 'demain' }), SECRET)).toBeNull();
    expect(verifyOAuthState(sign({ ...samplePayload(), nonce: 42 }), SECRET)).toBeNull();
    expect(verifyOAuthState(sign({ state: 'a'.repeat(40), exp: now / 1000 + 60 }), SECRET)).toBeNull();
  });

  it('normalise la destination interne et neutralise les redirections ouvertes', () => {
    const token = signOAuthState(samplePayload({ next: 'https://evil.example/phish' }), SECRET);
    expect(verifyOAuthState(token, SECRET)?.next).toBe('/dashboard');
    const ok = signOAuthState(samplePayload({ next: '/routine?jour=1' }), SECRET);
    expect(verifyOAuthState(ok, SECRET)?.next).toBe('/routine?jour=1');
  });
});

describe('safeNextPath (redirections post-connexion)', () => {
  it('accepte les chemins internes relatifs', () => {
    expect(safeNextPath('/dashboard')).toBe('/dashboard');
    expect(safeNextPath('/routine?jour=2#top')).toBe('/routine?jour=2#top');
    expect(safeNextPath('  /profile  ')).toBe('/profile');
  });

  it('refuse les URL absolues, protocol-relative et backslashes', () => {
    const fallback = '/dashboard';
    expect(safeNextPath('https://evil.example')).toBe(fallback);
    expect(safeNextPath('http://evil.example/login')).toBe(fallback);
    expect(safeNextPath('//evil.example')).toBe(fallback);
    expect(safeNextPath('/\\evil.example')).toBe(fallback);
    expect(safeNextPath('/%5Cevil.example')).not.toBe('https://evil.example');
    expect(safeNextPath('javascript:alert(1)')).toBe(fallback);
    expect(safeNextPath('dashboard')).toBe(fallback);
    expect(safeNextPath('')).toBe(fallback);
    expect(safeNextPath(null)).toBe(fallback);
    expect(safeNextPath('/' + 'a'.repeat(400))).toBe(fallback);
  });

  it('refuse les routes d’API et d’authentification comme destination', () => {
    expect(safeNextPath('/api/account')).toBe('/dashboard');
    expect(safeNextPath('/api/auth/logout')).toBe('/dashboard');
    expect(safeNextPath('/login')).toBe('/dashboard');
    expect(safeNextPath('/login?next=/x')).toBe('/dashboard');
    expect(safeNextPath('/register')).toBe('/dashboard');
    expect(safeNextPath('/register?x=1')).toBe('/dashboard');
    expect(safeNextPath('/api')).toBe('/dashboard');
  });

  it('refuse les caractères de contrôle', () => {
    expect(safeNextPath('/dashboard\nSet-Cookie: x=1')).toBe('/dashboard');
    expect(safeNextPath('/dashboard\u0000')).toBe('/dashboard');
  });
});

describe('normalizeBaseUrl et PKCE', () => {
  it('normalise une URL de base http(s) sans slash final', () => {
    expect(normalizeBaseUrl('https://bella.example/')).toBe('https://bella.example');
    expect(normalizeBaseUrl('http://localhost:3000///')).toBe('http://localhost:3000');
    expect(normalizeBaseUrl('  https://bella.example/app  ')).toBe('https://bella.example/app');
  });

  it('rejette les schémas, identifiants, requêtes et fragments', () => {
    expect(normalizeBaseUrl('')).toBeNull();
    expect(normalizeBaseUrl(undefined)).toBeNull();
    expect(normalizeBaseUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeBaseUrl('ftp://bella.example')).toBeNull();
    expect(normalizeBaseUrl('https://user:pass@bella.example')).toBeNull();
    expect(normalizeBaseUrl('https://bella.example/?a=1')).toBeNull();
    expect(normalizeBaseUrl('https://bella.example/#x')).toBeNull();
    expect(normalizeBaseUrl('pas une url')).toBeNull();
  });

  it('calcule un challenge PKCE S256 conforme (RFC 7636)', () => {
    // Vecteur de test officiel RFC 7636, appendice B.
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    expect(pkceChallenge(verifier)).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    expect(pkceChallenge('a'.repeat(64))).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

// ---------- Vérification de l'ID token Google (JWKS distant simulé en local) ----------

describe('verifyGoogleIdToken (jose + JWKS RS256 local)', () => {
  let server: http.Server;
  let issuer = '';
  let privateKey: CryptoKey;
  let otherPrivateKey: CryptoKey;
  let jwks: { keys: JWK[] };
  let verifyGoogleIdToken: typeof import('@/lib/google-oauth').verifyGoogleIdToken;
  let getGoogleOAuthConfig: typeof import('@/lib/google-oauth').getGoogleOAuthConfig;
  let GoogleOAuthError: typeof import('@/lib/google-oauth').GoogleOAuthError;
  const CLIENT_ID = 'unit-test-client-id.apps.googleusercontent.com';
  const ORIGINAL_ENV = {
    authSecret: process.env.AUTH_SECRET,
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    issuer: process.env.GOOGLE_OAUTH_ISSUER,
    jwks: process.env.GOOGLE_OAUTH_JWKS_URL,
    token: process.env.GOOGLE_OAUTH_TOKEN_URL,
    authorize: process.env.GOOGLE_OAUTH_AUTHORIZE_URL,
  };

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256', { extractable: true });
    privateKey = pair.privateKey as CryptoKey;
    const publicJwk = await exportJWK(pair.publicKey);
    jwks = { keys: [{ ...publicJwk, kid: 'unit-kid', alg: 'RS256', use: 'sig' }] };
    otherPrivateKey = (await generateKeyPair('RS256', { extractable: true })).privateKey as CryptoKey;

    server = http.createServer((req, res) => {
      if (req.url === '/jwks') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(jwks));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('adresse indisponible');
    issuer = `http://127.0.0.1:${address.port}`;

    process.env.AUTH_SECRET = process.env.AUTH_SECRET || 'x'.repeat(48);
    process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
    process.env.GOOGLE_CLIENT_SECRET = 'unit-test-client-secret';
    process.env.GOOGLE_OAUTH_ISSUER = issuer;
    process.env.GOOGLE_OAUTH_JWKS_URL = `${issuer}/jwks`;
    process.env.GOOGLE_OAUTH_TOKEN_URL = `${issuer}/token`;
    process.env.GOOGLE_OAUTH_AUTHORIZE_URL = `${issuer}/authorize`;

    const mod = await import('@/lib/google-oauth');
    verifyGoogleIdToken = mod.verifyGoogleIdToken;
    getGoogleOAuthConfig = mod.getGoogleOAuthConfig;
    GoogleOAuthError = mod.GoogleOAuthError;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore('AUTH_SECRET', ORIGINAL_ENV.authSecret);
    restore('GOOGLE_CLIENT_ID', ORIGINAL_ENV.clientId);
    restore('GOOGLE_CLIENT_SECRET', ORIGINAL_ENV.clientSecret);
    restore('GOOGLE_OAUTH_ISSUER', ORIGINAL_ENV.issuer);
    restore('GOOGLE_OAUTH_JWKS_URL', ORIGINAL_ENV.jwks);
    restore('GOOGLE_OAUTH_TOKEN_URL', ORIGINAL_ENV.token);
    restore('GOOGLE_OAUTH_AUTHORIZE_URL', ORIGINAL_ENV.authorize);
  });

  beforeEach(() => {
    process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
    process.env.GOOGLE_CLIENT_SECRET = 'unit-test-client-secret';
  });

  function config() {
    const cfg = getGoogleOAuthConfig();
    if (!cfg) throw new Error('configuration Google de test absente');
    return cfg;
  }

  async function signToken(claims: Record<string, unknown>, opts: { key?: CryptoKey; kid?: string; exp?: number | string } = {}) {
    const now = Math.floor(Date.now() / 1000);
    const jwt = new SignJWT({ iss: issuer, aud: CLIENT_ID, nonce: 'nonce-attendu-0123456789', email: 'camille@example.test', email_verified: true, name: 'Camille Test', ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: opts.kid ?? 'unit-kid', typ: 'JWT' });
    if (opts.exp !== undefined) jwt.setExpirationTime(opts.exp);
    else jwt.setExpirationTime(now + 600);
    return jwt.sign(opts.key ?? privateKey);
  }

  it('détecte la configuration absente ou factice', () => {
    process.env.GOOGLE_CLIENT_ID = '';
    expect(getGoogleOAuthConfig()).toBeNull();
    process.env.GOOGLE_CLIENT_ID = 'remplacer-par-client-id';
    expect(getGoogleOAuthConfig()).toBeNull();
    process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
    process.env.AUTH_SECRET = 'trop-court';
    expect(getGoogleOAuthConfig()).toBeNull();
    process.env.AUTH_SECRET = 'x'.repeat(48);
    expect(getGoogleOAuthConfig()?.clientId).toBe(CLIENT_ID);
    expect(isConfiguredSafe()).toBe(true);
  });

  function isConfiguredSafe() {
    const cfg = getGoogleOAuthConfig();
    return !!cfg && cfg.authorizeEndpoint === `${issuer}/authorize` && cfg.tokenEndpoint === `${issuer}/token`;
  }

  it('accepte un ID token valide et normalise l’identité', async () => {
    const idToken = await signToken({ sub: 'google-sub-1', email: '  Camille@Example.TEST ', picture: 'https://lh3.googleusercontent.com/a/test' });
    const identity = await verifyGoogleIdToken(config(), idToken, 'nonce-attendu-0123456789');
    expect(identity).toEqual({
      sub: 'google-sub-1',
      email: 'camille@example.test',
      name: 'Camille Test',
      picture: 'https://lh3.googleusercontent.com/a/test',
    });
  });

  it('refuse un jeton signé par une autre clé', async () => {
    const idToken = await signToken({ sub: 'google-sub-1', iss: issuer, aud: CLIENT_ID }, { key: otherPrivateKey });
    await expect(verifyGoogleIdToken(config(), idToken, 'nonce-attendu-0123456789')).rejects.toMatchObject({ code: 'id_token' });
  });

  it('refuse une audience, un émetteur, une expiration ou une nonce invalides', async () => {
    const base = { sub: 'google-sub-1', iss: issuer, aud: CLIENT_ID };
    await expect(verifyGoogleIdToken(config(), await signToken({ ...base, aud: 'autre-client' }), 'nonce-attendu-0123456789')).rejects.toBeInstanceOf(GoogleOAuthError);
    await expect(verifyGoogleIdToken(config(), await signToken({ ...base, iss: 'https://evil.example' }), 'nonce-attendu-0123456789')).rejects.toMatchObject({ code: 'id_token' });
    await expect(verifyGoogleIdToken(config(), await signToken(base, { exp: Math.floor(Date.now() / 1000) - 30 }), 'nonce-attendu-0123456789')).rejects.toMatchObject({ code: 'id_token' });
    await expect(verifyGoogleIdToken(config(), await signToken({ ...base, nonce: 'autre-nonce' }), 'nonce-attendu-0123456789')).rejects.toMatchObject({ code: 'id_token' });
    await expect(verifyGoogleIdToken(config(), 'jeton.qui.nexiste.pas', 'nonce-attendu-0123456789')).rejects.toMatchObject({ code: 'id_token' });
    await expect(verifyGoogleIdToken(config(), await signToken({ ...base, sub: '' }), 'nonce-attendu-0123456789')).rejects.toMatchObject({ code: 'id_token' });
  });

  it('refuse un jeton non signé (alg none) ou symétrique (HS256)', async () => {
    const base = { sub: 'google-sub-1', iss: issuer, aud: CLIENT_ID, nonce: 'nonce-attendu-0123456789', email: 'x@example.test', email_verified: true };
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ ...base, exp: Math.floor(Date.now() / 1000) + 600 })).toString('base64url');
    await expect(verifyGoogleIdToken(config(), `${header}.${payload}.`, 'nonce-attendu-0123456789')).rejects.toMatchObject({ code: 'id_token' });
    const hsHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: 'unit-kid' })).toString('base64url');
    const hsToken = `${hsHeader}.${payload}.${crypto.createHmac('sha256', CLIENT_ID).update(`${hsHeader}.${payload}`).digest('base64url')}`;
    await expect(verifyGoogleIdToken(config(), hsToken, 'nonce-attendu-0123456789')).rejects.toMatchObject({ code: 'id_token' });
  });

  it('refuse un e-mail absent/invalide ou non vérifié', async () => {
    const base = { sub: 'google-sub-1', iss: issuer, aud: CLIENT_ID };
    await expect(verifyGoogleIdToken(config(), await signToken({ ...base, email: 'pas-un-email' }), 'nonce-attendu-0123456789')).rejects.toMatchObject({ code: 'id_token' });
    await expect(verifyGoogleIdToken(config(), await signToken({ ...base, email_verified: false }), 'nonce-attendu-0123456789')).rejects.toMatchObject({ code: 'email_unverified' });
    await expect(verifyGoogleIdToken(config(), await signToken({ ...base, email_verified: 'true' }), 'nonce-attendu-0123456789')).rejects.toMatchObject({ code: 'email_unverified' });
  });

  it('remplace un nom manquant ou trop court et ignore un avatar non HTTPS', async () => {
    const idToken = await signToken({ sub: 'google-sub-2', iss: issuer, aud: CLIENT_ID, name: '', picture: 'http://insecure.example/a.png', email: 'lea.martin@example.test' });
    const identity = await verifyGoogleIdToken(config(), idToken, 'nonce-attendu-0123456789');
    expect(identity.name).toBe('lea.martin');
    expect(identity.picture).toBeNull();
  });
});
