import crypto from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import {
  TestClient,
  TEST_PASSWORD,
  nextTestIp,
  profilePayload,
  activatePro,
  registerFreeUser,
  registerProUser,
  registerTestUser,
  registerUserWithProfile,
  uniqueTestEmail,
} from '../helpers/client';
import { dbQuery } from '../helpers/db';
import { resolveTestBaseUrl } from '../helpers/server';

const BASE = resolveTestBaseUrl();
const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

afterAll(async () => {
  // Nettoyage ciblé : seuls les comptes de test créés ici (e-mails en @integration.bella.test) sont supprimés.
  await dbQuery(`DELETE FROM users WHERE email ILIKE '%@integration.bella.test'`);
});

describe('santé, en-têtes de sécurité et routes publiques', () => {
  it('GET /api/health répond ok avec l’état de la base, sans secret', async () => {
    const client = new TestClient(BASE);
    const res = await client.get('/api/health');
    expect(res.status).toBe(200);
    expect(res.data.status).toBe('ok');
    expect(res.data.checks.database).toBe(true);
    expect(res.data.checks.encryptionKeyConfigured).toBe(true);
    expect(res.data.checks.authSecretConfigured).toBe(true);
    expect(res.data.checks.billing).toBeTypeOf('object');
    expect(res.data.checks.ai).toBeTypeOf('object');
    // Aucune valeur de secret ne doit fuiter dans la réponse.
    for (const key of ['AUTH_SECRET', 'DATA_ENCRYPTION_KEY', 'DATABASE_URL', 'CRON_SECRET', 'STRIPE_SECRET_KEY']) {
      const val = process.env[key];
      if (val && val.length > 8) expect(res.text).not.toContain(val);
    }
  });

  it('les pages publiques portent les en-têtes de sécurité (CSP, HSTS, anti-clickjacking)', async () => {
    const client = new TestClient(BASE);
    for (const path of ['/', '/login', '/legal/privacy']) {
      const res = await client.get(path);
      expect(res.status, `page ${path}`).toBe(200);
      expect(res.headers.get('x-powered-by')).toBeNull();
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
      expect(res.headers.get('permissions-policy') || '').toContain('camera=(self)');
      const csp = res.headers.get('content-security-policy') || '';
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(res.headers.get('strict-transport-security') || '').toContain('max-age=');
    }
  });

  it('les pages applicatives sont servies sans exposer de données sans session', async () => {
    const client = new TestClient(BASE);
    // Le middleware ou la page redirige vers /login (307/308) ou rend la page de connexion.
    const res = await client.get('/dashboard');
    expect([200, 302, 303, 307, 308]).toContain(res.status);
    if (res.status >= 300) expect(res.headers.get('location') || '').toContain('/login');
  });
});

describe('contrôle d’accès non authentifié', () => {
  const protectedGets = [
    '/api/profile',
    '/api/profile/history',
    '/api/routine',
    '/api/routine/suggestions',
    '/api/dashboard',
    '/api/products',
    '/api/scan/cosmetic',
    '/api/scan/food',
    '/api/scan/face',
    '/api/journal',
    '/api/reminders',
    '/api/notifications',
    '/api/assistant/conversations',
    '/api/billing/status',
    '/api/account',
    '/api/admin/overview',
  ];

  it('GET /api/auth/me renvoie user null sans cookie', async () => {
    const res = await new TestClient(BASE).get('/api/auth/me');
    expect(res.status).toBe(200);
    expect(res.data.user).toBeNull();
  });

  it('toutes les routes protégées répondent 401 sans session', async () => {
    const client = new TestClient(BASE);
    for (const path of protectedGets) {
      const res = await client.get(path);
      expect(res.status, `GET ${path}`).toBe(401);
      expect(res.data?.error).toBeTypeOf('string');
    }
    const postPaths: Array<[string, unknown]> = [
      ['/api/routine', {}],
      ['/api/scan/cosmetic', { inciText: 'Aqua, Glycerin, Niacinamide' }],
      ['/api/scan/food', { barcode: '3017620422003' }],
      ['/api/scan/face', {}],
      ['/api/journal', { entryDate: '2026-01-01', symptoms: [], notes: '' }],
      ['/api/assistant/messages', { content: 'Bonjour' }],
      ['/api/assistant/conversations', { title: 'Test' }],
      ['/api/billing/checkout', { plan: 'pro' }],
      ['/api/billing/portal', {}],
    ];
    for (const [path, body] of postPaths) {
      const res = await client.post(path, body);
      expect(res.status, `POST ${path}`).toBe(401);
    }
    const putRes = await client.put('/api/reminders', { kind: 'am_routine', timeOfDay: '08:00', daysOfWeek: [1], enabled: true });
    expect(putRes.status).toBe(401);
    expect((await client.put('/api/profile', profilePayload())).status).toBe(401);
    const delRes = await client.del('/api/account', { password: TEST_PASSWORD, confirm: 'SUPPRIMER' });
    expect(delRes.status).toBe(401);
  });
});

