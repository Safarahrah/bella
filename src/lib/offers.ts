// Offres d'achat officielles (prix en CAD + liens marchands / affiliés).
//
// Règles strictes de BELLA :
//  - aucune offre n'est inventée, aucun prix n'est estimé, aucun lien n'est construit ;
//  - les prix et liens proviennent UNIQUEMENT d'une API ou d'un programme d'affiliation officiel
//    configuré par variables d'environnement (BELLA_OFFERS_API_URL / BELLA_OFFERS_API_TOKEN) ;
//  - les prix doivent être exprimés en dollars canadiens (CAD) : aucune conversion n'est faite ;
//  - chaque offre porte sa date de mise à jour (updatedAt) et son statut affilié (affiliate) ;
//  - sans configuration (ou en cas d'erreur), aucune offre n'est retournée : l'interface n'affiche
//    alors ni prix ni bouton d'achat.
//
// Format attendu du flux JSON officiel (objet { offers: [...] } ou tableau direct) :
//   { "barcode": "3606000537750", "retailer": "Nom du marchand", "priceCad": 18.99,
//     "currency": "CAD", "url": "https://…", "affiliate": true, "updatedAt": "2027-01-15T08:00:00Z" }
// `priceCad` (ou `price` avec `currency: "CAD"`) est un nombre > 0 ; `url` doit être en https ;
// `affiliate` doit être un booléen explicite ; `inStock: false` retire l'offre.

export interface ResolvedOffer {
  barcode: string;
  retailer: string;
  priceCad: number;
  currency: 'CAD';
  url: string;
  affiliate: boolean;
  updatedAt: string;
}

export type OfferUnavailableReason = 'not_configured' | 'unavailable' | 'no_offer';

export type OfferView =
  | ({ available: true } & Omit<ResolvedOffer, 'barcode'>)
  | { available: false; reason: OfferUnavailableReason };

export type OffersFeedStatus = 'not_configured' | 'ok' | 'error';

export interface OffersFeedResult {
  status: OffersFeedStatus;
  /** Offres validées, une seule par code-barres (la moins chère). */
  offers: ResolvedOffer[];
  /** Instant de récupération du flux (ISO), null si non configuré ou en erreur. */
  fetchedAt: string | null;
}

export const OFFERS_CACHE_TTL_MS = 10 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 4000;

interface CacheEntry {
  result: OffersFeedResult;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

export function normalizeOfferBarcode(raw: unknown): string {
  return String(raw ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 32);
}

function isHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

interface RawOffer {
  barcode?: unknown;
  ean?: unknown;
  retailer?: unknown;
  merchant?: unknown;
  priceCad?: unknown;
  price?: unknown;
  currency?: unknown;
  url?: unknown;
  link?: unknown;
  affiliate?: unknown;
  updatedAt?: unknown;
  updated_at?: unknown;
  inStock?: unknown;
}

/** Valide une offre brute du flux officiel. Retourne null si un champ obligatoire manque ou est invalide. */
export function validateOfficialOffer(raw: RawOffer): ResolvedOffer | null {
  if (!raw || typeof raw !== 'object') return null;
  const barcode = normalizeOfferBarcode(raw.barcode ?? raw.ean);
  if (barcode.length < 4) return null;
  const retailer = typeof (raw.retailer ?? raw.merchant) === 'string' ? String(raw.retailer ?? raw.merchant).trim().slice(0, 80) : '';
  if (!retailer) return null;
  if (raw.inStock === false) return null;

  const currency = typeof raw.currency === 'string' ? raw.currency.trim().toUpperCase() : '';
  // Devise : CAD uniquement, sans conversion. priceCad implique CAD ; price exige currency === 'CAD'.
  const priceRaw = raw.priceCad !== undefined ? raw.priceCad : currency === 'CAD' ? raw.price : undefined;
  if (currency && currency !== 'CAD') return null;
  const priceCad = typeof priceRaw === 'number' ? priceRaw : typeof priceRaw === 'string' && priceRaw.trim() !== '' ? Number(priceRaw) : NaN;
  if (!Number.isFinite(priceCad) || priceCad <= 0 || priceCad > 100000) return null;
  const rounded = Math.round(priceCad * 100) / 100;

  const urlRaw = raw.url ?? raw.link;
  if (!isHttpUrl(urlRaw)) return null;

  // Le statut affilié doit être explicite : impossible de qualifier un lien sans cette information.
  if (typeof raw.affiliate !== 'boolean') return null;

  const updatedRaw = raw.updatedAt ?? raw.updated_at;
  const updatedDate = typeof updatedRaw === 'string' ? new Date(updatedRaw) : null;
  if (!updatedDate || Number.isNaN(updatedDate.getTime())) return null;

  return {
    barcode,
    retailer,
    priceCad: rounded,
    currency: 'CAD',
    url: urlRaw,
    affiliate: raw.affiliate,
    updatedAt: updatedDate.toISOString(),
  };
}

/** Ne conserve que l'offre la moins chère par code-barres. */
export function selectBestOffers(offers: ResolvedOffer[]): ResolvedOffer[] {
  const byBarcode = new Map<string, ResolvedOffer>();
  for (const offer of offers) {
    const prev = byBarcode.get(offer.barcode);
    if (!prev || offer.priceCad < prev.priceCad) byBarcode.set(offer.barcode, offer);
  }
  return [...byBarcode.values()];
}

export interface LoadOffersOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Ignore le cache mémoire (tests). */
  noCache?: boolean;
}

