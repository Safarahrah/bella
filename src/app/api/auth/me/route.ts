import { errorResponse, json } from '@/lib/http';
import { getCurrentUser } from '@/lib/auth';
import { getProfile } from '@/lib/profile';
import { getUsageSummary } from '@/lib/usage';
import { queryOne } from '@/lib/db';
import { planLabel } from '@/lib/stripe';

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return json({ user: null });
    const [profile, usage, unread, sub] = await Promise.all([
      getProfile(user.id),
      getUsageSummary(user.id, user.plan),
      queryOne<{ n: string }>('SELECT count(*)::text AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [user.id]),
      queryOne<{ status: string; current_period_end: string | null; cancel_at_period_end: boolean }>(
        'SELECT status, current_period_end, cancel_at_period_end FROM subscriptions WHERE user_id = $1',
        [user.id],
      ),
    ]);
    return json({
      user: { ...user, planLabel: planLabel(user.plan) },
      profileComplete: !!profile && profile.goals.length > 0,
      profile,
      usage,
      unreadNotifications: Number(unread?.n || 0),
      subscription: sub,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
