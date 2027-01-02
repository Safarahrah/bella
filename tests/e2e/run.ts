// ============================================================
// BELLA — parcours E2E réels dans un vrai navigateur (Edge via playwright-core)
// ------------------------------------------------------------
// Prérequis : `npm run build` (le harnais démarre `next start` sur le port 3200).
// Lancement  : `npm run test:e2e`
// Sorties    : tests/e2e/artifacts/ (captures PNG, export JSON, rapport.md, rapport.json)
//
// Chaque scénario s'exécute dans un contexte navigateur isolé (cookies séparés) avec
// des comptes @integration.bella.test supprimés en fin de parcours.
// ============================================================
import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import sharp from 'sharp';
import { writeBarcode } from 'zxing-wasm/writer';
import { startTestServer, type StartedServer } from '../helpers/server';
import { cleanupTestData, closeDb, dbQuery } from '../helpers/db';
import { TEST_PASSWORD, TestClient, nextTestIp, profilePayload } from '../helpers/client';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ path: '.env', quiet: true });

const E2E_PORT = 3200;
const BASE = `http://127.0.0.1:${E2E_PORT}`;
const ARTIFACTS = path.resolve('tests/e2e/artifacts');
const RUN_ID = Date.now().toString(36);

function findBrowser(): string {
  const candidates = [
    process.env.E2E_BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/microsoft-edge',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean) as string[];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error('Aucun navigateur Chromium/Edge trouvé. Définissez E2E_BROWSER_PATH.');
}

interface ScenarioResult {
  name: string;
  ok: boolean;
  skipped?: boolean;
  durationMs: number;
  notes: string[];
  consoleErrors: string[];
  pageErrors: string[];
  screenshots: string[];
  error?: string;
}

interface Ctx {
  browser: Browser;
  base: string;
  runId: string;
  artifacts: string;
  screenshots: string[];
  notes: string[];
}

function e2eEmail(prefix: string): string {
  return `e2e-${RUN_ID}-${prefix}@integration.bella.test`;
}

/** Active BELLA Pro en base pour un compte de test E2E (aucun paiement réel, scénarios uniquement). */
async function activateProE2E(userId: string): Promise<void> {
  await dbQuery(
    `INSERT INTO subscriptions (user_id, plan, status, current_period_end) VALUES ($1, 'pro', 'active', now() + interval '30 days')
     ON CONFLICT (user_id) DO UPDATE SET plan = 'pro', status = 'active', current_period_end = now() + interval '30 days', updated_at = now()`,
    [userId],
  );
}

async function createApiUser(prefix: string, overrides: Record<string, unknown> = {}) {
  const client = new TestClient(BASE, nextTestIp());
  const email = e2eEmail(prefix);
  const reg = await client.post('/api/auth/register', { name: `E2E ${prefix}`, email, password: TEST_PASSWORD, acceptTerms: true, acceptPrivacy: true });
  if (reg.status !== 201) throw new Error(`Inscription API E2E impossible (${reg.status}) : ${reg.text.slice(0, 300)}`);
  // Toutes les fonctions analysées étant payantes, les comptes de scénario reçoivent BELLA Pro.
  await activateProE2E(reg.data.user.id as string);
  const prof = await client.put('/api/profile', profilePayload(overrides));
  if (prof.status !== 200) throw new Error(`Profil API E2E impossible (${prof.status}) : ${prof.text.slice(0, 300)}`);
  return { client, email, password: TEST_PASSWORD, user: reg.data.user as { id: string; email: string; name: string } };
}

async function useSession(context: BrowserContext, cookieHeader: string): Promise<void> {
  const value = cookieHeader.replace(/^bella_session=/, '');
  await context.addCookies([{ name: 'bella_session', value, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' }]);
}

/** Collecteur d'erreurs navigateur du scénario en cours (rempli par newContext). */
let diagnostics: { consoleErrors: string[]; pageErrors: string[] } = { consoleErrors: [], pageErrors: [] };

async function newContext(browser: Browser, opts: { viewport?: { width: number; height: number }; isMobile?: boolean } = {}): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: opts.viewport ?? { width: 1366, height: 900 },
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    isMobile: opts.isMobile ?? false,
    hasTouch: opts.isMobile ?? false,
    deviceScaleFactor: opts.isMobile ? 2 : 1,
    acceptDownloads: true,
  });
  const { consoleErrors, pageErrors } = diagnostics;
  context.on('page', (p) => attachDiagnostics(p, consoleErrors, pageErrors));
  return context;
}

function attachDiagnostics(page: Page, consoleErrors: string[], pageErrors: string[]): void {
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('dialog', (d) => { void d.accept(); });
}

async function shot(ctx: Ctx, page: Page, name: string): Promise<void> {
  const file = `${name}.png`;
  await page.screenshot({ path: path.join(ctx.artifacts, file), fullPage: false });
  ctx.screenshots.push(file);
}

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message);
}

async function waitText(page: Page, text: string | RegExp, timeout = 20_000) {
  const loc = typeof text === 'string' ? page.getByText(text, { exact: false }) : page.getByText(text);
  await loc.first().waitFor({ state: 'visible', timeout });
  return loc.first();
}

// ============================================================
// Scénarios
// ============================================================

async function scenarioPublic(ctx: Ctx): Promise<void> {
  const context = await newContext(ctx.browser);
  const page = await context.newPage();
  const res = await page.goto(`${ctx.base}/`, { waitUntil: 'domcontentloaded' });
  assert(res && res.status() === 200, `Landing : statut ${res?.status()}`);
  const headers = res!.headers();
  assert(headers['x-frame-options'] === 'DENY', 'En-tête X-Frame-Options manquant');
  assert(headers['x-content-type-options'] === 'nosniff', 'En-tête X-Content-Type-Options manquant');
  assert((headers['content-security-policy'] || '').includes("default-src 'self'"), 'CSP absente en production');
  assert((headers['strict-transport-security'] || '').includes('max-age='), 'HSTS absent en production');
  assert(!headers['x-powered-by'], 'X-Powered-By ne doit pas être exposé');

  await page.locator('h1').first().waitFor({ state: 'visible' });
  const h1 = (await page.locator('h1').first().innerText()).replace(/\s+/g, ' ');
  assert(/Votre peau a une histoire/.test(h1) && /Apprenons à la lire/.test(h1), `Titre landing inattendu : ${h1}`);
  for (const id of ['#methode', '#fonctionnalites', '#confidentialite', '#tarifs', '#faq']) {
    assert((await page.locator(id).count()) === 1, `Section ${id} absente de la landing`);
  }
  assert((await page.locator('a[href="/register"]').count()) > 0, 'Lien d’inscription absent');
  assert((await page.locator('a[href="/login"]').count()) > 0, 'Lien de connexion absent');
  // Visuels réels du scan 3D : les deux portraits fournis sont servis localement et chargés
  const portrait1 = page.locator('img[src="/images/bella-portrait-1.jpg"]').first();
  await portrait1.waitFor({ state: 'visible', timeout: 15_000 });
  await page.waitForFunction(() => {
    const img = document.querySelector('img[src="/images/bella-portrait-1.jpg"]') as HTMLImageElement | null;
    return !!img && img.complete && img.naturalWidth > 0;
  }, undefined, { timeout: 15_000 });
  assert((await page.locator('img[src="/images/bella-portrait-2.jpg"]').count()) > 0, 'Second portrait scan 3D absent de la landing');
  assert((await page.locator('#catalogue').count()) === 1, 'Section #catalogue absente de la landing');
  await shot(ctx, page, '01-landing-desktop');

  // Pages légales publiques
  for (const [slug, pattern] of [
    ['terms', /conditions/i],
    ['privacy', /confidentialit|données/i],
    ['medical', /médical|santé|limites/i],
    ['sources', /sources|licences/i],
  ] as const) {
    const r = await page.goto(`${ctx.base}/legal/${slug}`, { waitUntil: 'domcontentloaded' });
    assert(r && r.status() === 200, `/legal/${slug} : statut ${r?.status()}`);
    const body = await page.locator('body').innerText();
    assert(body.length > 600, `/legal/${slug} : contenu trop court`);
    assert(pattern.test(body), `/legal/${slug} : contenu inattendu`);
  }
  await page.goto(`${ctx.base}/legal/medical`, { waitUntil: 'domcontentloaded' });
  await shot(ctx, page, '02-legal-medical');

  // Accès protégé sans session → redirection serveur vers /login
  await page.goto(`${ctx.base}/dashboard`, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/\/login/, { timeout: 15_000 });
  assert(page.url().includes('/login'), 'Un utilisateur anonyme doit être redirigé vers /login');
  await shot(ctx, page, '03-login-redirect');
  await context.close();
}

