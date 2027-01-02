import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import {
  TestClient,
  facePayload,
  indicator,
  makeJpegDataUrl,
  registerProUser,
  registerTestUser,
  registerUserWithProfile,
  uniqueProductName,
} from '../helpers/client';
import { dbQuery, uploadsRoot } from '../helpers/db';
import { resolveTestBaseUrl } from '../helpers/server';

const BASE = resolveTestBaseUrl();
const NUTELLA = '3017620422003';
const SEED_BHA_BARCODE = '0787734079020';

afterAll(async () => {
  await dbQuery(`DELETE FROM users WHERE email ILIKE '%integration.bella.test'`);
  await dbQuery(`DELETE FROM products WHERE name LIKE 'ITEST %' OR barcode LIKE 'ITEST%'`);
  await dbQuery(`DELETE FROM upcitemdb_cache WHERE query LIKE 'ITEST%'`).catch(() => undefined);
  await dbQuery(`DELETE FROM obf_cache WHERE query LIKE 'ITEST%'`).catch(() => undefined);
  await dbQuery(`DELETE FROM obf_sync_runs WHERE query LIKE 'ITEST%'`).catch(() => undefined);
});

/** Insère une réponse UPCitemdb dans le cache PostgreSQL pour rendre les tests déterministes sans réseau. */
async function seedUpcCache(code: string, entry: { status: 'hit' | 'miss'; name?: string; brand?: string; ttlMs?: number }): Promise<void> {
  const payload = entry.status === 'hit' ? { title: entry.name || '', brand: entry.brand || '' } : { total: 0 };
  const httpStatus = entry.status === 'hit' ? 200 : 200;
  await dbQuery(
    `INSERT INTO upcitemdb_cache (cache_key, query, status, http_status, payload, fetched_at, expires_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, now(), now() + ($6::int * interval '1 millisecond'))
     ON CONFLICT (cache_key) DO UPDATE SET
       query = EXCLUDED.query, status = EXCLUDED.status, http_status = EXCLUDED.http_status,
       payload = EXCLUDED.payload, fetched_at = now(), expires_at = EXCLUDED.expires_at`,
    [`upcitemdb:${code}`, code, entry.status, httpStatus, JSON.stringify(payload), entry.ttlMs ?? 3_600_000],
  );
}

