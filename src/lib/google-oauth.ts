import crypto from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { NextResponse, type NextRequest } from 'next/server';
import { withTransaction } from './db';
import {
  normalizeBaseUrl,
  OAUTH_STATE_TTL_SECONDS,
  pkceChallenge,
  safeNextPath,
  signOAuthState,
  type OAuthStatePayload,
} from './oauth-state';

export {
  normalizeBaseUrl,
  OAUTH_STATE_TTL_SECONDS,
  pkceChallenge,
  signOAuthState,
  verifyOAuthState,
  type OAuthStatePayload,
} from './oauth-state';
export { safeNextPath } from './oauth-shared';

export const OAUTH_STATE_COOKIE = 'bella_oauth_state';
/** Marqueur de mot de passe pour un compte créé uniquement via Google (jamais un hash valide). */
export const GOOGLE_OAUTH_PASSWORD_SENTINEL = '!google-oauth';

const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  authSecret: string;
  authorizeEndpoint: string;
  tokenEndpoint: string;
  jwksUrl: string;
  issuers: string[];
}

export interface GoogleIdentity {
  sub: string;
  email: string;
  name: string;
  picture: string | null;
}

export interface GoogleTokenResponse {
  id_token: string;
  access_token?: string;
  expires_in?: number;
  token_type?: string;
  scope?: string;
}

export class GoogleOAuthError extends Error {
  code: 'config' | 'state' | 'token_exchange' | 'id_token' | 'email_unverified' | 'disabled' | 'internal';
  constructor(code: GoogleOAuthError['code'], message = 'Erreur OAuth Google') {
    super(message);
    this.name = 'GoogleOAuthError';
    this.code = code;
  }
}

function cleanEnv(value: string | undefined): string {
  return (value || '').trim();
}

function isPlaceholder(value: string): boolean {
  return /^(remplacer|placeholder|your[-_]|changez|xxx+|\.\.\.)/i.test(value) || /remplacer-par/i.test(value);
}

/**
 * URL publique canonique utilisée pour construire l'URL de callback OAuth et les redirections.
 * Priorité : AUTH_URL, puis APP_URL, puis l'origine de la requête (nextUrl, sinon en-têtes Host).
 * En production, AUTH_URL doit être défini explicitement (domaine public HTTPS).
 */
export function resolveAuthBaseUrl(req?: Pick<NextRequest, 'headers' | 'nextUrl'>): string {
  const configured = normalizeBaseUrl(cleanEnv(process.env.AUTH_URL)) || normalizeBaseUrl(cleanEnv(process.env.APP_URL));
  if (configured) return configured;
  if (req) {
    const nextOrigin = normalizeBaseUrl(req.nextUrl?.origin);
    if (nextOrigin) return nextOrigin;
    const headers = req.headers;
    const host = (headers.get('x-forwarded-host') || headers.get('host') || '').split(',')[0].trim();
    if (host) {
      const protoHeader = (headers.get('x-forwarded-proto') || '').split(',')[0].trim();
      const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host);
      const proto = protoHeader === 'https' || protoHeader === 'http' ? protoHeader : isLocal ? 'http' : 'https';
      const origin = normalizeBaseUrl(`${proto}://${host}`);
      if (origin) return origin;
    }
  }
  return 'http://localhost:3000';
}

export function isSecureBaseUrl(baseUrl: string): boolean {
  return baseUrl.startsWith('https://');
}

/** Configuration Google OAuth ; retourne null si les identifiants ne sont pas renseignés. */
export function getGoogleOAuthConfig(): GoogleOAuthConfig | null {
  const clientId = cleanEnv(process.env.GOOGLE_CLIENT_ID);
  const clientSecret = cleanEnv(process.env.GOOGLE_CLIENT_SECRET);
  const authSecret = cleanEnv(process.env.AUTH_SECRET);
  if (!clientId || !clientSecret || authSecret.length < 32) return null;
  if (isPlaceholder(clientId) || isPlaceholder(clientSecret)) return null;
  return {
    clientId,
    clientSecret,
    authSecret,
    authorizeEndpoint: normalizeBaseUrl(cleanEnv(process.env.GOOGLE_OAUTH_AUTHORIZE_URL)) || GOOGLE_AUTHORIZE_URL,
    tokenEndpoint: normalizeBaseUrl(cleanEnv(process.env.GOOGLE_OAUTH_TOKEN_URL)) || GOOGLE_TOKEN_URL,
    jwksUrl: normalizeBaseUrl(cleanEnv(process.env.GOOGLE_OAUTH_JWKS_URL)) || GOOGLE_JWKS_URL,
    issuers: cleanEnv(process.env.GOOGLE_OAUTH_ISSUER) ? [cleanEnv(process.env.GOOGLE_OAUTH_ISSUER)] : GOOGLE_ISSUERS,
  };
}