describe('inscription, session, connexion et déconnexion', () => {
  it('inscription : validations, cookie httpOnly, jeton de session haché en base', async () => {
    const client = new TestClient(BASE);
    const email = uniqueTestEmail('auth');

    const noConsent = await client.post('/api/auth/register', { name: 'Camille Test', email, password: TEST_PASSWORD, acceptTerms: true, acceptPrivacy: false });
    expect(noConsent.status).toBe(400);
    const weak = await client.post('/api/auth/register', { name: 'Camille Test', email, password: 'court1', acceptTerms: true, acceptPrivacy: true });
    expect(weak.status).toBe(400);
    const badEmail = await client.post('/api/auth/register', { name: 'Camille Test', email: 'pas-un-email', password: TEST_PASSWORD, acceptTerms: true, acceptPrivacy: true });
    expect(badEmail.status).toBe(400);

    const ok = await client.post('/api/auth/register', {
      name: 'Camille Test',
      email: email.toUpperCase(),
      password: TEST_PASSWORD,
      acceptTerms: true,
      acceptPrivacy: true,
    });
    expect(ok.status).toBe(201);
    expect(ok.data.user.email).toBe(email);
    expect(ok.data.user.role).toBe('user');
    expect(ok.data.user.plan).toBe('free');
    expect(JSON.stringify(ok.data)).not.toContain('password_hash');

    const setCookies = ok.headers.getSetCookie();
    const sessionCookie = setCookies.find((c) => c.startsWith('bella_session='));
    expect(sessionCookie).toBeTruthy();
    expect(sessionCookie).toMatch(/HttpOnly/i);
    expect(sessionCookie).toMatch(/SameSite=Lax/i);
    expect(sessionCookie).toMatch(/Path=\//i);
    expect(client.cookie).toMatch(/^bella_session=[A-Za-z0-9_-]{20,}$/);

    // Le jeton en clair n'est jamais stocké : seule son empreinte SHA-256 figure dans sessions.token_hash.
    const token = client.cookie.split('=')[1];
    const sessions = await dbQuery<{ token_hash: string }>('SELECT token_hash FROM sessions WHERE user_id = $1', [ok.data.user.id]);
    expect(sessions.length).toBe(1);
    expect(sessions[0].token_hash).not.toBe(token);
    expect(sessions[0].token_hash).toBe(sha256(token));

    const me = await client.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.data.user.email).toBe(email);
    expect(me.data.user.role).toBe('user');
    expect(me.data.user.planLabel).toBe('Sans abonnement');
    expect(me.data.profileComplete).toBe(false);
    expect(me.data.profile).toBeNull();
    expect(me.data.usage.face_scan).toEqual({ used: 0, limit: 60 });
    expect(me.data.usage.cosmetic_scan).toEqual({ used: 0, limit: 500 });
    expect(me.data.usage.food_scan).toEqual({ used: 0, limit: 500 });
    expect(me.data.usage.assistant_message).toEqual({ used: 0, limit: 300 });
    // Aucune ligne d'abonnement n'est créée à l'inscription.
    expect(await dbQuery('SELECT 1 FROM subscriptions WHERE user_id = $1', [ok.data.user.id])).toHaveLength(0);

    // Doublon d'e-mail (insensible à la casse) refusé.
    const dup = await new TestClient(BASE).post('/api/auth/register', {
      name: 'Doublon',
      email: email.toUpperCase(),
      password: TEST_PASSWORD,
      acceptTerms: true,
      acceptPrivacy: true,
    });
    expect(dup.status).toBe(409);

    // Le mot de passe n'est jamais stocké en clair.
    const [row] = await dbQuery<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [ok.data.user.id]);
    expect(row.password_hash).toMatch(/^scrypt\$/);
    expect(row.password_hash).not.toContain(TEST_PASSWORD);
  });

  it('CSRF : une origine étrangère est refusée sur les mutations, sans détruire la session', async () => {
    const u = await registerTestUser('csrf');
    const evil = 'https://attaquant.example';
    const logoutEvil = await u.client.post('/api/auth/logout', {}, { origin: evil });
    expect(logoutEvil.status).toBe(403);
    const profileEvil = await u.client.put('/api/profile', profilePayload(), { origin: evil });
    expect(profileEvil.status).toBe(403);
    const journalEvil = await u.client.post('/api/journal', { entryDate: '2026-01-01', symptoms: [], notes: 'x' }, { origin: evil });
    expect(journalEvil.status).toBe(403);
    // La session est toujours active après les tentatives bloquées.
    const me = await u.client.get('/api/auth/me');
    expect(me.data.user?.email).toBe(u.email);

    // JSON invalide → 400 maîtrisé.
    const badJson = await u.client.request('PUT', '/api/profile', { rawBody: '{pas du json', headers: { 'content-type': 'application/json' } });
    expect(badJson.status).toBe(400);
  });

  it('déconnexion : cookie effacé, session révoquée côté serveur (rejeu impossible)', async () => {
    const u = await registerTestUser('logout');
    const oldCookie = u.client.cookie;
    const out = await u.client.post('/api/auth/logout', {});
    expect(out.status).toBe(200);
    expect(out.data.ok).toBe(true);
    expect(u.client.cookie).toBe('');

    // Rejeu de l'ancien cookie : la session a été supprimée de la base.
    const replay = await u.client.get('/api/auth/me', { headers: { cookie: oldCookie } });
    expect(replay.status).toBe(200);
    expect(replay.data.user).toBeNull();
    const refresh = await u.client.get('/api/profile', { headers: { cookie: oldCookie } });
    expect(refresh.status).toBe(401);
    const sessions = await dbQuery('SELECT id FROM sessions WHERE user_id = $1', [u.user.id]);
    expect(sessions.length).toBe(0);
  });

  it('connexion : mauvais mot de passe refusé, bon mot de passe accepté, limitation de débit par IP', async () => {
    const u = await registerTestUser('login');
    const fresh = new TestClient(BASE, nextTestIp());
    const bad = await fresh.post('/api/auth/login', { email: u.email, password: 'MauvaisMotDePasse1' });
    expect(bad.status).toBe(401);
    expect(bad.data.error).toContain('incorrect');
    expect(fresh.cookie).toBe('');

    const good = await fresh.post('/api/auth/login', { email: u.email.toUpperCase(), password: u.password });
    expect(good.status).toBe(200);
    expect(good.data.user.email).toBe(u.email);
    expect(good.data.user.password_hash).toBeUndefined();
    expect(fresh.cookie).toMatch(/^bella_session=/);
    const me = await fresh.get('/api/auth/me');
    expect(me.data.user.email).toBe(u.email);

    // 21e tentative depuis la même IP en 15 minutes → 429.
    const brute = new TestClient(BASE, nextTestIp());
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) {
      const r = await brute.post('/api/auth/login', { email: uniqueTestEmail('ghost'), password: 'MotDePasse123' });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 20).every((s) => s === 401), `statuts reçus : ${JSON.stringify(statuses)}`).toBe(true);
    expect(statuses[20], `statuts reçus : ${JSON.stringify(statuses)}`).toBe(429);
  });
});