describe('scan cosmétique (INCI + code-barres)', () => {
  it('analyse une liste INCI, neutralise une liste non reconnue, gère les codes-barres et le quota', async () => {
    const owner = await registerUserWithProfile('cosm-owner');
    const other = await registerUserWithProfile('cosm-other');

    // 1) Liste INCI reconnue
    const nom1 = uniqueProductName('Crème apaisante');
    const scan1 = await owner.client.post('/api/scan/cosmetic', {
      inciText: 'Aqua, Glycerin, Niacinamide, Ceramide NP, Panthenol, Phenoxyethanol, Mica',
      productName: nom1,
      brand: 'BELLA Test',
      category: 'moisturizer',
    });
    expect(scan1.status).toBe(201);
    const s1 = scan1.data.scan;
    expect(s1.input_type).toBe('inci');
    expect(s1.source).toBe('manual');
    expect(scan1.data.notice).toMatch(/liste INCI/i);
    expect(s1.score).toBeGreaterThanOrEqual(0);
    expect(s1.score).toBeLessThanOrEqual(100);
    expect(s1.analysis.engineVersion).toBe('cosmetic-rules-v1');
    expect(s1.analysis.score).toBe(s1.score);
    expect(s1.analysis.subscores).toEqual({ safety: expect.any(Number), effectiveness: expect.any(Number), suitability: expect.any(Number) });
    const matchedNames = s1.analysis.matched.map((m: any) => String(m.canonical).toLowerCase());
    expect(matchedNames).toContain('niacinamide');
    expect(matchedNames).toContain('ceramide np');
    expect(s1.analysis.matched.find((m: any) => String(m.canonical).toLowerCase() === 'niacinamide').role).toBe('benefit');
    expect(Array.isArray(s1.analysis.unknown)).toBe(true);
    expect(s1.analysis.unknown).toContain('Mica');
    expect(s1.analysis.unknown).not.toContain('Aqua');
    expect(s1.analysis.coverage).toBeCloseTo(6 / 7, 5);
    expect(s1.product_id).toBeTruthy();
    // Le produit manuel est enregistré au catalogue local avec un nom préfixé ITEST.
    const [prod] = await dbQuery<{ name: string; source: string; barcode: string | null }>('SELECT name, source, barcode FROM products WHERE id = $1', [s1.product_id]);
    expect(prod.name).toBe(nom1);
    expect(prod.source).toBe('manual');
    expect(prod.barcode).toBeNull();

    // 2) Liste sans aucun ingrédient reconnu : analyse impossible, pas de score trompeur.
    const scan2 = await owner.client.post('/api/scan/cosmetic', {
      inciText: 'Zzzxq1, Qqqwv2, Vvbnm3',
      productName: uniqueProductName('Liste inconnue'),
      category: 'other',
    });
    expect(scan2.status).toBe(201);
    const a2 = scan2.data.scan.analysis;
    expect(a2.headline).toMatch(/Analyse impossible/i);
    expect(a2.matched.length).toBe(0);
    expect(a2.coverage).toBeLessThan(0.5);
    expect(a2.subscores.safety).toBeLessThanOrEqual(5);
    expect(a2.subscores.suitability).toBeLessThanOrEqual(5);
    expect(a2.score).toBeLessThan(40);
    expect(a2.breakdown.map((b: any) => b.reason).join(' ')).toMatch(/Aucun ingrédient reconnu/i);
    expect(a2.flags.join(' ')).toMatch(/partiellement reconnue/i);
    expect(a2.recommendations.join(' ')).toMatch(/Vérifiez l’orthographe/i);

    // 3) Code-barres présent dans le catalogue local (aucun appel réseau nécessaire).
    const scan3 = await owner.client.post('/api/scan/cosmetic', { barcode: SEED_BHA_BARCODE });
    expect(scan3.status).toBe(201);
    const s3 = scan3.data.scan;
    expect(s3.input_type).toBe('barcode');
    expect(s3.barcode).toBe(SEED_BHA_BARCODE);
    expect(s3.product_snapshot.name).toMatch(/Paula/i);
    expect(s3.product_snapshot.inciText.length).toBeGreaterThan(20);
    expect(s3.analysis.engineVersion).toBe('cosmetic-rules-v1');
    expect(scan3.data.notice).toMatch(/catalogue local/i);

    // 4) Quota BELLA Pro : 500 scans cosmétiques par jour → une fois le quota consommé, refus (429).
    const quotaCosm = await registerUserWithProfile('cosm-quota');
    await dbQuery(
      `INSERT INTO usage_events (user_id, kind) SELECT $1, 'cosmetic_scan' FROM generate_series(1, 500)`,
      [quotaCosm.user.id],
    );
    const scan4 = await quotaCosm.client.post('/api/scan/cosmetic', { inciText: 'Aqua, Glycerin, Panthenol, Allantoin, Squalane' });
    expect(scan4.status).toBe(429);
    expect(scan4.data.error).toMatch(/Quota atteint/i);

    // Historique : l'utilisateur retrouve ses 3 scans, l'autre utilisateur ne voit rien.
    const ownList = await owner.client.get('/api/scan/cosmetic');
    expect(ownList.status).toBe(200);
    expect(ownList.data.scans.length).toBe(3);
    expect(ownList.data.scans.map((s: any) => s.id)).toContain(s1.id);
    const otherList = await other.client.get('/api/scan/cosmetic');
    expect(otherList.status).toBe(200);
    expect(otherList.data.scans.length).toBe(0);

    // 5) Autre utilisateur : validations et code-barres inconnu.
    const nomOther = uniqueProductName('Gel lavant');
    const otherScan = await other.client.post('/api/scan/cosmetic', {
      inciText: 'Aqua, Coco-Glucoside, Glycerin, Panthenol, Citric Acid',
      productName: nomOther,
      category: 'cleanser',
    });
    expect(otherScan.status).toBe(201);
    expect(otherScan.data.scan.product_snapshot.name).toBe(nomOther);
    const otherList2 = await other.client.get('/api/scan/cosmetic');
    expect(otherList2.data.scans.length).toBe(1);
    expect(otherList2.data.scans[0].product_snapshot.name).toBe(nomOther);

    const shortInci = await other.client.post('/api/scan/cosmetic', { inciText: 'Aqua' });
    expect(shortInci.status).toBe(400);
    const empty = await other.client.post('/api/scan/cosmetic', { productName: 'Rien' });
    expect(empty.status).toBe(400);
    const badBarcode = await other.client.post('/api/scan/cosmetic', { barcode: '!!' });
    expect(badBarcode.status).toBe(400);
    // Absence valide dans les trois sources (catalogue local, Open Beauty Facts, UPCitemdb) :
    // les caches sont préparés pour un test déterministe sans appel réseau.
    await dbQuery(
      `INSERT INTO obf_cache (cache_key, kind, query, status, http_status, payload, fetched_at, expires_at, last_error)
       VALUES ('product:0000000000000', 'product', '0000000000000', 'miss', 404, '{"status":0}'::jsonb, now(), now() + interval '1 day', NULL)
       ON CONFLICT (cache_key) DO UPDATE SET status = 'miss', payload = '{"status":0}'::jsonb, fetched_at = now(), expires_at = now() + interval '1 day'`,
    );
    await seedUpcCache('0000000000000', { status: 'miss' });
    const unknownBarcode = await other.client.post('/api/scan/cosmetic', { barcode: '0000000000000' });
    expect(unknownBarcode.status).toBe(404);
    expect(unknownBarcode.data.error).toMatch(/introuvable/i);
    expect(unknownBarcode.data.error).toMatch(/UPCitemdb/i);
    // Un scan en échec ne consomme pas de quota.
    const otherAfterErrors = await other.client.get('/api/auth/me');
    expect(otherAfterErrors.data.usage.cosmetic_scan.used).toBe(1);
  });

  it('produit absent : enregistre la liste INCI vérifiée sous le code-barres scanné puis la retrouve au scan suivant', async () => {
    const u = await registerUserWithProfile('cosm-missing');
    const code = 'ITESTABSENT001';
    const nom = uniqueProductName('Produit vérifié');
    const inci = 'Aqua, Glycerin, Niacinamide, Ceramide NP, Panthenol, Phenoxyethanol, Mica';

    // Liste INCI confirmée par l'utilisateur + code-barres scanné absent d'OBF : pas d'appel OBF, sauvegarde locale.
    const saved = await u.client.post('/api/scan/cosmetic', {
      barcode: code,
      inciText: inci,
      productName: nom,
      brand: 'BELLA Test',
      category: 'treatment',
    });
    expect(saved.status).toBe(201);
    expect(saved.data.scan.input_type).toBe('inci');
    expect(saved.data.scan.barcode).toBe(code);
    expect(saved.data.scan.product_id).toBeTruthy();
    expect(saved.data.scan.product_snapshot.barcode).toBe(code);
    expect(saved.data.notice).toMatch(new RegExp(`enregistrée.*catalogue.*${code}`));

    const [prod] = await dbQuery<{ barcode: string; name: string; source: string; data_status: string; inci_text: string }>(
      'SELECT barcode, name, source, data_status, inci_text FROM products WHERE barcode = $1',
      [code],
    );
    expect(prod.barcode).toBe(code);
    expect(prod.name).toBe(nom);
    expect(prod.source).toBe('manual');
    expect(prod.data_status).toBe('manual');
    expect(prod.inci_text).toBe(inci);

    // Scan suivant du même code-barres : trouvé dans le catalogue local (aucun appel OBF nécessaire).
    const rescan = await u.client.post('/api/scan/cosmetic', { barcode: code });
    expect(rescan.status).toBe(201);
    expect(rescan.data.notice).toMatch(/catalogue local/i);
    expect(rescan.data.scan.product_snapshot.name).toBe(nom);
    expect(rescan.data.scan.product_snapshot.inciText).toBe(inci);
  });
});