export function isGoogleOAuthConfigured(): boolean {
  return getGoogleOAuthConfig() !== null;
}

// ---------- Cookie d'état OAuth signé (HMAC-SHA256, sans stockage serveur) ----------

/** Pose (ou efface avec maxAge=0) le cookie d'état OAuth signé. */
export function applyOAuthStateCookie(res: NextResponse, baseUrl: string, value: string, maxAge: number): NextResponse {
  res.cookies.set(OAUTH_STATE_COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureBaseUrl(baseUrl),
    path: '/',
    maxAge,
  });
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

/** Redirection vers /login avec un code d'erreur OAuth stable (jamais de détail sensible dans l'URL). */
export function oauthErrorRedirect(baseUrl: string, code: string, clearState = true): NextResponse {
  const res = NextResponse.redirect(new URL(`/login?oauth=${encodeURIComponent(code)}`, baseUrl), 303);
  if (clearState) applyOAuthStateCookie(res, baseUrl, '', 0);
  return res;
}

export function buildGoogleAuthorizationUrl(
  cfg: GoogleOAuthConfig,
  opts: { redirectUri: string; next?: string | null; nowMs?: number },
): { url: URL; stateCookieValue: string; payload: OAuthStatePayload } {
  const nowMs = opts.nowMs ?? Date.now();
  const payload: OAuthStatePayload = {
    state: crypto.randomBytes(32).toString('base64url'),
    nonce: crypto.randomBytes(32).toString('base64url'),
    codeVerifier: crypto.randomBytes(64).toString('base64url'),
    redirectUri: opts.redirectUri,
    next: safeNextPath(opts.next),
    exp: Math.floor(nowMs / 1000) + OAUTH_STATE_TTL_SECONDS,
  };
  const url = new URL(cfg.authorizeEndpoint);
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('redirect_uri', opts.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', payload.state);
  url.searchParams.set('nonce', payload.nonce);
  url.searchParams.set('code_challenge', pkceChallenge(payload.codeVerifier));
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('prompt', 'select_account');
  return { url, stateCookieValue: signOAuthState(payload, cfg.authSecret), payload };
}

// ---------- Échange du code et vérification du jeton d'identité ----------

export async function exchangeGoogleCode(
  cfg: GoogleOAuthConfig,
  opts: { code: string; codeVerifier: string; redirectUri: string; fetchImpl?: typeof fetch },
): Promise<GoogleTokenResponse> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    code: opts.code,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: opts.redirectUri,
    grant_type: 'authorization_code',
    code_verifier: opts.codeVerifier,
  });
  let res: Response;
  try {
    res = await fetchImpl(cfg.tokenEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body,
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });
  } catch {
    throw new GoogleOAuthError('token_exchange', 'Échange du code Google impossible.');
  }
  if (!res.ok) throw new GoogleOAuthError('token_exchange', `Google a refusé l'échange du code (HTTP ${res.status}).`);
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new GoogleOAuthError('token_exchange', 'Réponse token Google invalide.');
  }
  const payload = (data || {}) as Partial<GoogleTokenResponse>;
  if (typeof payload.id_token !== 'string' || !payload.id_token) {
    throw new GoogleOAuthError('token_exchange', 'Jeton d’identité Google absent.');
  }
  return {
    id_token: payload.id_token,
    access_token: typeof payload.access_token === 'string' ? payload.access_token : undefined,
    expires_in: typeof payload.expires_in === 'number' ? payload.expires_in : undefined,
    token_type: typeof payload.token_type === 'string' ? payload.token_type : undefined,
    scope: typeof payload.scope === 'string' ? payload.scope : undefined,
  };
}

let jwksCache: { url: string; jwks: ReturnType<typeof createRemoteJWKSet> } | null = null;
function googleJwks(url: string): ReturnType<typeof createRemoteJWKSet> {
  if (!jwksCache || jwksCache.url !== url) {
    jwksCache = { url, jwks: createRemoteJWKSet(new URL(url), { timeoutDuration: 5000, cooldownDuration: 30_000 }) };
  }
  return jwksCache.jwks;
}

