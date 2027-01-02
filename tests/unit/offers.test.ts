import { describe, expect, it, vi } from 'vitest';
import {
  loadOfficialOffers,
  normalizeOfferBarcode,
  offerViewFor,
  offersByBarcode,
  selectBestOffers,
  validateOfficialOffer,
  type ResolvedOffer,
} from '@/lib/offers';

const RAW = {
  barcode: '3606000537750',
  retailer: 'Pharmacie Officielle',
  priceCad: 19.99,
  currency: 'CAD',
  url: 'https://pharmacie.example/produit/3606000537750',
  affiliate: true,
  updatedAt: '2027-01-15T08:00:00Z',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('offres officielles — validation stricte', () => {
  it('accepte une offre CAD complète et normalise le code-barres', () => {
    const offer = validateOfficialOffer({ ...RAW, barcode: '3606 0005 37750' });
    expect(offer).toEqual({
      barcode: '3606000537750',
      retailer: 'Pharmacie Officielle',
      priceCad: 19.99,
      currency: 'CAD',
      url: 'https://pharmacie.example/produit/3606000537750',
      affiliate: true,
      updatedAt: '2027-01-15T08:00:00.000Z',
    });
  });

  it('accepte price + currency CAD, lie l’offre par ean et arrondit au centime', () => {
    const offer = validateOfficialOffer({
      ean: '3606000537750',
      merchant: 'Boutique Officielle',
      price: '24.555',
      currency: 'cad',
      link: 'https://boutique.example/p/1',
      affiliate: false,
      updated_at: '2027-02-01',
    });
    expect(offer?.priceCad).toBe(24.56);
    expect(offer?.affiliate).toBe(false);
    expect(offer?.currency).toBe('CAD');
    expect(offer?.retailer).toBe('Boutique Officielle');
  });

  it('refuse toute devise autre que CAD, tout prix absent/invalide et toute conversion implicite', () => {
    expect(validateOfficialOffer({ ...RAW, currency: 'EUR' })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, currency: 'USD' })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, priceCad: undefined, price: 19.99, currency: 'USD' })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, priceCad: undefined, price: 19.99, currency: undefined })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, priceCad: 0 })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, priceCad: -5 })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, priceCad: 'abc' })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, priceCad: Number.NaN })).toBeNull();
  });

  it('refuse les liens non https, les affiliés non explicites, les dates invalides et les ruptures de stock', () => {
    expect(validateOfficialOffer({ ...RAW, url: 'http://pharmacie.example/p' })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, url: 'javascript:alert(1)' })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, url: '' })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, affiliate: 'true' })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, affiliate: undefined })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, updatedAt: 'pas-une-date' })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, updatedAt: undefined })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, inStock: false })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, barcode: '12' })).toBeNull();
    expect(validateOfficialOffer({ ...RAW, retailer: '   ' })).toBeNull();
  });

  it('ne conserve que l’offre la moins chère par code-barres', () => {
    const base = validateOfficialOffer(RAW)!;
    const best = selectBestOffers([
      { ...base, retailer: 'Cher', priceCad: 30 },
      { ...base, retailer: 'Moins cher', priceCad: 22.5 },
      { ...base, barcode: '8906005274106', retailer: 'Autre produit', priceCad: 10 },
    ]);
    expect(best).toHaveLength(2);
    expect(best.find((o) => o.barcode === base.barcode)?.retailer).toBe('Moins cher');
    expect(best.find((o) => o.barcode === base.barcode)?.priceCad).toBe(22.5);
  });

  it('normalise les codes-barres', () => {
    expect(normalizeOfferBarcode(' 3606-0005 37750 ')).toBe('3606000537750');
    expect(normalizeOfferBarcode(null)).toBe('');
  });
});

