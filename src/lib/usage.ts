import { PLAN_LIMITS, type PlanId } from './constants';
import { query, queryOne } from './db';
import { HttpError } from './auth';

export type QuotaKind = 'face_scan' | 'cosmetic_scan' | 'food_scan' | 'assistant_message';

const PRO_PLAN: PlanId = 'pro';

/** Vérifie le quota de l'abonnement BELLA Pro (sans consommer). Lève HttpError 429 avec un message clair. */
export async function checkQuota(userId: string, kind: QuotaKind): Promise<{ plan: PlanId; limit: number; used: number }> {
  const plan = PRO_PLAN;
  const limits = PLAN_LIMITS[plan];
  let limit: number;
  let used: number;
  if (kind === 'face_scan') {
    limit = limits.faceScansPerMonth;
    const row = await queryOne<{ n: string }>(
      `SELECT count(*)::text AS n FROM usage_events WHERE user_id = $1 AND kind = 'face_scan' AND created_at > now() - interval '30 days'`,
      [userId],
    );
    used = Number(row?.n || 0);
  } else if (kind === 'cosmetic_scan') {
    limit = limits.cosmeticScansPerDay;
    const row = await queryOne<{ n: string }>(
      `SELECT count(*)::text AS n FROM usage_events WHERE user_id = $1 AND kind = 'cosmetic_scan' AND created_at::date = CURRENT_DATE`,
      [userId],
    );
    used = Number(row?.n || 0);
  } else if (kind === 'food_scan') {
    limit = limits.foodScansPerDay;
    const row = await queryOne<{ n: string }>(
      `SELECT count(*)::text AS n FROM usage_events WHERE user_id = $1 AND kind = 'food_scan' AND created_at::date = CURRENT_DATE`,
      [userId],
    );
    used = Number(row?.n || 0);
  } else {
    limit = limits.assistantMessagesPerDay;
    const row = await queryOne<{ n: string }>(
      `SELECT count(*)::text AS n FROM usage_events WHERE user_id = $1 AND kind = 'assistant_message' AND created_at::date = CURRENT_DATE`,
      [userId],
    );
    used = Number(row?.n || 0);
  }
  if (used >= limit) {
    throw new HttpError(429, `Quota atteint (${used}/${limit}) pour votre abonnement BELLA Pro. Réessayez plus tard.`);
  }
  return { plan, limit, used };
}

export async function recordUsage(userId: string, kind: QuotaKind): Promise<void> {
  await query('INSERT INTO usage_events (user_id, kind) VALUES ($1, $2)', [userId, kind]);
}

export async function getUsageSummary(userId: string): Promise<Record<QuotaKind, { used: number; limit: number }>> {
  const limits = PLAN_LIMITS[PRO_PLAN];
  const row = await queryOne<{ face: string; cosmetic: string; food: string; assistant: string }>(
    `SELECT
       (SELECT count(*) FROM usage_events WHERE user_id = $1 AND kind = 'face_scan' AND created_at > now() - interval '30 days')::text AS face,
       (SELECT count(*) FROM usage_events WHERE user_id = $1 AND kind = 'cosmetic_scan' AND created_at::date = CURRENT_DATE)::text AS cosmetic,
       (SELECT count(*) FROM usage_events WHERE user_id = $1 AND kind = 'food_scan' AND created_at::date = CURRENT_DATE)::text AS food,
       (SELECT count(*) FROM usage_events WHERE user_id = $1 AND kind = 'assistant_message' AND created_at::date = CURRENT_DATE)::text AS assistant`,
    [userId],
  );
  return {
    face_scan: { used: Number(row?.face || 0), limit: limits.faceScansPerMonth },
    cosmetic_scan: { used: Number(row?.cosmetic || 0), limit: limits.cosmeticScansPerDay },
    food_scan: { used: Number(row?.food || 0), limit: limits.foodScansPerDay },
    assistant_message: { used: Number(row?.assistant || 0), limit: limits.assistantMessagesPerDay },
  };
}
