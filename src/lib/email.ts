import { query } from './db';

/**
 * File d'emails transactionnels. Sans RESEND_API_KEY, l'email est enregistré avec
 * le statut "skipped_not_configured" (aucun envoi simulé).
 */
export async function queueEmail(userId: string | null, recipient: string, template: string, payload: Record<string, unknown>): Promise<string> {
  const rows = await query<{ id: string }>(
    `INSERT INTO email_outbox (user_id, recipient, template, payload) VALUES ($1,$2,$3,$4) RETURNING id`,
    [userId, recipient, template, JSON.stringify(payload)],
  );
  const id = rows[0].id;
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    await query(`UPDATE email_outbox SET status = 'skipped_not_configured', error = $2 WHERE id = $1`, [id, 'RESEND_API_KEY non configurée']);
    return 'skipped_not_configured';
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'BELLA <no-reply@bella.local>',
        to: [recipient],
        subject: String(payload.subject || 'BELLA'),
        html: String(payload.html || ''),
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Resend HTTP ${res.status}`);
    await query(`UPDATE email_outbox SET status = 'sent', sent_at = now(), error = NULL WHERE id = $1`, [id]);
    return 'sent';
  } catch (e) {
    await query(`UPDATE email_outbox SET status = 'failed', error = $2 WHERE id = $1`, [id, e instanceof Error ? e.message.slice(0, 300) : 'erreur']);
    return 'failed';
  }
}