/**
 * Charge le flux d'offres officiel configuré. Ne lève jamais : retourne un statut explicite.
 * Le jeton éventuel n'est jamais journalisé ni renvoyé au client.
 */
export async function loadOfficialOffers(opts: LoadOffersOptions = {}): Promise<OffersFeedResult> {
  const env = opts.env ?? process.env;
  const urlRaw = (env.BELLA_OFFERS_API_URL || '').trim();
  if (!urlRaw) return { status: 'not_configured', offers: [], fetchedAt: null };
  if (!isHttpUrl(urlRaw)) {
    console.warn('[offers] BELLA_OFFERS_API_URL invalide (https requis) : offres désactivées.');
    return { status: 'error', offers: [], fetchedAt: null };
  }

  const now = opts.now ?? Date.now;
  const cacheKey = urlRaw;
  if (!opts.noCache) {
    const hit = cache.get(cacheKey);
    if (hit && hit.expiresAt > now()) return hit.result;
  }

  const timeoutMsRaw = Number(env.BELLA_OFFERS_API_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(timeoutMsRaw) && timeoutMsRaw >= 500 && timeoutMsRaw <= 15000 ? Math.trunc(timeoutMsRaw) : DEFAULT_TIMEOUT_MS;
  const token = (env.BELLA_OFFERS_API_TOKEN || '').trim();
  const fetchImpl = opts.fetchImpl ?? fetch;

  let result: OffersFeedResult;
  try {
    const res = await fetchImpl(urlRaw, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      console.warn(`[offers] flux officiel indisponible (HTTP ${res.status}).`);
      result = { status: 'error', offers: [], fetchedAt: null };
    } else {
      const json: unknown = await res.json();
      const rows = Array.isArray(json)
        ? json
        : json && typeof json === 'object' && Array.isArray((json as { offers?: unknown }).offers)
          ? ((json as { offers: unknown[] }).offers)
          : null;
      if (!rows) {
        console.warn('[offers] format de flux inattendu : offres ignorées.');
        result = { status: 'error', offers: [], fetchedAt: null };
      } else {
        const valid = rows
          .map((r) => validateOfficialOffer(r as RawOffer))
          .filter((o): o is ResolvedOffer => !!o);
        result = { status: 'ok', offers: selectBestOffers(valid), fetchedAt: new Date(now()).toISOString() };
      }
    }
  } catch (e) {
    // Jamais de détail sensible (jeton, en-têtes) dans le journal.
    console.warn('[offers] échec de récupération du flux officiel :', e instanceof Error ? e.name : 'erreur inconnue');
    result = { status: 'error', offers: [], fetchedAt: null };
  }

  cache.set(cacheKey, { result, expiresAt: now() + OFFERS_CACHE_TTL_MS });
  return result;
}

export function offersByBarcode(feed: OffersFeedResult): Map<string, ResolvedOffer> {
  return new Map(feed.offers.map((o) => [o.barcode, o]));
}

/** Vue d'offre pour un produit : jamais d'offre inventée, raison explicite si indisponible. */
export function offerViewFor(barcode: string | null | undefined, feed: OffersFeedResult, map?: Map<string, ResolvedOffer>): OfferView {
  if (feed.status === 'not_configured') return { available: false, reason: 'not_configured' };
  if (feed.status === 'error') return { available: false, reason: 'unavailable' };
  const code = normalizeOfferBarcode(barcode);
  const offer = code ? (map ? map.get(code) : feed.offers.find((o) => o.barcode === code)) : undefined;
  if (!offer) return { available: false, reason: 'no_offer' };
  const { barcode: _barcode, ...rest } = offer;
  return { available: true, ...rest };
}
