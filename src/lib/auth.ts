import { cookies } from 'next/headers';
import { cache } from 'react';
import { query, queryOne } from './db';
import { hashIp, randomToken, sha256Hex } from './crypto';

export const SESSION_COOKIE = 'bella_session';
const SESSION_DAYS = 14;

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
  /** Plan effectif : 'pro' uniquement si l'abonnement BELLA Pro est actif, sinon 'free' (aucun accès aux fonctions payantes). */
  plan: 'pro' | 'free';
  created_at: string;
}

export async function createSession(userId: string, meta: { ip?: string; userAgent?: string } = {}): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400 * 1000);
  await query(
    `INSERT INTO sessions (user_id, token_hash, expires_at, user_agent_hash, ip_hash)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, sha256Hex(token), expiresAt, meta.userAgent ? sha256Hex(meta.userAgent).slice(0, 32) : null, meta.ip ? hashIp(meta.ip) : null],
  );
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' || process.env.APP_URL?.startsWith('https://'),
    path: '/',
    expires: expiresAt,
  });
  return { token, expiresAt };
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await query('DELETE FROM sessions WHERE token_hash = $1', [sha256Hex(token)]);
  store.delete(SESSION_COOKIE);
}

export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = await queryOne<SessionUser & { session_id: string }>(
    `SELECT u.id, u.email, u.name, u.role, u.created_at,
            s.id AS session_id,
            CASE WHEN sub.plan = 'pro' AND sub.status = 'active' THEN 'pro' ELSE 'free' END AS plan
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN subscriptions sub ON sub.user_id = u.id
      WHERE s.token_hash = $1 AND s.expires_at > now() AND u.disabled_at IS NULL
      LIMIT 1`,
    [sha256Hex(token)],
  );
  if (!row) return null;
  const { session_id, ...user } = row;
  void session_id;
  return user;
});

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, 'Authentification requise.');
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== 'admin') throw new HttpError(403, 'Accès administrateur requis.');
  return user;
}
