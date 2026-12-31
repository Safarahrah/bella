import { describe, expect, it } from 'vitest';
import {
  UPCITEMDB_DAILY_LIMIT,
  UpcItemDbClient,
  friendlyUpcItemDbError,
  mapUpcItemDbItem,
  upcItemDbCacheKey,
  type UpcItemDbCacheEntry,
  type UpcItemDbCacheStore,
} from '@/lib/upcitemdb';
import { lookupCosmeticBarcodeOutcome, type Product } from '@/lib/products';
import type { ObfLookupResult } from '@/lib/obf';

const NOW = new Date('2026-01-15T10:00:00.000Z');
const CODE = '810141910225';

function memoryCache() {
  const map = new Map<string, UpcItemDbCacheEntry>();
  const store: UpcItemDbCacheStore & { map: Map<string, UpcItemDbCacheEntry> } = {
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

const ITEM = {
  upc: CODE,
  ean: CODE,
  title: 'Advanced Clinicals 10% Glycolic Acid Lactic Acid Exfoliating Body Cream 16 oz (454 g)',
  brand: 'Advanced Clinicals',
  description: 'Aqua, Glycolic Acid, Lactic Acid, Parfum — description à ne jamais analyser',
  images: ['https://example.invalid/photo.jpg'],
  offers: [{ price: 12, link: 'https://example.invalid/offer' }],
};

describe('mapping UPCitemdb (title + brand uniquement)', () => {
  it('extrait uniquement le titre et la marque, jamais la description ni les autres champs', () => {
    const id = mapUpcItemDbItem(ITEM, CODE);
    expect(id).toEqual({
      code: CODE,
      name: ITEM.title,
      brand: 'Advanced Clinicals',
      source: 'upcitemdb',
      sourceLabel: 'UPCitemdb',
      sourceUrl: null,
    });
    const serialized = JSON.stringify(id);
    expect(serialized).not.toMatch(/Glycolic Acid, Lactic Acid, Parfum|description|images|offers|example\.invalid/i);
  });

  it('normalise les textes, vide une marque absente ou « N/A » et refuse un article sans titre', () => {
    const id = mapUpcItemDbItem({ title: '  Crème   visage  ', brand: ' N/A ' }, ' 8101-4191 0225 ');
    expect(id).toMatchObject({ code: CODE, name: 'Crème visage', brand: '' });
    expect(mapUpcItemDbItem({ title: 'Sans marque', brand: 'unknown' }, CODE)?.brand).toBe('');
    expect(mapUpcItemDbItem({ title: 'Sans marque', brand: 42 }, CODE)?.brand).toBe('');
    expect(mapUpcItemDbItem({ description: 'Uniquement une description' }, CODE)).toBeNull();
    expect(mapUpcItemDbItem({ title: '   ' }, CODE)).toBeNull();
    expect(mapUpcItemDbItem(null, CODE)).toBeNull();
    expect(mapUpcItemDbItem('texte', CODE)).toBeNull();
  });

  it('expose la limite gratuite et des messages d’erreur qui ne disent jamais « introuvable »', () => {
    expect(UPCITEMDB_DAILY_LIMIT).toBe(100);
    for (const kind of ['rate_limited', 'timeout', 'invalid_json', 'network', 'invalid_code', 'http'] as const) {
      const msg = friendlyUpcItemDbError(kind, 503);
      expect(msg.length).toBeGreaterThan(20);
      expect(msg).not.toMatch(/introuvable/i);
    }
    expect(friendlyUpcItemDbError('rate_limited')).toMatch(/100/);
  });
});

describe('UpcItemDbClient — cache, quota et erreurs', () => {
  function client(fetchImpl: typeof fetch, cache = memoryCache()) {
    return {
      upc: new UpcItemDbClient({ fetchImpl, cache, now: () => NOW, timeoutMs: 50, baseUrl: 'https://upc.test/prod/trial/' }),
      cache,
    };
  }

  it('appelle l’endpoint trial avec le code en texte et le User-Agent, puis met en cache titre + marque seulement', async () => {
    let calls = 0;
    const seen: Array<{ url: string; ua: string | null }> = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls += 1;
      const headers = new Headers(init?.headers);
      seen.push({ url, ua: headers.get('User-Agent') });
      return jsonResponse({ code: 'OK', total: 1, items: [ITEM] }, 200);
    }) as unknown as typeof fetch;
    const { upc, cache } = client(fetchImpl);
    const c2 = new UpcItemDbClient({ fetchImpl, cache, now: () => NOW, timeoutMs: 50, baseUrl: 'https://upc.test/prod/trial', userAgent: 'BELLA/1.0 (contact: privacy@example.org)' });

    const first = await c2.lookup(CODE);
    expect(first.status).toBe('identified');
    if (first.status === 'identified') {
      expect(first.source).toBe('upcitemdb');
      expect(first.product.name).toBe(ITEM.title);
      expect(first.product.brand).toBe('Advanced Clinicals');
      expect(JSON.stringify(first)).not.toMatch(/Glycolic Acid, Lactic Acid, Parfum|example\.invalid/);
    }
    expect(seen[0].url).toBe(`https://upc.test/prod/trial/lookup?upc=${CODE}`);
    expect(seen[0].ua).toBe('BELLA/1.0 (contact: privacy@example.org)');
    const entry = cache.map.get(upcItemDbCacheKey(CODE));
    expect(entry?.status).toBe('hit');
    expect(entry?.payload).toEqual({ title: ITEM.title, brand: 'Advanced Clinicals' });
    expect(JSON.stringify(entry?.payload)).not.toMatch(/description|images|offers|Parfum/i);
    expect(entry?.expiresAt).toBe(new Date(NOW.getTime() + 30 * 86400_000).toISOString());

    // Deuxième appel : servi par le cache, aucun nouvel appel réseau.
    const second = await c2.lookup(CODE);
    expect(second.status).toBe('identified');
    if (second.status === 'identified') {
      expect(second.source).toBe('cache');
      expect(second.product.brand).toBe('Advanced Clinicals');
    }
    expect(calls).toBe(1);
    expect((await upc.lookup(CODE)).status).toBe('identified');
    expect(calls).toBe(1);
  });

  it('traite une réponse valide sans article comme une absence mise en cache 24 h', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return jsonResponse({ code: 'OK', total: 0, items: [] }, 200);
    }) as unknown as typeof fetch;
    const { upc, cache } = client(fetchImpl);
    const first = await upc.lookup(CODE);
    expect(first.status).toBe('not_found');
    if (first.status === 'not_found') expect(first.source).toBe('upcitemdb');
    const entry = cache.map.get(upcItemDbCacheKey(CODE));
    expect(entry?.status).toBe('miss');
    expect(entry?.expiresAt).toBe(new Date(NOW.getTime() + 24 * 3600_000).toISOString());

    const second = await upc.lookup(CODE);
    expect(second.status).toBe('not_found');
    if (second.status === 'not_found') expect(second.source).toBe('cache');
    expect(calls).toBe(1);
  });

  it('gère HTTP 429 et une limite atteinte sans les mettre en cache et sans les confondre avec une absence', async () => {
    let calls = 0;
    let mode: '429' | 'exceed' | 'ok' = '429';
    const fetchImpl = (async () => {
      calls += 1;
      if (mode === '429') return jsonResponse({ code: 'EXCEED_LIMIT', message: 'too many' }, 429, { 'retry-after': '3600' });
      if (mode === 'exceed') return jsonResponse({ code: 'EXCEED_LIMIT', message: 'daily limit' }, 200);
      return jsonResponse({ code: 'OK', total: 1, items: [ITEM] }, 200);
    }) as unknown as typeof fetch;
    const { upc, cache } = client(fetchImpl);

    const r429 = await upc.lookup(CODE);
    expect(r429.status).toBe('error');
    if (r429.status === 'error') {
      expect(r429.errorKind).toBe('rate_limited');
      expect(r429.httpStatus).toBe(429);
      expect(r429.message).toMatch(/limite/i);
      expect(r429.message).not.toMatch(/introuvable/i);
      expect(r429.cached).toBe(false);
    }
    expect(cache.map.size).toBe(0);

    mode = 'exceed';
    const rExceed = await upc.lookup(CODE);
    expect(rExceed.status === 'error' && rExceed.errorKind === 'rate_limited').toBe(true);
    expect(cache.map.size).toBe(0);

    // Une fois la limite retombée, un nouvel essai aboutit (aucune erreur n'était en cache).
    mode = 'ok';
    const rOk = await upc.lookup(CODE);
    expect(rOk.status).toBe('identified');
    expect(calls).toBe(3);
  });

  it('gère timeout, réseau, JSON invalide, HTTP 5xx, réponse incohérente et requête invalide sans rien mettre en cache', async () => {
    const timeout = (async () => {
      const e = new Error('timeout');
      e.name = 'TimeoutError';
      throw e;
    }) as unknown as typeof fetch;
    const tc = client(timeout);
    const t = await tc.upc.lookup(CODE);
    expect(t.status === 'error' && t.errorKind === 'timeout').toBe(true);
    expect(tc.cache.map.size).toBe(0);

    const offline = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    const nc = client(offline);
    const n = await nc.upc.lookup(CODE);
    expect(n.status === 'error' && n.errorKind === 'network').toBe(true);
    expect(nc.cache.map.size).toBe(0);

    const badJson = (async () => new Response('{pas du json', { status: 200 })) as unknown as typeof fetch;
    const jc = client(badJson);
    const j = await jc.upc.lookup(CODE);
    expect(j.status === 'error' && j.errorKind === 'invalid_json').toBe(true);
    expect(jc.cache.map.size).toBe(0);

    const http503 = (async () => new Response('Service unavailable', { status: 503 })) as unknown as typeof fetch;
    const hc = client(http503);
    const h = await hc.upc.lookup(CODE);
    expect(h.status === 'error' && h.errorKind === 'http' && h.httpStatus === 503).toBe(true);
    expect(hc.cache.map.size).toBe(0);

    const incoherent = (async () => jsonResponse({ code: 'OK', total: 2, items: [] }, 200)) as unknown as typeof fetch;
    const ic = client(incoherent);
    const inc = await ic.upc.lookup(CODE);
    expect(inc.status === 'error' && inc.errorKind === 'invalid_json').toBe(true);
    expect(ic.cache.map.size).toBe(0);

    const badCode = (async () => jsonResponse({ code: 'INVALID_QUERY', message: 'invalid' }, 400)) as unknown as typeof fetch;
    const bc = client(badCode);
    const bad = await bc.upc.lookup(CODE);
    expect(bad.status === 'error' && bad.errorKind === 'invalid_code').toBe(true);
    expect(bc.cache.map.size).toBe(0);

    const noTitle = (async () => jsonResponse({ code: 'OK', total: 1, items: [{ description: 'sans titre' }] }, 200)) as unknown as typeof fetch;
    const wt = client(noTitle);
    const w = await wt.upc.lookup(CODE);
    expect(w.status === 'error' && w.errorKind === 'invalid_json').toBe(true);
    expect(wt.cache.map.size).toBe(0);
  });

  it('refuse un code invalide sans appel réseau et ignore une entrée de cache inexploitable', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return jsonResponse({ code: 'OK', total: 0, items: [] }, 200);
    }) as unknown as typeof fetch;
    const { upc, cache } = client(fetchImpl);
    const bad = await upc.lookup('!!');
    expect(bad.status === 'error' && bad.errorKind === 'invalid_code').toBe(true);
    expect(calls).toBe(0);

    cache.map.set(upcItemDbCacheKey(CODE), {
      cacheKey: upcItemDbCacheKey(CODE), query: CODE, status: 'hit', httpStatus: 200, payload: { description: 'inutilisable' },
      fetchedAt: NOW.toISOString(), expiresAt: new Date(NOW.getTime() + 600_000).toISOString(),
    });
    const res = await upc.lookup(CODE);
    expect(res.status).toBe('not_found');
    expect(calls).toBe(1);
  });
});

