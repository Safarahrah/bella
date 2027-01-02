import { NextRequest } from 'next/server';
import { assertSameOrigin, errorResponse, json, readJson } from '@/lib/http';
import { requireProUser } from '@/lib/plan';
import { query, queryOne } from '@/lib/db';
import { journalSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const user = await requireProUser();
    const limit = Math.min(180, Math.max(1, Number(req.nextUrl.searchParams.get('limit') || 60)));
    const entries = await query(
      `SELECT id, entry_date, skin_feel, hydration, stress, sleep_hours, symptoms, notes, created_at, updated_at
         FROM journal_entries WHERE user_id = $1 ORDER BY entry_date DESC LIMIT $2`,
      [user.id, limit],
    );
    return json({ entries });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireProUser();
    const body = journalSchema.parse(await readJson(req));
    const today = new Date().toISOString().slice(0, 10);
    const minDate = new Date(Date.now() - 365 * 86400 * 1000).toISOString().slice(0, 10);
    if (body.entryDate > today) return json({ error: 'La date ne peut pas être dans le futur.' }, { status: 400 });
    if (body.entryDate < minDate) return json({ error: 'Date trop ancienne (1 an maximum).' }, { status: 400 });
    const row = await queryOne(
      `INSERT INTO journal_entries (user_id, entry_date, skin_feel, hydration, stress, sleep_hours, symptoms, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (user_id, entry_date) DO UPDATE SET
         skin_feel = EXCLUDED.skin_feel, hydration = EXCLUDED.hydration, stress = EXCLUDED.stress,
         sleep_hours = EXCLUDED.sleep_hours, symptoms = EXCLUDED.symptoms, notes = EXCLUDED.notes, updated_at = now()
       RETURNING id, entry_date, skin_feel, hydration, stress, sleep_hours, symptoms, notes, created_at, updated_at`,
      [user.id, body.entryDate, body.skinFeel ?? null, body.hydration ?? null, body.stress ?? null, body.sleepHours ?? null, body.symptoms, body.notes],
    );
    return json({ entry: row }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireProUser();
    const id = req.nextUrl.searchParams.get('id') || '';
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Identifiant invalide.' }, { status: 400 });
    await query('DELETE FROM journal_entries WHERE id = $1 AND user_id = $2', [id, user.id]);
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
