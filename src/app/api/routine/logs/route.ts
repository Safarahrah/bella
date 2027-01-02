import { NextRequest } from 'next/server';
import { assertSameOrigin, errorResponse, json, readJson } from '@/lib/http';
import { requireProUser } from '@/lib/plan';
import { query, queryOne } from '@/lib/db';
import { routineLogSchema } from '@/lib/validation';

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireProUser();
    const body = routineLogSchema.parse(await readJson(req));
    const today = new Date();
    const maxDate = new Date(today.getTime() + 86400 * 1000).toISOString().slice(0, 10);
    const minDate = new Date(today.getTime() - 60 * 86400 * 1000).toISOString().slice(0, 10);
    if (body.logDate > maxDate || body.logDate < minDate) return json({ error: 'Date hors de la fenêtre autorisée.' }, { status: 400 });
    const routine = await queryOne<{ id: string }>('SELECT id FROM routines WHERE user_id = $1 AND active = true LIMIT 1', [user.id]);
    if (body.completed === false) {
      await query('DELETE FROM routine_logs WHERE user_id = $1 AND log_date = $2 AND period = $3 AND step_key = $4', [user.id, body.logDate, body.period, body.stepKey]);
      return json({ completed: false });
    }
    const row = await queryOne(
      `INSERT INTO routine_logs (user_id, routine_id, log_date, period, step_key)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (user_id, log_date, period, step_key) DO UPDATE SET completed_at = now()
       RETURNING log_date, period, step_key, completed_at`,
      [user.id, routine?.id || null, body.logDate, body.period, body.stepKey],
    );
    return json({ completed: true, log: row });
  } catch (e) {
    return errorResponse(e);
  }
}