describe('profil de peau, consentements et historique', () => {
  it('enregistre le profil, normalise les listes et préserve les consentements omis', async () => {
    const u = await registerProUser('profile');
    const put1 = await u.client.put(
      '/api/profile',
      profilePayload({
        knownAllergies: 'Parfum, Nickel ; Parfum',
        avoidIngredients: 'Alcool\nHuiles essentielles',
        goals: ['clarify', 'hydrate'],
        consentAI: true,
        consentFace: false,
      }),
    );
    expect(put1.status).toBe(200);
    const p1 = put1.data.profile;
    expect(p1.skinType).toBe('combination');
    // Les listes saisies sont dédoublonnées et réaffichées sous forme de texte à puces virgules.
    expect(p1.knownAllergies).toBe('Parfum, Nickel');
    expect(p1.avoidIngredients).toBe('Alcool, Huiles essentielles');
    expect(p1.consentAIAt).toBeTypeOf('string');
    expect(p1.consentFaceAt).toBeNull();

    // Deuxième mise à jour sans les champs de consentement : ils sont conservés tels quels.
    const payloadSansConsentement = profilePayload({ skinType: 'oily', concerns: ['acne', 'oiliness'] }) as Record<string, unknown>;
    delete payloadSansConsentement.consentAI;
    delete payloadSansConsentement.consentFace;
    const put2 = await u.client.put('/api/profile', payloadSansConsentement);
    expect(put2.status).toBe(200);
    expect(put2.data.profile.skinType).toBe('oily');
    expect(put2.data.profile.consentAIAt).toBe(p1.consentAIAt);
    expect(put2.data.profile.consentFaceAt).toBeNull();

    const me = await u.client.get('/api/auth/me');
    expect(me.data.profileComplete).toBe(true);
    expect(me.data.profile.skinType).toBe('oily');

    // Historique : une entrée par mise à jour après la première, contenant l'état précédent.
    const hist = await u.client.get('/api/profile/history');
    expect(hist.status).toBe(200);
    expect(hist.data.locked).toBe(false);
    expect(hist.data.history.length).toBe(1);
    expect(hist.data.history[0].snapshot.skin_type).toBe('combination');

    // Retrait du consentement IA, puis octroi du consentement visage.
    const put3 = await u.client.put('/api/profile', profilePayload({ consentAI: false, consentFace: true }));
    expect(put3.status).toBe(200);
    expect(put3.data.profile.consentAIAt).toBeNull();
    expect(put3.data.profile.consentFaceAt).toBeTypeOf('string');

    const put4 = await u.client.put('/api/profile', profilePayload({ consentFace: false }));
    expect(put4.data.profile.consentFaceAt).toBeNull();

    const hist2 = await u.client.get('/api/profile/history');
    expect(hist2.data.history.length).toBe(3);

    // Validation : type de peau inconnu refusé avec détails.
    const invalid = await u.client.put('/api/profile', profilePayload({ skinType: 'alien' }));
    expect(invalid.status).toBe(400);
    expect(Array.isArray(invalid.data.details)).toBe(true);
  });

  it('routine : génération selon le profil, invalidation après modification, alerte grossesse', async () => {
    const u = await registerProUser('routine');
    // Sans profil : génération refusée.
    const noProfile = await u.client.post('/api/routine', {});
    expect(noProfile.status).toBe(400);
    const initial = await u.client.get('/api/routine');
    expect(initial.status).toBe(200);
    expect(initial.data.routine).toBeNull();
    expect(initial.data.hasProfile).toBe(false);

    await u.client.put('/api/profile', profilePayload());
    const gen1 = await u.client.post('/api/routine', {});
    expect(gen1.status).toBe(201);
    const routine = gen1.data.routine;
    expect(routine.engine_version).toBe('routine-rules-v1');
    expect(routine.active).toBe(true);
    expect(Array.isArray(routine.am_steps)).toBe(true);
    expect(Array.isArray(routine.pm_steps)).toBe(true);
    expect(routine.am_steps.length).toBeGreaterThanOrEqual(2);
    expect(routine.pm_steps.length).toBeGreaterThanOrEqual(2);
    for (const step of [...routine.am_steps, ...routine.pm_steps]) {
      expect(step).toHaveProperty('key');
      expect(step).toHaveProperty('title');
      expect(step).toHaveProperty('productName');
      expect(step).toHaveProperty('instructions');
      expect(step).toHaveProperty('rationale');
      expect(typeof step.order).toBe('number');
    }
    // Protection solaire quotidienne présente le matin pour un profil avec objectif « hydrate ».
    const amText = routine.am_steps.map((s: any) => `${s.key} ${s.title} ${s.category}`).join(' ').toLowerCase();
    expect(amText).toMatch(/sunscreen|solaire|spf/);

    const got = await u.client.get('/api/routine');
    expect(got.data.routine.id).toBe(routine.id);
    expect(got.data.hasProfile).toBe(true);

    // Régénération : une seule routine active.
    const gen2 = await u.client.post('/api/routine', {});
    expect(gen2.status).toBe(201);
    expect(gen2.data.routine.id).not.toBe(routine.id);
    const actives = await dbQuery<{ id: string }>('SELECT id FROM routines WHERE user_id = $1 AND active = true', [u.user.id]);
    expect(actives.length).toBe(1);
    expect(actives[0].id).toBe(gen2.data.routine.id);

    // Journal de routine : cocher / décocher une étape.
    const today = new Date().toISOString().slice(0, 10);
    const logOn = await u.client.post('/api/routine/logs', { logDate: today, period: 'am', stepKey: 'cleanser-am', completed: true });
    expect(logOn.status).toBe(200);
    expect(logOn.data.completed).toBe(true);
    expect(logOn.data.log.log_date.slice(0, 10)).toBe(today);
    const afterOn = await u.client.get('/api/routine');
    expect(afterOn.data.logs.length).toBe(1);
    const logOff = await u.client.post('/api/routine/logs', { logDate: today, period: 'am', stepKey: 'cleanser-am', completed: false });
    expect(logOff.data.completed).toBe(false);
    const afterOff = await u.client.get('/api/routine');
    expect(afterOff.data.logs.length).toBe(0);
    const oldDate = new Date(Date.now() - 100 * 86400 * 1000).toISOString().slice(0, 10);
    const tooOld = await u.client.post('/api/routine/logs', { logDate: oldDate, period: 'pm', stepKey: 'cleanser-pm', completed: true });
    expect(tooOld.status).toBe(400);

    // Modifier le profil invalide la routine active.
    const put = await u.client.put('/api/profile', profilePayload({ sensitivity: 'high' }));
    expect(put.status).toBe(200);
    const afterUpdate = await u.client.get('/api/routine');
    expect(afterUpdate.data.routine).toBeNull();

    // Profil enceinte : aucun rétinoïde dans la routine et alerte explicite.
    const pregnant = await registerUserWithProfile('preg', {
      skinType: 'oily',
      sensitivity: 'moderate',
      concerns: ['acne', 'fine_lines', 'texture'],
      goals: ['clarify', 'anti_age', 'smooth'],
      pregnancy: true,
    });
    const genP = await pregnant.client.post('/api/routine', {});
    expect(genP.status).toBe(201);
    const stepsP = [...genP.data.routine.am_steps, ...genP.data.routine.pm_steps];
    const activesText = stepsP.flatMap((s: any) => [s.title, s.productName, ...(s.keyActives || [])]).join(' | ').toLowerCase();
    expect(activesText).not.toMatch(/retinol|retinal|retinyl|retinoate|adapalene|tretinoin|rétinol|rétinal/);
    const alertsText = genP.data.routine.alerts.map((a: any) => `${a.title} ${a.message}`).join(' ').toLowerCase();
    expect(alertsText).toMatch(/grossesse|allaitement/);
  });

  it('profil mis à jour : l’historique reste borné aux données de l’utilisateur', async () => {
    const a = await registerProUser('hist-a');
    const b = await registerProUser('hist-b');
    await a.client.put('/api/profile', profilePayload({ skinType: 'dry' }));
    await a.client.put('/api/profile', profilePayload({ skinType: 'normal' }));
    const histB = await b.client.get('/api/profile/history');
    expect(histB.status).toBe(200);
    expect(histB.data.history.length).toBe(0);
  });
});

