import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { requireUser, destroySession, HttpError } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import { deleteUserUploads, verifyPassword } from '@/lib/crypto';
import { deleteAccountSchema } from '@/lib/validation';
import { audit } from '@/lib/audit';
import { GOOGLE_OAUTH_PASSWORD_SENTINEL } from '@/lib/google-oauth';

/** Export RGPD : toutes les données de l'utilisateur au format JSON. */
export async function GET() {
  try {
    const user = await requireUser();
    const userId = user.id;
    const [profile, history, routines, routineLogs, routineProducts, productFeedback, faceScans, cosmetics, foodScans, journal, reminders, notifications, conversations, messages, subscriptions, payments, usage, files, oauthAccounts] =
      await Promise.all([
        query('SELECT * FROM skin_profiles WHERE user_id = $1', [userId]),
        query('SELECT * FROM skin_profile_history WHERE user_id = $1 ORDER BY created_at DESC', [userId]),
        query('SELECT * FROM routines WHERE user_id = $1 ORDER BY created_at DESC', [userId]),
        query('SELECT * FROM routine_logs WHERE user_id = $1 ORDER BY log_date DESC', [userId]),
        query(
          `SELECT rp.id, rp.product_id, rp.period, rp.source, rp.created_at, p.name AS product_name, p.brand AS product_brand, p.barcode AS product_barcode
             FROM routine_products rp JOIN products p ON p.id = rp.product_id
            WHERE rp.user_id = $1 ORDER BY rp.created_at DESC`,
          [userId],
        ),
        query('SELECT id, product_id, barcode, issue_type, message, status, created_at FROM product_feedback WHERE user_id = $1 ORDER BY created_at DESC', [userId]),
        query('SELECT * FROM face_scans WHERE user_id = $1 ORDER BY captured_at DESC', [userId]),
        query('SELECT * FROM cosmetics_scans WHERE user_id = $1 ORDER BY created_at DESC', [userId]),
        query('SELECT * FROM food_scans WHERE user_id = $1 ORDER BY created_at DESC', [userId]),
        query('SELECT * FROM journal_entries WHERE user_id = $1 ORDER BY entry_date DESC', [userId]),
        query('SELECT * FROM reminders WHERE user_id = $1', [userId]),
        query('SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC', [userId]),
        query('SELECT * FROM conversations WHERE user_id = $1 ORDER BY updated_at DESC', [userId]),
        query(
          `SELECT m.id, m.conversation_id, m.role, m.content, m.safety_flag, m.created_at
             FROM messages m JOIN conversations c ON c.id = m.conversation_id
            WHERE c.user_id = $1 ORDER BY m.created_at ASC`,
          [userId],
        ),
        query('SELECT plan, status, current_period_end, cancel_at_period_end, created_at FROM subscriptions WHERE user_id = $1', [userId]),
        query('SELECT amount_cents, currency, status, description, paid_at, created_at FROM payments WHERE user_id = $1 ORDER BY created_at DESC', [userId]),
        query('SELECT kind, created_at FROM usage_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT 2000', [userId]),
        query('SELECT id, kind, mime, size_bytes, width, height, sha256, created_at FROM files WHERE user_id = $1 ORDER BY created_at DESC', [userId]),
        query('SELECT provider, email, name, email_verified, created_at, updated_at FROM oauth_accounts WHERE user_id = $1 ORDER BY provider', [userId]),
      ]);
    await audit('account.export', { actorId: userId, entityType: 'user', entityId: userId });
    const payload = {
      exportedAt: new Date().toISOString(),
      format: 'bella-export-v1',
      account: { id: user.id, email: user.email, name: user.name, role: user.role, createdAt: user.created_at },
      profile: profile[0] || null,
      profileHistory: history,
      routines,
      routineLogs,
      routineProducts,
      productFeedback,
      faceScans,
      cosmeticsScans: cosmetics,
      foodScans,
      journal,
      reminders,
      notifications,
      conversations,
      messages,
      subscriptions,
      payments,
      usageEvents: usage,
      files,
      oauthAccounts,
    };
    return new Response(JSON.stringify(payload, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="bella-export-${new Date().toISOString().slice(0, 10)}.json"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Suppression définitive du compte, des données et des fichiers chiffrés. */
export async function DELETE(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireUser();
    const ip = clientIp(req);
    enforceRateLimit(`delete:${user.id}`, 5, 60 * 60 * 1000);
    const body = deleteAccountSchema.parse(await readJson(req));
    const row = await queryOne<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [user.id]);
    // Un compte créé uniquement via Google n'a pas de mot de passe utilisable : la confirmation
    // renforcée (SUPPRIMER) et la session authentifiée suffisent. Un compte avec mot de passe
    // (même relié à Google) doit toujours fournir son mot de passe.
    const oauthOnly = !!row && row.password_hash === GOOGLE_OAUTH_PASSWORD_SENTINEL;
    if (!oauthOnly && (!row || !body.password || !verifyPassword(body.password, row.password_hash))) {
      throw new HttpError(401, 'Mot de passe incorrect.');
    }
    if (user.role === 'admin') {
      const admins = await queryOne<{ n: string }>(`SELECT count(*)::text AS n FROM users WHERE role = 'admin' AND disabled_at IS NULL`);
      if (Number(admins?.n || 0) <= 1) throw new HttpError(400, 'Impossible de supprimer le dernier compte administrateur.');
    }
    await audit('account.delete', { actorId: user.id, entityType: 'user', entityId: user.id, ip });
    await query('DELETE FROM users WHERE id = $1', [user.id]);
    await deleteUserUploads(user.id);
    await destroySession();
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
