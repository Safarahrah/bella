import { errorResponse, json } from '@/lib/http';
import { requireAdmin } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import { aiStatus } from '@/lib/ai';
import { billingStatus } from '@/lib/stripe';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireAdmin();
    const [users, counts, plans, scans, usersList, auditLogs, emails, recentErrors] = await Promise.all([
      queryOne<{ total: string; new7: string; active7: string }>(
        `SELECT count(*)::text AS total,
                count(*) FILTER (WHERE created_at > now() - interval '7 days')::text AS new7,
                count(*) FILTER (WHERE last_login_at > now() - interval '7 days')::text AS active7
           FROM users`,
      ),
      queryOne<{ cosmetics: string; food: string; face: string; messages: string; journal: string }>(
        `SELECT (SELECT count(*) FROM cosmetics_scans)::text AS cosmetics,
                (SELECT count(*) FROM food_scans)::text AS food,
                (SELECT count(*) FROM face_scans)::text AS face,
                (SELECT count(*) FROM messages WHERE role = 'assistant')::text AS messages,
                (SELECT count(*) FROM journal_entries)::text AS journal`,
      ),
      query(`SELECT CASE WHEN plan = 'pro' AND status = 'active' THEN 'pro' ELSE 'free' END AS plan, count(*)::int AS n FROM subscriptions GROUP BY 1 ORDER BY 1`),
      query<{ score: number; subscores: unknown; created_at: string }>(`SELECT score, subscores, created_at FROM cosmetics_scans ORDER BY created_at DESC LIMIT 200`),
      query(
        `SELECT u.id, u.email, u.name, u.role, u.email_verified, u.disabled_at, u.last_login_at, u.created_at,
                CASE WHEN s.plan = 'pro' AND s.status = 'active' THEN 'pro' ELSE 'free' END AS plan, s.status AS subscription_status
           FROM users u LEFT JOIN subscriptions s ON s.user_id = u.id
          ORDER BY u.created_at DESC LIMIT 100`,
      ),
      query(
        `SELECT a.id, a.action, a.entity_type, a.entity_id, a.metadata, a.created_at, u.email AS actor_email
           FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
          ORDER BY a.created_at DESC LIMIT 80`,
      ),
      query(`SELECT status, count(*)::int AS n FROM email_outbox GROUP BY status`),
      query(`SELECT date_trunc('day', created_at)::date AS day, count(*)::int AS n FROM face_scans WHERE created_at > now() - interval '14 days' GROUP BY 1 ORDER BY 1`),
    ]);
    const avgCosmetic = scans.length ? Math.round(scans.reduce((a, s) => a + s.score, 0) / scans.length) : null;
    const ai = aiStatus();
    const billing = billingStatus();
    return json({
      users,
      counts,
      plans,
      usersList,
      auditLogs,
      emails,
      recentErrors,
      avgCosmeticScore: avgCosmetic,
      config: {
        aiProvider: ai.provider,
        aiAvailable: ai.available,
        billingConfigured: billing.configured,
        billingTestMode: billing.testMode,
        billingWebhookConfigured: billing.webhookConfigured,
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
