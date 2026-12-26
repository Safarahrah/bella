import { query } from './db';
import { hashIp } from './crypto';

/** Journal d'audit sans données sensibles (pas d'email, pas de contenu de message). */
export async function audit(
  action: string,
  opts: { actorId?: string | null; entityType?: string; entityId?: string; metadata?: Record<string, unknown>; ip?: string } = {},
): Promise<void> {
  try {
    await query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata, ip_hash)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [opts.actorId ?? null, action, opts.entityType ?? '', opts.entityId ?? null, JSON.stringify(opts.metadata ?? {}), opts.ip ? hashIp(opts.ip) : null],
    );
  } catch (e) {
    console.error('[audit] échec écriture journal:', e instanceof Error ? e.message : 'inconnue');
  }
}
