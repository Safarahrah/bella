import crypto from 'node:crypto';
import { safeNextPath } from './oauth-shared';

export { safeNextPath } from './oauth-shared';

/** Durée de vie du cookie d'état OAuth signé (state + nonce + PKCE + next). */
export const OAUTH_STATE_TTL_SECONDS = 10 * 60;

export interface OAuthStatePayload {
  state: string;
  nonce: string;
  codeVerifier: string;
  redirectUri: string;
  next: string;
  exp: number;
}

/** Nettoie une URL de base (sans slash final) et n'accepte que http(s). Retourne null si invalide. */
export function normalizeBaseUrl(raw: string | undefined | null): string | null {
  const value = (raw || '').trim().replace(/\/+$/, '');
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password || url.search || url.hash) return null;
    return value;
  } catch {
    return null;
  }
}

export function signOAuthState(payload: OAuthStatePayload, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(`bella-google-oauth:${body}`).digest('base64url');
  return `${body}.${signature}`;
}

export function verifyOAuthState(token: string | undefined | null, secret: string, nowMs = Date.now()): OAuthStatePayload | null {
  if (!token || typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  if (!body || !signature) return null;
  const expected = crypto.createHmac('sha256', secret).update(`bella-google-oauth:${body}`).digest('base64url');
  const a = Buffer.from(signature, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<OAuthStatePayload>;
    if (
      typeof parsed.state !== 'string' || parsed.state.length < 16 ||
      typeof parsed.nonce !== 'string' || parsed.nonce.length < 16 ||
      typeof parsed.codeVerifier !== 'string' || parsed.codeVerifier.length < 32 ||
      typeof parsed.redirectUri !== 'string' || !normalizeBaseUrl(parsed.redirectUri) ||
      typeof parsed.next !== 'string' ||
      typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp)
    ) return null;
    if (parsed.exp <= Math.floor(nowMs / 1000)) return null;
    return {
      state: parsed.state,
      nonce: parsed.nonce,
      codeVerifier: parsed.codeVerifier,
      redirectUri: parsed.redirectUri,
      next: safeNextPath(parsed.next),
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

/** Code challenge PKCE S256 : BASE64URL(SHA-256(code_verifier)). */
export function pkceChallenge(verifier: string): string {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}
