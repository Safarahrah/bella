import { errorResponse, json } from '@/lib/http';
import { getCurrentUser } from '@/lib/auth';
import { getProfile } from '@/lib/profile';
import { getUsageSummary } from '@/lib/usage';
import { query, queryOne } from '@/lib/db';
import { planLabel } from '@/lib/stripe';
import { GOOGLE_OAUTH_PASSWORD_SENTINEL } from '@/lib/google-oauth';

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return json({ user: null });
    const [profile, usage, unread, sub, passwordRow, oauthRows] = await Promise.all([
      getProfile(user.id),
      getUsageSummary(user.id),
      queryOne<{ n: string }>('SELECT count(*)::text AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [user.id]),
      queryOne<{ status: string; current_period_end: string | null; cancel_at_period_end: boolean }>(
        'SELECT status, current_period_end, cancel_at_period_end FROM subscriptions WHERE user_id = $1',
        [user.id],
      ),
      queryOne<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [user.id]),
      query<{ provider: string }>('SELECT provider FROM oauth_accounts WHERE user_id = $1 ORDER BY provider', [user.id]),
    ]);
    return json({
      user: {
        ...user,
        planLabel: planLabel(user.plan),
        hasPro: user.plan === 'pro',
        hasPassword: !!passwordRow && passwordRow.password_hash !== GOOGLE_OAUTH_PASSWORD_SENTINEL,
        oauthProviders: oauthRows.map((r) => r.provider),
      },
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