describe('scan cosmétique — UPCitemdb en dernier recours', () => {
  let createdProductId: string | null = null;
  afterAll(async () => {
    if (createdProductId) await dbQuery('DELETE FROM products WHERE id = $1', [createdProductId]);
  });

  it('identifie 810141910225 via UPCitemdb (nom + marque uniquement), demande la liste INCI puis l’enregistre après confirmation', async () => {
    const u = await registerUserWithProfile('cosm-upc');
    const code = '810141910225';
    // Réponse réelle UPCitemdb vérifiée le 30/12/2026 (titre + marque uniquement), placée en cache
    // pour un test intégration déterministe sans consommer le quota de l'essai gratuit.
    await seedUpcCache(code, {
      status: 'hit',
      name: 'Advanced Clinicals 10% Glycolic Acid Lactic Acid Exfoliating Body Cream 16 oz (454 g)',
      brand: 'Advanced Clinicals',
    });
    const res = await u.client.post('/api/scan/cosmetic', { barcode: code });
    expect(res.status).toBe(200);
    expect(res.data.scan).toBeUndefined();
    expect(res.data.identified).toMatchObject({ barcode: code, source: 'upcitemdb', sourceLabel: 'UPCitemdb' });
    expect(res.data.identified.name).toMatch(/Advanced Clinicals/i);
    expect(res.data.identified.brand).toBe('Advanced Clinicals');
    expect(res.data.notice).toMatch(/Produit identifié/i);
    expect(res.data.notice).toMatch(/INCI/);
    // Aucune description ni composition inventée : seuls nom et marque sont exposés.
    expect(JSON.stringify(res.data)).not.toMatch(/Glycolic Acid, Lactic Acid|description/i);

    // L'identification ne consomme pas de quota et n'enregistre rien avant confirmation.
    const me0 = await u.client.get('/api/auth/me');
    expect(me0.data.usage.cosmetic_scan.used).toBe(0);
    expect((await dbQuery('SELECT id FROM products WHERE barcode = $1', [code])).length).toBe(0);

    // Après photo/saisie et vérification : nom, marque, code-barres et INCI sont enregistrés (pas de photo).
    const inci = 'Aqua, Glycolic Acid, Lactic Acid, Glycerin, Cetearyl Alcohol, Panthenol, Phenoxyethanol';
    const confirm = await u.client.post('/api/scan/cosmetic', {
      barcode: code,
      inciText: inci,
      productName: res.data.identified.name,
      brand: res.data.identified.brand,
      category: 'moisturizer',
      identitySource: 'upcitemdb',
    });
    expect(confirm.status).toBe(201);
    expect(confirm.data.scan.input_type).toBe('inci');
    expect(confirm.data.scan.product_snapshot.source).toBe('upcitemdb');
    expect(confirm.data.notice).toMatch(/UPCitemdb/i);
    createdProductId = confirm.data.scan.product_id;
    expect(createdProductId).toBeTruthy();

    const [prod] = await dbQuery<{
      barcode: string | null; name: string; brand: string; inci_text: string; source: string; image_url: string | null; manual_fields: string[];
    }>(
      'SELECT barcode, name, brand, inci_text, source, image_url, manual_fields FROM products WHERE id = $1',
      [createdProductId],
    );
    expect(prod.barcode).toBe(code);
    expect(prod.name).toBe(res.data.identified.name);
    expect(prod.brand).toBe('Advanced Clinicals');
    expect(prod.inci_text).toBe(inci);
    expect(prod.source).toBe('upcitemdb');
    expect(prod.image_url).toBeNull();
    expect(prod.manual_fields).toEqual(expect.arrayContaining(['name', 'brand', 'inci_text']));

    // Scan suivant du même code-barres : fiche locale trouvée, aucun nouvel appel réseau.
    const rescan = await u.client.post('/api/scan/cosmetic', { barcode: code });
    expect(rescan.status).toBe(201);
    expect(rescan.data.notice).toMatch(/catalogue local/i);
    expect(rescan.data.scan.product_snapshot.brand).toBe('Advanced Clinicals');
    expect(rescan.data.scan.product_snapshot.inciText).toBe(inci);
  });

  it('identifie aussi un produit Open Beauty Facts sans INCI (200 « Produit identifié »), sans scan ni quota', async () => {
    const u = await registerUserWithProfile('cosm-obf-sans-inci');
    const code = 'ITESTINCOMPLETSCAN';
    await dbQuery(
      `INSERT INTO obf_cache (cache_key, kind, query, status, http_status, payload, fetched_at, expires_at, last_error)
       VALUES ($1, 'product', $2, 'hit', 200, $3::jsonb, now(), now() + interval '1 hour', NULL)
       ON CONFLICT (cache_key) DO UPDATE SET status = 'hit', http_status = 200, payload = EXCLUDED.payload,
         fetched_at = now(), expires_at = now() + interval '1 hour', last_error = NULL`,
      [`product:${code}`, code, JSON.stringify({ product: { code, product_name_fr: 'ITEST Fiche OBF sans composition', brands: 'Maison ITEST' } })],
    );
    // Une fiche UPCitemdb différente existe pour ce code : elle ne doit pas être utilisée puisque OBF a répondu.
    await seedUpcCache(code, { status: 'hit', name: 'ITEST Produit UPC à ne pas utiliser', brand: 'UPC ITEST' });

    const res = await u.client.post('/api/scan/cosmetic', { barcode: code });
    expect(res.status).toBe(200);
    expect(res.data.scan).toBeUndefined();
    expect(res.data.identified).toMatchObject({
      barcode: code,
      name: 'ITEST Fiche OBF sans composition',
      brand: 'Maison ITEST',
      source: 'open_beauty_facts',
      sourceLabel: 'Open Beauty Facts',
    });
    expect(res.data.notice).toMatch(/Produit identifié/i);
    expect(res.data.notice).toMatch(/INCI/);
    const me = await u.client.get('/api/auth/me');
    expect(me.data.usage.cosmetic_scan.used).toBe(0);
    expect((await dbQuery('SELECT id FROM products WHERE barcode = $1', [code])).length).toBe(0);
  });
});

