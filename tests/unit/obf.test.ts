import { describe, expect, it } from 'vitest';
import {
  ObfClient,
  OBF_FALLBACK_NAME,
  OBF_LICENSE_NOTE,
  findDuplicateProduct,
  friendlyObfError,
  mapObfProduct,
  mapObfSearchProducts,
  mergeObfIntoExisting,
  missingProductFields,
  normalizeBarcode,
  searchCacheKey,
  type ObfCacheEntry,
  type ObfCacheStore,
  type ObfProductRaw,
} from '@/lib/obf';

const NOW = new Date('2026-01-15T10:00:00.000Z');

function memoryCache() {
  const map = new Map<string, ObfCacheEntry>();
  const store: ObfCacheStore & { map: Map<string, ObfCacheEntry> } = {
    map,
    async get(key, now) {
      const e = map.get(key);
      if (!e) return null;
      return new Date(e.expiresAt).getTime() > now.getTime() ? e : null;
    },
    async set(entry) {
      map.set(entry.cacheKey, entry);
    },
  };
  return store;
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const RAW: ObfProductRaw = {
  code: '3017620422003',
  product_name: 'English Name',
  product_name_fr: 'Gel nettoyant doux visage',
  brands: 'BellaLab, Autre Marque',
  categories: 'Soins du visage, Nettoyants visage',
  categories_tags: ['fr:soins-du-visage', 'fr:nettoyants-visage'],
  ingredients_text: 'Aqua, Glycerin, Niacinamide, Parfum',
  ingredients_text_fr: 'Aqua, Glycerin, Niacinamide, Parfum',
  image_front_url: 'https://images.openbeautyfacts.org/front.jpg',
  quantity: '200 ml',
  labels: 'Vegan, Testé dermatologiquement',
  countries_tags: ['en:france', 'en:belgium'],
  last_modified_t: 1700000000,
};

describe('mapping Open Beauty Facts', () => {
  it('mappe une fiche brute sans rien inventer (nom FR, INCI FR, marque, photos, complétude)', () => {
    const p = mapObfProduct(RAW);
    expect(p.code).toBe('3017620422003');
    expect(p.name).toBe('Gel nettoyant doux visage');
    expect(p.brand).toBe('BellaLab');
    expect(p.inciText).toBe('Aqua, Glycerin, Niacinamide, Parfum');
    expect(p.category).toBe('cleanser');
    expect(p.priority).toBe(true);
    expect(p.dataStatus).toBe('complete');
    expect(p.completeness).toBe(100);
    expect(p.photoUrls).toEqual(['https://images.openbeautyfacts.org/front.jpg']);
    expect(p.imageUrl).toBe('https://images.openbeautyfacts.org/front.jpg');
    expect(p.labels).toEqual(['Vegan', 'Testé dermatologiquement']);
    expect(p.countries).toEqual(['france', 'belgium']);
    expect(p.quantity).toBe('200 ml');
    expect(p.sourceId).toBe('3017620422003');
    expect(p.sourceUrl).toContain('/product/3017620422003');
    expect(p.lastModified).toBe(new Date(1700000000 * 1000).toISOString());
    expect(p.raw.product_name_fr).toBe('Gel nettoyant doux visage');
    // Les champs bruts non demandés ne sont pas recopiés
    expect(p.raw.completeness).toBeUndefined();
  });

  it('gère les fiches incomplètes : nom de repli, marque ou INCI absentes, statut missing_inci', () => {
    const noInci = mapObfProduct({ code: '1234567890123', product_name: 'Baume mystère', brands: 'X' });
    expect(noInci.inciText).toBe('');
    expect(noInci.dataStatus).toBe('missing_inci');
    expect(noInci.completeness).toBeLessThan(50);
    expect(noInci.imageUrl).toBeNull();
    expect(noInci.sourceUrl).toContain('/product/1234567890123');

    const empty = mapObfProduct({}, '0009998887776');
    expect(empty.name).toBe(OBF_FALLBACK_NAME);
    expect(empty.code).toBe('0009998887776');
    expect(empty.brand).toBe('');
    expect(empty.dataStatus).toBe('missing_inci');
    expect(empty.priority).toBe(false);

    const partial = mapObfProduct({ code: '1112223334445', product_name: 'Lait corporel', ingredients_text: 'Aqua, Glycerin, Paraffinum Liquidum, Cetearyl Alcohol' });
    expect(partial.dataStatus).toBe('partial');
    const lotion = mapObfProduct({ code: '1112223334446', product_name: 'Lotion hydratante corps', ingredients_text: 'Aqua, Glycerin, Cetearyl Alcohol, Panthenol, Squalane' });
    expect(lotion.category).toBe('moisturizer');
    expect(lotion.priority).toBe(true);
  });

  it('trie et déduplique les résultats de recherche (priorité peau/visage/corps/hygiène puis complétude)', () => {
    const mapped = mapObfSearchProducts([
      { code: '1111111111111', product_name: 'Vernis à ongles rouge', brands: 'X', ingredients_text: 'Aqua, Glycerin, Parfum, Alcohol Denat.' },
      { code: '2222222222222', product_name: 'Crème hydratante visage', brands: 'Y', ingredients_text: 'Aqua, Glycerin, Niacinamide, Ceramide NP, Panthenol, Squalane' },
      { code: '2222222222222', product_name: 'Doublon', brands: 'Y' },
      { code: '', product_name: 'Sans code' },
      { code: '3333333333333', product_name: 'Gel nettoyant visage', brands: 'Z', ingredients_text: 'Aqua, Glycerin, Coco-Glucoside, Panthenol, Citric Acid' },
      null,
      'texte',
      { code: '4444444444444' },
    ]);
    expect(mapped.products.map((p) => p.code)).not.toContain('2222222222222'.repeat(2));
    expect(new Set(mapped.products.map((p) => p.code)).size).toBe(mapped.products.length);
    const idxFace = mapped.products.findIndex((p) => p.code === '2222222222222');
    const idxShampoo = mapped.products.findIndex((p) => p.code === '1111111111111');
    expect(idxFace).toBeGreaterThanOrEqual(0);
    if (idxShampoo >= 0) expect(idxFace).toBeLessThan(idxShampoo);
    expect(mapped.products.some((p) => p.name === OBF_FALLBACK_NAME && !p.inciText)).toBe(false);
    expect(mapObfSearchProducts(null).products).toEqual([]);
    expect(mapObfSearchProducts([RAW, { ...RAW, code: '3017620422004' }], 1).products.length).toBe(1);
  });

  it('normalise les codes-barres, les clés de cache et les messages d’erreur', () => {
    expect(normalizeBarcode(' 3017-6204 22003 ')).toBe('3017620422003');
    const k1 = searchCacheKey({ q: '  Crème  ', brand: 'CeraVe', category: 'moisturizer', page: 2, pageSize: 12 });
    const k2 = searchCacheKey({ q: 'crème', brand: 'cerave', category: 'MOISTURIZER', page: 2, pageSize: 12 });
    expect(k1.cacheKey).toBe(k2.cacheKey);
    expect(k1.cacheKey.startsWith('search:')).toBe(true);
    expect(searchCacheKey({ q: 'a' }).cacheKey).not.toBe(searchCacheKey({ q: 'b' }).cacheKey);
    expect(friendlyObfError('rate_limited')).toMatch(/limite temporairement/i);
    expect(friendlyObfError('timeout')).toMatch(/répondu à temps/i);
    expect(friendlyObfError('network')).toMatch(/injoignable/i);
    expect(friendlyObfError('http', 503)).toMatch(/503/);
    expect(OBF_LICENSE_NOTE).toMatch(/ODbL/);
  });
});

describe('ObfClient — cache et gestion des erreurs', () => {
  function client(fetchImpl: typeof fetch, cache = memoryCache()) {
    return {
      obf: new ObfClient({ fetchImpl, cache, now: () => NOW, timeoutMs: 50, baseUrl: 'https://obf.test' }),
      cache,
    };
  }

  it('traite HTTP 404 + {status:0} comme une absence mise en cache (pas une panne)', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return jsonResponse({ status: 0, status_verbose: 'product not found' }, 404);
    }) as unknown as typeof fetch;
    const { obf, cache } = client(fetchImpl);

    const first = await obf.lookupProduct('3017620422003');
    expect(first.status).toBe('not_found');
    if (first.status === 'not_found') expect(first.source).toBe('open_beauty_facts');
    const entry = cache.map.get('product:3017620422003');
    expect(entry?.status).toBe('miss');
    expect(entry?.expiresAt).toBe(new Date(NOW.getTime() + 24 * 3600_000).toISOString());

    const second = await obf.lookupProduct('3017620422003');
    expect(second.status).toBe('not_found');
    if (second.status === 'not_found') expect(second.source).toBe('cache');
    expect(calls).toBe(1);
  });

  it('traite HTTP 200 avec status 0 et HTTP 404 non JSON comme une absence', async () => {
    let calls = 0;
    const fetchImpl = (async (url: string) => {
      calls += 1;
      if (url.includes('/1.json') || url.includes('/111111.json')) return jsonResponse({ status: 0 }, 200);
      return new Response('<html>not found</html>', { status: 404, headers: { 'content-type': 'text/html' } });
    }) as unknown as typeof fetch;
    const { obf } = client(fetchImpl);
    expect((await obf.lookupProduct('111111')).status).toBe('not_found');
    expect((await obf.lookupProduct('222222')).status).toBe('not_found');
    expect(calls).toBe(2);
  });

  it('renvoie un produit mappé puis sert les appels suivants depuis le cache (TTL 7 jours)', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return jsonResponse({ status: 1, product: RAW }, 200);
    }) as unknown as typeof fetch;
    const { obf, cache } = client(fetchImpl);

    const first = await obf.lookupProduct('3017620422003');
    expect(first.status).toBe('found');
    if (first.status === 'found') {
      expect(first.source).toBe('open_beauty_facts');
      expect(first.product.name).toBe('Gel nettoyant doux visage');
    }
    const entry = cache.map.get('product:3017620422003');
    expect(entry?.status).toBe('hit');
    expect(entry?.expiresAt).toBe(new Date(NOW.getTime() + 7 * 86400_000).toISOString());

    const second = await obf.lookupProduct('3017620422003');
    expect(second.status).toBe('found');
    if (second.status === 'found') {
      expect(second.source).toBe('cache');
      expect(second.product.brand).toBe('BellaLab');
    }
    expect(calls).toBe(1);
  });

  it('gère HTTP 429 : erreur rate_limited NON mise en cache, nouvel essai possible', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return jsonResponse({ status: 'failure' }, 429, { 'retry-after': '60' });
    }) as unknown as typeof fetch;
    const { obf, cache } = client(fetchImpl);
    const first = await obf.lookupProduct('3017620422003');
    expect(first.status).toBe('error');
    if (first.status === 'error') {
      expect(first.errorKind).toBe('rate_limited');
      expect(first.httpStatus).toBe(429);
      expect(first.message).toMatch(/limite temporairement/i);
      expect(first.source).toBe('open_beauty_facts');
      expect(first.cached).toBe(false);
    }
    expect(cache.map.get('product:3017620422003')).toBeUndefined();
    const second = await obf.lookupProduct('3017620422003');
    expect(second.status).toBe('error');
    if (second.status === 'error') {
      expect(second.source).toBe('open_beauty_facts');
      expect(second.cached).toBe(false);
    }
    expect(calls).toBe(2);
  });

  it('gère timeout, erreur réseau, JSON invalide et HTTP 5xx sans les mettre en cache', async () => {
    const timeout = (async () => {
      const e = new Error('The operation was aborted due to timeout');
      e.name = 'TimeoutError';
      throw e;
    }) as unknown as typeof fetch;
    const tc = client(timeout);
    const t = await tc.obf.lookupProduct('3000000000001');
    expect(t.status === 'error' && t.errorKind === 'timeout').toBe(true);
    expect(t.status === 'error' && t.cached === false).toBe(true);
    expect(tc.cache.map.size).toBe(0);

    const offline = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    const nc = client(offline);
    const n = await nc.obf.lookupProduct('3000000000002');
    expect(n.status === 'error' && n.errorKind === 'network').toBe(true);
    expect(nc.cache.map.size).toBe(0);

    const badJson = (async () => new Response('{pas du json', { status: 200 })) as unknown as typeof fetch;
    const jc = client(badJson);
    const j = await jc.obf.lookupProduct('3000000000003');
    expect(j.status === 'error' && j.errorKind === 'invalid_json').toBe(true);
    expect(jc.cache.map.size).toBe(0);

    const http503 = (async () => new Response('Service unavailable', { status: 503 })) as unknown as typeof fetch;
    const hc = client(http503);
    const h = await hc.obf.lookupProduct('3000000000004');
    expect(h.status === 'error' && h.errorKind === 'http' && h.httpStatus === 503).toBe(true);
    expect(hc.cache.map.size).toBe(0);
  });

  it('ignore une entrée d’erreur déjà présente dans le cache et retente l’API', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return jsonResponse({ status: 1, product: RAW }, 200);
    }) as unknown as typeof fetch;
    const cache = memoryCache();
    cache.map.set('product:3017620422003', {
      cacheKey: 'product:3017620422003', kind: 'product', query: '3017620422003', status: 'error', httpStatus: 503,
      payload: { errorKind: 'http' }, fetchedAt: NOW.toISOString(), expiresAt: new Date(NOW.getTime() + 600_000).toISOString(), lastError: 'ancienne erreur',
    });
    const obf = new ObfClient({ fetchImpl, cache, now: () => NOW, timeoutMs: 50, baseUrl: 'https://obf.test' });
    const res = await obf.lookupProduct('3017620422003');
    expect(res.status).toBe('found');
    if (res.status === 'found') expect(res.source).toBe('open_beauty_facts');
    expect(calls).toBe(1);
    expect(cache.map.get('product:3017620422003')?.status).toBe('hit');
  });

  it('envoie le User-Agent (application + contact), garde le code-barres en texte et n’accepte que status === 1', async () => {
    const seen: Array<{ url: string; ua: string | null }> = [];
    let reply: unknown = { status: 1, product: { ...RAW, code: '0036000053775' } };
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seen.push({ url, ua: headers.get('User-Agent') });
      return jsonResponse(reply, 200);
    }) as unknown as typeof fetch;
    const obf = new ObfClient({ fetchImpl, cache: memoryCache(), now: () => NOW, timeoutMs: 50, baseUrl: 'https://obf.test', userAgent: 'BELLA/1.0 (contact: privacy@example.org)' });

    // Code-barres à zéro initial conservé tel quel dans l'URL et dans le produit mappé.
    const found = await obf.lookupProduct('0036000053775');
    expect(found.status).toBe('found');
    if (found.status === 'found') {
      expect(found.code).toBe('0036000053775');
      expect(found.product.code).toBe('0036000053775');
    }
    expect(seen[0].url).toContain('/api/v2/product/0036000053775.json');
    expect(seen[0].ua).toBe('BELLA/1.0 (contact: privacy@example.org)');
    expect(seen[0].ua).toMatch(/^BELLA\/.+contact:/);

    // status 0 avec un product présent : ce n'est PAS un produit trouvé.
    reply = { status: 0, product: RAW };
    const zero = await obf.lookupProduct('0036000053776');
    expect(zero.status).toBe('not_found');

    // status 1 sans fiche produit : erreur de réponse, jamais « trouvé ».
    reply = { status: 1 };
    const incoherent = await obf.lookupProduct('0036000053777');
    expect(incoherent.status).toBe('error');
    if (incoherent.status === 'error') expect(incoherent.errorKind).toBe('invalid_json');
  });

  it('refuse un code-barres invalide sans appel réseau', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return jsonResponse({});
    }) as unknown as typeof fetch;
    const { obf } = client(fetchImpl);
    const res = await obf.lookupProduct('!!');
    expect(res.status).toBe('error');
    if (res.status === 'error') expect(res.errorKind).toBe('invalid_code');
    expect(calls).toBe(0);
  });

  it('recherche texte : résultats priorisés, cache de 24 h, absence en cache mais jamais les erreurs', async () => {
    let calls = 0;
    const fetchImpl = (async (url: string) => {
      calls += 1;
      if (url.includes('search_terms=inexistant')) return jsonResponse({ count: 0, products: [] }, 200);
      if (url.includes('search_terms=boom')) return jsonResponse({}, 500);
      return jsonResponse({ count: 2, page: 1, page_size: 12, products: [RAW, { code: '9999999999999', product_name: 'Crème visage nuit', brands: 'Y', ingredients_text: 'Aqua, Glycerin, Squalane, Ceramide NP' }] }, 200);
    }) as unknown as typeof fetch;
    const { obf } = client(fetchImpl);

    const empty = await obf.searchProducts({});
    expect(empty.status).toBe('ok');
    if (empty.status === 'ok') expect(empty.products).toEqual([]);
    expect(calls).toBe(0);

    const r1 = await obf.searchProducts({ q: 'crème visage', pageSize: 12 });
    expect(r1.status).toBe('ok');
    if (r1.status === 'ok') {
      expect(r1.source).toBe('open_beauty_facts');
      expect(r1.total).toBe(2);
      expect(r1.products.length).toBe(2);
      expect(r1.products[0].priority).toBe(true);
    }
    const r2 = await obf.searchProducts({ q: 'crème visage', pageSize: 12 });
    expect(r2.status === 'ok' && r2.source === 'cache').toBe(true);
    expect(calls).toBe(1);

    const miss = await obf.searchProducts({ q: 'inexistant' });
    expect(miss.status === 'ok' && miss.products.length === 0).toBe(true);
    const miss2 = await obf.searchProducts({ q: 'inexistant' });
    expect(miss2.status === 'ok' && miss2.source === 'cache' && miss2.products.length === 0).toBe(true);
    expect(calls).toBe(2);

    const err = await obf.searchProducts({ q: 'boom' });
    expect(err.status === 'error' && err.errorKind === 'http').toBe(true);
    const err2 = await obf.searchProducts({ q: 'boom' });
    expect(err2.status === 'error' && err2.source === 'open_beauty_facts' && err2.cached === false).toBe(true);
    expect(calls).toBe(4);
  });
});