async function scenarioRegisterProfileRoutine(ctx: Ctx): Promise<void> {
  const context = await newContext(ctx.browser);
  const page = await context.newPage();
  const email = e2eEmail('parcours');

  // --- Inscription via le formulaire réel ---
  await page.goto(`${ctx.base}/register`, { waitUntil: 'domcontentloaded' });
  await page.fill('#name', 'Camille E2E');
  await page.fill('#email', email);
  await page.fill('#password', TEST_PASSWORD);
  const boxes = page.locator('input[type=checkbox]');
  assert((await boxes.count()) === 2, 'Deux cases de consentement attendues à l’inscription');
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await shot(ctx, page, '04-register-filled');
  await page.getByRole('button', { name: /Créer mon compte/ }).click();
  // Après inscription : redirection vers la facturation (BELLA Pro, sans essai gratuit).
  await page.waitForURL(/\/billing\?welcome=1/, { timeout: 25_000 });
  await waitText(page, 'Bienvenue ! Votre compte est créé', 15_000);
  await waitText(page, 'US$19.99', 15_000);
  await shot(ctx, page, '04b-billing-welcome');
  // Abonnement BELLA Pro activé pour le scénario (aucun paiement réel), puis profil de peau.
  const regRow = await dbQuery<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [email]);
  await activateProE2E(regRow[0].id);
  await page.goto(`${ctx.base}/profile`, { waitUntil: 'domcontentloaded' });

  // --- Profil de peau complet ---
  await page.waitForSelector('#currentProducts', { timeout: 15_000 });
  await waitText(page, 'Votre compte est prêt');
  await page.getByRole('button', { name: /^Mixte/ }).click();
  await page.getByRole('button', { name: /^Modérée/ }).click();
  await page.getByRole('button', { name: 'Boutons et imperfections' }).click();
  await page.getByRole('button', { name: 'Ridules et signes de l’âge' }).click();
  await page.getByRole('button', { name: 'Unifier le teint' }).click();
  await page.getByRole('button', { name: 'Je porte une protection solaire tous les jours' }).click();
  await page.getByRole('button', { name: 'Sans parfum' }).click();
  await page.fill('#currentProducts', 'Nettoyant doux, crème hydratante');
  await page.fill('#knownAllergies', 'Parfum');
  await page.locator('label', { hasText: /analyse locale de mes photos de visage/ }).locator('input[type=checkbox]').check();
  await page.locator('label', { hasText: /assistant IA à utiliser un résumé/ }).locator('input[type=checkbox]').check();
  await shot(ctx, page, '05-profile-filled');

  // Enregistrer et générer la routine (enchaînement réel UI → API → redirection)
  await page.getByRole('button', { name: /Enregistrer et générer ma routine/ }).click();
  await page.waitForURL(/\/routine/, { timeout: 30_000 });
  await waitText(page, 'Ma routine personnalisée');
  const stepButtons = page.locator('button[aria-label^="Marquer comme fait"]');
  await stepButtons.first().waitFor({ state: 'visible', timeout: 15_000 });
  const stepCount = await stepButtons.count();
  assert(stepCount >= 3, `Routine trop courte : ${stepCount} étapes`);
  const body = await page.locator('body').innerText();
  assert(/Matin/i.test(body) && /Soir/i.test(body), 'La routine doit contenir les groupes Matin et Soir');
  assert(/SPF|solaire/i.test(body), 'La routine doit mentionner la protection solaire');
  await shot(ctx, page, '06-routine-generated');

  // Cocher une étape puis vérifier la persistance après rechargement
  const firstLabel = await stepButtons.first().getAttribute('aria-label');
  await stepButtons.first().click();
  await page.locator('button[aria-label^="Marquer comme non fait"]').first().waitFor({ state: 'visible', timeout: 10_000 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('button[aria-label^="Marquer comme non fait"]').first().waitFor({ state: 'visible', timeout: 15_000 });
  ctx.notes.push(`Routine générée : ${stepCount} étapes ; première étape cochée (${firstLabel}) et persistée après rechargement.`);

  // --- Dashboard : données réelles de l'utilisateur ---
  await page.goto(`${ctx.base}/dashboard`, { waitUntil: 'domcontentloaded' });
  await waitText(page, 'Camille E2E');
  const dash = await page.locator('body').innerText();
  assert(/Vue d’ensemble|Bonjour/i.test(dash), 'Tableau de bord inattendu');
  await shot(ctx, page, '07-dashboard');

  // --- Déconnexion via la barre latérale ---
  await page.getByRole('button', { name: /Se déconnecter/ }).first().click();
  await page.waitForURL(/\/login/, { timeout: 15_000 });
  await page.goto(`${ctx.base}/dashboard`, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/\/login/, { timeout: 15_000 });
  ctx.notes.push('Déconnexion : session fermée, /dashboard redirige vers /login.');
  await context.close();
}

async function scenarioCosmetic(ctx: Ctx): Promise<void> {
  const context = await newContext(ctx.browser);
  const page = await context.newPage();
  const u = await createApiUser('cosmetic');
  await useSession(context, u.client.cookie);

  // Cache UPCitemdb préparé pour un E2E déterministe et économe en quota :
  // - 3660005099675 : absence valide (déjà vérifiée sur l'API réelle) ;
  // - 810141910225 : produit réel identifié (titre + marque connus), sans liste INCI.
  const upcSeed: Array<[string, 'hit' | 'miss', Record<string, unknown>]> = [
    ['3660005099675', 'miss', { total: 0 }],
    ['810141910225', 'hit', { title: 'Advanced Clinicals 10% Glycolic Acid Lactic Acid Exfoliating Body Cream 16 oz (454 g)', brand: 'Advanced Clinicals' }],
  ];
  for (const [code, status, payload] of upcSeed) {
    await dbQuery(
      `INSERT INTO upcitemdb_cache (cache_key, query, status, http_status, payload, fetched_at, expires_at)
       VALUES ($1, $2, $3, 200, $4::jsonb, now(), now() + interval '1 day')
       ON CONFLICT (cache_key) DO UPDATE SET status = EXCLUDED.status, http_status = 200, payload = EXCLUDED.payload, fetched_at = now(), expires_at = now() + interval '1 day'`,
      [`upcitemdb:${code}`, code, status, JSON.stringify(payload)],
    );
    // Absence valide Open Beauty Facts (404 déjà vérifié sur l'API réelle) pour éviter tout appel réseau.
    await dbQuery(
      `INSERT INTO obf_cache (cache_key, kind, query, status, http_status, payload, fetched_at, expires_at, last_error)
       VALUES ($1, 'product', $2, 'miss', 404, '{"status":0}'::jsonb, now(), now() + interval '1 day', NULL)
       ON CONFLICT (cache_key) DO UPDATE SET status = 'miss', http_status = 404, payload = '{"status":0}'::jsonb, fetched_at = now(), expires_at = now() + interval '1 day', last_error = NULL`,
      [`product:${code}`, code],
    );
  }

  await page.goto(`${ctx.base}/scan/cosmetic`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#cosmetic-barcode', { timeout: 15_000 });
  // Attendre la fin de l'hydratation (le bilan peau chargé confirme que React a pris la main).
  await waitText(page, 'Bilan peau pris en compte', 15_000);

  // 1) Code-barres du catalogue local (Paula's Choice BHA)
  await page.fill('#cosmetic-barcode', '0787734079020');
  await page.getByRole('button', { name: /Analyser ce produit/ }).click();
  await page.locator('h2', { hasText: /Paula/i }).first().waitFor({ state: 'visible', timeout: 25_000 });
  await waitText(page, 'Score global');
  await waitText(page, 'Détail du score');
  await waitText(page, 'Lecture de la formule');
  const body1 = await page.locator('body').innerText();
  assert(/Reconnaissance \d+ %/.test(body1), 'Taux de reconnaissance absent');
  assert(/moteur cosmetic-rules-v1/.test(body1), 'Version du moteur cosmétique absente');
  await shot(ctx, page, '08-cosmetic-barcode');

  // 1b) Code-barres absent du catalogue local, d'Open Beauty Facts ET d'UPCitemdb (3660005099675) :
  //     404 explicite (seule une absence valide de toutes les sources donne « introuvable ») + photo/INCI manuelle
  await page.fill('#cosmetic-barcode', '3660005099675');
  await page.getByRole('button', { name: /Analyser ce produit/ }).click();
  await waitText(page, 'Produit introuvable', 25_000);
  const manualBtn = page.getByRole('button', { name: /Saisir la liste INCI à la main/ });
  await manualBtn.waitFor({ state: 'visible', timeout: 10_000 });
  const photoBtn = page.getByRole('button', { name: /Photographier la liste des ingrédients/ });
  assert(await photoBtn.isVisible(), 'Le repli « photographier la liste des ingrédients » doit être proposé');
  await shot(ctx, page, '08b-cosmetic-introuvable');
  await manualBtn.click();
  await page.waitForSelector('#cosmetic-inci', { timeout: 5000 });
  await waitText(page, '3660005099675', 5_000);

  // 2) Produit absent : liste INCI vérifiée par l'utilisateur, puis enregistrée dans le catalogue sous le code-barres scanné
  await page.getByRole('tab', { name: /Liste INCI/ }).click();
  // Préfixe « ITEST » : cleanupTestData() supprime ces produits manuels créés par le test.
  await page.fill('#cosmetic-name', 'ITEST Sérum E2E');
  await page.fill('#cosmetic-brand', 'BELLA E2E');
  await page.selectOption('#cosmetic-category', 'treatment');
  await page.fill('#cosmetic-inci', 'Aqua, Glycerin, Niacinamide, Ceramide NP, Panthenol, Phenoxyethanol, Mica');
  await page.getByRole('button', { name: /Vérifier et enregistrer ce produit/ }).click();
  await page.locator('h2', { hasText: /ITEST Sérum E2E/ }).first().waitFor({ state: 'visible', timeout: 25_000 });
  const body2 = await page.locator('body').innerText();
  assert(/Reconnaissance 86 %/.test(body2), 'Reconnaissance attendue à 86 % (6 ingrédients sur 7)');
  assert(/Niacinamide/.test(body2) && /Atout/.test(body2), 'Niacinamide doit apparaître comme atout');
  assert(/enregistrée dans votre catalogue sous le code-barres 3660005099675/.test(body2), 'Le produit absent doit être enregistré sous le code-barres scanné');
  const [savedProd] = await dbQuery<{ barcode: string | null; source: string; data_status: string }>(
    'SELECT barcode, source, data_status FROM products WHERE name = $1 ORDER BY created_at DESC LIMIT 1',
    ['ITEST Sérum E2E'],
  );
  assert(savedProd?.barcode === '3660005099675', `Code-barres enregistré attendu 3660005099675, reçu : ${savedProd?.barcode}`);
  assert(savedProd?.source === 'manual' && savedProd?.data_status === 'manual', 'La fiche vérifiée doit être enregistrée comme fiche manuelle prioritaire');
  // Les ingrédients non reconnus sont listés dans un bloc repliable : on l'ouvre pour vérifier.
  const unknownSummary = page.locator('details summary', { hasText: /non reconnu/ }).first();
  await unknownSummary.waitFor({ state: 'visible', timeout: 10_000 });
  await unknownSummary.click();
  const unknownText = await page.locator('details').first().innerText();
  assert(/Mica/.test(unknownText), 'Les ingrédients non reconnus doivent être listés');
  await shot(ctx, page, '09-cosmetic-inci');

  // 2b) Code-barres absent d'Open Beauty Facts mais identifié par UPCitemdb (810141910225) :
  //     « Produit identifié » + source + demande de photo de la liste INCI (aucun scan consommé).
  await page.getByRole('tab', { name: /Code-barres/ }).click();
  await page.fill('#cosmetic-barcode', '810141910225');
  await page.getByRole('button', { name: /Analyser ce produit/ }).click();
  await waitText(page, 'Produit identifié', 25_000);
  await waitText(page, 'UPCitemdb', 5_000);
  const bodyId = await page.locator('body').innerText();
  assert(/Advanced Clinicals/i.test(bodyId), 'Le nom fourni par UPCitemdb doit être affiché');
  assert(/Photographier la liste INCI/.test(bodyId), 'La photo de la liste INCI doit être demandée après identification');
  assert(!/Score global/.test(bodyId), 'Aucune analyse ne doit être produite sans liste INCI vérifiée');
  await shot(ctx, page, '08c-cosmetic-upcitemdb-identifie');
  await page.getByRole('button', { name: /Saisir la liste INCI à la main/ }).click();
  await page.waitForSelector('#cosmetic-inci', { timeout: 5000 });
  const namePrefill = await page.inputValue('#cosmetic-name');
  const brandPrefill = await page.inputValue('#cosmetic-brand');
  assert(/Advanced Clinicals/i.test(namePrefill), 'Le nom identifié doit préremplir le formulaire INCI');
  assert(brandPrefill === 'Advanced Clinicals', 'La marque identifiée doit préremplir le formulaire INCI');
  // Nouvelle analyse pour repartir sans code-barres en attente (aucun quota consommé par l'identification).
  await page.getByRole('button', { name: /Nouvelle analyse/ }).click();
  await page.getByRole('tab', { name: /Liste INCI/ }).click();

  // 3) Liste sans aucun ingrédient reconnu → analyse impossible (pas de score trompeur)
  await page.fill('#cosmetic-name', 'ITEST Liste inconnue E2E');
  await page.fill('#cosmetic-inci', 'Zzzxq1, Qqqwv2, Vvbnm3');
  await page.getByRole('button', { name: /Analyser cette formule/ }).click();
  await waitText(page, /Analyse impossible/i, 25_000);
  await shot(ctx, page, '10-cosmetic-unknown');

  // 4) Quota BELLA Pro : 500 analyses cosmétiques par jour. On complète le compteur du jour pour vérifier le blocage.
  const usedRow = await dbQuery<{ n: string }>(
    `SELECT count(*)::text AS n FROM usage_events WHERE user_id = $1 AND kind = 'cosmetic_scan' AND created_at::date = CURRENT_DATE`,
    [u.user.id],
  );
  const missing = Math.max(0, 500 - Number(usedRow[0]?.n || 0));
  if (missing > 0) {
    await dbQuery(
      `INSERT INTO usage_events (user_id, kind) SELECT $1, 'cosmetic_scan' FROM generate_series(1, $2::int)`,
      [u.user.id, missing],
    );
  }
  await page.fill('#cosmetic-inci', 'Aqua, Glycerin, Panthenol, Allantoin, Squalane');
  await page.getByRole('button', { name: /Analyser cette formule/ }).click();
  await waitText(page, /Quota atteint/i, 20_000);
  await shot(ctx, page, '11-cosmetic-quota');
  ctx.notes.push('Cosmétique : code-barres local, code absent des trois sources (3660005099675) → INCI vérifiée enregistrée, code identifié via UPCitemdb (810141910225) → « Produit identifié » + source + demande INCI + préremplissage, INCI reconnue (86 %), INCI inconnue (« Analyse impossible »), analyse suivante bloquée par le quota BELLA Pro (500/jour, message affiché).');
  await context.close();
}

async function scenarioSkinQuiz(ctx: Ctx): Promise<void> {
  const context = await newContext(ctx.browser);
  const page = await context.newPage();
  // Compte neuf SANS profil : le bilan peau express est proposé avant le scan.
  const client = new TestClient(BASE, nextTestIp());
  const email = e2eEmail('quiz');
  const reg = await client.post('/api/auth/register', {
    name: 'E2E quiz', email, password: TEST_PASSWORD, acceptTerms: true, acceptPrivacy: true,
  });
  if (reg.status !== 201) throw new Error(`Inscription API E2E impossible (${reg.status}) : ${reg.text.slice(0, 300)}`);
  const userId = reg.data.user.id as string;
  await activateProE2E(userId);
  await useSession(context, client.cookie);

  await page.goto(`${ctx.base}/scan/cosmetic`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#cosmetic-barcode', { timeout: 15_000 });
  await waitText(page, 'Bilan peau express', 10_000);
  await waitText(page, '6 questions pour personnaliser l’analyse', 10_000);
  await shot(ctx, page, '39-bilan-peau-invite');

  await page.getByRole('button', { name: /Démarrer le bilan peau/ }).click();
  await waitText(page, 'Étape 1 sur 6', 8_000);
  // 1) Type de peau
  await page.getByRole('button', { name: /Grasse/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  // 2) Sensibilité
  await page.getByRole('button', { name: /Élevée/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  // 3) Préoccupations (+ imperfections)
  await waitText(page, 'Vos préoccupations', 5_000);
  const concerns = page.getByRole('group', { name: 'Préoccupations' });
  await concerns.getByRole('button', { name: /Boutons et imperfections/ }).click();
  await concerns.getByRole('button', { name: /Pores dilatés/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  // 4) Objectifs
  await waitText(page, 'Vos objectifs', 5_000);
  const goals = page.getByRole('group', { name: 'Objectifs' });
  await goals.getByRole('button', { name: /Réduire les imperfections/ }).click();
  await goals.getByRole('button', { name: /Atténuer l’apparence des pores/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  // 5) Habitudes et préférences (étape facultative)
  await waitText(page, 'Habitudes et préférences', 5_000);
  await page.getByRole('group', { name: 'Habitudes actuelles' }).getByRole('button', { name: /protection solaire tous les jours/ }).click();
  await page.getByRole('group', { name: 'Préférences de produits' }).getByRole('button', { name: 'Sans parfum', exact: true }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  // 6) Précautions
  await waitText(page, 'Précautions et sécurité', 5_000);
  await page.getByLabel('Allergies connues (facultatif)').fill('parfum');
  await page.getByRole('button', { name: 'Continuer' }).click();
  // Écran de revue
  const quiz = page.locator('section[aria-label="Bilan peau express"]');
  await quiz.getByRole('heading', { name: 'Votre bilan peau' }).waitFor({ state: 'visible', timeout: 8_000 });
  const review = await quiz.innerText();
  assert(/Grasse/.test(review) && /Sensibilité élevée/.test(review), 'Revue : type de peau et sensibilité attendus');
  assert(/Boutons et imperfections/.test(review) && /Pores dilatés/.test(review), 'Revue : préoccupations attendues');
  assert(/Allergies : parfum/.test(review), 'Revue : allergie déclarée attendue');
  await shot(ctx, page, '40-bilan-peau-revue');
  await page.getByRole('button', { name: /Enregistrer mon bilan peau/ }).click();

  // Le profil est enregistré et la barre « Bilan peau pris en compte » apparaît.
  await waitText(page, 'Bilan peau pris en compte', 15_000);
  await waitText(page, 'Peau grasse · sensibilité élevée · Imperfections, Pores', 10_000);
  const [row] = await dbQuery<{ skin_type: string; sensitivity: string; concerns: string[]; goals: string[]; known_allergies: string[]; current_products: string }>(
    'SELECT skin_type, sensitivity, concerns, goals, known_allergies, current_products FROM skin_profiles WHERE user_id = $1',
    [userId],
  );
  assert(row?.skin_type === 'oily' && row?.sensitivity === 'high', `Profil enregistré attendu oily/high, reçu ${row?.skin_type}/${row?.sensitivity}`);
  assert(row?.concerns?.includes('acne') && row?.concerns?.includes('pores'), 'Préoccupations du bilan absentes du profil');
  assert(row?.goals?.includes('clarify') && row?.goals?.includes('minimize_pores'), 'Objectifs du bilan absents du profil');
  assert((row?.known_allergies || []).includes('parfum'), 'Allergie déclarée absente du profil');
  assert(!row?.current_products, 'Le bilan ne doit pas inventer de produits actuels');
  await shot(ctx, page, '41-bilan-peau-enregistre');

  // Le scan suivant utilise le profil : le résultat affiche le bilan pris en compte.
  await page.fill('#cosmetic-barcode', '0787734079020');
  await page.getByRole('button', { name: /Analyser ce produit/ }).click();
  await page.locator('h2', { hasText: /Paula/i }).first().waitFor({ state: 'visible', timeout: 25_000 });
  const resultBody = await page.locator('body').innerText();
  assert(/Profil pris en compte : Peau grasse · sensibilité élevée · Imperfections, Pores/.test(resultBody), 'Le résultat doit indiquer le bilan peau pris en compte');
  assert(/Score global/.test(resultBody), 'Score global absent');
  await shot(ctx, page, '42-bilan-peau-scan');

  // Bilan modifiable : le questionnaire est prérempli avec les réponses enregistrées.
  await page.getByRole('button', { name: 'Modifier mon bilan peau' }).click();
  await quiz.waitFor({ state: 'visible', timeout: 8_000 });
  const pressed = await quiz.getByRole('button', { name: /Grasse/ }).getAttribute('aria-pressed');
  assert(pressed === 'true', 'Le bilan existant doit être prérempli (type de peau Grasse)');
  await quiz.getByRole('button', { name: 'Fermer' }).click();
  await quiz.waitFor({ state: 'hidden', timeout: 8_000 });

  ctx.notes.push(
    'Bilan peau express : compte neuf → 6 questions guidées (une par écran, barre de progression) → revue → profil enregistré (oily/high, acné + pores, allergie parfum), barre « Bilan peau pris en compte », scan local avec badge « Bilan peau : … », réouverture préremplie.',
  );
  await context.close();
}

async function scenarioFood(ctx: Ctx): Promise<void> {
  const context = await newContext(ctx.browser);
  const page = await context.newPage();
  const u = await createApiUser('food');
  await useSession(context, u.client.cookie);

  await page.goto(`${ctx.base}/scan/food`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Pâte à tartiner (Nutella)' }).waitFor({ state: 'visible', timeout: 15_000 });
  await page.getByRole('button', { name: 'Pâte à tartiner (Nutella)' }).click();
  // Attendre le résultat réel (le libellé « Repère alimentaire » figure aussi dans l'état vide).
  await page.locator('h2', { hasText: /Nutella/i }).first().waitFor({ state: 'visible', timeout: 45_000 });
  await waitText(page, 'Décomposition du repère');
  const body1 = await page.locator('body').innerText();
  assert(/Open Food Facts/.test(body1), 'Source Open Food Facts absente');
  assert(/Nutella/i.test(body1), 'Nom du produit Nutella attendu');
  assert(/food-rules-v1/.test(body1), 'Version du moteur alimentaire absente');
  await shot(ctx, page, '12-food-nutella');

  // Code-barres inconnu → message d'erreur explicite, pas de résultat
  const input = page.getByLabel('Code-barres alimentaire');
  await input.fill('0000000000000');
  await page.getByRole('button', { name: /Analyser ce produit/ }).click();
  await waitText(page, /introuvable/i, 30_000);
  await shot(ctx, page, '13-food-unknown');

  // Deuxième analyse du même code-barres → servie par le cache local
  await page.getByRole('button', { name: 'Pâte à tartiner (Nutella)' }).click();
  await waitText(page, /cache local/i, 30_000);
  ctx.notes.push('Alimentaire : fiche réelle Open Food Facts (Nutella), code inconnu → erreur explicite, second scan servi par le cache local.');
  await context.close();
}

// --- Scanner caméra (BarcodeDetector) : caméra et API native simulées de manière déterministe ---
// L'API BarcodeDetector n'existe pas dans Edge desktop headless : on injecte un détecteur factice
// qui restitue les codes poussés dans window.__bellaScan.queue, et une caméra factice (MediaStream).
const FAKE_SCANNER_INIT = `
(() => {
  const fake = { queue: [], calls: [], formats: [], streams: [], stopCalls: 0 };
  Object.defineProperty(window, '__bellaScan', { value: fake, configurable: true });
  const makeStream = (requestedId) => {
    const deviceId = requestedId || 'cam-arriere';
    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 480; canvas.style.display = 'none';
    const ctx = canvas.getContext('2d');
    if (ctx) { ctx.fillStyle = '#173f34'; ctx.fillRect(0, 0, 640, 480); }
    document.body.appendChild(canvas);
    let stream;
    try { stream = typeof canvas.captureStream === 'function' ? canvas.captureStream(5) : new MediaStream(); } catch { stream = new MediaStream(); }
    fake.streams.push(stream);
    for (const track of stream.getVideoTracks()) {
      const nativeStop = track.stop.bind(track);
      try { track.stop = () => { fake.stopCalls += 1; try { nativeStop(); } catch {} canvas.remove(); }; } catch {}
      try { track.getSettings = () => ({ deviceId, facingMode: deviceId === 'cam-avant' ? 'user' : 'environment', width: 640, height: 480 }); } catch {}
    }
    return stream;
  };
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: async (constraints) => {
        const v = constraints && constraints.video;
        const reqId = v && typeof v === 'object' && v.deviceId ? (v.deviceId.exact || v.deviceId.ideal || '') : '';
        const facing = v && typeof v === 'object' && v.facingMode ? (v.facingMode.ideal || v.facingMode) : null;
        fake.calls.push({ deviceId: reqId, facingMode: facing });
        return makeStream(reqId);
      },
      enumerateDevices: async () => [
        { kind: 'videoinput', deviceId: 'cam-arriere', label: 'Caméra arrière', groupId: 'a' },
        { kind: 'videoinput', deviceId: 'cam-avant', label: 'Caméra avant', groupId: 'b' },
      ],
    },
  });
  // Le flux simulé peut ne pas produire de vraies trames en headless : la boucle de détection doit
  // simplement voir une vidéo « prête » pour appeler le BarcodeDetector simulé.
  try {
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 });
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 640 });
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 480 });
    HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
  } catch {}
  class FakeBarcodeDetector {
    constructor(options) { this.formats = (options && options.formats) || []; fake.formats = this.formats; }
    static async getSupportedFormats() { return ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code']; }
    async detect() {
      await new Promise((r) => setTimeout(r, 20));
      const next = fake.queue.shift();
      return next ? [next] : [];
    }
  }
  Object.defineProperty(window, 'BarcodeDetector', { value: FakeBarcodeDetector, configurable: true, writable: true });
})();
`;

// Caméra simulée SANS BarcodeDetector natif : le composant doit basculer sur le ponyfill
// barcode-detector/ponyfill (ZXing WASM). Le canvas simulé reçoit une vraie image de QR code.
const PONYFILL_CAMERA_INIT = `
(() => {
  const fake = { calls: [], streams: [], stopCalls: 0 };
  Object.defineProperty(window, '__bellaScan', { value: fake, configurable: true });
  const makeStream = (requestedId) => {
    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 480;
    canvas.setAttribute('data-fake-camera', '1');
    canvas.style.cssText = 'position:fixed;left:-9999px;top:0;width:640px;height:480px';
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    if (ctx) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 640, 480); }
    let stream;
    try { stream = typeof canvas.captureStream === 'function' ? canvas.captureStream(15) : new MediaStream(); } catch { stream = new MediaStream(); }
    fake.streams.push(stream);
    for (const track of stream.getVideoTracks()) {
      const nativeStop = track.stop.bind(track);
      try { track.stop = () => { fake.stopCalls += 1; try { nativeStop(); } catch {} try { canvas.remove(); } catch {} }; } catch {}
      try { track.getSettings = () => ({ deviceId: requestedId || 'cam-arriere', facingMode: 'environment', width: 640, height: 480 }); } catch {}
    }
    return stream;
  };
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: async (constraints) => {
        const v = constraints && constraints.video;
        const reqId = v && typeof v === 'object' && v.deviceId ? (v.deviceId.exact || v.deviceId.ideal || '') : '';
        const facing = v && typeof v === 'object' && v.facingMode ? (v.facingMode.ideal || v.facingMode) : null;
        fake.calls.push({ deviceId: reqId, facingMode: facing });
        return makeStream(reqId);
      },
      enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'cam-arriere', label: 'Caméra arrière', groupId: 'a' }],
    },
  });
  fake.drawImageOnCamera = async (dataUrl) => {
    const canvas = document.querySelector('canvas[data-fake-camera]');
    if (!canvas) return false;
    const img = new Image();
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = dataUrl; });
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const size = 420;
    ctx.drawImage(img, (canvas.width - size) / 2, (canvas.height - size) / 2, size, size);
    return true;
  };
  Object.defineProperty(window, 'BarcodeDetector', { value: undefined, configurable: true, writable: true });
})();
`;

// Caméra simulée pour le scan visage : flux canvas réel, caméra avant demandée.
const FAKE_FACE_CAMERA_INIT = `
(() => {
  const fake = { calls: [], streams: [] };
  Object.defineProperty(window, '__bellaFace', { value: fake, configurable: true });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: async (constraints) => {
        fake.calls.push(constraints);
        const canvas = document.createElement('canvas');
        canvas.width = 640; canvas.height = 480;
        canvas.setAttribute('data-fake-face-camera', '1');
        canvas.style.cssText = 'position:fixed;left:-9999px;top:0;width:640px;height:480px';
        document.body.appendChild(canvas);
        const ctx = canvas.getContext('2d');
        const draw = () => { if (ctx) { ctx.fillStyle = '#d8b49a'; ctx.fillRect(0, 0, canvas.width, canvas.height); } };
        draw();
        let stream;
        try { stream = typeof canvas.captureStream === 'function' ? canvas.captureStream(15) : new MediaStream(); } catch { stream = new MediaStream(); }
        const timer = setInterval(draw, 100);
        fake.streams.push(stream);
        for (const track of stream.getVideoTracks()) {
          const nativeStop = track.stop.bind(track);
          try { track.stop = () => { clearInterval(timer); try { nativeStop(); } catch {} try { canvas.remove(); } catch {} }; } catch {}
        }
        return stream;
      },
      enumerateDevices: async () => [],
    },
  });
})();
`;

type FakeScanWindow = {
  __bellaScan: {
    queue: Array<{ rawValue: string; format?: string }>;
    calls: Array<{ deviceId: string; facingMode: string | null }>;
    formats: string[];
    streams: MediaStream[];
    stopCalls: number;
    drawImageOnCamera?: (dataUrl: string) => Promise<boolean>;
  };
};

async function pushFakeScan(page: Page, payload: { rawValue: string; format?: string }): Promise<void> {
  await page.evaluate((p) => {
    (window as unknown as FakeScanWindow).__bellaScan.queue.push(p);
  }, payload);
}

async function scanState(page: Page) {
  return page.evaluate(() => {
    const w = (window as unknown as FakeScanWindow).__bellaScan;
    return {
      calls: w.calls,
      formats: w.formats,
      stopCalls: w.stopCalls,
      streamCount: w.streams.length,
      allEnded: w.streams.length > 0 && w.streams.every((s) => s.getTracks().length > 0 && s.getTracks().every((t) => t.readyState === 'ended')),
      liveCount: w.streams.reduce((n, s) => n + s.getTracks().filter((t) => t.readyState === 'live').length, 0),
    };
  });
}

async function makeQrPngDataUrl(text: string): Promise<string> {
  const written = await writeBarcode(text, { format: 'QRCode' as never, scale: 12 });
  const buf = Buffer.from(await (written.image as Blob).arrayBuffer());
  return `data:image/png;base64,${buf.toString('base64')}`;
}

async function scenarioScanner(ctx: Ctx): Promise<void> {
  // a) Desktop 1366×900 : QR générique, « Scanner à nouveau », bascule caméra, QR = code produit local
  {
    const context = await newContext(ctx.browser);
    await context.addInitScript({ content: FAKE_SCANNER_INIT });
    const page = await context.newPage();
    const u = await createApiUser('scanner-desktop');
    await useSession(context, u.client.cookie);
    await page.goto(`${ctx.base}/scan/cosmetic`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#cosmetic-barcode', { timeout: 15_000 });

    await page.getByRole('button', { name: 'Scanner avec la caméra' }).click();
    await waitText(page, /Placez le code-barres ou le QR code/, 10_000);
    const state = await page.evaluate(() => {
      const w = (window as unknown as FakeScanWindow).__bellaScan;
      return { calls: w.calls, formats: w.formats };
    });
    for (const f of ['qr_code', 'ean_13', 'ean_8', 'code_128', 'upc_a']) {
      assert(state.formats.includes(f), `Format BarcodeDetector attendu : ${f} (reçu : ${state.formats.join(',')})`);
    }
    assert(state.calls[0]?.facingMode === 'environment', 'La caméra arrière doit être préférée (facingMode environment)');

    await pushFakeScan(page, { rawValue: 'https://exemple.fr/promo?utm=qr', format: 'qr_code' });
    await waitText(page, 'QR code détecté', 10_000);
    const link = page.getByRole('link', { name: /Ouvrir le lien/ });
    assert((await link.getAttribute('href')) === 'https://exemple.fr/promo?utm=qr', 'Lien du QR code inattendu');
    assert((await link.getAttribute('target')) === '_blank', 'Le lien QR doit s’ouvrir dans un nouvel onglet');
    const rel = (await link.getAttribute('rel')) || '';
    assert(/noopener/.test(rel) && /noreferrer/.test(rel), 'rel noopener noreferrer requis sur le lien QR');
    assert((await page.inputValue('#cosmetic-barcode')) === '', 'Un QR générique ne doit pas remplir le champ code-barres');
    await shot(ctx, page, '12b-scanner-qr-desktop');

    await page.getByRole('button', { name: /Scanner à nouveau/ }).click();
    await waitText(page, /Placez le code-barres ou le QR code/, 10_000);
    await page.getByRole('button', { name: 'Changer de caméra' }).click();
    await page.waitForFunction(() => (window as unknown as FakeScanWindow).__bellaScan.calls.some((c) => c.deviceId === 'cam-avant'), undefined, { timeout: 10_000 });
    await waitText(page, /Placez le code-barres ou le QR code/, 10_000);

    await pushFakeScan(page, { rawValue: '0787734079020', format: 'qr_code' });
    await page.locator('h2', { hasText: /Paula/i }).first().waitFor({ state: 'visible', timeout: 25_000 });
    assert((await page.inputValue('#cosmetic-barcode')) === '0787734079020', 'Le code extrait du QR doit remplir le champ');
    await waitText(page, 'Score global');
    await shot(ctx, page, '12c-scanner-qr-produit-desktop');
    ctx.notes.push('Scanner desktop : QR URL → panneau (lien sécurisé, aucune analyse), « Scanner à nouveau », bascule caméra avant, QR numérique → champ rempli → analyse réelle du produit local.');
    await context.close();
  }

  // b) Desktop sans API native → ponyfill barcode-detector/ponyfill (WASM auto-hébergé) : vrai QR décodé,
  //    pas de message d'indisponibilité, flux caméra arrêté à la fermeture du scanner et sur pagehide.
  {
    const context = await newContext(ctx.browser);
    await context.addInitScript({ content: PONYFILL_CAMERA_INIT });
    const page = await context.newPage();
    const wasmResponses: Array<{ url: string; status: number }> = [];
    const thirdParty: string[] = [];
    page.on('response', (r) => {
      const url = r.url();
      if (/zxing_reader.*\.wasm/.test(url)) wasmResponses.push({ url, status: r.status() });
      if (/jsdelivr|unpkg/.test(url)) thirdParty.push(url);
    });
    const u = await createApiUser('scanner-ponyfill');
    await useSession(context, u.client.cookie);
    await page.goto(`${ctx.base}/scan/food`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('input[aria-label="Code-barres alimentaire"]', { timeout: 15_000 });
    const nativeDetector = await page.evaluate(() => typeof (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector);
    assert(nativeDetector === 'undefined', 'Le scénario doit exercer le ponyfill (window.BarcodeDetector absent)');

    await page.getByRole('button', { name: 'Scanner avec la caméra' }).click();
    await waitText(page, /Placez le code-barres ou le QR code/, 15_000);
    assert(!/n’est pas disponible dans ce navigateur/i.test(await page.locator('body').innerText()), 'L’ancien message de blocage BarcodeDetector ne doit plus s’afficher');
    await page.waitForFunction(() => {
      const w = (window as unknown as FakeScanWindow).__bellaScan;
      return w.streams.length > 0 && w.streams[0].getTracks().some((t) => t.readyState === 'live');
    }, undefined, { timeout: 10_000 });

    // Le WASM du ponyfill doit être chargé depuis notre propre origine (aucun CDN tiers).
    const wasmDeadline = Date.now() + 15_000;
    while (wasmResponses.length === 0 && Date.now() < wasmDeadline) await page.waitForTimeout(200);
    assert(wasmResponses.length > 0, 'Le WASM du ponyfill (zxing_reader) n’a pas été chargé');
    assert(wasmResponses.every((r) => r.status === 200 && r.url.startsWith(ctx.base)), `WASM ponyfill attendu depuis ${ctx.base} en 200 : ${JSON.stringify(wasmResponses)}`);
    assert(!wasmResponses.some((r) => /jsdelivr|unpkg/.test(r.url)) && thirdParty.length === 0, `Aucun appel CDN attendu : ${JSON.stringify(thirdParty)}`);

    // Vrai QR code dessiné sur la caméra simulée → décodage réel par le ponyfill.
    const qrUrl = 'https://exemple.fr/qr-ponyfill?x=1';
    const drawn = await page.evaluate(async (dataUrl) => {
      const w = (window as unknown as FakeScanWindow).__bellaScan;
      return w.drawImageOnCamera ? w.drawImageOnCamera(dataUrl) : false;
    }, await makeQrPngDataUrl(qrUrl));
    assert(drawn, 'Impossible de dessiner le QR code sur la caméra simulée');
    await waitText(page, 'QR code détecté', 25_000);
    const link = page.getByRole('link', { name: /Ouvrir le lien/ });
    assert((await link.getAttribute('href')) === qrUrl, 'Le QR code réel doit être décodé par le ponyfill');
    await shot(ctx, page, '12d-scanner-ponyfill-desktop');
    let st = await scanState(page);
    assert(st.allEnded && st.liveCount === 0, `Flux caméra non arrêté après détection : ${JSON.stringify(st)}`);

    // « Scanner à nouveau » puis fermeture du scanner (bouton X) → le nouveau flux doit être arrêté.
    await page.getByRole('button', { name: /Scanner à nouveau/ }).click();
    await waitText(page, /Placez le code-barres ou le QR code/, 10_000);
    await page.waitForFunction(() => {
      const w = (window as unknown as FakeScanWindow).__bellaScan;
      const last = w.streams[w.streams.length - 1];
      return w.streams.length >= 2 && !!last && last.getTracks().some((t) => t.readyState === 'live');
    }, undefined, { timeout: 10_000 });
    const beforeClose = await scanState(page);
    await page.getByRole('button', { name: 'Fermer le scanner' }).click();
    await page.waitForFunction(() => !document.querySelector('video[aria-label*="Aperçu caméra"]'), undefined, { timeout: 5_000 });
    st = await scanState(page);
    assert(st.allEnded && st.liveCount === 0, `Flux caméra toujours actif après fermeture du scanner : ${JSON.stringify(st)}`);
    assert(st.stopCalls > beforeClose.stopCalls && st.streamCount === beforeClose.streamCount, 'track.stop() doit être appelé à la fermeture du scanner');

    // Fermeture de la fenêtre/onglet (pagehide) → le flux caméra doit aussi être arrêté.
    await page.getByRole('button', { name: 'Scanner avec la caméra' }).click();
    await waitText(page, /Placez le code-barres ou le QR code/, 10_000);
    await page.waitForFunction(() => {
      const w = (window as unknown as FakeScanWindow).__bellaScan;
      const last = w.streams[w.streams.length - 1];
      return w.streams.length >= 3 && !!last && last.getTracks().some((t) => t.readyState === 'live');
    }, undefined, { timeout: 10_000 });
    const beforeHide = await scanState(page);
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    st = await scanState(page);
    assert(st.allEnded && st.liveCount === 0 && st.stopCalls > beforeHide.stopCalls, `Flux caméra non arrêté sur pagehide : ${JSON.stringify(st)}`);
    ctx.notes.push('Scanner desktop sans API native : ponyfill barcode-detector/ponyfill (WASM 200 depuis l’origine, aucun CDN), QR réel décodé, aucun message de blocage, flux arrêté après détection, à la fermeture du scanner et sur pagehide.');
    await context.close();
  }

  // c) Caméra refusée ou absente → saisie manuelle en secours, sans message d'indisponibilité BarcodeDetector
  for (const camCase of [
    { name: 'refusee', errName: 'NotAllowedError', message: /Accès à la caméra refusé/, shot: '12f-scanner-camera-refusee' },
    { name: 'absente', errName: 'NotFoundError', message: /Aucune caméra utilisable/, shot: '12g-scanner-camera-absente' },
  ]) {
    const context = await newContext(ctx.browser);
    await context.addInitScript({
      content: `Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => { throw new DOMException('caméra indisponible', '${camCase.errName}'); }, enumerateDevices: async () => [] } });`,
    });
    const page = await context.newPage();
    const u = await createApiUser(`scanner-cam-${camCase.name}`);
    await useSession(context, u.client.cookie);
    await page.goto(`${ctx.base}/scan/food`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('input[aria-label="Code-barres alimentaire"]', { timeout: 15_000 });
    await page.getByRole('button', { name: 'Scanner avec la caméra' }).click();
    await waitText(page, camCase.message, 15_000);
    const input = page.getByLabel('Code-barres alimentaire');
    await input.fill('3017620422003');
    assert((await input.inputValue()) === '3017620422003', 'La saisie manuelle doit rester disponible en secours');
    assert(!/n’est pas disponible dans ce navigateur/i.test(await page.locator('body').innerText()), 'Aucun message d’indisponibilité BarcodeDetector attendu');
    await shot(ctx, page, camCase.shot);
    ctx.notes.push(`Caméra ${camCase.name === 'refusee' ? 'refusée' : 'absente'} : message explicite, saisie manuelle intacte.`);
    await context.close();
  }

  // c) Mobile 390×844 : caméra arrière préférée, QR de fiche OBF → analyse locale, panneau QR générique sans débordement
  {
    const context = await newContext(ctx.browser, { viewport: { width: 390, height: 844 }, isMobile: true });
    await context.addInitScript({ content: FAKE_SCANNER_INIT });
    const page = await context.newPage();
    const assertNoOverflow = async (label: string) => {
      const info = await page.evaluate(() => {
        const doc = document.documentElement;
        const px = doc.scrollWidth - doc.clientWidth;
        const offenders = px > 1
          ? Array.from(document.querySelectorAll('body *'))
              .map((el) => ({ el, r: el.getBoundingClientRect() }))
              .filter(({ r }) => r.right > doc.clientWidth + 1 || r.left < -1)
              .slice(0, 5)
              .map(({ el, r }) => `${el.tagName.toLowerCase()}.${(el.getAttribute('class') || '').replace(/\s+/g, '.').slice(0, 30)}[${Math.round(r.left)}→${Math.round(r.right)}] « ${(el.textContent || '').trim().slice(0, 30)} »`)
          : [];
        return { px, offenders };
      });
      assert(info.px <= 1, `${label} : débordement horizontal de ${info.px}px (${info.offenders.join(' | ')})`);
    };
    const u = await createApiUser('scanner-mobile');
    await useSession(context, u.client.cookie);
    await page.goto(`${ctx.base}/scan/cosmetic`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#cosmetic-barcode', { timeout: 15_000 });

    await page.getByRole('button', { name: 'Scanner avec la caméra' }).click();
    await waitText(page, /Placez le code-barres ou le QR code/, 10_000);
    await assertNoOverflow('Scanner caméra ouvert');
    await pushFakeScan(page, { rawValue: 'https://world.openbeautyfacts.org/product/0787734079020/produit-test', format: 'qr_code' });
    await page.locator('h2', { hasText: /Paula/i }).first().waitFor({ state: 'visible', timeout: 25_000 });
    await waitText(page, 'Score global');
    assert((await page.inputValue('#cosmetic-barcode')) === '0787734079020', 'Le QR Open Beauty Facts doit extraire le code-barres');
    await assertNoOverflow('Résultat d’analyse sur mobile');

    await page.getByRole('button', { name: 'Scanner avec la caméra' }).click();
    await waitText(page, /Placez le code-barres ou le QR code/, 10_000);
    await pushFakeScan(page, { rawValue: 'https://exemple.fr/bonjour-bella', format: 'qr_code' });
    await waitText(page, 'QR code détecté', 10_000);
    await assertNoOverflow('Panneau QR sur mobile');
    await shot(ctx, page, '12e-scanner-qr-mobile');
    const mobileState = await page.evaluate(() => (window as unknown as FakeScanWindow).__bellaScan.calls);
    assert(mobileState[0]?.facingMode === 'environment', 'Mobile : caméra arrière attendue en priorité');
    ctx.notes.push('Scanner mobile 390×844 : caméra arrière préférée, QR de fiche Open Beauty Facts → code extrait → analyse réelle, panneau QR générique sans débordement horizontal.');
    await context.close();
  }
}

async function scenarioFace(ctx: Ctx): Promise<void> {
  // a) Sans consentement visage : écran de blocage explicite
  {
    const context = await newContext(ctx.browser);
    const page = await context.newPage();
    const u = await createApiUser('face-noconsent', { consentFace: false });
    await useSession(context, u.client.cookie);
    await page.goto(`${ctx.base}/scan/face`, { waitUntil: 'domcontentloaded' });
    await waitText(page, 'Autorisez d’abord l’analyse de photos', 20_000);
    await shot(ctx, page, '14-face-consent-required');
    await context.close();
  }

  // b) Avec consentement : import d'une image réelle → le modèle MediaPipe s'exécute dans le navigateur
  const context = await newContext(ctx.browser);
  const page = await context.newPage();
  const u = await createApiUser('face-consent');
  await useSession(context, u.client.cookie);
  await page.goto(`${ctx.base}/scan/face`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Importer une photo/ }).waitFor({ state: 'visible', timeout: 20_000 });

  // Image synthétique unie (aucun visage) : le pipeline réel doit répondre « aucun visage détecté ».
  const imgPath = path.join(ctx.artifacts, 'e2e-nonface.jpg');
  await sharp({ create: { width: 640, height: 640, channels: 3, background: { r: 205, g: 170, b: 148 } } }).jpeg({ quality: 85 }).toFile(imgPath);
  await page.locator('input[type=file]').setInputFiles(imgPath);
  await waitText(page, /Aucun visage détecté/i, 120_000);
  const body = await page.locator('body').innerText();
  assert(/Photo non exploitable en l’état/.test(body), 'Alerte de photo non exploitable attendue');
  const saveBtn = page.getByRole('button', { name: /Enregistrer ce scan/ });
  assert((await saveBtn.count()) === 0 || (await saveBtn.first().isDisabled()), 'Le bouton d’enregistrement doit être désactivé sans visage valide');
  await shot(ctx, page, '15-face-noface');
  ctx.notes.push('Visage : blocage sans consentement ; avec consentement, le modèle MediaPipe FaceLandmarker (WASM, CPU) s’est chargé et a analysé une image réelle dans Edge → « Aucun visage détecté » (comportement attendu sur une image sans visage). Aucun scan enregistré.');
  await context.close();

  // b2) Visage réel : analyse MediaPipe, plan de routine personnalisé, enregistrement unique puis remplacement atomique
  {
    const context = await newContext(ctx.browser);
    const page = await context.newPage();
    const u = await createApiUser('face-save', { concerns: ['acne', 'redness'], pregnancy: false });
    await useSession(context, u.client.cookie);
    await page.goto(`${ctx.base}/scan/face`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Importer une photo/ }).waitFor({ state: 'visible', timeout: 20_000 });

    const portrait1 = path.resolve('public/images/bella-portrait-1.jpg');
    const portrait2 = path.resolve('public/images/bella-portrait-2.jpg');
    await page.locator('input[type=file]').setInputFiles(portrait1);
    const saveBtn2 = page.getByRole('button', { name: /Enregistrer ce scan/ });
    await saveBtn2.waitFor({ state: 'visible', timeout: 120_000 });
    await waitText(page, 'Votre plan de routine personnalisé', 15_000);
    await waitText(page, 'Bilan peau pris en compte', 15_000);
    const planBody = await page.locator('body').innerText();
    for (const expected of [
      'Votre plan de routine personnalisé',
      'Matin',
      'Soir',
      'Chaque semaine',
      'Ingrédients à privilégier',
      'Ingrédients et gestes à éviter',
      'Suivi à 4–8 semaines',
      'Quand consulter un dermatologue',
      'ne pose pas de diagnostic',
      'SPF 30',
    ]) {
      assert(planBody.includes(expected), `Plan de routine : « ${expected} » attendu`);
    }
    assert(/Bilan peau pris en compte : Peau mixte/.test(planBody), 'Le bilan peau (peau mixte) doit être repris dans le plan');
    await shot(ctx, page, '15c-face-routine-plan');

    await saveBtn2.click();
    await waitText(page, 'Scan enregistré et chiffré', 30_000);
    const list1 = await u.client.get('/api/scan/face');
    assert(list1.data.scans.length === 1, 'Un seul scan attendu après le premier enregistrement');
    const scan1 = list1.data.scans[0];
    assert(!!scan1.image_file_id && !!scan1.thumbUrl, 'Fichiers du scan attendus');
    const dbCount1 = await dbQuery<{ n: number }>('SELECT count(*)::int AS n FROM face_scans WHERE user_id = $1', [u.user.id]);
    assert(dbCount1[0].n === 1, `1 ligne face_scans attendue, reçu ${dbCount1[0].n}`);
    const file1 = await u.client.getBinary(scan1.imageUrl);
    assert(file1.status === 200, `Image du scan téléchargeable (statut ${file1.status})`);
    assert(file1.buffer[0] === 0xff && file1.buffer[1] === 0xd8, 'Le fichier déchiffré doit être un JPEG');

    // Deuxième photo : le nouvel enregistrement remplace l'ancien (une seule ligne, ancienne image supprimée après succès).
    await page.locator('input[type=file]').setInputFiles(portrait2);
    await saveBtn2.waitFor({ state: 'visible', timeout: 120_000 });
    await waitText(page, 'Votre plan de routine personnalisé', 15_000);
    await saveBtn2.click();
    await waitText(page, 'Scan enregistré et chiffré', 30_000);
    const list2 = await u.client.get('/api/scan/face');
    assert(list2.data.scans.length === 1, 'Toujours un seul scan après remplacement');
    const scan2 = list2.data.scans[0];
    assert(scan2.image_file_id !== scan1.image_file_id, 'La nouvelle image doit remplacer l’ancienne');
    assert(scan2.id === scan1.id, 'La ligne face_scans est mise à jour (contrainte unique user_id)');
    const dbCount2 = await dbQuery<{ n: number }>('SELECT count(*)::int AS n FROM face_scans WHERE user_id = $1', [u.user.id]);
    assert(dbCount2[0].n === 1, `1 seule ligne face_scans après remplacement, reçu ${dbCount2[0].n}`);
    const oldFile = await u.client.getBinary(scan1.imageUrl);
    assert(oldFile.status === 404, `Ancienne image supprimée après remplacement (statut ${oldFile.status})`);
    const newFile = await u.client.getBinary(scan2.imageUrl);
    assert(newFile.status === 200, `Nouvelle image téléchargeable (statut ${newFile.status})`);
    const me = await u.client.get('/api/auth/me');
    assert(me.data.usage.face_scan.used === 1, `Quota inchangé après remplacement (reçu ${me.data.usage.face_scan.used})`);
    await shot(ctx, page, '15d-face-scan-replaced');
    ctx.notes.push('Visage réel (portrait) : MediaPipe a détecté le visage, le plan de routine personnalisé (matin, soir, hebdomadaire, ingrédients, suivi 4–8 semaines, dermatologue) s’est affiché avec le bilan peau ; enregistrement → 1 ligne face_scans ; 2e enregistrement → remplacement sur la même ligne, ancienne image 404, nouvelle image 200, quota inchangé.');
    await context.close();
  }

  // c) Caméra avant simulée : la vidéo est montée, reçoit le flux, s'affiche et se ferme proprement
  {
    const context = await newContext(ctx.browser);
    await context.addInitScript({ content: FAKE_FACE_CAMERA_INIT });
    const page = await context.newPage();
    const u = await createApiUser('face-camera');
    await useSession(context, u.client.cookie);
    await page.goto(`${ctx.base}/scan/face`, { waitUntil: 'domcontentloaded' });
    const camBtn = page.getByRole('button', { name: /Utiliser la caméra/ });
    await camBtn.waitFor({ state: 'visible', timeout: 20_000 });
    await camBtn.click();
    await page.waitForFunction(() => {
      const v = document.querySelector('video') as HTMLVideoElement | null;
      return !!v && !!v.srcObject && v.videoWidth > 0 && v.readyState >= 2;
    }, undefined, { timeout: 15_000 });
    const cam = await page.evaluate(() => {
      const w = (window as unknown as { __bellaFace: { calls: Array<{ video?: { facingMode?: string } }>; streams: MediaStream[] } }).__bellaFace;
      const v = document.querySelector('video') as HTMLVideoElement;
      const r = v.getBoundingClientRect();
      return {
        facingMode: w.calls[0]?.video?.facingMode,
        hasStream: v.srcObject instanceof MediaStream,
        autoPlay: v.autoplay,
        playsInline: v.playsInline,
        muted: v.muted,
        videoWidth: v.videoWidth,
        height: r.height,
        trackState: w.streams[0]?.getVideoTracks()[0]?.readyState,
      };
    });
    assert(cam.facingMode === 'user', `Caméra avant attendue (facingMode user), reçu : ${cam.facingMode}`);
    assert(cam.hasStream, 'La balise <video> doit recevoir le flux via srcObject');
    assert(cam.autoPlay && cam.playsInline && cam.muted, 'La vidéo doit être autoPlay, playsInline et muted');
    assert(cam.videoWidth > 0 && cam.height > 100, `Aperçu vidéo invisible (largeur ${cam.videoWidth}, hauteur ${cam.height})`);
    assert(cam.trackState === 'live', 'Le flux caméra doit être actif pendant l’aperçu');
    await waitText(page, 'Capturer');
    await shot(ctx, page, '15b-face-camera-preview');
    await page.getByRole('button', { name: /Fermer la caméra/ }).click();
    await page.waitForFunction(() => {
      const w = (window as unknown as { __bellaFace: { streams: MediaStream[] } }).__bellaFace;
      return !!w.streams[0] && w.streams[0].getVideoTracks().every((t) => t.readyState === 'ended');
    }, undefined, { timeout: 10_000 });
    ctx.notes.push('Visage caméra : caméra avant demandée (facingMode user), <video> autoPlay/playsInline/muted montée avec srcObject et image réelle (640×480), bouton Capturer actif, flux arrêté à la fermeture.');
    await context.close();
  }
}

async function scenarioAssistant(ctx: Ctx): Promise<void> {
  const context = await newContext(ctx.browser);
  const page = await context.newPage();
  const u = await createApiUser('assistant');
  await useSession(context, u.client.cookie);

  let aiRequests = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/api/assistant/messages')) aiRequests += 1;
  });
  const aiRequestCount = () => aiRequests;

  await page.goto(`${ctx.base}/assistant`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#assistant-input', { timeout: 20_000 });
  await waitText(page, 'Comment puis-je vous aider aujourd’hui ?');
  await shot(ctx, page, '16-assistant-empty');

  // Réponse standard immédiate : clic FAQ → réponse affichée sans aucun appel réseau à l'IA
  await page.getByRole('button', { name: 'Comment scanner un produit ?' }).first().click();
  await waitText(page, 'Réponse standard BELLA — sans appel à l’IA', 5_000);
  const faqAnswer = page.locator('.chat-bubble.chat-assistant').filter({ hasText: 'Réponse standard BELLA' }).first();
  const faqText = (await faqAnswer.innerText()).trim();
  assert(faqText.length > 80 && /Open Beauty Facts/.test(faqText), `Réponse standard FAQ inattendue : ${faqText}`);
  assert(aiRequestCount() === 0, `La réponse standard ne doit faire aucun appel à /api/assistant/messages (reçus : ${aiRequestCount()})`);
  await shot(ctx, page, '16b-assistant-faq-standard');
  await page.getByRole('button', { name: /Nouvelle conversation/ }).click();
  await waitText(page, 'Comment puis-je vous aider aujourd’hui ?', 10_000);

  const question = 'Bonjour, peux-tu expliquer en deux phrases le rôle de la niacinamide dans ma routine ?';
  await page.fill('#assistant-input', question);
  await page.getByRole('button', { name: 'Envoyer le message' }).click();
  // Attente de la réponse réelle OU d'une indisponibilité explicite des fournisseurs (503 affiché).
  await page.waitForFunction(() => {
    const bubbles = Array.from(document.querySelectorAll('.chat-bubble.chat-assistant'));
    const hasAnswer = bubbles.some((el) => !/réfléchit/.test(el.textContent || ''));
    const hasUnavailable = Array.from(document.querySelectorAll('.alert-danger')).some((el) => /indisponible/i.test(el.textContent || ''));
    return hasAnswer || hasUnavailable;
  }, undefined, { timeout: 420_000 });
  const unavailable = (await page.locator('.alert-danger').filter({ hasText: /indisponible/i }).count()) > 0;
  if (unavailable) {
    assert(aiRequestCount() === 1, `Un seul appel IA attendu (reçus : ${aiRequestCount()})`);
    const errText = (await page.locator('.alert-danger').filter({ hasText: /indisponible/i }).first().innerText()).trim();
    assert(/momentanément indisponible|réessayez/i.test(errText), `Message d’indisponibilité inattendu : ${errText}`);
    await shot(ctx, page, '17-assistant-unavailable');
    ctx.notes.push('Assistant IA : les fournisseurs réels (Gemini/OpenAI) n’ont pas répondu pendant le test ; l’API a renvoyé 503 et l’interface a affiché une indisponibilité explicite (aucune fausse réponse IA). Les réponses standard FAQ, elles, ont répondu immédiatement sans appel IA.');
    await context.close();
    return;
  }
  const answer = page.locator('.chat-bubble.chat-assistant').filter({ hasNotText: 'réfléchit' }).first();
  await answer.waitFor({ state: 'visible', timeout: 20_000 });
  const answerText = (await answer.innerText()).trim();
  assert(answerText.length > 40, `Réponse assistant trop courte : ${answerText}`);
  const fallback = /Réponse de sécurité prédéfinie/.test(answerText);
  await shot(ctx, page, '17-assistant-answer');

  // Persistance : rechargement puis réouverture de la conversation depuis l’historique
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#assistant-input', { timeout: 20_000 });
  const convItem = page.locator('aside [role="button"]').first();
  await convItem.waitFor({ state: 'visible', timeout: 15_000 });
  await convItem.click();
  const persisted = page.locator('.chat-bubble.chat-assistant').filter({ hasNotText: 'réfléchit' }).first();
  await persisted.waitFor({ state: 'visible', timeout: 20_000 });
  const persistedText = (await persisted.innerText()).trim();
  assert(persistedText === answerText, 'La réponse persistée diffère de la réponse affichée');
  const body = await page.locator('body').innerText();
  assert(body.includes(question), 'La question de l’utilisateur doit être conservée dans l’historique');
  await shot(ctx, page, '18-assistant-persisted');

  if (fallback) {
    ctx.notes.push('ATTENTION : le fournisseur IA réel était indisponible pendant le test ; l’interface a affiché le repli de sécurité explicitement signalé (non compté comme réponse IA).');
  } else {
    // AI_PROVIDER=auto : Ollama local est essayé en premier, puis Gemini/OpenAI s'ils sont configurés.
    // On vérifie qu'un vrai fournisseur est affiché (le fournisseur effectivement utilisé est tracé).
    const provider = body.match(/Ollama \(local\)|Gemini|OpenAI/);
    assert(provider, 'Le fournisseur IA réellement utilisé doit être affiché dans l’historique');
    ctx.notes.push(`Assistant : réponse réelle du fournisseur ${provider![0]} (${answerText.length} caractères), conversation et message persistés après rechargement.`);
  }
  await context.close();
}

async function scenarioTracking(ctx: Ctx): Promise<void> {
  const context = await newContext(ctx.browser);
  const page = await context.newPage();
  const u = await createApiUser('tracking');
  await useSession(context, u.client.cookie);

  await page.goto(`${ctx.base}/tracking`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#journal-notes', { timeout: 20_000 });

  // Journal : échelles, sommeil, symptôme, note
  await page.getByRole('group', { name: 'Confort de la peau' }).getByRole('button', { name: /^4 / }).click();
  await page.getByRole('group', { name: 'Hydratation' }).getByRole('button', { name: /^3 / }).click();
  await page.getByRole('group', { name: 'Stress' }).getByRole('button', { name: /^2 / }).click();
  await page.fill('#journal-sleep', '7.5');
  await page.getByRole('button', { name: 'Tiraillements', exact: true }).click();
  await page.fill('#journal-notes', 'Note E2E : peau confortable après la routine du soir.');
  await page.getByRole('button', { name: /Enregistrer l’entrée/ }).click();
  await waitText(page, /Entrée du .* enregistrée/, 20_000);
  await shot(ctx, page, '19-tracking-journal');

  // Persistance du journal après rechargement
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#journal-notes', { timeout: 20_000 });
  await waitText(page, 'Note E2E : peau confortable après la routine du soir.', 15_000);
  const journalBody = await page.locator('body').innerText();
  assert(/Entrée existante — modification/.test(journalBody), 'L’entrée du jour doit être pré-remplie après rechargement');

  // Rappel : activer « Routine du matin » puis enregistrer.
  // La carte du rappel est le plus proche ancêtre <div> du champ d'heure qui contient un bouton « Enregistrer ».
  const reminderCard = () =>
    page.locator('input[aria-label="Heure du rappel Routine du matin"]').locator('xpath=ancestor::div[.//button[normalize-space()="Enregistrer"]][1]');
  await reminderCard().locator('input[type=checkbox]').check();
  await reminderCard().getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await reminderCard().getByRole('button', { name: /Enregistré/ }).waitFor({ state: 'visible', timeout: 15_000 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#journal-notes', { timeout: 20_000 });
  await page.locator('input[aria-label="Heure du rappel Routine du matin"]').waitFor({ state: 'visible', timeout: 15_000 });
  assert(await reminderCard().locator('input[type=checkbox]').isChecked(), 'Le rappel activé doit rester coché après rechargement');
  await shot(ctx, page, '20-tracking-reminder');
  ctx.notes.push('Suivi : entrée de journal créée via le formulaire (échelles, sommeil, symptôme, note), persistée et pré-remplie ; rappel « Routine du matin » activé et conservé.');
  await context.close();
}

async function scenarioSettingsBillingAdmin(ctx: Ctx): Promise<void> {
  // a) Paramètres : export RGPD réel téléchargé depuis le navigateur
  {
    const context = await newContext(ctx.browser);
    const page = await context.newPage();
    const u = await createApiUser('settings');
    await useSession(context, u.client.cookie);
    await page.goto(`${ctx.base}/settings`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Exporter toutes mes données/ }).waitFor({ state: 'visible', timeout: 20_000 });
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      page.getByRole('button', { name: /Exporter toutes mes données/ }).click(),
    ]);
    const exportPath = path.join(ctx.artifacts, 'export-e2e.json');
    await download.saveAs(exportPath);
    const exported = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
    assert(exported.format === 'bella-export-v1', 'Format d’export inattendu');
    assert(exported.account.email === u.email, 'L’export doit contenir le compte courant');
    assert(exported.profile.skin_type === 'combination', 'L’export doit contenir le profil');
    const raw = fs.readFileSync(exportPath, 'utf8');
    assert(!raw.includes('scrypt$') && !raw.includes('storage_key') && !raw.includes(TEST_PASSWORD), 'L’export ne doit contenir aucun secret');
    await waitText(page, /Export généré/);
    await shot(ctx, page, '21-settings-export');
    ctx.notes.push(`Export RGPD téléchargé depuis l’interface (${(raw.length / 1024).toFixed(1)} Ko, format bella-export-v1, sans secret).`);
    await context.close();
  }

  // b) Abonnement : état non configuré affiché honnêtement, aucun paiement possible
  {
    const context = await newContext(ctx.browser);
    const page = await context.newPage();
    const u = await createApiUser('billing');
    await useSession(context, u.client.cookie);
    await page.goto(`${ctx.base}/billing`, { waitUntil: 'domcontentloaded' });
    const stripeConfigured = !!(process.env.STRIPE_SECRET_KEY || '').trim();
    if (!stripeConfigured) {
      // Attendre le chargement réel de l'état de facturation (l'en-tête du plan est rendu côté serveur).
      await waitText(page, /Paiements en ligne indisponibles sur cette installation/, 20_000);
    } else {
      await waitText(page, /Stripe en mode test|Paiements en ligne indisponibles/, 20_000);
    }
    const body = await page.locator('body').innerText();
    if (!stripeConfigured) {
      assert(/Aucune clé Stripe n’est configurée|Aucune clé Stripe n'est configurée/.test(body), 'L’absence de configuration Stripe doit être affichée');
      assert(/Aucun paiement ne peut être effectué/.test(body), 'La page doit indiquer qu’aucun paiement n’est possible');
    }
    const planButtons = page.getByRole('button', { name: /Choisir|Démo|paiement test/i });
    const enabledPlanButtons = await planButtons.evaluateAll((els) => els.filter((e) => !(e as HTMLButtonElement).disabled).length);
    // Le serveur E2E tourne en production (next start) : le mode démo y est toujours refusé, même si ALLOW_BILLING_DEMO=true en local.
    if (!stripeConfigured) {
      assert(enabledPlanButtons === 0, 'Aucun bouton de souscription ne doit être actif sans configuration Stripe');
      assert(/Offre unique|US\$19\.99/.test(body), 'L’offre unique BELLA Pro à US$19.99 doit être affichée');
    }
    await shot(ctx, page, '22-billing');
    ctx.notes.push(`Abonnement : état « Stripe non configuré » affiché, ${enabledPlanButtons} bouton(s) de souscription actif(s).`);
    await context.close();
  }

  // c) Administration : accès refusé aux membres, actions réelles de l'admin sur un compte de test
  {
    const target = await createApiUser('admin-target');
    const simpleCtx = await newContext(ctx.browser);
    const simplePage = await simpleCtx.newPage();
    await useSession(simpleCtx, target.client.cookie);
    await simplePage.goto(`${ctx.base}/admin`, { waitUntil: 'domcontentloaded' });
    await waitText(simplePage, 'Accès administrateur requis', 20_000);
    await shot(ctx, simplePage, '23-admin-forbidden');
    await simpleCtx.close();

    const adminCtx = await newContext(ctx.browser);
    const page = await adminCtx.newPage();
    await page.goto(`${ctx.base}/login`, { waitUntil: 'domcontentloaded' });
    await page.fill('#email', process.env.ADMIN_EMAIL || 'admin@bella.local');
    await page.fill('#password', process.env.ADMIN_PASSWORD || '');
    await page.getByRole('button', { name: /Se connecter/ }).click();
    await page.waitForURL(/\/dashboard/, { timeout: 25_000 });
    await page.goto(`${ctx.base}/admin`, { waitUntil: 'domcontentloaded' });
    await waitText(page, 'Tableau de bord administrateur', 25_000);
    const row = page.locator('tbody tr', { hasText: target.email }).first();
    await row.waitFor({ state: 'visible', timeout: 15_000 });
    await row.getByRole('button', { name: 'Désactiver', exact: true }).click();
    await row.getByRole('button', { name: 'Réactiver', exact: true }).waitFor({ state: 'visible', timeout: 15_000 });
    const disabledRowText = await row.innerText();
    assert(/Désactivé/.test(disabledRowText), 'Le statut « Désactivé » doit apparaître après l’action admin');
    await shot(ctx, page, '24-admin-disabled');
    // Le compte désactivé ne peut plus se connecter via l'interface
    const loginCtx = await newContext(ctx.browser);
    const loginPage = await loginCtx.newPage();
    await loginPage.goto(`${ctx.base}/login`, { waitUntil: 'domcontentloaded' });
    await loginPage.fill('#email', target.email);
    await loginPage.fill('#password', target.password);
    await loginPage.getByRole('button', { name: /Se connecter/ }).click();
    await waitText(loginPage, /désactivé/i, 20_000);
    await shot(ctx, loginPage, '25-login-disabled');
    await loginCtx.close();
    // Réactivation
    await row.getByRole('button', { name: 'Réactiver', exact: true }).click();
    await row.getByRole('button', { name: 'Désactiver', exact: true }).waitFor({ state: 'visible', timeout: 15_000 });
    const auditBody = await page.locator('body').innerText();
    assert(/admin\.user_update/.test(auditBody), 'L’action admin doit apparaître dans le journal d’audit');
    await shot(ctx, page, '26-admin-reactivated');
    ctx.notes.push('Administration : membre → « Accès administrateur requis » ; admin → désactivation d’un compte de test (connexion refusée), réactivation, action visible dans le journal d’audit.');
    await adminCtx.close();
  }

  // d) Suppression définitive du compte depuis les paramètres
  {
    const context = await newContext(ctx.browser);
    const page = await context.newPage();
    const u = await createApiUser('delete');
    await useSession(context, u.client.cookie);
    await page.goto(`${ctx.base}/settings`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Je souhaite supprimer mon compte/ }).click();
    await page.fill('#delete-password', u.password);
    await page.fill('#delete-confirm', 'SUPPRIMER');
    await shot(ctx, page, '27-settings-delete-confirm');
    await page.getByRole('button', { name: /Supprimer définitivement mon compte/ }).click();
    await page.waitForURL((url) => url.pathname === '/' && url.searchParams.get('compte') === 'supprime', { timeout: 25_000 });
    const rows = await dbQuery('SELECT id FROM users WHERE id = $1', [u.user.id]);
    assert(rows.length === 0, 'Le compte doit être supprimé de la base');
    const relogin = await new TestClient(BASE, nextTestIp()).post('/api/auth/login', { email: u.email, password: u.password });
    assert(relogin.status === 401, `Connexion après suppression : statut ${relogin.status} au lieu de 401`);
    await shot(ctx, page, '28-account-deleted');
    ctx.notes.push('Suppression de compte : confirmation mot de passe + « SUPPRIMER », redirection vers l’accueil, compte effacé de la base, connexion refusée (401).');
    await context.close();
  }
}

async function scenarioMobile(ctx: Ctx): Promise<void> {
  const context = await newContext(ctx.browser, { viewport: { width: 390, height: 844 }, isMobile: true });
  const page = await context.newPage();
  const overflow = async () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  await page.goto(`${ctx.base}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('h1').first().waitFor({ state: 'visible' });
  assert((await overflow()) <= 1, 'Débordement horizontal sur la landing mobile');
  await shot(ctx, page, '29-mobile-landing');

  const u = await createApiUser('mobile');
  await useSession(context, u.client.cookie);
  await page.goto(`${ctx.base}/dashboard`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Ouvrir le menu' }).waitFor({ state: 'visible', timeout: 20_000 });
  assert((await overflow()) <= 1, 'Débordement horizontal sur le tableau de bord mobile');
  await shot(ctx, page, '30-mobile-dashboard');
  await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
  await page.getByRole('link', { name: 'Ma routine' }).first().waitFor({ state: 'visible', timeout: 10_000 });
  await shot(ctx, page, '31-mobile-menu');
  await page.getByRole('link', { name: 'Ma routine' }).first().click();
  await page.waitForURL(/\/routine/, { timeout: 15_000 });
  await waitText(page, 'Ma routine personnalisée');
  assert((await overflow()) <= 1, 'Débordement horizontal sur la page routine mobile');

  await page.goto(`${ctx.base}/scan/cosmetic`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#cosmetic-barcode', { timeout: 15_000 });
  assert((await overflow()) <= 1, 'Débordement horizontal sur le scanner cosmétique mobile');
  await shot(ctx, page, '32-mobile-cosmetic');
  ctx.notes.push('Mobile 390×844 : landing, tableau de bord, menu, routine et scanner cosmétique sans débordement horizontal.');
  await context.close();
}

async function scenarioCatalogRoutine(ctx: Ctx): Promise<void> {
  const context = await newContext(ctx.browser);
  const page = await context.newPage();
  const u = await createApiUser('catalog', {
    skinType: 'combination',
    sensitivity: 'moderate',
    concerns: ['acne', 'dullness'],
    goals: ['clarify', 'brighten'],
    knownAllergies: 'Parfum',
    avoidIngredients: '',
  });
  await useSession(context, u.client.cookie);
  // La page /routine affiche la section « Produits ajoutés par moi » et le panneau de recommandations
  // dans le cadre d'une routine générée : on la génère via l'API (profil complet requis).
  const gen = await u.client.post('/api/routine', {});
  assert(gen.status === 201, `Génération de la routine impossible (${gen.status}) : ${gen.text.slice(0, 200)}`);

  // --- Catalogue local : recherche par nom puis par code-barres (aucun appel réseau OBF nécessaire)
  await page.goto(`${ctx.base}/catalog`, { waitUntil: 'domcontentloaded' });
  await page.locator('h1', { hasText: /Catalogue de produits/i }).first().waitFor({ state: 'visible', timeout: 20_000 });
  await waitText(page, /produits dans le catalogue local/i, 20_000);
  await page.locator('a[href^="/catalog/"]').first().waitFor({ state: 'visible', timeout: 20_000 });
  await shot(ctx, page, '33-catalog-local');

  const search = page.getByLabel('Rechercher dans le catalogue');
  await search.fill('Paula');
  await waitText(page, '1 produit dans le catalogue local', 20_000);
  const card = page.locator('a[href^="/catalog/"]', { hasText: /Paula/i }).first();
  await card.waitFor({ state: 'visible', timeout: 15_000 });
  await shot(ctx, page, '34-catalog-search');

  await search.fill('0787734079020');
  await page.waitForTimeout(700);
  await waitText(page, '1 produit dans le catalogue local', 20_000);
  const codeCard = page.locator('a[href^="/catalog/"]', { hasText: /Paula/i }).first();
  await codeCard.waitFor({ state: 'visible', timeout: 15_000 });
  await codeCard.click();
  await page.waitForURL(/\/catalog\/[0-9a-f-]{36}$/i, { timeout: 20_000 });
  const productId = page.url().split('/').pop() as string;

  // --- Fiche produit détaillée : analyse, INCI, provenance, formulaire de signalement
  await page.locator('h1', { hasText: /Paula/i }).first().waitFor({ state: 'visible', timeout: 20_000 });
  await waitText(page, 'Compatibilité indicative');
  await waitText(page, 'Liste INCI complète');
  await waitText(page, 'Provenance & fraîcheur');
  const detailBody = await page.locator('body').innerText();
  assert(/Source :\s*Open Beauty Facts/i.test(detailBody), 'Provenance Open Beauty Facts absente de la fiche');
  assert(/Score d’adéquation/.test(detailBody), 'Score d’adéquation absent de la fiche');
  assert(/moteur cosmetic-rules-v1/i.test(detailBody), 'Version du moteur cosmétique absente de la fiche');
  assert(/ODbL/.test(detailBody), 'Mention de licence ODbL absente de la fiche');
  await shot(ctx, page, '35-product-detail');

  await page.selectOption('#feedback-type', 'missing_photo');
  await page.fill('#feedback-message', 'ITEST signalement E2E : photo manquante');
  await page.getByRole('button', { name: /Envoyer le signalement/ }).click();
  await waitText(page, 'Vos signalements sur cette fiche', 15_000);
  await waitText(page, 'ITEST signalement E2E : photo manquante', 10_000);
  await shot(ctx, page, '36-product-feedback');

  // --- Ajout à la routine depuis la fiche
  await page.getByRole('button', { name: /^Ajouter à ma routine$/ }).click();
  await waitText(page, /Dans votre routine/i, 15_000);
  await shot(ctx, page, '37-product-in-routine');

  // --- Page routine : le produit ajouté est visible + panneau de recommandations cohérent avec l'API
  const reco = await u.client.get('/api/recommendations');
  assert(reco.status === 200, `Recommandations API : statut ${reco.status}`);
  assert(
    (reco.data.alreadyInRoutineIds || []).includes(productId),
    'Le produit ajouté doit être pris en compte dans les recommandations (alreadyInRoutineIds)',
  );
  await page.goto(`${ctx.base}/routine`, { waitUntil: 'domcontentloaded' });
  await waitText(page, 'Ma routine personnalisée', 20_000);
  const added = page.locator('section[aria-label="Produits ajoutés à ma routine"]');
  await added.waitFor({ state: 'visible', timeout: 20_000 });
  await added.locator('a', { hasText: /Paula/i }).first().waitFor({ state: 'visible', timeout: 15_000 });
  const addedText = await added.innerText();
  assert(/Paula/i.test(addedText), 'Produit ajouté absent de la section « Produits ajoutés par moi »');
  assert(/Retirer/i.test(addedText), 'Bouton de retrait absent de la section « Produits ajoutés par moi »');
  const recoPanel = page.locator('#recommandations');
  await recoPanel.waitFor({ state: 'visible', timeout: 25_000 });
  const recoText = await recoPanel.innerText();
  assert(/Recommandations pour vous/i.test(recoText), 'Panneau de recommandations absent de la page routine');
  if ((reco.data.recommendations || []).length === 0) {
    assert(/Aucun produit à ajouter/i.test(recoText), 'Routine complète : le panneau doit indiquer qu’aucun produit n’est à ajouter');
  } else {
    assert(/Recommandation vérifiée/i.test(recoText), 'Des recommandations vérifiées étaient attendues dans le panneau');
  }
  await shot(ctx, page, '38-routine-product-recos');
  ctx.notes.push(
    `Catalogue : recherche par nom et code-barres, fiche détaillée (provenance OBF, INCI, score, ODbL), signalement enregistré, ajout du produit à la routine, page routine avec produit + panneau de recommandations (${(reco.data.recommendations || []).length} proposition(s), ${(reco.data.excluded || []).length} produit(s) écarté(s)).`,
  );
  await context.close();
}

// ============================================================
// Orchestration
// ============================================================

const SCENARIOS: Array<{ name: string; run: (ctx: Ctx) => Promise<void> }> = [
  { name: 'public-landing-legal', run: scenarioPublic },
  { name: 'register-profile-routine', run: scenarioRegisterProfileRoutine },
  { name: 'scan-cosmetic', run: scenarioCosmetic },
  { name: 'bilan-peau-cosmetic', run: scenarioSkinQuiz },
  { name: 'scan-food', run: scenarioFood },
  { name: 'scanner-camera-barcode-detector', run: scenarioScanner },
  { name: 'scan-face-mediapipe', run: scenarioFace },
  { name: 'assistant-ia', run: scenarioAssistant },
  { name: 'tracking-journal-reminders', run: scenarioTracking },
  { name: 'settings-billing-admin-delete', run: scenarioSettingsBillingAdmin },
  { name: 'mobile-responsive', run: scenarioMobile },
  { name: 'catalog-recommendations-routine', run: scenarioCatalogRoutine },
];

async function main(): Promise<void> {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  // Repart d'un dossier de captures propre pour ce passage (les anciennes captures ne sont pas conservées).
  for (const f of fs.readdirSync(ARTIFACTS)) {
    if (/\.(png|json|md)$/i.test(f) || f === 'e2e-nonface.jpg') fs.rmSync(path.join(ARTIFACTS, f), { force: true });
  }

  const browserPath = findBrowser();
  console.log(`[e2e] navigateur : ${browserPath}`);
  let server: StartedServer | null = null;
  let browser: Browser | null = null;
  const results: ScenarioResult[] = [];
  const startedAt = new Date();

  try {
    server = await startTestServer({ port: E2E_PORT, url: BASE });
    console.log(`[e2e] serveur : ${server.baseUrl}${server.spawned ? ' (démarré par le harnais)' : ' (réutilisé)'}`);
    browser = await chromium.launch({ executablePath: browserPath, headless: true, args: ['--no-first-run', '--disable-features=msEdgeFirstRunExperience'] });
    const browserVersion = browser.version();
    console.log(`[e2e] version navigateur : ${browserVersion}`);

    // E2E_ONLY=nom1,nom2 permet de rejouer uniquement certains scénarios (ex. sans Ollama local).
    const only = (process.env.E2E_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);
    const scenarios = only.length ? SCENARIOS.filter((s) => only.includes(s.name)) : SCENARIOS;
    if (only.length && scenarios.length === 0) throw new Error(`Aucun scénario E2E ne correspond à E2E_ONLY=${only.join(',')}`);
    for (const sc of scenarios) {
      const t0 = Date.now();
      const ctx: Ctx = { browser, base: BASE, runId: RUN_ID, artifacts: ARTIFACTS, screenshots: [], notes: [] };
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      // Capture les erreurs console/page de tous les onglets du scénario (contextes créés via newContext).
      diagnostics = { consoleErrors, pageErrors };

      let result: ScenarioResult;
      try {
        await sc.run(ctx);
        // Les réponses HTTP 4xx attendues (quota, code inconnu) et les journaux « INFO:/WARNING: » de MediaPipe/TFLite
        // (émis sur console.error par la bibliothèque) ne sont pas des erreurs applicatives.
        const unexpectedConsole = consoleErrors.filter(
          (e) => !/Failed to load resource/i.test(e) && !/^(INFO|WARNING):/.test(e.trim()) && !/TensorFlow Lite/i.test(e),
        );
        result = {
          name: sc.name,
          ok: pageErrors.length === 0 && unexpectedConsole.length === 0,
          durationMs: Date.now() - t0,
          notes: ctx.notes,
          consoleErrors,
          pageErrors,
          screenshots: ctx.screenshots,
          error: pageErrors.length || unexpectedConsole.length ? `Erreurs navigateur : ${[...pageErrors, ...unexpectedConsole].slice(0, 3).join(' | ')}` : undefined,
        };
      } catch (e) {
        result = {
          name: sc.name,
          ok: false,
          durationMs: Date.now() - t0,
          notes: ctx.notes,
          consoleErrors,
          pageErrors,
          screenshots: ctx.screenshots,
          error: e instanceof Error ? e.message : String(e),
        };
      }
      results.push(result);
      console.log(`[e2e] ${result.ok ? 'OK  ' : 'ÉCHEC'} ${sc.name} (${(result.durationMs / 1000).toFixed(1)} s)${result.error ? ` — ${result.error}` : ''}`);
      for (const n of result.notes) console.log(`        · ${n}`);
    }
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (server) await server.stop().catch(() => undefined);
    await cleanupTestData().catch((e) => console.warn(`[e2e] nettoyage : ${e instanceof Error ? e.message : e}`));
    await closeDb().catch(() => undefined);
  }

  const finishedAt = new Date();
  const okCount = results.filter((r) => r.ok).length;
  const report = {
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    baseUrl: BASE,
    browser: findBrowser(),
    runId: RUN_ID,
    total: results.length,
    passed: okCount,
    failed: results.length - okCount,
    scenarios: results,
  };
  fs.writeFileSync(path.join(ARTIFACTS, 'rapport.json'), JSON.stringify(report, null, 2), 'utf8');

  const md: string[] = [];
  md.push('# Rapport E2E — BELLA');
  md.push('');
  md.push(`- Date : ${finishedAt.toLocaleString('fr-FR')}`);
  md.push(`- Navigateur : ${path.basename(report.browser)} (headless, playwright-core)`);
  md.push(`- Serveur : ${BASE} (build de production \`next start\`)`);
  md.push(`- Scénarios : ${okCount}/${results.length} réussis`);
  md.push('');
  md.push('| Scénario | Statut | Durée | Notes |');
  md.push('|---|---|---|---|');
  for (const r of results) {
    md.push(`| ${r.name} | ${r.ok ? 'Réussi' : 'ÉCHEC'} | ${(r.durationMs / 1000).toFixed(1)} s | ${(r.error || r.notes.join(' ') || '').replace(/\|/g, '\\|').replace(/\n/g, ' ')} |`);
  }
  md.push('');
  md.push('## Captures');
  md.push('');
  for (const r of results) for (const s of r.screenshots) md.push(`- \`${s}\` (${r.name})`);
  md.push('');
  md.push('## Erreurs console collectées (toutes, y compris réponses HTTP attendues)');
  md.push('');
  for (const r of results) {
    if (r.consoleErrors.length === 0 && r.pageErrors.length === 0) continue;
    md.push(`### ${r.name}`);
    for (const e of r.pageErrors) md.push(`- pageerror : ${e}`);
    for (const e of r.consoleErrors) md.push(`- console : ${e.replace(/\n/g, ' ').slice(0, 300)}`);
    md.push('');
  }
  fs.writeFileSync(path.join(ARTIFACTS, 'rapport.md'), md.join('\n'), 'utf8');

  console.log(`[e2e] ${okCount}/${results.length} scénarios réussis — rapport : ${path.join(ARTIFACTS, 'rapport.md')}`);
  if (okCount !== results.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error('[e2e] échec global :', e);
  process.exitCode = 1;
});
