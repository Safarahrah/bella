import { errorResponse, json } from '@/lib/http';
import { requireProUser } from '@/lib/plan';
import { query } from '@/lib/db';

export async function GET() {
  try {
    const user = await requireProUser();
    const rows = await query('SELECT id, snapshot, created_at FROM skin_profile_history WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [user.id]);
    return json({ history: rows, locked: false });
  } catch (e) {
    return errorResponse(e);
  }
}