describe('offre unique BELLA Pro : contrôle d’accès serveur', () => {
  it('un compte sans abonnement Pro accède au profil, aux réglages et à la facturation, mais pas aux fonctions payantes (402) ni aux pages Pro', async () => {
    const free = await registerFreeUser('paywall');
    // Accessible à tout compte connecté.
    expect((await free.client.get('/api/profile')).status).toBe(200);
    expect((await free.client.get('/api/auth/me')).data.user.plan).toBe('free');
    expect((await free.client.get('/api/auth/me')).data.user.planLabel).toBe('Sans abonnement');
    expect((await free.client.get('/api/billing/status')).status).toBe(200);
    expect((await free.client.get('/api/account')).status).toBe(200);
    expect((await free.client.get('/api/notifications')).status).toBe(200);

    // Fonctions payantes : 402 avec message clair.
    for (const path of [
      '/api/dashboard', '/api/routine', '/api/journal', '/api/reminders', '/api/products',
      '/api/recommendations', '/api/routine/suggestions', '/api/scan/face', '/api/scan/cosmetic', '/api/scan/food',
      '/api/assistant/conversations', '/api/profile/history',
    ]) {
      const res = await free.client.get(path);
      expect(res.status, `GET ${path}`).toBe(402);
      expect(res.data.error).toMatch(/BELLA Pro/i);
    }
    expect((await free.client.post('/api/routine', {})).status).toBe(402);
    expect((await free.client.post('/api/journal', { entryDate: '2026-01-01', symptoms: [], notes: '' })).status).toBe(402);
    expect((await free.client.put('/api/reminders', { kind: 'am_routine', timeOfDay: '08:00', daysOfWeek: [1], enabled: true })).status).toBe(402);
    expect((await free.client.post('/api/assistant/messages', { content: 'Bonjour' })).status).toBe(402);
    expect((await free.client.post('/api/scan/cosmetic', { inciText: 'Aqua, Glycerin' })).status).toBe(402);

    // Pages Pro : redirection serveur vers /billing?required=1.
    for (const path of ['/dashboard', '/routine', '/tracking', '/assistant', '/scan/face', '/scan/cosmetic', '/scan/food', '/catalog']) {
      const res = await free.client.get(path);
      expect([302, 303, 307, 308], `page ${path}`).toContain(res.status);
      expect(res.headers.get('location') || '', `page ${path}`).toContain('/billing?required=1');
    }
    // Facturation et profil restent accessibles.
    expect((await free.client.get('/billing')).status).toBe(200);
    expect((await free.client.get('/profile')).status).toBe(200);

    // Une fois BELLA Pro actif, les fonctions payantes répondent normalement.
    await activatePro(free.user.id);
    expect((await free.client.get('/api/dashboard')).status).toBe(200);
    expect((await free.client.get('/api/products')).status).toBe(200);
    const hist = await free.client.get('/api/profile/history');
    expect(hist.status).toBe(200);
    expect(hist.data.locked).toBe(false);
    const dashPage = await free.client.get('/dashboard');
    expect(dashPage.status).toBe(200);
  });
});

