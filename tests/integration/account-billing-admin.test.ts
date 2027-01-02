import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  TestClient,
  type ApiResponse,
  facePayload,
  loginSeedAdmin,
  makeJpegDataUrl,
  nextTestIp,
  registerTestUser,
  registerUserWithProfile,
  uniqueProductName,
} from '../helpers/client';
import { dbQuery, uploadsRoot } from '../helpers/db';
import { resolveTestBaseUrl } from '../helpers/server';

const BASE = resolveTestBaseUrl();
const todayISO = () => new Date().toISOString().slice(0, 10);
const isoDayNow = () => (new Date().getDay() === 0 ? 7 : new Date().getDay());
function currentSlot(): { hhmm: string; day: number } {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(Math.floor(now.getMinutes() / 15) * 15).padStart(2, '0');
  return { hhmm: `${hh}:${mm}`, day: isoDayNow() };
}

afterAll(async () => {
  await dbQuery(`DELETE FROM users WHERE email ILIKE '%integration.bella.test'`);
  await dbQuery(`DELETE FROM products WHERE barcode IS NULL AND name LIKE 'ITEST %'`);
});

describe('journal, rappels, notifications, cron et tableau de bord', () => {
  it('journal : création, mise à jour le même jour (upsert), validations et suppression', async () => {
    const a = await registerUserWithProfile('journal-a');
    const b = await registerUserWithProfile('journal-b');

    const created = await a.client.post('/api/journal', {
      entryDate: todayISO(),
      skinFeel: 4,
      hydration: 3,
      stress: 2,
      sleepHours: 7.5,
      symptoms: ['Tiraillements', 'Rougeurs'],
      notes: 'ITEST note 1',
    });
    expect(created.status).toBe(201);
    const entry = created.data.entry;
    expect(entry.entry_date.slice(0, 10)).toBe(todayISO());
    expect(entry.skin_feel).toBe(4);
    expect(entry.hydration).toBe(3);
    expect(entry.stress).toBe(2);
    expect(Number(entry.sleep_hours)).toBe(7.5);
    expect(entry.symptoms).toEqual(['Tiraillements', 'Rougeurs']);
    expect(entry.notes).toBe('ITEST note 1');

    const updated = await a.client.post('/api/journal', {
      entryDate: todayISO(),
      skinFeel: 2,
      hydration: 5,
      stress: 4,
      sleepHours: 6,
      symptoms: ['Boutons'],
      notes: 'ITEST note 2',
    });
    expect(updated.status).toBe(201);
    expect(updated.data.entry.id).toBe(entry.id);
    expect(updated.data.entry.notes).toBe('ITEST note 2');
    expect(updated.data.entry.skin_feel).toBe(2);

    const list = await a.client.get('/api/journal');
    expect(list.status).toBe(200);
    expect(list.data.entries.length).toBe(1);
    expect(list.data.entries[0].notes).toBe('ITEST note 2');

    // Validations
    const future = new Date(Date.now() + 2 * 86400 * 1000).toISOString().slice(0, 10);
    const old = new Date(Date.now() - 400 * 86400 * 1000).toISOString().slice(0, 10);
    expect((await a.client.post('/api/journal', { entryDate: future, symptoms: [], notes: '' })).status).toBe(400);
    expect((await a.client.post('/api/journal', { entryDate: old, symptoms: [], notes: '' })).status).toBe(400);
    expect((await a.client.post('/api/journal', { entryDate: todayISO(), skinFeel: 9, symptoms: [], notes: '' })).status).toBe(400);
    expect((await a.client.post('/api/journal', { entryDate: '25/12/2026', symptoms: [], notes: '' })).status).toBe(400);

    // Isolation : B ne peut pas supprimer l'entrée de A (réponse ok mais aucune suppression).
    const bEntry = await b.client.post('/api/journal', { entryDate: todayISO(), skinFeel: 3, symptoms: [], notes: 'ITEST B' });
    expect(bEntry.status).toBe(201);
    const bDeletesA = await b.client.del(`/api/journal?id=${entry.id}`);
    expect(bDeletesA.status).toBe(200);
    expect((await a.client.get('/api/journal')).data.entries.length).toBe(1);
    expect((await b.client.get('/api/journal')).data.entries.length).toBe(1);
    expect((await a.client.del('/api/journal?id=pas-un-uuid')).status).toBe(400);
    expect((await a.client.del('/api/journal')).status).toBe(400);

    // Suppression par le propriétaire.
    const delA = await a.client.del(`/api/journal?id=${entry.id}`);
    expect(delA.status).toBe(200);
    expect(delA.data.ok).toBe(true);
    expect((await a.client.get('/api/journal')).data.entries.length).toBe(0);
    expect((await b.client.get('/api/journal')).data.entries.length).toBe(1);
  });

  it('rappels : création, mise à jour sans doublon, validations', async () => {
    const u = await registerUserWithProfile('reminders');
    const put1 = await u.client.put('/api/reminders', { kind: 'am_routine', timeOfDay: '08:15', daysOfWeek: [1, 2, 3, 4, 5], enabled: true });
    expect(put1.status).toBe(200);
    const r1 = put1.data.reminder;
    expect(r1.kind).toBe('am_routine');
    expect(r1.time_of_day).toBe('08:15');
    expect(r1.days_of_week).toEqual([1, 2, 3, 4, 5]);
    expect(r1.enabled).toBe(true);

    const put2 = await u.client.put('/api/reminders', { kind: 'am_routine', timeOfDay: '07:00', daysOfWeek: [6, 7], enabled: false });
    expect(put2.status).toBe(200);
    expect(put2.data.reminder.id).toBe(r1.id);
    expect(put2.data.reminder.time_of_day).toBe('07:00');
    expect(put2.data.reminder.enabled).toBe(false);

    const put3 = await u.client.put('/api/reminders', { kind: 'weekly_summary', timeOfDay: '18:00', daysOfWeek: [7], enabled: true });
    expect(put3.status).toBe(200);
    const list = await u.client.get('/api/reminders');
    expect(list.status).toBe(200);
    expect(list.data.reminders.length).toBe(2);

    expect((await u.client.put('/api/reminders', { kind: 'am_routine', timeOfDay: '25:99', daysOfWeek: [1], enabled: true })).status).toBe(400);
    expect((await u.client.put('/api/reminders', { kind: 'am_routine', timeOfDay: '08:00', daysOfWeek: [], enabled: true })).status).toBe(400);
    expect((await u.client.put('/api/reminders', { kind: 'inconnu', timeOfDay: '08:00', daysOfWeek: [1], enabled: true })).status).toBe(400);
    expect((await u.client.put('/api/reminders', { kind: 'am_routine', timeOfDay: '08:00', daysOfWeek: [8], enabled: true })).status).toBe(400);
  });

  it('cron : protégé par CRON_SECRET, crée notification + e-mail en file, dédupliqué, marquage lu', async () => {
    const cronSecret = (process.env.CRON_SECRET || '').trim();
    expect(cronSecret.length).toBeGreaterThan(0);

    const c = await registerUserWithProfile('cron');
    const anon = new TestClient(BASE);
    expect((await anon.get('/api/cron/notifications')).status).toBe(401);
    expect((await anon.get('/api/cron/notifications', { headers: { authorization: 'Bearer mauvais-secret' } })).status).toBe(401);

    let response: ApiResponse | null = null;
    let slot = currentSlot();
    for (let attempt = 0; attempt < 3; attempt++) {
      slot = currentSlot();
      const put = await c.client.put('/api/reminders', { kind: 'face_scan', timeOfDay: slot.hhmm, daysOfWeek: [slot.day], enabled: true });
      expect(put.status).toBe(200);
      response = await anon.get('/api/cron/notifications', { headers: { authorization: `Bearer ${cronSecret}` } });
      expect(response.status).toBe(200);
      if (response.data.time === slot.hhmm && response.data.day === slot.day) break;
    }
    expect(response!.data.ok).toBe(true);
    expect(response!.data.time).toBe(slot.hhmm);
    expect(response!.data.day).toBe(slot.day);
    expect(response!.data.remindersDue).toBeGreaterThanOrEqual(1);
    expect(response!.data.notificationsCreated).toBeGreaterThanOrEqual(1);
    // Le secret ne doit jamais être renvoyé.
    expect(response!.text).not.toContain(cronSecret);

    const notifs = await c.client.get('/api/notifications');
    expect(notifs.status).toBe(200);
    const mine = notifs.data.notifications.filter((n: any) => n.link === '/scan/face');
    expect(mine.length).toBe(1);
    expect(mine[0].type).toBe('reminder');
    expect(mine[0].title).toMatch(/scan visage/i);
    expect(mine[0].read_at).toBeNull();
    expect((await c.client.get('/api/auth/me')).data.unreadNotifications).toBe(1);

    const outbox = await dbQuery<{ status: string; template: string }>(
      'SELECT status, template FROM email_outbox WHERE recipient = $1 AND template = $2',
      [c.email, 'reminder_face_scan'],
    );
    expect(outbox.length).toBe(1);
    expect(['skipped_not_configured', 'sent', 'failed', 'pending']).toContain(outbox[0].status);
    if (!process.env.RESEND_API_KEY) expect(outbox[0].status).toBe('skipped_not_configured');

    // Deuxième passage dans le même créneau : pas de doublon pour cet utilisateur.
    const second = await anon.get('/api/cron/notifications', { headers: { authorization: `Bearer ${cronSecret}` } });
    expect(second.status).toBe(200);
    expect((await c.client.get('/api/notifications')).data.notifications.filter((n: any) => n.link === '/scan/face').length).toBe(1);

    // Marquer comme lu : par identifiant, puis tout lire.
    const other = await registerUserWithProfile('notif-other');
    expect((await other.client.patch('/api/notifications', { id: mine[0].id })).status).toBe(404);
    expect((await c.client.get('/api/auth/me')).data.unreadNotifications).toBe(1);

    const patchOne = await c.client.patch('/api/notifications', { id: mine[0].id });
    expect(patchOne.status).toBe(200);
    expect((await c.client.get('/api/auth/me')).data.unreadNotifications).toBe(0);
    expect((await c.client.patch('/api/notifications', { all: true })).status).toBe(200);
    expect((await c.client.patch('/api/notifications', {})).status).toBe(400);
    expect((await c.client.patch('/api/notifications', { id: crypto.randomUUID() })).status).toBe(404);

    // Tableau de bord : agrège profil, quotas, routine, notifications.
    const dash = await c.client.get('/api/dashboard');
    expect(dash.status).toBe(200);
    expect(dash.data.user.email).toBe(c.email);
    expect(dash.data.user.plan).toBe('pro');
    expect(dash.data.user.planLabel).toBe('Pro');
    expect(dash.data.profile.skinType).toBe('combination');
    expect(dash.data.planLimits.faceScansPerMonth).toBe(60);
    expect(dash.data.usage.face_scan).toEqual({ used: 0, limit: 60 });
    expect(Array.isArray(dash.data.notifications)).toBe(true);
    expect(dash.data.notifications.length).toBe(1);
    expect(dash.data.routine).toBeNull();
    expect(dash.text).not.toContain('password_hash');
  });
});

