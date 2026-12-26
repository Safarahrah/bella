import { errorResponse, json } from '@/lib/http';
import { requireUser } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import { getProfile } from '@/lib/profile';
import { getUsageSummary } from '@/lib/usage';
import { PLAN_LIMITS, whatForPlan } from '@/lib/constants';
import { planLabel } from '@/lib/stripe';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await requireUser();
    const [profile, usage, routine, logsToday, latestFace, recentCosmetic, recentFood, journal, unread, sub, notifications] = await Promise.all([
      getProfile(user.id),
      getUsageSummary(user.id, user.plan),
      queryOne<{ id: string; name: string; am_steps: unknown[]; pm_steps: unknown[]; created_at: string }>(
        'SELECT id, name, am_steps, pm_steps, created_at FROM routines WHERE user_id = $1 AND active = true ORDER BY created_at DESC LIMIT 1',
        [user.id],
      ),
      query(`SELECT period, step_key, completed_at FROM routine_logs WHERE user_id = $1 AND log_date = CURRENT_DATE`, [user.id]),
      queryOne(
        `SELECT id, thumb_file_id, captured_at, overall_index, summary, quality FROM face_scans WHERE user_id = $1 ORDER BY captured_at DESC LIMIT 1`,
        [user.id],
      ),
      query(`SELECT id, product_snapshot, score, subscores, created_at FROM cosmetics_scans WHERE user_id = $1 ORDER BY created_at DESC LIMIT 3`, [user.id]),
      query(`SELECT id, product_snapshot, score, analysis, created_at FROM food_scans WHERE user_id = $1 ORDER BY created_at DESC LIMIT 3`, [user.id]),
      query(
        `SELECT entry_date, skin_feel, hydration, stress, sleep_hours, symptoms FROM journal_entries WHERE user_id = $1 AND entry_date >= CURRENT_DATE - 13 ORDER BY entry_date ASC`,
        [user.id],
      ),
      queryOne<{ n: string }>('SELECT count(*)::text AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [user.id]),
      queryOne<{ status: string; current_period_end: string | null; cancel_at_period_end: boolean }>(
        'SELECT status, current_period_end, cancel_at_period_end FROM subscriptions WHERE user_id = $1',
        [user.id],
      ),
      query('SELECT id, type, title, body, link, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 5', [user.id]),
    ]);
    const plan = whatForPlan(user.plan);
    return json({
      user: { id: user.id, name: user.name, email: user.email, plan: user.plan, planLabel: planLabel(user.plan), role: user.role },
      profile,
      planLimits: PLAN_LIMITS[plan],
      usage,
      routine,
      logsToday,
      latestFace: latestFace ? { ...latestFace, thumbUrl: latestFace.thumb_file_id ? `/api/files/${latestFace.thumb_file_id}` : null } : null,
      recentCosmetic,
      recentFood,
      journal,
      unreadNotifications: Number(unread?.n || 0),
      subscription: sub,
      notifications,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
