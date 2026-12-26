import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne } from '@/lib/db';
import { queueEmail } from '@/lib/email';
import { HttpError } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * Endpoint cron (à appeler toutes les 15 minutes par un planificateur externe).
 * Authentification : en-tête `Authorization: Bearer <CRON_SECRET>` ou `?secret=`.
 * Sans fournisseur e-mail configuré, les emails sont journalisés "skipped_not_configured".
 */
async function run(req: NextRequest) {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET non configuré.' }, { status: 503 });
  const header = req.headers.get('authorization') || '';
  const provided = header.startsWith('Bearer ') ? header.slice(7).trim() : req.nextUrl.searchParams.get('secret') || '';
  if (provided !== secret) return NextResponse.json({ error: 'Non autorisé.' }, { status: 401 });

  const now = new Date();
  // Heure locale serveur, fenêtre de 15 minutes (cron */15).
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(Math.floor(now.getMinutes() / 15) * 15).padStart(2, '0');
  const hhmm = `${hh}:${mm}`;
  const isoDay = now.getDay() === 0 ? 7 : now.getDay(); // 1 = lundi … 7 = dimanche
  const today = now.toISOString().slice(0, 10);

  const due = await query<{ id: string; user_id: string; kind: string; email: string; name: string }>(
    `SELECT r.id, r.user_id, r.kind, u.email, u.name
       FROM reminders r JOIN users u ON u.id = r.user_id
      WHERE r.enabled = true AND r.time_of_day = $1 AND $2 = ANY(r.days_of_week) AND u.disabled_at IS NULL`,
    [hhmm, isoDay],
  );

  const labels: Record<string, { title: string; body: string; link: string }> = {
    am_routine: { title: 'Votre routine du matin vous attend', body: 'Nettoyant, soin et protection solaire : prenez quelques minutes pour votre peau.', link: '/routine' },
    pm_routine: { title: 'Routine du soir', body: 'Pensez à votre routine du soir et à cocher les étapes réalisées.', link: '/routine' },
    face_scan: { title: 'Nouveau scan visage ?', body: 'Un scan mensuel permet de suivre vos indicateurs dans le temps.', link: '/scan/face' },
    weekly_summary: { title: 'Votre résumé hebdomadaire', body: 'Consultez vos tendances de peau et vos habitudes de la semaine.', link: '/tracking' },
  };

  let created = 0;
  let emailsQueued = 0;
  for (const r of due) {
    const l = labels[r.kind] || { title: 'Rappel BELLA', body: '', link: '/dashboard' };
    const dedupe = `${r.kind}:${today}`;
    const inserted = await queryOne<{ id: string }>(
      `INSERT INTO notifications (user_id, type, title, body, link, dedupe_key)
       VALUES ($1,'reminder',$2,$3,$4,$5)
       ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
       RETURNING id`,
      [r.user_id, l.title, l.body, l.link, dedupe],
    );
    if (inserted) {
      created += 1;
      const status = await queueEmail(r.user_id, r.email, `reminder_${r.kind}`, {
        subject: l.title,
        html: `<p>Bonjour ${r.name || ''},</p><p>${l.body}</p><p><a href="${(process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '')}${l.link}">Ouvrir BELLA</a></p>`,
      });
      if (status === 'sent' || status === 'failed') emailsQueued += 1;
    }
  }

  // Résumé hebdomadaire du dimanche à 18:00 pour les comptes Plus/Pro (si le rappel weekly_summary existe ou à défaut).
  if (isoDay === 7 && hhmm === '18:00') {
    const premium = await query<{ user_id: string; email: string; name: string }>(
      `SELECT u.id AS user_id, u.email, u.name FROM users u JOIN subscriptions s ON s.user_id = u.id
        WHERE s.plan IN ('plus','pro') AND s.status IN ('active','trialing') AND u.disabled_at IS NULL`,
    );
    for (const u of premium) {
      const inserted = await queryOne<{ id: string }>(
        `INSERT INTO notifications (user_id, type, title, body, link, dedupe_key)
         VALUES ($1,'weekly','Votre résumé hebdomadaire est prêt','Prenez un instant pour observer vos tendances de peau et vos habitudes.','/tracking',$2)
         ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING RETURNING id`,
        [u.user_id, `weekly_summary:${today}`],
      );
      if (inserted) {
        created += 1;
        const status = await queueEmail(u.user_id, u.email, 'weekly_summary', {
          subject: 'Votre résumé hebdomadaire BELLA',
          html: `<p>Bonjour ${u.name || ''},</p><p>Votre résumé hebdomadaire est disponible dans BELLA.</p>`,
        });
        if (status === 'sent' || status === 'failed') emailsQueued += 1;
      }
    }
  }
  return NextResponse.json({ ok: true, time: hhmm, day: isoDay, remindersDue: due.length, notificationsCreated: created, emailsQueued });
}

export async function POST(req: NextRequest) {
  try {
    return await run(req);
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error('[cron] erreur:', e instanceof Error ? e.message : 'inconnue');
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return POST(req);
}