describe('suggestions de produits par étape (API)', () => {
  it('sans profil : 400 ; avec profil : étapes matin/soir, compatibilité %, exclusions et aucune offre inventée', async () => {
    const u = await registerProUser('suggest');
    const noProfile = await u.client.get('/api/routine/suggestions');
    expect(noProfile.status).toBe(400);

    const put = await u.client.put('/api/profile', profilePayload());
    expect(put.status).toBe(200);

    const res = await u.client.get('/api/routine/suggestions?budgetMax=50&maxPerStep=2');
    expect(res.status).toBe(200);
    expect(res.data.hasProfile).toBe(true);
    expect(res.data.engineVersion).toBe('suggestions-rules-v1');
    expect(res.data.steps.map((s: any) => s.key)).toEqual([
      'cleanser-am', 'toner-am', 'serum-am', 'moisturizer-am', 'sunscreen-am',
      'cleanser-pm', 'toner-pm', 'serum-pm', 'moisturizer-pm',
    ]);
    expect(res.data.offers.currency).toBe('CAD');
    expect(res.data.summary.catalogCount).toBeGreaterThanOrEqual(0);
    expect(res.data.summary.usableCount).toBeLessThanOrEqual(res.data.summary.catalogCount);
    for (const s of res.data.steps) {
      expect(s.products.length).toBeLessThanOrEqual(2);
      for (const c of s.products) {
        expect(c.compatibility).toBeGreaterThanOrEqual(0);
        expect(c.compatibility).toBeLessThanOrEqual(100);
        expect(c.reasons.length).toBeGreaterThan(0);
        expect(Array.isArray(c.reasonCodes)).toBe(true);
        expect(c).toHaveProperty('inRoutine');
        if (c.offer.available) {
          expect(c.offer.currency).toBe('CAD');
          expect(c.offer.url).toMatch(/^https:\/\//);
          expect(c.offer.updatedAt).toBeTruthy();
          expect(typeof c.offer.affiliate).toBe('boolean');
        } else {
          expect(c.offer).not.toHaveProperty('priceCad');
          expect(c.offer).not.toHaveProperty('url');
        }
      }
    }
    for (const e of res.data.excluded) {
      expect(['allergen', 'avoid', 'pregnancy', 'sensitivity', 'budget', 'other']).toContain(e.kind);
      expect(e.reasons.length).toBeGreaterThan(0);
    }
    // Sans flux officiel configuré : aucun prix, aucun lien, budget non appliqué et expliqué.
    if (res.data.offers.status !== 'ok') {
      expect(res.data.offers.anyAvailable).toBe(false);
      expect(res.data.budget).toEqual({ requestedMaxCad: 50, applied: false, reason: 'offers_unavailable' });
    }
  });
});
