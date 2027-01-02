import crypto from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import {
  TestClient,
  registerProUser,
  registerTestUser,
  registerUserWithProfile,
  uniqueProductName,
  type TestClient as TestClientType,
} from '../helpers/client';
import { dbQuery } from '../helpers/db';

const SEED_BHA = '0787734079020';
const SEED_CLEANSER = '8906005274106';
const SEED_MOISTURIZER = '3337875598996';
const SEED_SUNSCREEN = '3337875917407';
const FRAGRANCE_RE = /parfum|fragrance|limonene|linalool|citronellol|geraniol|eugenol|coumarin|citral|benzyl|hexyl cinnamal|hydroxycitronellal|alpha-isomethyl/i;

/** Insère une réponse OBF dans le cache PostgreSQL pour tester l'import sans dépendre du réseau. */
async function seedObfCache(
  code: string,
  entry: { status: 'hit' | 'miss' | 'error'; product?: Record<string, unknown>; httpStatus?: number; errorKind?: string; ttlMs?: number },
): Promise<void> {
  const payload =
    entry.status === 'hit' ? { product: entry.product } : entry.status === 'miss' ? { status: 0 } : { errorKind: entry.errorKind || 'http' };
  const httpStatus = entry.httpStatus ?? (entry.status === 'error' ? 503 : entry.status === 'miss' ? 404 : 200);
  await dbQuery(
    `INSERT INTO obf_cache (cache_key, kind, query, status, http_status, payload, fetched_at, expires_at, last_error)
     VALUES ($1, 'product', $2, $3, $4, $5::jsonb, now(), now() + ($6::int * interval '1 millisecond'), NULL)
     ON CONFLICT (cache_key) DO UPDATE SET
       kind = 'product', query = EXCLUDED.query, status = EXCLUDED.status, http_status = EXCLUDED.http_status,
       payload = EXCLUDED.payload, fetched_at = now(), expires_at = EXCLUDED.expires_at, last_error = NULL`,
    [`product:${code}`, code, entry.status, httpStatus, JSON.stringify(payload), entry.ttlMs ?? 3_600_000],
  );
}

async function findLocal(client: TestClientType, q: string, barcode?: string): Promise<any> {
  const res = await client.get(`/api/products?q=${encodeURIComponent(q)}`);
  expect(res.status).toBe(200);
  const hit = (res.data.products || []).find((p: any) => (barcode ? p.barcode === barcode : true));
  if (!hit) throw new Error(`Produit seed introuvable pour « ${q} »`);
  return hit;
}

const createdCodes: string[] = [];

afterAll(async () => {
  // Supprime d'abord les signalements des utilisateurs de test (y compris message vide) avant que la
  // suppression des comptes ne mette leur user_id à NULL et ne les rende orphelins.
  await dbQuery(`DELETE FROM product_feedback WHERE user_id IN (SELECT id FROM users WHERE email ILIKE '%integration.bella.test')`);
  await dbQuery(`DELETE FROM product_feedback WHERE message LIKE 'ITEST%' OR barcode LIKE 'ITEST%'`);
  await dbQuery(`DELETE FROM users WHERE email ILIKE '%integration.bella.test'`);
  await dbQuery(`DELETE FROM products WHERE barcode LIKE 'ITEST%' OR source_id LIKE 'ITEST%' OR name LIKE 'ITEST %'`);
  if (createdCodes.length) {
    await dbQuery(`DELETE FROM obf_cache WHERE query = ANY($1)`, [createdCodes]);
  } else {
    await dbQuery(`DELETE FROM obf_cache WHERE query LIKE 'ITEST%' OR query = '0000000000000'`);
  }
  await dbQuery(`DELETE FROM obf_sync_runs WHERE query LIKE 'ITEST%' OR query = '0000000000000'`);
  await dbQuery(`DELETE FROM upcitemdb_cache WHERE query LIKE 'ITEST%' OR query = '0000000000000'`).catch(() => undefined);
});

