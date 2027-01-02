import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json } from '@/lib/http';
import { HttpError } from '@/lib/auth';
import { requireProUser } from '@/lib/plan';
import { query, queryOne } from '@/lib/db';
import { getProfile, toCosmeticProfile } from '@/lib/profile';
import { generateRoutine } from '@/lib/engine/routine';
import { listProducts } from '@/lib/products';
import { listRoutineProducts } from '@/lib/routine-products';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await requireProUser();
    const routine = await queryOne('SELECT * FROM routines WHERE user_id = $1 AND active = true ORDER BY created_at DESC LIMIT 1', [user.id]);
    const profile = await getProfile(user.id);
    const logs = await query(
      `SELECT log_date, period, step_key, completed_at FROM routine_logs WHERE user_id = $1 AND log_date >= CURRENT_DATE - 13 ORDER BY log_date DESC`,
      [user.id],
    );
    const products = await listRoutineProducts(user.id);
    return json({ routine, profile, logs, hasProfile: !!profile, products });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Génère (ou régénère) la routine personnalisée à partir du profil et du catalogue. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireProUser();
    enforceRateLimit(`routine:${user.id}`, 12, 60 * 60 * 1000);
    const profile = await getProfile(user.id);
    if (!profile) throw new HttpError(400, 'Complétez d’abord votre profil de peau.');
    const products = await listProducts();
    const generated = generateRoutine(toCosmeticProfile(profile), products);
    const saved = await queryOne(
      `INSERT INTO routines (user_id, name, am_steps, pm_steps, alerts, profile_snapshot, engine_version, active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,true) RETURNING *`,
      [
        user.id,
        generated.name,
        JSON.stringify(generated.amSteps),
        JSON.stringify(generated.pmSteps),
        JSON.stringify(generated.alerts),
        JSON.stringify({ summary: generated.summary, profileUpdatedAt: profile.updatedAt, generatedAt: new Date().toISOString() }),
        generated.engineVersion,
      ],
    );
    await query('UPDATE routines SET active = false WHERE user_id = $1 AND id <> $2', [user.id, (saved as { id: string }).id]);
    await audit('routine.generate', { actorId: user.id, entityType: 'routine', entityId: (saved as { id: string }).id, ip: clientIp(req), metadata: { engineVersion: generated.engineVersion } });
    return json({ routine: saved }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