/** Vérifie la signature, l'émetteur, l'audience, la nonce et l'expiration du jeton d'identité Google. */
export async function verifyGoogleIdToken(cfg: GoogleOAuthConfig, idToken: string, expectedNonce: string): Promise<GoogleIdentity> {
  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(idToken, googleJwks(cfg.jwksUrl), {
      issuer: cfg.issuers,
      audience: cfg.clientId,
      algorithms: ['RS256'],
    });
    payload = verified.payload as Record<string, unknown>;
  } catch {
    throw new GoogleOAuthError('id_token', 'Jeton d’identité Google invalide.');
  }
  if (typeof payload.nonce !== 'string' || payload.nonce !== expectedNonce) {
    throw new GoogleOAuthError('id_token', 'Nonce Google invalide.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 255) {
    throw new GoogleOAuthError('id_token', 'Identifiant Google absent.');
  }
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new GoogleOAuthError('id_token', 'Adresse e-mail Google absente ou invalide.');
  }
  if (payload.email_verified !== true) {
    throw new GoogleOAuthError('email_unverified', 'Adresse e-mail Google non vérifiée.');
  }
  const rawName = typeof payload.name === 'string' ? payload.name.trim().slice(0, 80) : '';
  const fallbackName = email.split('@')[0] || 'Membre';
  const name = (rawName.length >= 2 ? rawName : fallbackName.length >= 2 ? fallbackName : 'Membre BELLA').slice(0, 80);
  const picture =
    typeof payload.picture === 'string' && payload.picture.startsWith('https://') ? payload.picture.slice(0, 500) : null;
  return { sub: payload.sub, email, name, picture };
}

// ---------- Provisioning du compte BELLA ----------

export interface GoogleProvisionResult {
  userId: string;
  isNew: boolean;
  linked: boolean;
}

/**
 * Crée, relie ou retrouve le compte BELLA correspondant à l'identité Google vérifiée.
 * - Compte déjà relié par (provider, sub) : réutilisé.
 * - Compte existant avec le même e-mail vérifié : relié (connexion Google + mot de passe possibles).
 * - Sinon : nouveau compte sans mot de passe utilisable, sans abonnement (accès Pro requis pour les fonctions payantes).
 */
export async function provisionGoogleUser(identity: GoogleIdentity): Promise<GoogleProvisionResult> {
  return withTransaction(async (client) => {
    const linked = await client.query<{ user_id: string; disabled_at: string | null }>(
      `SELECT oa.user_id, u.disabled_at
         FROM oauth_accounts oa
         JOIN users u ON u.id = oa.user_id
        WHERE oa.provider = 'google' AND oa.provider_account_id = $1
        FOR UPDATE OF oa, u`,
      [identity.sub],
    );
    if (linked.rowCount) {
      const row = linked.rows[0];
      if (row.disabled_at) throw new GoogleOAuthError('disabled', 'Compte désactivé.');
      await client.query(
        `UPDATE oauth_accounts
            SET email = $2, name = $3, avatar_url = $4, email_verified = true, updated_at = now()
          WHERE provider = 'google' AND provider_account_id = $1`,
        [identity.sub, identity.email, identity.name, identity.picture],
      );
      await client.query(`UPDATE users SET last_login_at = now(), email_verified = true WHERE id = $1`, [row.user_id]);
      return { userId: row.user_id, isNew: false, linked: true };
    }

    const existing = await client.query<{ id: string; disabled_at: string | null; name: string }>(
      `SELECT id, disabled_at, name FROM users WHERE lower(email) = lower($1) FOR UPDATE`,
      [identity.email],
    );
    if (existing.rowCount) {
      const row = existing.rows[0];
      if (row.disabled_at) throw new GoogleOAuthError('disabled', 'Compte désactivé.');
      const displayName = row.name && row.name.trim().length >= 2 ? row.name : identity.name;
      await client.query(
        `INSERT INTO oauth_accounts (user_id, provider, provider_account_id, email, email_verified, name, avatar_url)
         VALUES ($1, 'google', $2, $3, true, $4, $5)`,
        [row.id, identity.sub, identity.email, displayName, identity.picture],
      );
      await client.query(`UPDATE users SET email_verified = true, last_login_at = now() WHERE id = $1`, [row.id]);
      return { userId: row.id, isNew: false, linked: true };
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, name, role, email_verified, terms_accepted_at, last_login_at)
       VALUES ($1, $2, $3, 'user', true, now(), now())
       RETURNING id`,
      [identity.email, GOOGLE_OAUTH_PASSWORD_SENTINEL, identity.name],
    );
    const userId = inserted.rows[0].id;
    // Aucun abonnement n'est créé à l'inscription : l'accès nécessite un abonnement BELLA Pro actif.
    await client.query(
      `INSERT INTO oauth_accounts (user_id, provider, provider_account_id, email, email_verified, name, avatar_url)
       VALUES ($1, 'google', $2, $3, true, $4, $5)`,
      [userId, identity.sub, identity.email, identity.name, identity.picture],
    );
    return { userId, isNew: true, linked: false };
  });
}
