import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { registerSchema } from '@/lib/validation';
import { query, queryOne, withTransaction } from '@/lib/db';
import { hashPassword } from '@/lib/crypto';
import { createSession } from '@/lib/auth';
import { audit } from '@/lib/audit';

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const ip = clientIp(req);
    enforceRateLimit(`register:${ip}`, 8, 60 * 60 * 1000, 'Trop de tentatives de création de compte.');
    const body = registerSchema.parse(await readJson(req));
    const existing = await queryOne<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [body.email]);
    if (existing) return json({ error: 'Un compte existe déjà avec cette adresse e-mail.' }, { status: 409 });
    const hash = hashPassword(body.password);
    const user = await withTransaction(async (c) => {
      const u = await c.query<{ id: string; email: string; name: string; role: string; created_at: string }>(
        `INSERT INTO users (email, password_hash, name, role, terms_accepted_at)
         VALUES ($1,$2,$3,'user',now()) RETURNING id, email, name, role, created_at`,
        [body.email, hash, body.name],
      );
      // Aucun abonnement n'est créé à l'inscription : l'accès aux fonctions nécessite un abonnement BELLA Pro actif.
      return u.rows[0];
    });
    await createSession(user.id, { ip, userAgent: req.headers.get('user-agent') || undefined });
    await audit('auth.register', { actorId: user.id, entityType: 'user', entityId: user.id, ip });
    return json({ user: { ...user, plan: 'free' } }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}

export const dynamic = 'force-dynamic';
void query;