describe('loadOfficialOffers — flux officiel configuré par variables d’environnement', () => {
  const URL_OK = 'https://api.affiliation-officielle.example/offers?currency=CAD';

  it('sans BELLA_OFFERS_API_URL : statut not_configured, aucune offre', async () => {
    const fetchImpl = vi.fn();
    const res = await loadOfficialOffers({ env: {}, fetchImpl: fetchImpl as unknown as typeof fetch, noCache: true });
    expect(res).toEqual({ status: 'not_configured', offers: [], fetchedAt: null });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('refuse une URL de flux non https sans appeler le réseau', async () => {
    const fetchImpl = vi.fn();
    const res = await loadOfficialOffers({ env: { BELLA_OFFERS_API_URL: 'http://insecure.example/offers' }, fetchImpl: fetchImpl as unknown as typeof fetch, noCache: true });
    expect(res.status).toBe('error');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('charge et valide un flux { offers: [...] } avec jeton Bearer, puis met en cache', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ offers: [RAW, { ...RAW, barcode: '8906005274106', priceCad: 'bad' }] }));
    const env = { BELLA_OFFERS_API_URL: URL_OK, BELLA_OFFERS_API_TOKEN: 'secret-token-test' };
    const res = await loadOfficialOffers({ env, fetchImpl: fetchImpl as unknown as typeof fetch, now: () => 1000 });
    expect(res.status).toBe('ok');
    expect(res.offers).toHaveLength(1);
    expect(res.offers[0].priceCad).toBe(19.99);
    expect(res.fetchedAt).toBe(new Date(1000).toISOString());
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toBe(URL_OK);
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer secret-token-test');
    expect(headers.Accept).toBe('application/json');

    // Deuxième appel dans le TTL : le cache répond sans réseau.
    const again = await loadOfficialOffers({ env, fetchImpl: fetchImpl as unknown as typeof fetch, now: () => 2000 });
    expect(again).toEqual(res);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    // Après expiration du TTL : nouvel appel réseau.
    const fetchImpl2 = vi.fn(async () => jsonResponse([RAW]));
    await loadOfficialOffers({ env, fetchImpl: fetchImpl2 as unknown as typeof fetch, now: () => 1000 + 10 * 60 * 1000 + 1 });
    expect(fetchImpl2).toHaveBeenCalledTimes(1);
  });

  it('accepte un tableau direct et n’envoie pas d’en-tête Authorization sans jeton', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse([RAW]));
    const res = await loadOfficialOffers({ env: { BELLA_OFFERS_API_URL: URL_OK }, fetchImpl: fetchImpl as unknown as typeof fetch, noCache: true });
    expect(res.status).toBe('ok');
    expect(res.offers).toHaveLength(1);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('HTTP en erreur, format inattendu ou panne réseau : statut error et aucune offre', async () => {
    const env = { BELLA_OFFERS_API_URL: URL_OK };
    const http500 = vi.fn(async () => jsonResponse({ error: 'down' }, 500));
    expect((await loadOfficialOffers({ env, fetchImpl: http500 as unknown as typeof fetch, noCache: true })).status).toBe('error');
    const badShape = vi.fn(async () => jsonResponse({ items: [] }));
    expect((await loadOfficialOffers({ env, fetchImpl: badShape as unknown as typeof fetch, noCache: true })).status).toBe('error');
    const badJson = vi.fn(async () => new Response('not json', { status: 200 }));
    const badJsonRes = await loadOfficialOffers({ env, fetchImpl: badJson as unknown as typeof fetch, noCache: true });
    expect(badJsonRes).toEqual({ status: 'error', offers: [], fetchedAt: null });
    const throws = vi.fn(async () => { throw new Error('network down'); });
    const netRes = await loadOfficialOffers({ env, fetchImpl: throws as unknown as typeof fetch, noCache: true });
    expect(netRes).toEqual({ status: 'error', offers: [], fetchedAt: null });
  });
});

describe('offerViewFor — jamais d’offre inventée', () => {
  const offer: ResolvedOffer = {
    barcode: '3606000537750',
    retailer: 'Pharmacie Officielle',
    priceCad: 19.99,
    currency: 'CAD',
    url: 'https://pharmacie.example/produit/3606000537750',
    affiliate: true,
    updatedAt: '2027-01-15T08:00:00.000Z',
  };
  const feedOk = { status: 'ok' as const, offers: [offer], fetchedAt: '2027-01-16T10:00:00.000Z' };

  it('retourne la raison exacte quand aucune offre n’est disponible', () => {
    expect(offerViewFor('3606000537750', { status: 'not_configured', offers: [], fetchedAt: null })).toEqual({ available: false, reason: 'not_configured' });
    expect(offerViewFor('3606000537750', { status: 'error', offers: [], fetchedAt: null })).toEqual({ available: false, reason: 'unavailable' });
    expect(offerViewFor('3606000537750', feedOk)).toMatchObject({ available: true, priceCad: 19.99 });
    expect(offerViewFor('9999999999999', feedOk)).toEqual({ available: false, reason: 'no_offer' });
    expect(offerViewFor(null, feedOk)).toEqual({ available: false, reason: 'no_offer' });
  });

  it('retrouve l’offre via l’index par code-barres sans exposer le code-barres interne', () => {
    const view = offerViewFor('3606000537750', feedOk, offersByBarcode(feedOk));
    expect(view.available).toBe(true);
    if (view.available) {
      expect(view).not.toHaveProperty('barcode');
      expect(view.currency).toBe('CAD');
      expect(view.updatedAt).toBe('2027-01-15T08:00:00.000Z');
      expect(view.affiliate).toBe(true);
    }
  });
});
