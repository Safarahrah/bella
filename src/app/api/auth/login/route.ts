import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { loginSchema } from '@/lib/validation';
import { query, queryOne } from '@/lib/db';
import { verifyPassword } from '@/lib/crypto';
import { createSession } from '@/lib/auth';
import { audit } from '@/lib/audit';

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ip = clientIp(req);
    const body = loginSchema.parse(await readJson(req));
    enforceRateLimit(`login:${ip}`, 20, 15 * 60 * 1000, 'Trop de tentatives de connexion.');
    const user = await queryOne<{ id: string; email: string; name: string; role: string; password_hash: string; disabled_at: string | null; created_at: string }>(
      'SELECT id, email, name, role, password_hash, disabled_at, created_at FROM users WHERE lower(email) = lower($1)',
      [body.email],
    );
    if (!user || !verifyPassword(body.password, user.password_hash)) {
      await audit('auth.login_failed', { ip, metadata: { emailHash: 'hidden' } });
      return json({ error: 'Adresse e-mail ou mot de passe incorrect.' }, { status: 401 });
    }
    if (user.disabled_at) return json({ error: 'Ce compte est désactivé. Contactez le support.' }, { status: 403 });
    await createSession(user.id, { ip, userAgent: req.headers.get('user-agent') || undefined });
    await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
    const sub = await queryOne<{ plan: string }>(
      `SELECT CASE WHEN plan = 'pro' AND status = 'active' THEN 'pro' ELSE 'free' END AS plan FROM subscriptions WHERE user_id = $1`,
      [user.id],
    );
    await audit('auth.login', { actorId: user.id, entityType: 'user', entityId: user.id, ip });
    const { password_hash: _ph, disabled_at: _d, ...safe } = user;
    void _ph;
    void _d;
    return json({ user: { ...safe, plan: sub?.plan || 'free' } });
  } catch (e) {
    return errorResponse(e);
  }
}