describe('facturation Stripe (aucune transaction réelle sans configuration)', () => {
  it('signale la configuration manquante, refuse le paiement et ne modifie jamais le plan', async () => {
    // Compte sans abonnement Pro : aucune ligne subscriptions n'est créée à l'inscription.
    const u = await registerUserWithProfile('billing', {}, { pro: false });
    const status = await u.client.get('/api/billing/status');
    expect(status.status).toBe(200);
    expect(status.data.subscription).toBeNull();
    expect(status.data.activePro).toBe(false);
    expect(status.data.payments).toEqual([]);
    // Offre unique : BELLA Pro seulement.
    expect(status.data.plans.length).toBe(1);
    expect(status.data.plans[0].id).toBe('pro');
    expect(status.data.plans[0].priceMonthly).toBe(19.99);
    expect(status.data.plans[0].currency).toBe('USD');
    const billing = status.data.billing;
    const expectConfigured = !!(process.env.STRIPE_SECRET_KEY || '').trim() && (process.env.STRIPE_SECRET_KEY || '').trim().startsWith('sk_test_');
    const expectWebhook = !!(process.env.STRIPE_WEBHOOK_SECRET || '').trim();
    const expectPrices = !!(process.env.STRIPE_PRICE_PRO_MONTHLY || '').trim();
    expect(billing.configured).toBe(expectConfigured);
    expect(billing.webhookConfigured).toBe(expectWebhook);
    expect(billing.pricesConfigured).toBe(expectPrices);
    // Le serveur de test tourne en production (next start) : le mode démo y est toujours refusé.
    expect(billing.demoAllowed).toBe(false);
    expect(billing.checkoutAvailable).toBe(expectConfigured && expectWebhook && expectPrices && billing.testMode);
    expect(status.data.billing.prices).toEqual({ pro: expectPrices });

    // Validations de plan : seul « pro » est accepté.
    expect((await u.client.post('/api/billing/checkout', { plan: 'gold' })).status).toBe(400);
    expect((await u.client.post('/api/billing/checkout', { plan: 'plus' })).status).toBe(400);
    expect((await u.client.post('/api/billing/checkout', {})).status).toBe(400);

    // Checkout : soit 503 explicite (configuration incomplète), soit session test.
    const checkout = await u.client.post('/api/billing/checkout', { plan: 'pro' });
    if (billing.checkoutAvailable) {
      // Stripe test entièrement configuré : une session de test peut être créée (aucun paiement réel).
      expect([200, 502, 503]).toContain(checkout.status);
      if (checkout.status === 200) {
        expect(checkout.data.testMode).toBe(true);
        expect(String(checkout.data.url)).toMatch(/^https:\/\/checkout\.stripe\.com\//);
      }
    } else if (billing.demoAllowed) {
      expect(checkout.status).toBe(200);
      expect(checkout.data.demo).toBe(true);
      expect(checkout.data.notice).toMatch(/sans paiement réel/i);
    } else {
      expect(checkout.status).toBe(503);
      expect(checkout.data.error).toMatch(/Stripe|indisponible/i);
      expect(checkout.data.error).toMatch(/configuration/i);
      const [sub] = await dbQuery<{ plan: string }>('SELECT plan FROM subscriptions WHERE user_id = $1', [u.user.id]);
      expect(sub?.plan ?? 'free').toBe('free');
    }

    // Portail client : indisponible sans configuration complète (ou sans client Stripe).
    const portal = await u.client.post('/api/billing/portal', {});
    if (!billing.checkoutAvailable) {
      expect(portal.status).toBe(503);
      expect(portal.data.error).toMatch(/indisponible|Stripe/i);
    } else {
      expect(portal.status).toBe(400);
      expect(portal.data.error).toMatch(/Aucun client Stripe/i);
    }

    // Webhook : sans signature → 503 ; signature invalide → 400 si configuré en mode test, sinon 503.
    const anon = new TestClient(BASE);
    const noSig = await anon.request('POST', '/api/billing/webhook', { rawBody: '{"id":"evt_test"}', headers: { 'content-type': 'application/json' } });
    expect(noSig.status).toBe(503);
    expect(noSig.data.error).toMatch(/webhook/i);
    const badSig = await anon.request('POST', '/api/billing/webhook', {
      rawBody: '{"id":"evt_test","type":"invoice.paid"}',
      headers: { 'content-type': 'application/json', 'stripe-signature': 't=1700000000,v1=deadbeef' },
    });
    if (billing.webhookConfigured && billing.configured && billing.testMode) {
      expect(badSig.status).toBe(400);
      expect(badSig.data.error).toMatch(/Signature invalide/i);
    } else {
      expect(badSig.status).toBe(503);
    }
    expect(badSig.text).not.toContain(process.env.STRIPE_WEBHOOK_SECRET || 'whsec_');

    // La route webhook ne doit accepter que POST (pas de lecture anonyme).
    expect((await anon.get('/api/billing/webhook')).status).toBe(405);

    // Aucun paiement enregistré, plan inchangé (hors mode démo volontaire).
    const payments = await dbQuery('SELECT id FROM payments WHERE user_id = $1', [u.user.id]);
    expect(payments.length).toBe(0);
    if (!(billing.demoAllowed && !billing.checkoutAvailable)) {
      const [sub] = await dbQuery<{ plan: string }>('SELECT plan FROM subscriptions WHERE user_id = $1', [u.user.id]);
      expect(sub?.plan ?? 'free').toBe('free');
    }
  });
});

describe('administration : accès réservé, désactivation de compte, journal d’audit', () => {
  it('refuse les non-admins, protège les administrateurs et journalise les actions', async () => {
    const target = await registerUserWithProfile('admin-target');
    const simple = await registerUserWithProfile('admin-simple');

    // Un utilisateur standard n'accède pas à l'administration.
    expect((await simple.client.get('/api/admin/overview')).status).toBe(403);
    expect((await simple.client.patch(`/api/admin/users/${target.user.id}`, { disabled: true })).status).toBe(403);
    expect((await simple.client.patch(`/api/admin/users/${simple.user.id}`, { role: 'admin' })).status).toBe(403);
    const [targetRow] = await dbQuery<{ disabled_at: string | null; role: string }>('SELECT disabled_at, role FROM users WHERE id = $1', [target.user.id]);
    expect(targetRow.disabled_at).toBeNull();
    expect(targetRow.role).toBe('user');

    const admin = await loginSeedAdmin();
    const overview = await admin.get('/api/admin/overview');
    expect(overview.status).toBe(200);
    expect(Number(overview.data.users.total)).toBeGreaterThanOrEqual(4);
    expect(overview.data.usersList.some((u: any) => u.email === process.env.ADMIN_EMAIL || u.email === 'admin@bella.local')).toBe(true);
    expect(overview.data.usersList.some((u: any) => u.email === 'demo@bella.local')).toBe(true);
    expect(overview.data.usersList.some((u: any) => u.email === target.email)).toBe(true);
    expect(overview.data.usersList.every((u: any) => !('password_hash' in u))).toBe(true);
    expect(Array.isArray(overview.data.auditLogs)).toBe(true);
    expect(overview.data.auditLogs.length).toBeGreaterThan(0);
    expect(overview.data.counts).toHaveProperty('cosmetics');
    expect(overview.data.config).toHaveProperty('aiProvider');
    expect(overview.data.config).toHaveProperty('billingConfigured');
    // Aucun hachage de mot de passe ni secret dans la réponse d'administration.
    expect(overview.text).not.toContain('scrypt$');
    for (const key of ['AUTH_SECRET', 'DATA_ENCRYPTION_KEY', 'DATABASE_URL', 'CRON_SECRET']) {
      const val = process.env[key];
      if (val && val.length > 8) expect(overview.text).not.toContain(val);
    }

    // Validations
    expect((await admin.patch('/api/admin/users/pas-un-uuid', { disabled: true })).status).toBe(400);
    expect((await admin.patch(`/api/admin/users/${crypto.randomUUID()}`, { disabled: true })).status).toBe(404);
    expect((await admin.patch(`/api/admin/users/${target.user.id}`, { disabled: 'oui' })).status).toBe(400);
    const adminRow = overview.data.usersList.find((u: any) => u.email === (process.env.ADMIN_EMAIL || 'admin@bella.local'));
    expect(adminRow).toBeTruthy();
    // Un admin ne peut ni se désactiver ni se rétrograder lui-même.
    expect((await admin.patch(`/api/admin/users/${adminRow.id}`, { disabled: true })).status).toBe(400);
    expect((await admin.patch(`/api/admin/users/${adminRow.id}`, { role: 'user' })).status).toBe(400);

    // Désactivation de l'utilisateur cible : sessions supprimées, connexion refusée, API bloquée.
    const targetCookie = target.client.cookie;
    const disable = await admin.patch(`/api/admin/users/${target.user.id}`, { disabled: true });
    expect(disable.status).toBe(200);
    expect(disable.data.ok).toBe(true);
    expect((await dbQuery('SELECT id FROM sessions WHERE user_id = $1', [target.user.id])).length).toBe(0);
    expect((await target.client.get('/api/auth/me', { headers: { cookie: targetCookie } })).data.user).toBeNull();
    expect((await target.client.get('/api/profile', { headers: { cookie: targetCookie } })).status).toBe(401);
    expect((await target.client.get('/api/dashboard', { headers: { cookie: targetCookie } })).status).toBe(401);
    const relogin = await new TestClient(BASE, nextTestIp()).post('/api/auth/login', { email: target.email, password: target.password });
    expect(relogin.status).toBe(403);
    expect(relogin.data.error).toMatch(/désactivé/i);
    // La désactivation est journalisée avec l'acteur admin.
    const audits = await dbQuery<{ action: string; metadata: { disabled?: boolean }; actor_email: string }>(
      `SELECT a.action, a.metadata, u.email AS actor_email FROM audit_logs a JOIN users u ON u.id = a.actor_user_id WHERE a.entity_id = $1 AND a.action = 'admin.user_update' ORDER BY a.created_at DESC`,
      [target.user.id],
    );
    expect(audits.length).toBe(1);
    expect(audits[0].metadata.disabled).toBe(true);
    expect(audits[0].actor_email).toBe(process.env.ADMIN_EMAIL || 'admin@bella.local');

    // Réactivation : la connexion fonctionne à nouveau.
    const enable = await admin.patch(`/api/admin/users/${target.user.id}`, { disabled: false });
    expect(enable.status).toBe(200);
    const relogin2 = await new TestClient(BASE, nextTestIp()).post('/api/auth/login', { email: target.email, password: target.password });
    expect(relogin2.status).toBe(200);
    expect(relogin2.data.user.email).toBe(target.email);
    expect((await dbQuery('SELECT id FROM users WHERE id = $1 AND disabled_at IS NULL', [target.user.id])).length).toBe(1);
  });
});

describe('export RGPD et suppression définitive du compte', () => {
  it('exporte toutes les données personnelles sans secrets, puis supprime compte, données et fichiers', async () => {
    const d = await registerUserWithProfile('account-delete');
    const other = await registerUserWithProfile('account-other');
    const userId = d.user.id;

    // Jeu de données complet pour vérifier l'export et la suppression en cascade.
    expect((await d.client.post('/api/routine', {})).status).toBe(201);
    expect(
      (await d.client.post('/api/journal', { entryDate: todayISO(), skinFeel: 4, hydration: 4, stress: 2, sleepHours: 7, symptoms: [], notes: 'ITEST export' })).status,
    ).toBe(201);
    expect((await d.client.put('/api/reminders', { kind: 'pm_routine', timeOfDay: '21:00', daysOfWeek: [1, 2, 3, 4, 5, 6, 7], enabled: true })).status).toBe(200);
    expect(
      (
        await d.client.post('/api/scan/cosmetic', {
          inciText: 'Aqua, Glycerin, Niacinamide, Panthenol, Squalane',
          productName: uniqueProductName('Produit export'),
          category: 'moisturizer',
        })
      ).status,
    ).toBe(201);
    const conv = await d.client.post('/api/assistant/conversations', { title: 'ITEST conversation export' });
    expect(conv.status).toBe(201);
    const { dataUrl } = await makeJpegDataUrl();
    const face = await d.client.post('/api/scan/face', facePayload(dataUrl));
    expect(face.status).toBe(201);
    // Une notification réelle via le cron n'est pas nécessaire ici : on vérifie les collections ci-dessous.

    const exportRes = await d.client.get('/api/account');
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get('content-disposition') || '').toMatch(/attachment; filename="bella-export-\d{4}-\d{2}-\d{2}\.json"/);
    expect(exportRes.headers.get('cache-control')).toContain('no-store');
    const data = exportRes.data;
    expect(data.format).toBe('bella-export-v1');
    expect(new Date(data.exportedAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(data.account).toMatchObject({ id: userId, email: d.email });
    expect(data.profile.skin_type).toBe('combination');
    expect(Array.isArray(data.profileHistory)).toBe(true);
    expect(data.routines.length).toBe(1);
    expect(data.routineLogs).toBeInstanceOf(Array);
    expect(data.faceScans.length).toBe(1);
    expect(data.cosmeticsScans.length).toBe(1);
    expect(data.foodScans).toBeInstanceOf(Array);
    expect(data.journal.length).toBe(1);
    expect(data.reminders.length).toBe(1);
    expect(data.notifications).toBeInstanceOf(Array);
    expect(data.conversations.some((c: any) => c.id === conv.data.conversation.id)).toBe(true);
    expect(data.messages).toBeInstanceOf(Array);
    expect(data.subscriptions.length).toBe(1);
    expect(data.payments).toBeInstanceOf(Array);
    // Deux scans générateurs de quota (cosmétique + visage) → deux événements d'usage.
    expect(data.usageEvents.length).toBeGreaterThanOrEqual(2);
    expect(data.files.length).toBe(2);
    expect(data.files.every((f: any) => !('storage_key' in f) && !('enc_iv' in f) && !('enc_tag' in f))).toBe(true);

    // Confidentialité de l'export : ni secrets, ni hachage de mot de passe, ni données d'un autre compte.
    expect(exportRes.text).not.toContain('scrypt$');
    expect(exportRes.text).not.toContain('storage_key');
    expect(exportRes.text).not.toContain('enc_iv');
    expect(exportRes.text).not.toContain(d.password);
    expect(exportRes.text).not.toContain(other.email);
    for (const key of ['AUTH_SECRET', 'DATA_ENCRYPTION_KEY', 'CRON_SECRET', 'STRIPE_WEBHOOK_SECRET']) {
      const val = process.env[key];
      if (val && val.length > 8) expect(exportRes.text).not.toContain(val);
    }

    // Journal d'audit : aucune donnée sensible (mot de passe, jeton, e-mail en clair des échecs de connexion).
    const audits = await dbQuery<{ action: string; metadata: string }>('SELECT action, metadata::text AS metadata FROM audit_logs WHERE actor_user_id = $1', [userId]);
    expect(audits.length).toBeGreaterThanOrEqual(3);
    for (const a of audits) {
      expect(a.metadata).not.toContain(d.password);
      expect(a.metadata).not.toContain('bella_session');
    }

    // Suppression : mot de passe et confirmation exigés.
    expect((await d.client.del('/api/account', { password: 'MauvaisMotDePasse1', confirm: 'SUPPRIMER' })).status).toBe(401);
    expect((await d.client.del('/api/account', { password: d.password, confirm: 'supprimer' })).status).toBe(400);
    expect((await d.client.del('/api/account', { password: d.password })).status).toBe(400);
    // Le compte existe toujours après ces échecs.
    expect((await dbQuery('SELECT id FROM users WHERE id = $1', [userId])).length).toBe(1);

    // Les photos de visage sont chiffrées en base (files.enc_data) : un répertoire local n'est créé
    // que si un stockage disque est utilisé ; s'il existe, il devra disparaître avec le compte.
    const userDir = path.join(uploadsRoot(), userId);
    const hadUserDir = fs.existsSync(userDir);
    const cookieBeforeDelete = d.client.cookie;

    const del = await d.client.del('/api/account', { password: d.password, confirm: 'SUPPRIMER' });
    expect(del.status).toBe(200);
    expect(del.data.ok).toBe(true);
    expect(d.client.cookie).toBe('');

    // Session, compte et toutes les données liées ont disparu (y compris en rejouant l'ancien cookie).
    expect((await d.client.get('/api/auth/me')).data.user).toBeNull();
    expect((await d.client.get('/api/auth/me', { headers: { cookie: cookieBeforeDelete } })).data.user).toBeNull();
    expect((await d.client.get('/api/account', { headers: { cookie: cookieBeforeDelete } })).status).toBe(401);
    expect((await d.client.post('/api/auth/login', { email: d.email, password: d.password })).status).toBe(401);
    expect((await dbQuery('SELECT id FROM users WHERE id = $1', [userId])).length).toBe(0);
    for (const table of ['sessions', 'skin_profiles', 'skin_profile_history', 'routines', 'routine_logs', 'cosmetics_scans', 'food_scans', 'face_scans', 'files', 'journal_entries', 'reminders', 'notifications', 'conversations', 'subscriptions', 'usage_events']) {
      const rows = await dbQuery(`SELECT 1 FROM ${table} WHERE user_id = $1 LIMIT 1`, [userId]);
      expect(rows.length, `table ${table} nettoyée`).toBe(0);
    }
    expect(fs.existsSync(userDir)).toBe(false);
    if (!hadUserDir) expect(await dbQuery('SELECT 1 FROM files WHERE user_id = $1', [userId])).toHaveLength(0);
    // Les données de l'autre utilisateur sont intactes.
    expect((await dbQuery('SELECT id FROM users WHERE id = $1', [other.user.id])).length).toBe(1);
    expect((await other.client.get('/api/auth/me')).data.user.email).toBe(other.email);
  });
});
