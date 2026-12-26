import { NextRequest } from 'next/server';
import { assertSameOrigin, errorResponse, json, readJson } from '@/lib/http';
import { requireUser } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await requireUser();
    const notifications = await query(
      'SELECT id, type, title, body, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30',
      [user.id],
    );
    return json({ notifications });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireUser();
    const body = (await readJson(req)) as { id?: string; all?: boolean };
    if (body.all) {
      await query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [user.id]);
      return json({ ok: true });
    }
    if (body.id && /^[0-9a-f-]{36}$/i.test(body.id)) {
      const row = await queryOne(
        'UPDATE notifications SET read_at = now() WHERE id = $1 AND user_id = $2 RETURNING id',
        [body.id, user.id],
      );
      if (!row) return json({ error: 'Notification introuvable.' }, { status: 404 });
      return json({ ok: true });
    }
    return json({ error: 'Paramètres invalides.' }, { status: 400 });
  } catch (e) {
    return errorResponse(e);
  }
}
