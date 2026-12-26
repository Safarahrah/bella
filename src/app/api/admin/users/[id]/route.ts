import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, errorResponse, json, readJson } from '@/lib/http';
import { HttpError, requireAdmin } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import { adminUserPatchSchema } from '@/lib/validation';
import { audit } from '@/lib/audit';

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const admin = await requireAdmin();
    const { id } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'Identifiant invalide.');
    const body = adminUserPatchSchema.parse(await readJson(req));
    const target = await queryOne<{ id: string; role: string; email: string }>('SELECT id, role, email FROM users WHERE id = $1', [id]);
    if (!target) throw new HttpError(404, 'Utilisateur introuvable.');
    if (id === admin.id && (body.disabled === true || body.role === 'user')) throw new HttpError(400, 'Vous ne pouvez pas désactiver ou rétrograder votre propre compte.');
    if (target.role === 'admin' && (body.role === 'user' || body.disabled === true)) {
      const admins = await queryOne<{ n: string }>(`SELECT count(*)::text AS n FROM users WHERE role = 'admin' AND disabled_at IS NULL AND id <> $1`, [id]);
      if (Number(admins?.n || 0) === 0) throw new HttpError(400, 'Au moins un administrateur actif doit être conservé.');
    }
    if (body.disabled !== undefined) {
      await query('UPDATE users SET disabled_at = CASE WHEN $2 THEN now() ELSE NULL END, updated_at = now() WHERE id = $1', [id, body.disabled]);
      if (body.disabled) await query('DELETE FROM sessions WHERE user_id = $1', [id]);
    }
    if (body.role !== undefined) {
      await query('UPDATE users SET role = $2, updated_at = now() WHERE id = $1', [id, body.role]);
    }
    await audit('admin.user_update', { actorId: admin.id, entityType: 'user', entityId: id, metadata: { disabled: body.disabled, role: body.role }, ip: clientIp(req) });
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