describe('chaîne de recherche cosmétique : local → Open Beauty Facts → UPCitemdb', () => {
  const localProduct = {
    id: '11111111-1111-4111-8111-111111111111',
    barcode: CODE,
    name: 'Produit local',
    brand: 'BELLA',
    category: 'moisturizer',
    routine_step: 'Hydratant',
    product_type: 'Soin hydratant',
    inci_text: 'Aqua, Glycerin, Niacinamide, Ceramide NP, Panthenol, Squalane, Phenoxyethanol',
    image_url: null,
    source: 'manual',
    source_url: null,
  } as Product;

  function obfResult(partial: Partial<ObfLookupResult> & { status: ObfLookupResult['status'] }): ObfLookupResult {
    return partial as ObfLookupResult;
  }
  function fakeObf(res: ObfLookupResult) {
    let calls = 0;
    return {
      client: { lookupProduct: async () => { calls += 1; return res; } },
      calls: () => calls,
    };
  }
  function fakeUpc(res: Awaited<ReturnType<UpcItemDbClient['lookup']>>) {
    let calls = 0;
    return {
      client: { lookup: async () => { calls += 1; return res; } },
      calls: () => calls,
    };
  }
  const obfNotFound: ObfLookupResult = {
    status: 'not_found', code: CODE, source: 'open_beauty_facts', message: 'Produit introuvable dans Open Beauty Facts.',
    fetchedAt: NOW.toISOString(), expiresAt: NOW.toISOString(),
  };
  const obfError: ObfLookupResult = {
    status: 'error', code: CODE, source: 'open_beauty_facts', errorKind: 'network', httpStatus: null,
    message: 'Open Beauty Facts est momentanément injoignable.', cached: false,
  };
  const upcIdentified: Awaited<ReturnType<UpcItemDbClient['lookup']>> = {
    status: 'identified', code: CODE, source: 'upcitemdb', fetchedAt: NOW.toISOString(), expiresAt: NOW.toISOString(),
    product: { code: CODE, name: ITEM.title, brand: 'Advanced Clinicals', source: 'upcitemdb', sourceLabel: 'UPCitemdb', sourceUrl: null },
  };
  const upcNotFound: Awaited<ReturnType<UpcItemDbClient['lookup']>> = {
    status: 'not_found', code: CODE, source: 'upcitemdb', message: 'Produit absent d’UPCitemdb.',
    fetchedAt: NOW.toISOString(), expiresAt: NOW.toISOString(),
  };
  const upcRateLimited: Awaited<ReturnType<UpcItemDbClient['lookup']>> = {
    status: 'error', code: CODE, source: 'upcitemdb', errorKind: 'rate_limited', httpStatus: 429,
    message: friendlyUpcItemDbError('rate_limited'), cached: false,
  };
  const opts = (obf: ObfLookupResult, upc: Awaited<ReturnType<UpcItemDbClient['lookup']>>, existing: Product | null = null) => {
    const o = fakeObf(obf);
    const u = fakeUpc(upc);
    return {
      options: { client: o.client, upcClient: u.client, getExisting: async () => existing, recordSync: false },
      obfCalls: o.calls,
      upcCalls: u.calls,
    };
  };

  it('s’arrête à la fiche locale avec INCI complète sans aucun appel réseau', async () => {
    const { options, obfCalls, upcCalls } = opts(obfNotFound, upcIdentified, localProduct);
    const out = await lookupCosmeticBarcodeOutcome(CODE, options);
    expect(out.status).toBe('found');
    if (out.status === 'found') expect(out.notice).toMatch(/catalogue local/i);
    expect(obfCalls()).toBe(0);
    expect(upcCalls()).toBe(0);
  });

  it('s’arrête à Open Beauty Facts quand une fiche existe (même sans INCI) sans appeler UPCitemdb', async () => {
    const obfNoInci: ObfLookupResult = {
      status: 'found', code: CODE, source: 'open_beauty_facts', fetchedAt: NOW.toISOString(), expiresAt: NOW.toISOString(),
      product: {
        code: CODE, name: 'Fiche OBF sans composition', brand: 'Marque OBF', category: 'other', routineStep: 'Soin', productType: 'Soin',
        inciText: '', imageUrl: null, photoUrls: [], obfCategories: '', categoriesTags: [], labels: [], countries: [], quantity: '',
        completeness: 20, dataStatus: 'missing_inci', sourceId: CODE, sourceUrl: `https://world.openbeautyfacts.org/product/${CODE}`,
        lastModified: null, priority: false, raw: {},
      },
    };
    const { options, upcCalls } = opts(obfNoInci, upcIdentified);
    const out = await lookupCosmeticBarcodeOutcome(CODE, options);
    expect(out.status).toBe('incomplete');
    if (out.status === 'incomplete') expect(out.notice).toMatch(/Produit identifié/i);
    expect(upcCalls()).toBe(0);
  });

  it('utilise UPCitemdb en dernier recours quand Open Beauty Facts ne connaît pas le produit', async () => {
    const { options, obfCalls, upcCalls } = opts(obfNotFound, upcIdentified);
    const out = await lookupCosmeticBarcodeOutcome(CODE, options);
    expect(out.status).toBe('identified');
    if (out.status === 'identified') {
      expect(out).toMatchObject({ barcode: CODE, name: ITEM.title, brand: 'Advanced Clinicals', source: 'upcitemdb', sourceLabel: 'UPCitemdb' });
      expect(out.notice).toMatch(/INCI/);
    }
    expect(obfCalls()).toBe(1);
    expect(upcCalls()).toBe(1);
  });

  it('utilise aussi UPCitemdb quand Open Beauty Facts est en erreur, sans masquer l’erreur si UPCitemdb échoue', async () => {
    const ok = await lookupCosmeticBarcodeOutcome(CODE, opts(obfError, upcIdentified).options);
    expect(ok.status).toBe('identified');

    const err = await lookupCosmeticBarcodeOutcome(CODE, opts(obfError, upcNotFound).options);
    // OBF en erreur + absence UPCitemdb : ce n'est PAS une absence globale.
    expect(err.status).toBe('error');
    if (err.status === 'error') {
      expect(err.message).toMatch(/Open Beauty Facts/i);
      expect(err.message).not.toMatch(/introuvable/i);
    }
  });

  it('ne renvoie « introuvable » que si Open Beauty Facts ET UPCitemdb répondent une absence valide', async () => {
    const out = await lookupCosmeticBarcodeOutcome(CODE, opts(obfNotFound, upcNotFound).options);
    expect(out.status).toBe('not_found');
    if (out.status === 'not_found') expect(out.message).toMatch(/introuvable/i);
  });

  it('une limite UPCitemdb atteinte est une erreur explicite, jamais « produit introuvable »', async () => {
    const out = await lookupCosmeticBarcodeOutcome(CODE, opts(obfNotFound, upcRateLimited).options);
    expect(out.status).toBe('error');
    if (out.status === 'error') {
      expect(out.kind).toBe('rate_limited');
      expect(out.httpStatus).toBe(429);
      expect(out.upcSource).toBe('upcitemdb');
      expect(out.message).toMatch(/limite/i);
      expect(out.message).not.toMatch(/introuvable/i);
    }
  });
});