describe('scan alimentaire (Open Food Facts)', () => {
  it('analyse un produit réel via Open Food Facts, met en cache, gère les erreurs et isole les utilisateurs', async () => {
    const owner = await registerUserWithProfile('food-owner');
    const other = await registerUserWithProfile('food-other');

    const invalid = await owner.client.post('/api/scan/food', { barcode: 'abc123' });
    expect(invalid.status).toBe(400);

    const first = await owner.client.post('/api/scan/food', { barcode: NUTELLA });
    if (first.status !== 201) {
      throw new Error(`Le scan alimentaire réel a échoué (${first.status}) : ${first.text.slice(0, 500)} — Open Food Facts est requis pour ce test.`);
    }
    const s = first.data.scan;
    expect(s.barcode).toBe(NUTELLA);
    expect(['cache', 'open_food_facts']).toContain(first.data.source);
    expect(s.product_snapshot.barcode).toBe(NUTELLA);
    expect(String(s.product_snapshot.name || '').length).toBeGreaterThan(2);
    expect(s.product_snapshot.sourceUrl).toContain('openfoodfacts.org');
    expect(s.analysis.engineVersion).toBe('food-rules-v1');
    expect(typeof s.score).toBe('number');
    expect(s.score).toBeGreaterThanOrEqual(0);
    expect(s.score).toBeLessThanOrEqual(100);
    expect(s.analysis.score).toBe(s.score);
    expect(Array.isArray(s.analysis.breakdown)).toBe(true);
    expect(s.analysis.breakdown.length).toBeGreaterThanOrEqual(3);
    expect(typeof s.analysis.headline).toBe('string');
    expect(s.analysis.headline.length).toBeGreaterThan(5);

    // Deuxième analyse du même code-barres : servie par le cache local (aucun nouvel appel réseau).
    const second = await owner.client.post('/api/scan/food', { barcode: NUTELLA });
    expect(second.status).toBe(201);
    expect(second.data.source).toBe('cache');
    expect(second.data.scan.id).not.toBe(s.id);

    // Produit inconnu : 404 explicite, sans consommer de quota.
    const unknown = await owner.client.post('/api/scan/food', { barcode: '0000000000000' });
    expect(unknown.status).toBe(404);
    expect(unknown.data.error).toMatch(/introuvable|Open Food Facts/i);

    const list = await owner.client.get('/api/scan/food');
    expect(list.status).toBe(200);
    expect(list.data.scans.length).toBe(2);
    const otherList = await other.client.get('/api/scan/food');
    expect(otherList.status).toBe(200);
    expect(otherList.data.scans.length).toBe(0);
    const otherMe = await other.client.get('/api/auth/me');
    expect(otherMe.data.usage.food_scan.used).toBe(0);

    const cacheRows = await dbQuery('SELECT barcode FROM food_products WHERE barcode = $1', [NUTELLA]);
    expect(cacheRows.length).toBe(1);
  });
});