describe('fusion protégée, doublons et champs manquants', () => {
  const obf = mapObfProduct({
    code: '3017620422003',
    product_name_fr: 'Nouveau nom OBF',
    brands: 'Nouvelle Marque',
    categories: 'Nettoyants visage',
    ingredients_text_fr: 'Aqua, Glycerin, Ceramide NP, Squalane, Panthenol, Niacinamide',
    image_front_url: 'https://images.openbeautyfacts.org/new.jpg',
  });

  it('sans fiche existante, initialise tous les champs et la provenance', () => {
    const m = mergeObfIntoExisting(null, obf, NOW);
    expect(m.fields.name).toBe('Nouveau nom OBF');
    expect(m.fields.brand).toBe('Nouvelle Marque');
    expect(m.fields.category).toBe('cleanser');
    expect(m.fields.source).toBe('open_beauty_facts');
    expect(m.metadata.source_id).toBe('3017620422003');
    expect(m.metadata.last_synced_at).toBe(NOW.toISOString());
    expect(m.metadata.data_status).toBe('complete');
    expect(m.changedFields).toContain('name');
    expect(m.skippedFields).toEqual([]);
  });

  it('ne remplace JAMAIS un champ saisi ou vérifié manuellement (manual_fields) et actualise la provenance', () => {
    const existing = {
      name: 'Mon nom vérifié', brand: 'Ma marque', category: 'cleanser', routine_step: 'Nettoyant',
      product_type: 'Nettoyant doux', inci_text: 'Aqua, Glycerin, Niacinamide, Panthenol, Coco-Glucoside, Citric Acid',
      image_url: null, source: 'manual', source_url: null,
      manual_fields: ['name', 'brand', 'inci_text', 'image_url'], data_status: 'partial', source_id: 'old-id',
    };
    const m = mergeObfIntoExisting(existing, obf, NOW);
    expect(m.fields.name).toBe('Mon nom vérifié');
    expect(m.fields.brand).toBe('Ma marque');
    expect(m.fields.inci_text).toBe(existing.inci_text);
    expect(m.fields.image_url).toBeNull(); // valeur OBF non vide, mais champ protégé
    expect(m.fields.category).toBe('cleanser');
    expect(m.skippedFields).toEqual(expect.arrayContaining(['name', 'brand', 'inci_text', 'image_url']));
    expect(m.metadata.data_status).toBe('partial'); // manual_fields partiel, INCI présente
    expect(m.metadata.source_id).toBe('3017620422003');
    expect(m.metadata.last_synced_at).toBe(NOW.toISOString());
    expect(m.metadata.raw_source.code).toBe('3017620422003');
    expect(m.fields.source).toBe('manual');
  });

  it('protège tous les champs quand data_status = manual ou manual_fields contient « * »', () => {
    const existing = {
      name: 'Fiche manuelle', brand: 'Moi', category: 'moisturizer', routine_step: 'Hydratant', product_type: 'Crème',
      inci_text: 'Aqua, Glycerin, Ceramide NP, Panthenol, Squalane, Niacinamide', image_url: null,
      source: 'manual', source_url: null, manual_fields: ['*'], data_status: 'manual',
    };
    const m = mergeObfIntoExisting(existing, obf, NOW);
    expect(m.fields.name).toBe('Fiche manuelle');
    expect(m.fields.category).toBe('moisturizer');
    expect(m.fields.inci_text).toBe(existing.inci_text);
    expect(m.metadata.data_status).toBe('manual');
    expect(m.metadata.source_id).toBe('3017620422003');
    expect(m.changedFields).not.toEqual(expect.arrayContaining(['category', 'inci_text', 'name']));
  });

  it('une donnée OBF vide n’efface jamais une valeur locale et « other » ne dégrade pas la catégorie', () => {
    const partial = mapObfProduct({ code: '3017620422003', product_name_fr: 'Produit OBF sans détails' });
    const existing = {
      name: 'Fiche locale', brand: 'Marque locale', category: 'sunscreen', routine_step: 'Protection solaire',
      product_type: 'Solaire', inci_text: 'Aqua, Zinc Oxide, Titanium Dioxide, Glycerin, Tocopherol', image_url: 'https://img.local/p.jpg',
      source: 'open_beauty_facts', source_url: 'https://old', manual_fields: [], data_status: 'complete',
    };
    const m = mergeObfIntoExisting(existing, partial, NOW);
    expect(m.fields.brand).toBe('Marque locale');
    expect(m.fields.inci_text).toBe(existing.inci_text);
    expect(m.fields.image_url).toBe('https://img.local/p.jpg');
    expect(m.fields.category).toBe('sunscreen');
    expect(m.fields.name).toBe('Produit OBF sans détails');
    expect(m.fields.source_url).toBe(partial.sourceUrl);
  });

  it('détecte les doublons par code-barres, identifiant source puis nom + marque normalisés', () => {
    const products = [
      { id: 'p1', barcode: '3017620422003', source_id: '3017620422003', name: 'Crème Hydratante', brand: 'CeraVe' },
      { id: 'p2', barcode: null, source_id: 'SRC-42', name: 'Gel Doux', brand: 'Bella Lab' },
      { id: 'p3', barcode: null, source_id: null, name: 'Sérum Éclat', brand: 'Maison Test' },
    ];
    expect(findDuplicateProduct(products, { barcode: '3017-6204-22003', name: 'Autre', brand: 'Autre' })?.match).toBe('barcode');
    expect(findDuplicateProduct(products, { barcode: '9999999999999', sourceId: 'SRC-42', name: 'Autre', brand: 'Autre' })?.product.id).toBe('p2');
    expect(findDuplicateProduct(products, { barcode: null, name: 'serum eclat', brand: 'maison test' })?.product.id).toBe('p3');
    expect(findDuplicateProduct(products, { barcode: null, name: 'serum eclat', brand: 'autre maison' })).toBeNull();
    expect(findDuplicateProduct(products, { barcode: '3017620422003', name: 'x', brand: 'y' }, 'p1')).toBeNull();
    expect(findDuplicateProduct(products, { name: OBF_FALLBACK_NAME, brand: '' })).toBeNull();
  });

  it('liste honnêtement les informations manquantes d’une fiche', () => {
    const missing = missingProductFields({ name: 'Produit', brand: '', barcode: null, inci_text: '', image_url: null, category: 'other', source: 'open_beauty_facts', source_url: 'https://world.openbeautyfacts.org/product/123' });
    expect(missing.map((m) => m.field)).toEqual(['brand', 'barcode', 'inci_text', 'image_url', 'category']);
    expect(missingProductFields({ name: 'Complet', brand: 'Marque', barcode: '123', inci_text: 'Aqua, Glycerin, Panthenol', image_url: 'https://img', category: 'cleanser', source: 'open_beauty_facts', source_url: 'https://source' })).toEqual([]);
  });
});
