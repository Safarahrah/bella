import { NextRequest } from 'next/server';
import { z } from 'zod';
import { assertSameOrigin, errorResponse, json, readJson } from '@/lib/http';
import { requireProUser } from '@/lib/plan';
import { query, queryOne } from '@/lib/db';

export const dynamic = 'force-dynamic';

const reminderSchema = z.object({
  kind: z.enum(['am_routine', 'pm_routine', 'weekly_summary', 'face_scan']),
  timeOfDay: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  daysOfWeek: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  enabled: z.boolean(),
});

export async function GET() {
  try {
    const user = await requireProUser();
    const reminders = await query('SELECT id, kind, time_of_day, days_of_week, enabled, created_at FROM reminders WHERE user_id = $1 ORDER BY kind', [user.id]);
    return json({ reminders });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PUT(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireProUser();
    const body = reminderSchema.parse(await readJson(req));
    const existing = await queryOne<{ id: string }>('SELECT id FROM reminders WHERE user_id = $1 AND kind = $2', [user.id, body.kind]);
    let row;
    if (existing) {
      row = await queryOne(
        'UPDATE reminders SET time_of_day = $2, days_of_week = $3, enabled = $4 WHERE id = $1 RETURNING id, kind, time_of_day, days_of_week, enabled',
        [existing.id, body.timeOfDay, body.daysOfWeek, body.enabled],
      );
    } else {
      row = await queryOne(
        'INSERT INTO reminders (user_id, kind, time_of_day, days_of_week, enabled) VALUES ($1,$2,$3,$4,$5) RETURNING id, kind, time_of_day, days_of_week, enabled',
        [user.id, body.kind, body.timeOfDay, body.daysOfWeek, body.enabled],
      );
    }
    return json({ reminder: row });
  } catch (e) {
    return errorResponse(e);
  }
}