describe('scan visage (upload chiffré, consentement, propriété, quota)', () => {
  it('refuse un scan sans consentement visage explicite (contrôle serveur)', async () => {
    const noConsent = await registerUserWithProfile('face-noconsent', { consentFace: false });
    const { dataUrl } = await makeJpegDataUrl();
    const res = await noConsent.client.post('/api/scan/face', facePayload(dataUrl));
    expect(res.status).toBe(403);
    expect(res.data.error).toMatch(/Consentement requis/i);
    const scans = await noConsent.client.get('/api/scan/face');
    expect(scans.data.scans.length).toBe(0);

    // Sans profil du tout : également refusé.
    const noProfile = await registerProUser('face-noprofile');
    const res2 = await noProfile.client.post('/api/scan/face', facePayload(dataUrl));
    expect(res2.status).toBe(403);
  });

  it('valide l’image, chiffre au repos, retire les EXIF, isole les fichiers et applique le quota', async () => {
    const owner = await registerUserWithProfile('face-owner');
    const other = await registerUserWithProfile('face-other');
    // Utilisateur distinct pour les requêtes invalides (chaque requête compte dans le limiteur de débit
    // de la route : 10 requêtes / 10 min / utilisateur). Ainsi le propriétaire ne consomme que 2 requêtes.
    const validator = await registerUserWithProfile('face-validator');
    const { dataUrl } = await makeJpegDataUrl();

    // ---- Validations (aucune ne doit créer de fichier ni consommer de quota) ----
    expect((await validator.client.post('/api/scan/face', facePayload(dataUrl, { faceDetected: false }))).status).toBe(400);
    expect((await validator.client.post('/api/scan/face', facePayload(dataUrl, { faceCount: 2 }))).status).toBe(400);
    const lowQuality = await validator.client.post('/api/scan/face', facePayload(dataUrl, { score: 20 }));
    expect(lowQuality.status).toBe(422);
    expect(lowQuality.data.error).toMatch(/Qualité de photo insuffisante/i);

    const small = await makeJpegDataUrl({ width: 200, height: 200 });
    const tooSmall = await validator.client.post('/api/scan/face', facePayload(small.dataUrl));
    expect(tooSmall.status).toBe(400);
    expect(tooSmall.data.error).toMatch(/trop petite/i);

    const gif = await validator.client.post('/api/scan/face', facePayload('data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='));
    expect(gif.status).toBe(400);
    expect(gif.data.error).toMatch(/Format d’image non accepté/i);

    const corrupt = await validator.client.post('/api/scan/face', facePayload(`data:image/jpeg;base64,${Buffer.alloc(900, 7).toString('base64')}`));
    expect(corrupt.status).toBe(400);
    expect(corrupt.data.error).toMatch(/illisible|corrompue/i);

    const missingRequired = await validator.client.post(
      '/api/scan/face',
      facePayload(dataUrl, { indicators: [indicator('evenness', 80), indicator('radiance', 70), indicator('redness', 65)] }),
    );
    expect(missingRequired.status).toBe(400);
    expect(missingRequired.data.error).toMatch(/incomplète/i);

    const unknownKey = await validator.client.post(
      '/api/scan/face',
      facePayload(dataUrl, {
        indicators: [indicator('evenness', 80), indicator('radiance', 70), indicator('redness', 65), indicator('texture', 70), indicator('magie', 50)],
      }),
    );
    expect(unknownKey.status).toBe(400);
    expect(unknownKey.data.error).toMatch(/Indicateur inconnu/i);

    const duplicate = await validator.client.post(
      '/api/scan/face',
      facePayload(dataUrl, {
        indicators: [indicator('evenness', 80), indicator('radiance', 70), indicator('redness', 65), indicator('texture', 70), indicator('evenness', 60)],
      }),
    );
    expect(duplicate.status).toBe(400);
    expect(duplicate.data.error).toMatch(/double/i);

    // Aucune de ces requêtes invalides n'a créé de fichier ni consommé de quota.
    expect((await dbQuery('SELECT id FROM files WHERE user_id = $1', [validator.user.id])).length).toBe(0);
    expect((await dbQuery('SELECT id FROM face_scans WHERE user_id = $1', [validator.user.id])).length).toBe(0);
    expect((await validator.client.get('/api/auth/me')).data.usage.face_scan.used).toBe(0);
    const validatorScans = await validator.client.get('/api/scan/face');
    expect(validatorScans.data.scans.length).toBe(0);

    // ---- Upload valide avec EXIF sensible ----
    const withExif = await makeJpegDataUrl({ width: 640, height: 640, withExif: true });
    expect(withExif.buffer.includes(Buffer.from('ITEST-EXIF-SECRET'))).toBe(true);

    // overallIndex envoyé = 74, mais le serveur recalcule : (82+74+68+77+60*0,7)/4,7 = 72,98 → 73.
    const up = await owner.client.post('/api/scan/face', facePayload(withExif.dataUrl, { overallIndex: 74 }));
    expect(up.status).toBe(201);
    const scan = up.data.scan;
    expect(scan.overall_index).toBe(73);
    expect(scan.image_file_id).toBeTruthy();
    expect(scan.thumb_file_id).toBeTruthy();
    expect(scan.imageUrl).toBe(`/api/files/${scan.image_file_id}`);
    expect(scan.thumbUrl).toBe(`/api/files/${scan.thumb_file_id}`);
    expect(scan.indicators.length).toBe(5);
    expect(scan.quality.score).toBe(76);

    // ---- Vérification du stockage au repos : octets chiffrés en base (files.enc_data) ----
    const files = await dbQuery<{ id: string; kind: string; storage_key: string; mime: string; size_bytes: number; enc_data: Buffer | null }>(
      'SELECT id, kind, storage_key, mime, size_bytes, enc_data FROM files WHERE user_id = $1 ORDER BY kind',
      [owner.user.id],
    );
    expect(files.length).toBe(2);
    const userDir = path.join(uploadsRoot(), owner.user.id);
    // Aucun fichier n'est écrit sur le disque local (non persistant sur Vercel) : tout est stocké en base.
    expect(fs.existsSync(userDir)).toBe(false);
    for (const f of files) {
      expect(f.mime).toBe('image/jpeg');
      // L'image principale normalisée (640×640) et sa vignette (320×320) sont non vides.
      expect(f.size_bytes).toBeGreaterThan(300);
      const raw = f.enc_data;
      expect(raw, `octets chiffrés en base pour ${f.kind}`).toBeTruthy();
      // Le contenu stocké est chiffré (AES-256-GCM) : ce n'est pas un JPEG lisible.
      expect(raw![0]).not.toBe(0xff);
      expect(raw![1]).not.toBe(0xd8);
      expect(raw!.includes(Buffer.from('JFIF'))).toBe(false);
      expect(raw!.includes(Buffer.from('ITEST-EXIF-SECRET'))).toBe(false);
      // Le texte chiffré a la même longueur que l'image normalisée ; IV et tag GCM restent en base.
      expect(raw!.length).toBe(f.size_bytes);
    }

    // ---- Téléchargement par le propriétaire : JPEG ré-encodé, EXIF supprimé ----
    const mainDl = await owner.client.getBinary(scan.imageUrl);
    expect(mainDl.status).toBe(200);
    expect(mainDl.headers.get('content-type')).toBe('image/jpeg');
    expect(mainDl.headers.get('cache-control')).toBe('private, no-store');
    expect(mainDl.headers.get('x-content-type-options')).toBe('nosniff');
    expect(mainDl.buffer[0]).toBe(0xff);
    expect(mainDl.buffer[1]).toBe(0xd8);
    expect(mainDl.buffer.includes(Buffer.from('ITEST-EXIF-SECRET'))).toBe(false);
    const mainMeta = await sharp(mainDl.buffer).metadata();
    expect(mainMeta.format).toBe('jpeg');
    expect(mainMeta.width).toBe(640);
    expect(mainMeta.height).toBe(640);
    expect(mainMeta.exif).toBeUndefined();

    const thumbDl = await owner.client.getBinary(scan.thumbUrl);
    expect(thumbDl.status).toBe(200);
    expect(thumbDl.headers.get('content-type')).toBe('image/jpeg');
    const thumbMeta = await sharp(thumbDl.buffer).metadata();
    expect(thumbMeta.format).toBe('jpeg');
    expect(thumbMeta.width).toBe(320);
    expect(thumbMeta.exif).toBeUndefined();

    // ---- Contrôle d'accès : un autre utilisateur ne peut ni voir ni supprimer ----
    const otherGetFile = await other.client.getBinary(scan.imageUrl);
    expect(otherGetFile.status).toBe(404);
    const otherGetThumb = await other.client.getBinary(scan.thumbUrl);
    expect(otherGetThumb.status).toBe(404);
    const otherDelete = await other.client.del(`/api/scan/face/${scan.id}`);
    expect(otherDelete.status).toBe(404);
    const otherList = await other.client.get('/api/scan/face');
    expect(otherList.data.scans.length).toBe(0);
    const anonFile = await new TestClient(BASE).getBinary(scan.imageUrl);
    expect(anonFile.status).toBe(401);
    const badId = await owner.client.get('/api/files/pas-un-uuid');
    expect(badId.status).toBe(400);
    // Le scan et les fichiers sont toujours là après la tentative de l'autre utilisateur.
    expect((await owner.client.get('/api/scan/face')).data.scans.length).toBe(1);

    // ---- Une seule photo par compte : le nouvel enregistrement remplace l'ancien ----
    // a) Un échec du nouvel enregistrement conserve intégralement l'ancien scan et son image.
    const failedReplace = await owner.client.post('/api/scan/face', facePayload(`data:image/jpeg;base64,${Buffer.alloc(900, 7).toString('base64')}`));
    expect(failedReplace.status).toBe(400);
    expect((await owner.client.get('/api/scan/face')).data.scans.length).toBe(1);
    expect((await owner.client.getBinary(scan.imageUrl)).status).toBe(200);

    // b) Remplacement réussi : même ligne face_scans (contrainte unique user_id), nouveaux fichiers,
    //    anciens fichiers supprimés APRÈS le commit, quota de première pose inchangé.
    const up2 = await owner.client.post('/api/scan/face', facePayload(withExif.dataUrl, { overallIndex: 60 }));
    expect(up2.status).toBe(201);
    expect(up2.data.replaced).toBe(true);
    const scan2 = up2.data.scan;
    expect(scan2.id).toBe(scan.id);
    expect(scan2.image_file_id).not.toBe(scan.image_file_id);
    expect(scan2.thumb_file_id).not.toBe(scan.thumb_file_id);
    const listAfterReplace = await owner.client.get('/api/scan/face');
    expect(listAfterReplace.data.scans.length).toBe(1);
    expect(listAfterReplace.data.scans[0].image_file_id).toBe(scan2.image_file_id);
    // Ancienne image et ancienne vignette ne sont plus accessibles ni stockées.
    expect((await owner.client.getBinary(scan.imageUrl)).status).toBe(404);
    expect((await owner.client.getBinary(scan.thumbUrl)).status).toBe(404);
    const filesAfterReplace = await dbQuery<{ id: string; kind: string; enc_data: Buffer | null }>(
      'SELECT id, kind, enc_data FROM files WHERE user_id = $1 ORDER BY kind',
      [owner.user.id],
    );
    expect(filesAfterReplace.length).toBe(2);
    expect(filesAfterReplace.map((f) => f.id).sort()).toEqual([scan2.image_file_id, scan2.thumb_file_id].sort());
    expect(filesAfterReplace.every((f) => !!f.enc_data && f.enc_data.length > 0)).toBe(true);
    // La nouvelle image est lisible et à jour.
    const newMainDl = await owner.client.getBinary(scan2.imageUrl);
    expect(newMainDl.status).toBe(200);
    expect(newMainDl.buffer[0]).toBe(0xff);
    expect(newMainDl.buffer[1]).toBe(0xd8);
    // Une seule ligne face_scans, et la contrainte unique refuse toute seconde ligne.
    expect((await dbQuery('SELECT id FROM face_scans WHERE user_id = $1', [owner.user.id])).length).toBe(1);
    await expect(
      dbQuery('INSERT INTO face_scans (user_id, image_file_id, overall_index) VALUES ($1, $2, 50)', [owner.user.id, scan2.image_file_id]),
    ).rejects.toThrow(/unique|duplicate|dupliqu/i);
    // Remplacer ne consomme pas un second quota : le plan BELLA Pro reste à 1/60.
    const me = await owner.client.get('/api/auth/me');
    expect(me.data.usage.face_scan).toEqual({ used: 1, limit: 60 });
    expect(me.data.usage.cosmetic_scan.used).toBe(0);

    // ---- Quota BELLA Pro (60 scans visage / 30 jours glissants) : refusé quand le quota est déjà consommé ----
    const quotaUser = await registerUserWithProfile('face-quota');
    await dbQuery(
      `INSERT INTO usage_events (user_id, kind) SELECT $1, 'face_scan' FROM generate_series(1, 60)`,
      [quotaUser.user.id],
    );
    const blocked = await quotaUser.client.post('/api/scan/face', facePayload(withExif.dataUrl));
    expect(blocked.status).toBe(429);
    expect(blocked.data.error).toMatch(/Quota atteint/i);
    expect((await dbQuery('SELECT id FROM face_scans WHERE user_id = $1', [quotaUser.user.id])).length).toBe(0);

    // ---- Suppression par le propriétaire : ligne, fichiers chiffrés en base ----
    const del = await owner.client.del(`/api/scan/face/${scan2.id}`);
    expect(del.status).toBe(200);
    expect(del.data.ok).toBe(true);
    const afterList = await owner.client.get('/api/scan/face');
    expect(afterList.data.scans.length).toBe(0);
    expect((await owner.client.getBinary(scan2.imageUrl)).status).toBe(404);
    expect((await dbQuery('SELECT id FROM files WHERE user_id = $1', [owner.user.id])).length).toBe(0);
    expect((await dbQuery('SELECT id FROM face_scans WHERE user_id = $1', [owner.user.id])).length).toBe(0);
    const leftovers = fs.existsSync(userDir) ? fs.readdirSync(userDir).filter((f) => f.endsWith('.enc')) : [];
    expect(leftovers.length).toBe(0);
    // Suppression idempotente : seconde tentative → 404.
    expect((await owner.client.del(`/api/scan/face/${scan2.id}`)).status).toBe(404);
  });
});