describe('catalogue enrichi Open Beauty Facts — lecture, recherche et fiche', () => {
  it('exige une session et expose le catalogue local avec recherche nom, marque, code-barres, catégorie et pagination', async () => {
    const anon = new TestClient();
    expect((await anon.get('/api/products')).status).toBe(401);
    expect((await anon.get('/api/products?scope=obf')).status).toBe(401);
    expect((await anon.post('/api/products/lookup', { barcode: SEED_BHA })).status).toBe(401);
    expect((await anon.get('/api/recommendations')).status).toBe(401);
    expect((await anon.get('/api/routine/products')).status).toBe(401);

    const u = await registerProUser('catalog-read');
    const all = await u.client.get('/api/products');
    expect(all.status).toBe(200);
    expect(all.data.scope).toBe('local');
    expect(all.data.total).toBeGreaterThanOrEqual(19);
    // Compatibilité : sans pagination, tous les résultats sont renvoyés
    expect(all.data.products.length).toBe(all.data.total);
    expect(all.data.paginated).toBe(false);

    const seed = all.data.products.find((p: any) => p.barcode === SEED_BHA);
    expect(seed).toBeTruthy();
    expect(seed.name).toMatch(/Paula/i);
    expect(seed.source).toBe('open_beauty_facts');
    expect(seed.sourceLabel).toBe('Open Beauty Facts');
    expect(seed.category).toBe('treatment');
    expect(seed.categoryLabel).toBe('Soins ciblés');
    expect(seed.hasInci).toBe(true);
    expect(typeof seed.score).toBe('number');
    expect(seed.score).toBeGreaterThanOrEqual(0);
    expect(seed.score).toBeLessThanOrEqual(100);
    expect(seed.subscores).toEqual({ safety: expect.any(Number), effectiveness: expect.any(Number), suitability: expect.any(Number) });
    expect(Array.isArray(seed.missingFields)).toBe(true);
    expect(seed.dataStatus).toBe('partial');
    expect(seed.lastSyncedAt === null || typeof seed.lastSyncedAt === 'string').toBe(true);

    // Recherche par nom
    const byName = await u.client.get('/api/products?q=Paula');
    expect(byName.status).toBe(200);
    expect(byName.data.products.map((p: any) => p.barcode)).toContain(SEED_BHA);
    // Recherche par code-barres
    const byCode = await u.client.get(`/api/products?q=${SEED_BHA}`);
    expect(byCode.status).toBe(200);
    expect(byCode.data.total).toBe(1);
    expect(byCode.data.products[0].barcode).toBe(SEED_BHA);
    // Recherche par marque
    const byBrand = await u.client.get('/api/products?q=CeraVe');
    expect(byBrand.status).toBe(200);
    expect(byBrand.data.total).toBeGreaterThanOrEqual(2);
    expect(byBrand.data.products.every((p: any) => /cerave/i.test(p.brand))).toBe(true);
    // Filtre catégorie
    const byCat = await u.client.get('/api/products?category=cleanser');
    expect(byCat.status).toBe(200);
    expect(byCat.data.total).toBeGreaterThanOrEqual(4);
    expect(byCat.data.products.every((p: any) => p.category === 'cleanser')).toBe(true);
    // Produit inexistant : réponse vide honnête
    const none = await u.client.get('/api/products?q=zzzz-introuvable-bella');
    expect(none.status).toBe(200);
    expect(none.data.products).toEqual([]);
    expect(none.data.total).toBe(0);

    // Pagination
    const p1 = await u.client.get('/api/products?page=1&pageSize=5');
    expect(p1.status).toBe(200);
    expect(p1.data.paginated).toBe(true);
    expect(p1.data.products).toHaveLength(5);
    expect(p1.data.total).toBe(all.data.total);
    const p2 = await u.client.get('/api/products?page=2&pageSize=5');
    expect(p2.status).toBe(200);
    expect(p2.data.products).toHaveLength(5);
    expect(p2.data.products.map((p: any) => p.id)).not.toEqual(p1.data.products.map((p: any) => p.id));
    const overlap = p1.data.products.filter((p: any) => p2.data.products.some((q: any) => q.id === p.id));
    expect(overlap).toEqual([]);

    // scope=obf sans critère : réponse vide, aucun appel réseau nécessaire
    const obfEmpty = await u.client.get('/api/products?scope=obf');
    expect(obfEmpty.status).toBe(200);
    expect(obfEmpty.data.scope).toBe('obf');
    expect(obfEmpty.data.products).toEqual([]);
    expect(obfEmpty.data.notice).toMatch(/Saisissez/i);
  });

  it('renvoie une fiche détaillée analysée, gère les erreurs et respecte le profil de chacun', async () => {
    const withProfile = await registerUserWithProfile('catalog-detail', { knownAllergies: '', sensitivity: 'moderate' });
    const noProfile = await registerProUser('catalog-detail-noprofile');
    const seed = await findLocal(withProfile.client, SEED_BHA, SEED_BHA);

    expect((await withProfile.client.get('/api/products/not-a-uuid')).status).toBe(400);
    expect((await withProfile.client.get(`/api/products/${crypto.randomUUID()}`)).status).toBe(404);
    expect((await new TestClient().get(`/api/products/${seed.id}`)).status).toBe(401);

    const detail = await withProfile.client.get(`/api/products/${seed.id}`);
    expect(detail.status).toBe(200);
    const d = detail.data;
    expect(d.product).toMatchObject({
      id: seed.id,
      barcode: SEED_BHA,
      source: 'open_beauty_facts',
      sourceLabel: 'Open Beauty Facts',
      category: 'treatment',
      hasInci: true,
    });
    expect(d.product.inciText.length).toBeGreaterThan(20);
    expect(d.product.sourceUrl).toMatch(/openbeautyfacts\.org\/product\//);
    expect(Array.isArray(d.product.missingFields)).toBe(true);
    expect(d.analysis).toBeTruthy();
    expect(d.analysis.engineVersion).toBe('cosmetic-rules-v1');
    expect(d.analysis.score).toBeGreaterThanOrEqual(0);
    expect(d.analysis.subscores).toEqual({ safety: expect.any(Number), effectiveness: expect.any(Number), suitability: expect.any(Number) });
    expect(Array.isArray(d.analysis.matched)).toBe(true);
    expect(d.analysis.matched.length).toBeGreaterThan(0);
    expect(Array.isArray(d.analysis.flags)).toBe(true);
    expect(d.inRoutine).toBeNull();
    expect(d.routineEligible).toBe(true);
    expect(d.hasProfile).toBe(true);
    expect(d.licenseNote).toMatch(/ODbL/);
    expect(d.disclaimer).toMatch(/ne remplace pas un avis médical/i);

    // Sans profil : analyse par défaut signalée, pas de licence OBF pour une saisie locale
    const noProfileDetail = await noProfile.client.get(`/api/products/${seed.id}`);
    expect(noProfileDetail.status).toBe(200);
    expect(noProfileDetail.data.hasProfile).toBe(false);
    const manual = await noProfile.client.post('/api/scan/cosmetic', {
      inciText: 'Aqua, Glycerin, Niacinamide, Ceramide NP, Panthenol, Squalane',
      productName: uniqueProductName('Fiche manuelle'),
      brand: 'BELLA Test',
      category: 'moisturizer',
    });
    expect(manual.status).toBe(201);
    const manualDetail = await noProfile.client.get(`/api/products/${manual.data.scan.product_id}`);
    expect(manualDetail.status).toBe(200);
    expect(manualDetail.data.product.source).toBe('manual');
    expect(manualDetail.data.product.sourceLabel).toBe('Saisie locale');
    expect(manualDetail.data.licenseNote).toMatch(/saisie localement/i);
  });
});

describe('import Open Beauty Facts contrôlé (cache, doublons, protection manuelle, fiches incomplètes)', () => {
  it('importe une fiche absente, ne la duplique pas et ne remplace jamais les champs protégés manuellement', async () => {
    const u = await registerUserWithProfile('obf-import');
    const code = 'ITESTIMPORT1';
    createdCodes.push(code);
    const raw = {
      code,
      product_name_fr: 'ITEST Crème importée',
      brands: 'Maison ITEST',
      categories: 'Soins du visage, Hydratants',
      ingredients_text_fr: 'Aqua, Glycerin, Niacinamide, Ceramide NP, Panthenol, Squalane',
      quantity: '50 ml',
      labels: 'Vegan',
    };
    await seedObfCache(code, { status: 'hit', product: raw });

    const first = await u.client.post('/api/products/lookup', { barcode: code });
    expect(first.status).toBe(200);
    expect(first.data.imported).toBe(true);
    expect(first.data.incomplete).toBe(false);
    expect(first.data.product.barcode).toBe(code);
    expect(first.data.product.name).toBe('ITEST Crème importée');
    expect(first.data.product.brand).toBe('Maison ITEST');
    expect(first.data.product.source).toBe('open_beauty_facts');
    expect(first.data.product.category).toBe('moisturizer');
    expect(first.data.product.source_url).toMatch(new RegExp(`/product/${code}`));
    expect(first.data.product.source_id).toBe(code);
    expect(['partial', 'complete']).toContain(first.data.product.data_status);
    expect(first.data.product.last_synced_at).toBeTruthy();
    expect(first.data.notice).toMatch(/Open Beauty Facts/i);
    const productId = first.data.product.id;

    const rows1 = await dbQuery<{ n: number }>('SELECT count(*)::int AS n FROM products WHERE barcode = $1', [code]);
    expect(rows1[0].n).toBe(1);
    // Journal de synchronisation : un import réussi est tracé
    const runs1 = await dbQuery<{ mode: string; status: string; imported: number }>(
      `SELECT mode, status, imported FROM obf_sync_runs WHERE query = $1 ORDER BY id DESC LIMIT 1`,
      [code],
    );
    expect(runs1[0]).toMatchObject({ mode: 'barcode', status: 'success', imported: 1 });

    // Deuxième lookup : la fiche locale a désormais une INCI complète → réponse locale immédiate,
    // aucun nouvel appel réseau ni nouvelle ligne de synchronisation, aucun doublon.
    const second = await u.client.post('/api/products/lookup', { barcode: code });
    expect(second.status).toBe(200);
    expect(second.data.imported).toBe(false);
    expect(second.data.product.id).toBe(productId);
    expect(second.data.notice).toMatch(/catalogue local/i);
    const rows2 = await dbQuery<{ n: number }>('SELECT count(*)::int AS n FROM products WHERE barcode = $1', [code]);
    expect(rows2[0].n).toBe(1);
    const runsAfterSecond = await dbQuery<{ n: number }>('SELECT count(*)::int AS n FROM obf_sync_runs WHERE query = $1', [code]);
    expect(runsAfterSecond[0].n).toBe(1);

    // Protéger le nom (vérifié manuellement) et vider l'INCI locale pour forcer un rafraîchissement OBF
    const customName = 'ITEST Nom vérifié manuellement';
    // (l'INCI locale vidée a bien été reconstituée depuis Open Beauty Facts)
    const existing = await dbQuery<{ inci_text: string }>('SELECT inci_text FROM products WHERE id = $1', [productId]);
    expect(existing[0].inci_text).toBe(raw.ingredients_text_fr);
    await dbQuery(
      `UPDATE products SET name = $2, manual_fields = ARRAY['name'], data_status = 'partial', inci_text = '' WHERE id = $1`,
      [productId, customName],
    );
    const third = await u.client.post('/api/products/lookup', { barcode: code });
    expect(third.status).toBe(200);
    expect(third.data.product.id).toBe(productId);
    expect(third.data.product.name).toBe(customName);
    expect(third.data.product.inci_text).toBe(raw.ingredients_text_fr);
    expect(third.data.imported).toBe(false);
    const rows3 = await dbQuery<{ name: string; inci_text: string; source_id: string; last_synced_at: string }>(
      'SELECT name, inci_text, source_id, last_synced_at FROM products WHERE barcode = $1',
      [code],
    );
    expect(rows3).toHaveLength(1);
    expect(rows3[0].name).toBe(customName);
    expect(rows3[0].inci_text).toBe(raw.ingredients_text_fr);
    expect(rows3[0].source_id).toBe(code);
    expect(rows3[0].last_synced_at).toBeTruthy();
    // La synchronisation a bien eu lieu : 2e ligne, mise à jour, champ « name » protégé signalé
    const runs3 = await dbQuery<{ updated: number; imported: number; skipped_fields: string[] }>(
      `SELECT updated, imported, ARRAY(SELECT jsonb_array_elements_text(details->'skippedFields')) AS skipped_fields
         FROM obf_sync_runs WHERE query = $1 ORDER BY id DESC LIMIT 1`,
      [code],
    );
    expect(runs3[0].updated).toBe(1);
    expect(runs3[0].imported).toBe(0);
    expect(runs3[0].skipped_fields).toContain('name');
    const runsCount = await dbQuery<{ n: number }>('SELECT count(*)::int AS n FROM obf_sync_runs WHERE query = $1', [code]);
    expect(runsCount[0].n).toBe(2);

    // Le produit importé est consultable dans le catalogue local et sa fiche
    const local = await u.client.get(`/api/products?q=${code}`);
    expect(local.status).toBe(200);
    expect(local.data.total).toBe(1);
    expect(local.data.products[0].name).toBe(customName);
    const detail = await u.client.get(`/api/products/${productId}`);
    expect(detail.status).toBe(200);
    expect(detail.data.product.name).toBe(customName);
    expect(detail.data.analysis).toBeTruthy();
  });

  it('importe une fiche sans INCI en statut missing_inci : consultable, non analysable et refusée à la routine (422)', async () => {
    const u = await registerUserWithProfile('obf-incomplete');
    const code = 'ITESTINCOMPLET';
    createdCodes.push(code);
    await seedObfCache(code, { status: 'hit', product: { code, product_name_fr: 'ITEST Fiche sans composition', brands: 'Maison ITEST' } });

    const res = await u.client.post('/api/products/lookup', { barcode: code });
    expect(res.status).toBe(200);
    expect(res.data.incomplete).toBe(true);
    expect(res.data.imported).toBe(true);
    expect(res.data.product.data_status).toBe('missing_inci');
    expect(res.data.product.inci_text).toBe('');
    expect(res.data.notice).toMatch(/incomplète|INCI/i);
    const id = res.data.product.id;

    const detail = await u.client.get(`/api/products/${id}`);
    expect(detail.status).toBe(200);
    expect(detail.data.product.hasInci).toBe(false);
    expect(detail.data.analysis).toBeNull();
    expect(detail.data.routineEligible).toBe(false);
    expect(detail.data.routineEligibleReason).toMatch(/INCI manquante/i);
    expect(detail.data.product.missingFields.map((m: any) => m.field)).toEqual(expect.arrayContaining(['inci_text']));

    const addRoutine = await u.client.post('/api/routine/products', { productId: id, period: 'both' });
    expect(addRoutine.status).toBe(422);
    expect(addRoutine.data.error).toMatch(/INCI manquante/i);

    const search = await u.client.get(`/api/products?q=${code}`);
    expect(search.status).toBe(200);
    const found = search.data.products.find((p: any) => p.id === id);
    expect(found).toBeTruthy();
    expect(found.hasInci).toBe(false);
    expect(found.score).toBeNull();
    expect(found.grade).toBeNull();
    expect(found.subscores).toBeNull();
    expect(found.dataStatus).toBe('missing_inci');
    expect(found.missingFields).toContain('inci_text');

    // Signalement d'une information manquante sur cette fiche incomplète
    const fb = await u.client.post(`/api/products/${id}/feedback`, { issueType: 'missing_inci', message: 'ITEST composition absente' });
    expect(fb.status).toBe(201);
    expect(fb.data.feedback.product_id).toBe(id);
  });

  it('ignore une entrée d’erreur OBF en cache (jamais servie), sans rien importer, et gère un produit absent (404)', async () => {
    const u = await registerUserWithProfile('obf-errors');
    const errCode = 'ITESTERROR429';
    createdCodes.push(errCode);
    await seedObfCache(errCode, { status: 'error', errorKind: 'rate_limited', httpStatus: 429, ttlMs: 600_000 });
    // Le dernier recours UPCitemdb répond une absence valide pour ce code de test (aucun appel réseau).
    await dbQuery(
      `INSERT INTO upcitemdb_cache (cache_key, query, status, http_status, payload, fetched_at, expires_at)
       VALUES ($1, $2, 'miss', 200, '{"total":0}'::jsonb, now(), now() + interval '1 hour')
       ON CONFLICT (cache_key) DO UPDATE SET status = 'miss', payload = '{"total":0}'::jsonb, expires_at = now() + interval '1 hour'`,
      [`upcitemdb:${errCode}`, errCode],
    );
    const err = await u.client.post('/api/products/lookup', { barcode: errCode });
    // L'erreur en cache est ignorée : l'API réelle est réinterrogée pour ce code inconnu.
    // Résultat attendu : 404 (absent) ou 503 si OBF est réellement indisponible, jamais le message « limite temporairement » du cache.
    expect([404, 503]).toContain(err.status);
    if (err.status === 503) expect(err.data.error).not.toMatch(/limite temporairement/i);
    const none = await dbQuery<{ n: number }>('SELECT count(*)::int AS n FROM products WHERE barcode = $1', [errCode]);
    expect(none[0].n).toBe(0);

    // Validation : code trop court / vide refusé sans appel réseau
    expect((await u.client.post('/api/products/lookup', { barcode: '!!' })).status).toBe(400);
    expect((await u.client.post('/api/products/lookup', {})).status).toBe(400);

    // Absence réelle : 404, aucune fiche créée (réponse 404 / statut 0 mise en cache par le client OBF)
    const absentCode = '0000000000000';
    await dbQuery(
      `INSERT INTO upcitemdb_cache (cache_key, query, status, http_status, payload, fetched_at, expires_at)
       VALUES ($1, $2, 'miss', 200, '{"total":0}'::jsonb, now(), now() + interval '1 hour')
       ON CONFLICT (cache_key) DO UPDATE SET status = 'miss', payload = '{"total":0}'::jsonb, expires_at = now() + interval '1 hour'`,
      [`upcitemdb:${absentCode}`, absentCode],
    );
    const missing = await u.client.post('/api/products/lookup', { barcode: absentCode });
    expect([404, 503]).toContain(missing.status);
    if (missing.status === 404) expect(missing.data.error).toMatch(/introuvable|Open Beauty Facts/i);
    const missingRows = await dbQuery<{ n: number }>('SELECT count(*)::int AS n FROM products WHERE barcode = $1', [absentCode]);
    expect(missingRows[0].n).toBe(0);
  });

  it('signale un produit identifié par UPCitemdb (nom + marque) sans l’importer avant vérification de l’INCI', async () => {
    const u = await registerUserWithProfile('upc-lookup');
    const code = 'ITESTUPCIDENT';
    createdCodes.push(code);
    await seedObfCache(code, { status: 'miss' });
    await dbQuery(
      `INSERT INTO upcitemdb_cache (cache_key, query, status, http_status, payload, fetched_at, expires_at)
       VALUES ($1, $2, 'hit', 200, $3::jsonb, now(), now() + interval '1 hour')
       ON CONFLICT (cache_key) DO UPDATE SET status = 'hit', payload = EXCLUDED.payload, expires_at = now() + interval '1 hour'`,
      [`upcitemdb:${code}`, code, JSON.stringify({ title: 'ITEST Produit identifié UPC', brand: 'Maison ITEST' })],
    );

    const res = await u.client.post('/api/products/lookup', { barcode: code });
    expect(res.status).toBe(200);
    expect(res.data.product).toBeNull();
    expect(res.data.imported).toBe(false);
    expect(res.data.identified).toMatchObject({
      barcode: code,
      name: 'ITEST Produit identifié UPC',
      brand: 'Maison ITEST',
      source: 'upcitemdb',
      sourceLabel: 'UPCitemdb',
    });
    expect(res.data.notice).toMatch(/INCI/);
    const rows = await dbQuery<{ n: number }>('SELECT count(*)::int AS n FROM products WHERE barcode = $1', [code]);
    expect(rows[0].n).toBe(0);
  });
});

describe('signalements produit et export RGPD', () => {
  it('isole les signalements par utilisateur et les inclut dans l’export RGPD', async () => {
    const a = await registerUserWithProfile('feedback-a');
    const b = await registerUserWithProfile('feedback-b');
    const seed = await findLocal(a.client, SEED_BHA, SEED_BHA);
    const local = await a.client.post('/api/scan/cosmetic', {
      inciText: 'Aqua, Glycerin, Niacinamide, Ceramide NP, Panthenol, Squalane',
      productName: uniqueProductName('Produit feedback'),
      category: 'moisturizer',
    });
    expect(local.status).toBe(201);
    const localId = local.data.scan.product_id;

    // Signalement sur la fiche incomplète (nom à corriger) + sur une fiche locale
    const fb1 = await a.client.post(`/api/products/${seed.id}/feedback`, { issueType: 'incorrect_brand', message: 'ITEST marque à vérifier' });
    expect(fb1.status).toBe(201);
    expect(fb1.data.feedback).toMatchObject({ product_id: seed.id, issue_type: 'incorrect_brand', status: 'open', message: 'ITEST marque à vérifier' });
    const fb2 = await a.client.post(`/api/products/${localId}/feedback`, { issueType: 'incorrect_inci', message: '' });
    expect(fb2.status).toBe(201);

    // Validations
    expect((await a.client.post(`/api/products/${seed.id}/feedback`, { issueType: 'inconnu', message: 'ITEST' })).status).toBe(400);
    expect((await a.client.post(`/api/products/${seed.id}/feedback`, { issueType: 'other', message: 'x'.repeat(1001) })).status).toBe(400);
    expect((await a.client.post(`/api/products/${crypto.randomUUID()}/feedback`, { issueType: 'other', message: 'ITEST' })).status).toBe(404);
    expect((await a.client.post('/api/products/not-a-uuid/feedback', { issueType: 'other', message: 'ITEST' })).status).toBe(400);
    expect((await new TestClient().post(`/api/products/${seed.id}/feedback`, { issueType: 'other', message: 'ITEST' })).status).toBe(401);

    // Lecture : chacun ne voit que ses propres signalements
    const own = await a.client.get(`/api/products/${seed.id}/feedback`);
    expect(own.status).toBe(200);
    expect(own.data.feedback).toHaveLength(1);
    expect(own.data.feedback[0].id).toBe(fb1.data.feedback.id);
    const other = await b.client.get(`/api/products/${seed.id}/feedback`);
    expect(other.status).toBe(200);
    expect(other.data.feedback).toEqual([]);
    expect((await b.client.get('/api/products/not-a-uuid/feedback')).status).toBe(400);

    // Export RGPD de A : contient ses signalements et rien de ceux de B
    const expA = await a.client.get('/api/account');
    expect(expA.status).toBe(200);
    expect(expA.data.format).toBe('bella-export-v1');
    expect(expA.data.productFeedback).toHaveLength(2);
    expect(expA.data.productFeedback.map((f: any) => f.issue_type)).toEqual(expect.arrayContaining(['incorrect_brand', 'incorrect_inci']));
    expect(expA.text).toContain('ITEST marque à vérifier');
    expect(expA.text).not.toContain(b.email);

    // Export de B : aucun signalement de A
    const expB = await b.client.get('/api/account');
    expect(expB.status).toBe(200);
    expect(expB.data.productFeedback).toEqual([]);
    expect(expB.text).not.toContain('ITEST marque à vérifier');
    expect(expB.text).not.toContain(a.email);
  });
});

describe('produits ajoutés à la routine', () => {
  it('ajoute, met à jour la période, retire un produit (idempotent, isolé, 422/404/400)', async () => {
    const a = await registerUserWithProfile('routine-products-a');
    const b = await registerUserWithProfile('routine-products-b');
    const seed = await findLocal(a.client, SEED_MOISTURIZER, SEED_MOISTURIZER);

    const created = await a.client.post('/api/routine/products', { productId: seed.id, period: 'both' });
    expect(created.status).toBe(201);
    expect(created.data.item).toMatchObject({ productId: seed.id, period: 'both' });
    expect(created.data.item.product.name).toBe(seed.name);
    expect(Array.isArray(created.data.warnings)).toBe(true);
    expect(created.data.notice).toMatch(/ajouté à votre routine/i);

    // Ré-ajout : idempotent, la période est mise à jour, une seule ligne (POST = upsert 201)
    const again = await a.client.post('/api/routine/products', { productId: seed.id, period: 'am' });
    expect(again.status).toBe(201);
    expect(again.data.item.period).toBe('am');
    const count = await dbQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM routine_products rp JOIN users u ON u.id = rp.user_id WHERE u.email = $1 AND rp.product_id = $2`,
      [a.email, seed.id],
    );
    expect(count[0].n).toBe(1);

    // PATCH : changement de période
    const patched = await a.client.patch('/api/routine/products', { productId: seed.id, period: 'pm' });
    expect(patched.status).toBe(200);
    expect(patched.data.item.period).toBe('pm');

    const list = await a.client.get('/api/routine/products');
    expect(list.status).toBe(200);
    expect(list.data.products).toHaveLength(1);
    expect(list.data.products[0]).toMatchObject({ productId: seed.id, period: 'pm' });
    expect(Array.isArray(list.data.products[0].warnings)).toBe(true);

    // La routine complète expose aussi les produits ajoutés
    const routine = await a.client.get('/api/routine');
    expect(routine.status).toBe(200);
    expect(routine.data.products).toHaveLength(1);
    expect(routine.data.products[0].productId).toBe(seed.id);

    // Fiche produit : le produit est signalé comme présent dans la routine
    const detail = await a.client.get(`/api/products/${seed.id}`);
    expect(detail.status).toBe(200);
    expect(detail.data.inRoutine).toMatchObject({ period: 'pm' });
    expect(typeof detail.data.inRoutine.id).toBe('string');
    expect(typeof detail.data.inRoutine.createdAt).toBe('string');

    // Isolation : B ne voit rien et ne peut pas retirer le produit de A
    const listB = await b.client.get('/api/routine/products');
    expect(listB.data.products).toEqual([]);
    const delByB = await b.client.del(`/api/routine/products?productId=${seed.id}`);
    expect(delByB.status).toBe(404);
    const stillThere = await a.client.get('/api/routine/products');
    expect(stillThere.data.products).toHaveLength(1);

    // Validations et produit inexistant
    expect((await a.client.post('/api/routine/products', { productId: 'pas-un-uuid', period: 'am' })).status).toBe(400);
    expect((await a.client.post('/api/routine/products', { productId: seed.id, period: 'midi' })).status).toBe(400);
    expect((await a.client.post('/api/routine/products', { productId: crypto.randomUUID(), period: 'am' })).status).toBe(404);
    expect((await a.client.del('/api/routine/products?productId=pas-un-uuid')).status).toBe(400);

    // Export RGPD : le produit ajouté fait partie des données exportées
    const exp = await a.client.get('/api/account');
    expect(exp.status).toBe(200);
    expect(exp.data.routineProducts).toHaveLength(1);
    expect(exp.data.routineProducts[0]).toMatchObject({ product_id: seed.id, period: 'pm', product_name: seed.name });
    expect(exp.text).not.toContain(b.email);

    // Retrait
    const removed = await a.client.del(`/api/routine/products?productId=${seed.id}`);
    expect(removed.status).toBe(200);
    expect(removed.data.ok).toBe(true);
    expect((await a.client.get('/api/routine/products')).data.products).toEqual([]);
    expect((await a.client.del(`/api/routine/products?productId=${seed.id}`)).status).toBe(404);
    const detailAfter = await a.client.get(`/api/products/${seed.id}`);
    expect(detailAfter.data.inRoutine).toBeNull();
  });
});

describe('recommandations personnalisées (profil, routine, allergènes)', () => {
  it('exige un profil, puis renvoie des recommandations vérifiées, expliquées et différentes selon le profil', async () => {
    const noProfile = await registerProUser('reco-noprofile');
    const blocked = await noProfile.client.get('/api/recommendations');
    expect(blocked.status).toBe(400);
    expect(blocked.data.error).toMatch(/profil/i);

    const dry = await registerUserWithProfile('reco-dry', {
      skinType: 'dry', sensitivity: 'moderate', concerns: ['dryness', 'barrier'], goals: ['hydrate'],
      knownAllergies: '', avoidIngredients: '',
    });
    const oily = await registerUserWithProfile('reco-oily', {
      skinType: 'oily', sensitivity: 'low', concerns: ['oiliness', 'pores'], goals: ['clarify', 'minimize_pores'],
      knownAllergies: '', avoidIngredients: '',
    });
    const rDry = await dry.client.get('/api/recommendations');
    expect(rDry.status).toBe(200);
    const d = rDry.data;
    expect(d.hasProfile).toBe(true);
    expect(d.engineVersion).toBe('reco-rules-v1');
    expect(d.checkedCount).toBeGreaterThanOrEqual(19);
    expect(Array.isArray(d.recommendations)).toBe(true);
    expect(d.recommendations.length).toBeGreaterThan(0);
    expect(d.routineComplete).toBe(false);
    expect(Array.isArray(d.excluded)).toBe(true);
    expect(Array.isArray(d.gaps)).toBe(true);
    expect(Array.isArray(d.alreadyInRoutineIds)).toBe(true);
    expect(d.disclaimer).toMatch(/ne constituent pas un avis médical/i);
    expect(d.disclaimer).not.toMatch(/sans risque|hypoallergénique/i);
    expect(d.aiNote).toMatch(/Suggestion IA/);
    for (const rec of d.recommendations) {
      expect(rec.kind).toBe('verified');
      expect(rec.badge).toMatch(/Recommandation vérifiée/);
      expect(rec.generatedBy).toMatch(/reco-rules-v1/);
      expect(rec.reasons.length).toBeGreaterThanOrEqual(2);
      expect(rec.reasons.join(' ')).toMatch(/Score d’adéquation/);
      expect(Array.isArray(rec.cautions)).toBe(true);
      expect(typeof rec.score).toBe('number');
      expect(rec.subscores).toEqual({ safety: expect.any(Number), effectiveness: expect.any(Number), suitability: expect.any(Number) });
      expect(rec.productId).toBeTruthy();
    }
    // Une seule proposition par étape clé, étapes essentielles couvertes dans les propositions ou signalées manquantes
    const stepKeys = d.recommendations.map((r: any) => r.stepKey);
    expect(new Set(stepKeys).size).toBe(stepKeys.length);
    const essential = ['cleanser-am', 'moisturizer-am', 'sunscreen-am', 'cleanser-pm', 'moisturizer-pm'];
    for (const k of essential) {
      expect(stepKeys.includes(k) || d.gaps.some((g: any) => g.stepKey === k)).toBe(true);
    }
    // Un solaire proposé contient un filtre UV reconnu (jamais une simple crème classée solaire)
    const sun = d.recommendations.find((r: any) => r.stepKey === 'sunscreen-am');
    if (sun) {
      const [prod] = await dbQuery<{ inci_text: string }>('SELECT inci_text FROM products WHERE id = $1', [sun.productId]);
      expect(prod.inci_text).toMatch(/zinc oxide|titanium dioxide|avobenzone|triazine|uvinul|tinosorb|octocrylene|homosalate|salicylate|benzophenone/i);
    }

    const rOily = await oily.client.get('/api/recommendations');
    expect(rOily.status).toBe(200);
    const signature = (res: any) =>
      res.data.recommendations.map((r: any) => `${r.stepKey}:${r.productId}:${r.subscores.suitability}`).join('|');
    expect(signature(rDry)).not.toBe(signature(rOily));

    // maxOptional=0 : aucune suggestion facultative
    const noOpt = await dry.client.get('/api/recommendations?maxOptional=0');
    expect(noOpt.status).toBe(200);
    expect(noOpt.data.recommendations.every((r: any) => r.priority === 'essential')).toBe(true);
    expect(noOpt.data.recommendations.some((r: any) => r.stepKey === 'treatment-pm' || r.stepKey === 'eye-pm')).toBe(false);
  });

  it('exclut absolument les allergènes (parfum/linalool) et ingrédients à éviter déclarés', async () => {
    const allergy = await registerUserWithProfile('reco-allergy', {
      skinType: 'combination', sensitivity: 'moderate', concerns: ['acne', 'dullness'], goals: ['clarify', 'brighten'],
      knownAllergies: 'Linalool, Parfum', avoidIngredients: '',
    });
    const res = await allergy.client.get('/api/recommendations?maxOptional=2');
    expect(res.status).toBe(200);
    const { recommendations, excluded } = res.data;
    expect(recommendations.length).toBeGreaterThan(0);
    // Les produits parfumés du catalogue (Neutrogena, Effaclar) sont écartés
    const allergenExcluded = excluded.filter((e: any) => e.kind === 'allergen');
    expect(allergenExcluded.length).toBeGreaterThanOrEqual(1);
    expect(allergenExcluded.some((e: any) => /Parfum|Limonene|Neutrogena|Effaclar/i.test(`${e.name} ${e.reasons.join(' ')}`))).toBe(true);
    for (const e of allergenExcluded) {
      expect(e.reasons.join(' ')).toMatch(/Allergène déclaré/i);
      expect(recommendations.some((r: any) => r.productId === e.productId)).toBe(false);
    }
    // Un même produit peut couvrir deux étapes (matin + soir) : on vérifie chaque produit unique.
    const recommendedIds = Array.from(new Set(recommendations.map((r: any) => r.productId)));
    expect(recommendedIds.length).toBeGreaterThan(0);
    const inciRows = await dbQuery<{ id: string; name: string; inci_text: string }>(
      'SELECT id, name, inci_text FROM products WHERE id = ANY($1)',
      [recommendedIds],
    );
    expect(inciRows.length).toBe(recommendedIds.length);
    for (const row of inciRows) {
      expect(row.inci_text, `produit recommandé ${row.name}`).not.toMatch(FRAGRANCE_RE);
    }

    const avoid = await registerUserWithProfile('reco-avoid', {
      skinType: 'oily', sensitivity: 'moderate', concerns: ['acne', 'pores'], goals: ['clarify'],
      knownAllergies: '', avoidIngredients: 'Salicylic Acid, acide salicylique',
    });
    const resAvoid = await avoid.client.get('/api/recommendations?maxOptional=2');
    expect(resAvoid.status).toBe(200);
    expect(resAvoid.data.recommendations.length).toBeGreaterThan(0);
    const avoidExcluded = resAvoid.data.excluded.filter((e: any) => e.kind === 'avoid');
    expect(avoidExcluded.length).toBeGreaterThanOrEqual(1);
    expect(avoidExcluded.every((e: any) => /Ingrédient à éviter/i.test(e.reasons.join(' ')))).toBe(true);
    const recommendedAvoidIds = resAvoid.data.recommendations.map((r: any) => r.productId);
    const inciAvoid = recommendedAvoidIds.length
      ? await dbQuery<{ name: string; inci_text: string }>('SELECT name, inci_text FROM products WHERE id = ANY($1)', [recommendedAvoidIds])
      : [];
    for (const row of inciAvoid) {
      expect(row.inci_text, `produit recommandé ${row.name}`).not.toMatch(/salicylic acid/i);
    }
    expect(resAvoid.data.recommendations.some((r: any) => /Paula|Acide salicylique|BHA/i.test(`${r.name} ${r.inci_text || ''}`) && /salicylic/i.test(r.name))).toBe(false);
  });

  it('ne recommande aucun produit en double quand la routine couvre déjà les étapes essentielles', async () => {
    const u = await registerUserWithProfile('reco-covered', {
      skinType: 'combination', sensitivity: 'moderate', concerns: [], goals: ['hydrate'],
      knownAllergies: '', avoidIngredients: '',
    });
    const cleanser = await findLocal(u.client, SEED_CLEANSER, SEED_CLEANSER);
    const moisturizer = await findLocal(u.client, SEED_MOISTURIZER, SEED_MOISTURIZER);
    const sunscreen = await findLocal(u.client, SEED_SUNSCREEN, SEED_SUNSCREEN);

    const before = await u.client.get('/api/recommendations');
    expect(before.status).toBe(200);
    expect(before.data.routineComplete).toBe(false);
    expect(before.data.recommendations.length).toBeGreaterThan(0);

    for (const [productId, period] of [[cleanser.id, 'both'], [moisturizer.id, 'both'], [sunscreen.id, 'am']] as const) {
      const add = await u.client.post('/api/routine/products', { productId, period });
      expect(add.status).toBe(201);
    }

    const after = await u.client.get('/api/recommendations');
    expect(after.status).toBe(200);
    expect(after.data.routineHasSteps).toBe(true);
    expect(after.data.routineComplete).toBe(true);
    expect(after.data.recommendations).toEqual([]);
    expect(after.data.gaps).toEqual([]);
    expect(after.data.summary).toMatch(/couvre déjà les étapes essentielles/i);
    expect(after.data.alreadyInRoutineIds).toEqual(expect.arrayContaining([cleanser.id, moisturizer.id, sunscreen.id]));
    expect(after.data.coverage.am).toEqual(expect.arrayContaining(['cleanser', 'moisturizer', 'sunscreen']));
    expect(after.data.coverage.pm).toEqual(expect.arrayContaining(['cleanser', 'moisturizer']));
  });
});
