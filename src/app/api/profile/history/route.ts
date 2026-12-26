import { errorResponse, json } from '@/lib/http';
import { requireUser } from '@/lib/auth';
import { query } from '@/lib/db';
import { whatForPlan } from '@/lib/constants';
import { PLAN_LIMITS } from '@/lib/constants';

export async function GET() {
  try {
    const user = await requireUser();
    if (!PLAN_LIMITS[whatForPlan(user.plan)].profileHistory) return json({ history: [], locked: true });
    const rows = await query('SELECT id, snapshot, created_at FROM skin_profile_history WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [user.id]);
    return json({ history: rows, locked: false });
  } catch (e) {
    return errorResponse(e);
  }
}
