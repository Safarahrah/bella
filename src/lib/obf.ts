// Client Open Beauty Facts (ODbL) : cache anti-appels inutiles, gestion des erreurs et des limites
// de requêtes, mapping des fiches, détection de doublons et fusion protégeant les données manuelles.
// La logique réseau est isolée dans une classe testable (fetch + cache injectables).

import crypto from 'node:crypto';
import { query, queryOne } from './db';
import {
  guessCategory,
  isPriorityObfCategory,
  productTypeForCategory,
  sourceLabel,
  stepForCategory,
  type ProductCategory,
} from './product-mapping';

export const OBF_DEFAULT_BASE_URL = 'https://world.openbeautyfacts.org';
export const OBF_USER_AGENT = 'BELLAApp/1.0 (local development; contact: dev@bella.local)';
export const OBF_FALLBACK_NAME = 'Produit sans nom (Open Beauty Facts)';
export const OBF_LICENSE_NOTE =
  'Données Open Beauty Facts sous licence ODbL 1.0 : attribution obligatoire et partage à l’identique des bases dérivées.';

/** Champs demandés à l'API : on limite la charge réseau au strict nécessaire. */
export const OBF_PRODUCT_FIELDS = [
  'code',
  'product_name',
  'product_name_fr',
  'generic_name',
  'brands',
  'categories',
  'categories_tags',
  'ingredients_text',
  'ingredients_text_fr',
  'ingredients_text_en',
  'image_front_url',
  'image_front_small_url',
  'image_url',
  'image_small_url',
  'quantity',
  'labels',
  'labels_tags',
  'countries',
  'countries_tags',
  'last_modified_t',
  'states_tags',
  'allergens_tags',
  'traces_tags',
].join(',');

export type ObfDataStatus = 'complete' | 'partial' | 'missing_inci';
export type ObfCacheStatus = 'hit' | 'miss' | 'error';
export type ObfErrorKind = 'rate_limited' | 'http' | 'network' | 'invalid_json' | 'timeout' | 'invalid_code';

export interface ObfProductRaw {
  code?: string;
  product_name?: string;
  product_name_fr?: string;
  generic_name?: string;
  brands?: string;
  categories?: string;
  categories_tags?: string[];
  ingredients_text?: string;
  ingredients_text_fr?: string;
  ingredients_text_en?: string;
  image_front_url?: string;
  image_front_small_url?: string;
  image_url?: string;
  image_small_url?: string;
  quantity?: string;
  labels?: string;
  labels_tags?: string[];
  countries?: string;
  countries_tags?: string[];
  last_modified_t?: number | string;
  states_tags?: string[];
  allergens_tags?: string[];
  traces_tags?: string[];
  completeness?: number;
  [key: string]: unknown;
}

export interface ObfMappedProduct {
  code: string;
  name: string;
  brand: string;
  category: ProductCategory;
  routineStep: string;
  productType: string;
  inciText: string;
  imageUrl: string | null;
  photoUrls: string[];
  obfCategories: string;
  categoriesTags: string[];
  labels: string[];
  countries: string[];
  quantity: string;
  completeness: number;
  dataStatus: ObfDataStatus;
  sourceId: string;
  sourceUrl: string;
  lastModified: string | null;
  priority: boolean;
  raw: Record<string, unknown>;
}

const rawFields: Array<keyof ObfProductRaw> = [
  'code', 'product_name', 'product_name_fr', 'generic_name', 'brands', 'categories', 'categories_tags',
  'ingredients_text', 'ingredients_text_fr', 'image_front_url', 'image_url', 'quantity', 'labels', 'labels_tags',
  'countries', 'countries_tags', 'last_modified_t', 'states_tags', 'allergens_tags', 'traces_tags',
];

function cleanText(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
}

function cleanStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean))];
}

function tagToLabel(tag: string): string {
  return tag.replace(/^[a-z]{2}:/i, '').replace(/-/g, ' ').trim();
}

function labelsFrom(raw: ObfProductRaw): string[] {
  const text = cleanText(raw.labels);
  if (text) return [...new Set(text.split(',').map((s) => s.trim()).filter(Boolean))];
  return [...new Set(cleanStringArray(raw.labels_tags).map(tagToLabel).filter(Boolean))];
}

function countriesFrom(raw: ObfProductRaw): string[] {
  const tags = [...new Set(cleanStringArray(raw.countries_tags).map(tagToLabel).filter(Boolean))];
  if (tags.length) return tags;
  const text = cleanText(raw.countries);
  return text ? [...new Set(text.split(',').map((s) => s.trim()).filter(Boolean))] : [];
}

function dateFromEpoch(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  const d = new Date(n * 1000);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function normalizeBarcode(raw: string): string {
  return (raw || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
}

/** Transforme une fiche brute Open Beauty Facts en produit normalisé, sans rien inventer. */
export function mapObfProduct(raw: ObfProductRaw, fallbackCode = ''): ObfMappedProduct {
  const code = normalizeBarcode(cleanText(raw.code) || fallbackCode);
  const rawName = cleanText(raw.product_name_fr) || cleanText(raw.product_name) || cleanText(raw.generic_name);
  const name = rawName || OBF_FALLBACK_NAME;
  const brand = cleanText(raw.brands).split(',')[0]?.trim() || '';
  const rawInci = cleanText(raw.ingredients_text_fr) || cleanText(raw.ingredients_text) || cleanText(raw.ingredients_text_en);
  const inciText = rawInci.length >= 3 ? rawInci : '';
  const photoUrls = [
    ...new Set(
      [raw.image_front_url, raw.image_url, raw.image_front_small_url, raw.image_small_url]
        .map((u) => cleanText(u))
        .filter(Boolean),
    ),
  ];
  const imageUrl = photoUrls[0] || null;
  const categoriesTags = cleanStringArray(raw.categories_tags);
  const obfCategories = cleanText(raw.categories) || categoriesTags.map(tagToLabel).join(', ');
  const labels = labelsFrom(raw);
  const countries = countriesFrom(raw);
  const quantity = cleanText(raw.quantity);
  const categoryText = `${rawName} ${cleanText(raw.generic_name)} ${obfCategories} ${cleanText(raw.brands)}`;
  const category = guessCategory(categoryText);
  const routineStep = stepForCategory(category, `${rawName} ${obfCategories}`);
  const productType = productTypeForCategory(category);
  const lastModified = dateFromEpoch(raw.last_modified_t);

  let completeness = 0;
  if (rawName) completeness += 20;
  if (brand) completeness += 15;
  if (inciText.length >= 10) completeness += 30;
  if (imageUrl) completeness += 15;
  if (obfCategories || categoriesTags.length) completeness += 10;
  if (quantity) completeness += 5;
  if (labels.length || countries.length) completeness += 5;
  completeness = Math.max(0, Math.min(100, completeness));

  const dataStatus: ObfDataStatus =
    inciText.length < 10 ? 'missing_inci' : rawName && brand && imageUrl && (obfCategories || categoriesTags.length) ? 'complete' : 'partial';

  const rawSource: Record<string, unknown> = {};
  for (const key of rawFields) {
    if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '') rawSource[key] = raw[key];
  }

  return {
    code,
    name,
    brand,
    category,
    routineStep,
    productType,
    inciText,
    imageUrl,
    photoUrls,
    obfCategories,
    categoriesTags,
    labels,
    countries,
    quantity,
    completeness,
    dataStatus,
    sourceId: code,
    sourceUrl: `${OBF_DEFAULT_BASE_URL}/product/${encodeURIComponent(code)}`,
    lastModified,
    priority: isPriorityObfCategory(categoryText),
    raw: rawSource,
  };
}

export function productCacheKey(code: string): string {
  return `product:${normalizeBarcode(code)}`;
}

export interface ObfSearchParams {
  q?: string;
  category?: string;
  brand?: string;
  page?: number;
  pageSize?: number;
}

export const OBF_CATEGORY_SEARCH_TERMS: Record<string, string> = {
  cleanser: 'nettoyant',
  moisturizer: 'hydratant',
  sunscreen: 'solaire',
  treatment: 'sérum',
  eye: 'contour des yeux',
  toner: 'tonique',
  mask: 'masque',
  other: 'soin',
};

/** Clé de cache stable pour une recherche (les paramètres sont bornés et normalisés). */
export function searchCacheKey(params: ObfSearchParams): { cacheKey: string; queryText: string; page: number; pageSize: number } {
  const q = cleanText(params.q).toLowerCase().slice(0, 120);
  const category = cleanText(params.category).toLowerCase().slice(0, 40);
  const brand = cleanText(params.brand).toLowerCase().slice(0, 80);
  const page = Math.max(1, Math.min(50, Math.trunc(Number(params.page) || 1)));
  const pageSize = Math.max(1, Math.min(24, Math.trunc(Number(params.pageSize) || 12)));
  const queryText = [q, brand, category].filter(Boolean).join(' | ');
  const digest = crypto.createHash('sha256').update(JSON.stringify([q, brand, category, page, pageSize])).digest('hex').slice(0, 32);
  return { cacheKey: `search:${digest}`, queryText, page, pageSize };
}

export interface ObfSearchResponseRaw {
  count?: number;
  page?: number;
  page_size?: number;
  products?: ObfProductRaw[];
}

/** Filtre, déduplique et priorise (peau/visage/corps/hygiène) les résultats d'une recherche OBF. */
export function mapObfSearchProducts(rawProducts: unknown, fallbackLimit = 24): { products: ObfMappedProduct[]; count: number } {
  if (!Array.isArray(rawProducts)) return { products: [], count: 0 };
  const seen = new Set<string>();
  const mapped: ObfMappedProduct[] = [];
  for (const item of rawProducts) {
    if (!item || typeof item !== 'object') continue;
    const p = mapObfProduct(item as ObfProductRaw);
    if (!p.code || seen.has(p.code)) continue;
    // Une fiche sans nom exploitable n'apporte rien à une recherche.
    if (p.name === OBF_FALLBACK_NAME && !p.inciText) continue;
    seen.add(p.code);
    mapped.push(p);
  }
  // Priorité aux soins peau/visage/corps/hygiène, puis les fiches les plus complètes.
  mapped.sort((a, b) => Number(b.priority) - Number(a.priority) || b.completeness - a.completeness);
  return { products: mapped.slice(0, fallbackLimit), count: mapped.length };
}

export class ObfHttpError extends Error {
  kind: ObfErrorKind;
  httpStatus: number | null;
  constructor(kind: ObfErrorKind, httpStatus: number | null, message: string) {
    super(message);
    this.name = 'ObfHttpError';
    this.kind = kind;
    this.httpStatus = httpStatus;
  }
}

export function friendlyObfError(kind: ObfErrorKind, httpStatus?: number | null): string {
  switch (kind) {
    case 'rate_limited':
      return 'Open Beauty Facts limite temporairement les requêtes (trop d’appels). Réessayez dans quelques minutes.';
    case 'timeout':
      return 'Open Beauty Facts n’a pas répondu à temps. Réessayez plus tard.';
    case 'invalid_json':
      return 'La réponse d’Open Beauty Facts est illisible. Réessayez plus tard.';
    case 'network':
      return 'Open Beauty Facts est momentanément injoignable.';
    case 'invalid_code':
      return 'Code-barres invalide.';
    case 'http':
    default:
      return `Open Beauty Facts est momentanément indisponible${httpStatus ? ` (erreur ${httpStatus})` : ''}.`;
  }
}

export interface ObfCacheEntry {
  cacheKey: string;
  kind: 'product' | 'search';
  query: string;
  status: ObfCacheStatus;
  httpStatus: number | null;
  payload: unknown;
  fetchedAt: string;
  expiresAt: string;
  lastError: string | null;
}

export interface ObfCacheStore {
  get(cacheKey: string, now: Date): Promise<ObfCacheEntry | null>;
  set(entry: ObfCacheEntry): Promise<void>;
}

/** Cache persistant dans PostgreSQL (table obf_cache). Dégradation silencieuse si le cache est indisponible. */
export const pgObfCacheStore: ObfCacheStore = {
  async get(cacheKey, now) {
    try {
      const row = await queryOne<{
        cache_key: string;
        kind: 'product' | 'search';
        query: string;
        status: ObfCacheStatus;
        http_status: number | null;
        payload: unknown;
        fetched_at: Date | string;
        expires_at: Date | string;
        last_error: string | null;
      }>(
        `SELECT cache_key, kind, query, status, http_status, payload, fetched_at, expires_at, last_error
           FROM obf_cache WHERE cache_key = $1 AND expires_at > $2`,
        [cacheKey, now.toISOString()],
      );
      if (!row) return null;
      return {
        cacheKey: row.cache_key,
        kind: row.kind,
        query: row.query,
        status: row.status,
        httpStatus: row.http_status,
        payload: row.payload,
        fetchedAt: new Date(row.fetched_at).toISOString(),
        expiresAt: new Date(row.expires_at).toISOString(),
        lastError: row.last_error,
      };
    } catch (e) {
      // Table absente (schéma non migré) ou base indisponible : on continue sans cache.
      console.warn('[obf] cache illisible:', e instanceof Error ? e.message : 'erreur inconnue');
      return null;
    }
  },
  async set(entry) {
    try {
      await query(
        `INSERT INTO obf_cache (cache_key, kind, query, status, http_status, payload, fetched_at, expires_at, last_error)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (cache_key) DO UPDATE SET
           kind = EXCLUDED.kind, query = EXCLUDED.query, status = EXCLUDED.status, http_status = EXCLUDED.http_status,
           payload = EXCLUDED.payload, fetched_at = EXCLUDED.fetched_at, expires_at = EXCLUDED.expires_at, last_error = EXCLUDED.last_error`,
        [
          entry.cacheKey,
          entry.kind,
          entry.query,
          entry.status,
          entry.httpStatus,
          entry.payload === null || entry.payload === undefined ? null : JSON.stringify(entry.payload),
          entry.fetchedAt,
          entry.expiresAt,
          entry.lastError,
        ],
      );
    } catch (e) {
      console.warn('[obf] cache non enregistré:', e instanceof Error ? e.message : 'erreur inconnue');
    }
  },
};

export type ObfLookupResult =
  | { status: 'found'; code: string; product: ObfMappedProduct; source: 'cache' | 'open_beauty_facts'; fetchedAt: string; expiresAt: string }
  | { status: 'not_found'; code: string; source: 'cache' | 'open_beauty_facts'; message: string; fetchedAt: string; expiresAt: string }
  | {
      status: 'error';
      code: string;
      source: 'cache' | 'open_beauty_facts';
      errorKind: ObfErrorKind;
      httpStatus: number | null;
      message: string;
      cached: boolean;
    };

export type ObfSearchResult =
  | {
      status: 'ok';
      products: ObfMappedProduct[];
      total: number;
      page: number;
      pageSize: number;
      source: 'cache' | 'open_beauty_facts';
      fetchedAt: string;
      expiresAt: string;
      notice: string;
    }
  | {
      status: 'error';
      errorKind: ObfErrorKind;
      httpStatus: number | null;
      message: string;
      source: 'cache' | 'open_beauty_facts';
      cached: boolean;
    };

export interface ObfClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  cache?: ObfCacheStore;
  now?: () => Date;
  timeoutMs?: number;
  productTtlMs?: number;
  missTtlMs?: number;
  errorTtlMs?: number;
  searchTtlMs?: number;
}

function normalizeBase(url: string): string {
  return url.replace(/\/+$/, '');
}

function errorPayloadKind(payload: unknown): ObfErrorKind {
  if (payload && typeof payload === 'object' && 'errorKind' in payload) {
    const k = (payload as { errorKind?: unknown }).errorKind;
    if (k === 'rate_limited' || k === 'http' || k === 'network' || k === 'invalid_json' || k === 'timeout' || k === 'invalid_code') return k;
  }
  return 'http';
}

function classifyError(e: unknown): { kind: ObfErrorKind; httpStatus: number | null } {
  if (e instanceof ObfHttpError) return { kind: e.kind, httpStatus: e.httpStatus };
  const name = e instanceof Error ? e.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') return { kind: 'timeout', httpStatus: null };
  return { kind: 'network', httpStatus: null };
}

function retryAfterMs(res: Response): number | null {
  try {
    const h = res.headers?.get?.('retry-after');
    if (!h) return null;
    const sec = Number(h);
    if (Number.isFinite(sec) && sec > 0) return Math.min(sec * 1000, 30 * 60 * 1000);
    const at = Date.parse(h);
    if (Number.isFinite(at)) return Math.min(Math.max(1000, at - Date.now()), 30 * 60 * 1000);
  } catch {
    // en-tête illisible
  }
  return null;
}

export class ObfClient {
  readonly baseUrl: string;
  readonly fetchImpl: typeof fetch;
  readonly cache: ObfCacheStore;
  readonly now: () => Date;
  readonly timeoutMs: number;
  readonly productTtlMs: number;
  readonly missTtlMs: number;
  readonly errorTtlMs: number;
  readonly searchTtlMs: number;

  constructor(opts: ObfClientOptions = {}) {
    this.baseUrl = normalizeBase(opts.baseUrl ?? (process.env.OBF_BASE_URL || OBF_DEFAULT_BASE_URL));
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.cache = opts.cache ?? pgObfCacheStore;
    this.now = opts.now ?? (() => new Date());
    this.timeoutMs = opts.timeoutMs ?? Number(process.env.OBF_TIMEOUT_MS || 12000);
    this.productTtlMs = opts.productTtlMs ?? 7 * 86400_000;
    this.missTtlMs = opts.missTtlMs ?? 24 * 3600_000;
    this.errorTtlMs = opts.errorTtlMs ?? 10 * 60_000;
    this.searchTtlMs = opts.searchTtlMs ?? 24 * 3600_000;
  }

  private async cacheGet(key: string): Promise<ObfCacheEntry | null> {
    try {
      return await this.cache.get(key, this.now());
    } catch {
      return null;
    }
  }

  private async cacheSet(entry: ObfCacheEntry): Promise<void> {
    try {
      await this.cache.set(entry);
    } catch {
      // le cache ne doit jamais faire échouer une requête
    }
  }

  private fromProductCache(entry: ObfCacheEntry, code: string): ObfLookupResult {
    if (entry.status === 'hit') {
      const raw = entry.payload && typeof entry.payload === 'object' ? (entry.payload as { product?: ObfProductRaw }).product : null;
      if (raw) {
        return {
          status: 'found',
          code,
          product: mapObfProduct(raw, code),
          source: 'cache',
          fetchedAt: entry.fetchedAt,
          expiresAt: entry.expiresAt,
        };
      }
    }
    if (entry.status === 'miss') {
      return {
        status: 'not_found',
        code,
        source: 'cache',
        message: 'Produit absent d’Open Beauty Facts (absence mise en cache).',
        fetchedAt: entry.fetchedAt,
        expiresAt: entry.expiresAt,
      };
    }
    const kind = errorPayloadKind(entry.payload);
    return {
      status: 'error',
      code,
      source: 'cache',
      errorKind: kind,
      httpStatus: entry.httpStatus,
      message: `${friendlyObfError(kind, entry.httpStatus)} (erreur récente mise en cache${entry.lastError ? ` : ${entry.lastError.slice(0, 120)}` : ''})`,
      cached: true,
    };
  }

  /** Recherche un produit par code-barres : cache d'abord, puis API v2 Open Beauty Facts. */
  async lookupProduct(rawCode: string): Promise<ObfLookupResult> {
    const code = normalizeBarcode(rawCode);
    if (code.length < 4 || code.length > 32) {
      return { status: 'error', code, source: 'open_beauty_facts', errorKind: 'invalid_code', httpStatus: null, message: friendlyObfError('invalid_code'), cached: false };
    }
    const key = productCacheKey(code);
    const cached = await this.cacheGet(key);
    if (cached) return this.fromProductCache(cached, code);

    const now = this.now();
    const url = `${this.baseUrl}/api/v2/product/${encodeURIComponent(code)}.json?fields=${encodeURIComponent(OBF_PRODUCT_FIELDS)}`;
    try {
      const res = await this.fetchImpl(url, {
        headers: { 'User-Agent': OBF_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
        cache: 'no-store',
      });
      if (res.status === 429) {
        const ra = retryAfterMs(res);
        throw new ObfHttpError('rate_limited', 429, `OBF HTTP 429${ra ? ` (Retry-After ${Math.round(ra / 1000)}s)` : ''}`);
      }
      let data: { status?: number; product?: ObfProductRaw } | null = null;
      try {
        data = (await res.json()) as { status?: number; product?: ObfProductRaw };
      } catch {
        data = null;
      }
      // L'API v2 répond parfois HTTP 404 avec { status: 0 } pour un produit absent :
      // c'est une absence (mise en cache), pas une panne.
      if (data === null) {
        if (res.status !== 404 && !res.ok) {
          // Réponse d'erreur non JSON (ex. 503 HTML) : c'est une panne HTTP, pas un JSON illisible.
          throw new ObfHttpError('http', res.status, `OBF HTTP ${res.status}`);
        }
        if (res.status === 404) {
          const expiresAt404 = new Date(now.getTime() + this.missTtlMs).toISOString();
          await this.cacheSet({
            cacheKey: key, kind: 'product', query: code, status: 'miss', httpStatus: res.status,
            payload: { status: 0 }, fetchedAt: now.toISOString(), expiresAt: expiresAt404, lastError: null,
          });
          return {
            status: 'not_found', code, source: 'open_beauty_facts',
            message: 'Produit introuvable dans Open Beauty Facts.', fetchedAt: now.toISOString(), expiresAt: expiresAt404,
          };
        }
        throw new ObfHttpError('invalid_json', res.status, 'JSON invalide');
      }
      if (data.status !== 1 && !res.ok && res.status !== 404) {
        throw new ObfHttpError('http', res.status, `OBF HTTP ${res.status}`);
      }
      if (data && data.status === 1 && data.product) {
        const mapped = mapObfProduct(data.product, code);
        const expiresAt = new Date(now.getTime() + this.productTtlMs).toISOString();
        await this.cacheSet({
          cacheKey: key,
          kind: 'product',
          query: code,
          status: 'hit',
          httpStatus: res.status,
          payload: { product: data.product },
          fetchedAt: now.toISOString(),
          expiresAt,
          lastError: null,
        });
        return { status: 'found', code, product: mapped, source: 'open_beauty_facts', fetchedAt: now.toISOString(), expiresAt };
      }
      const expiresAt = new Date(now.getTime() + this.missTtlMs).toISOString();
      await this.cacheSet({
        cacheKey: key,
        kind: 'product',
        query: code,
        status: 'miss',
        httpStatus: res.status,
        payload: { status: 0 },
        fetchedAt: now.toISOString(),
        expiresAt,
        lastError: null,
      });
      return {
        status: 'not_found',
        code,
        source: 'open_beauty_facts',
        message: 'Produit introuvable dans Open Beauty Facts.',
        fetchedAt: now.toISOString(),
        expiresAt,
      };
    } catch (e) {
      const { kind, httpStatus } = classifyError(e);
      const message = friendlyObfError(kind, httpStatus);
      const ttl = kind === 'rate_limited' && e instanceof ObfHttpError ? Math.max(this.errorTtlMs, retryAfterMsFromMessage(e.message) ?? 0) : this.errorTtlMs;
      await this.cacheSet({
        cacheKey: key,
        kind: 'product',
        query: code,
        status: 'error',
        httpStatus,
        payload: { errorKind: kind },
        fetchedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + ttl).toISOString(),
        lastError: e instanceof Error ? e.message.slice(0, 300) : 'erreur inconnue',
      });
      return { status: 'error', code, source: 'open_beauty_facts', errorKind: kind, httpStatus, message, cached: false };
    }
  }

  /** Recherche texte (nom, marque, catégorie) dans Open Beauty Facts, avec cache et priorisation. */
  async searchProducts(params: ObfSearchParams): Promise<ObfSearchResult> {
    const q = cleanText(params.q);
    const category = cleanText(params.category).toLowerCase();
    const brand = cleanText(params.brand);
    if (!q && !brand && !OBF_CATEGORY_SEARCH_TERMS[category]) {
      return { status: 'ok', products: [], total: 0, page: 1, pageSize: 12, source: 'open_beauty_facts', fetchedAt: this.now().toISOString(), expiresAt: this.now().toISOString(), notice: 'Saisissez un nom, une marque ou une catégorie.' };
    }
    const { cacheKey, queryText, page, pageSize } = searchCacheKey(params);
    const cached = await this.cacheGet(cacheKey);
    const notice = 'Résultats Open Beauty Facts (base collaborative, ODbL) non importés dans le catalogue local. Vérifiez la fiche avant de l’ajouter.';
    if (cached) {
      if (cached.status === 'hit') {
        const payload = (cached.payload || {}) as { count?: number; products?: unknown };
        const mapped = mapObfSearchProducts(payload.products, 24);
        return {
          status: 'ok',
          products: mapped.products,
          total: typeof payload.count === 'number' ? payload.count : mapped.count,
          page,
          pageSize,
          source: 'cache',
          fetchedAt: cached.fetchedAt,
          expiresAt: cached.expiresAt,
          notice,
        };
      }
      if (cached.status === 'miss') {
        return { status: 'ok', products: [], total: 0, page, pageSize, source: 'cache', fetchedAt: cached.fetchedAt, expiresAt: cached.expiresAt, notice: 'Aucun résultat Open Beauty Facts pour cette recherche (réponse mise en cache).' };
      }
      const kind = errorPayloadKind(cached.payload);
      return { status: 'error', errorKind: kind, httpStatus: cached.httpStatus, message: friendlyObfError(kind, cached.httpStatus), source: 'cache', cached: true };
    }

    const now = this.now();
    const terms = [q, brand, category && !q ? OBF_CATEGORY_SEARCH_TERMS[category] || category : ''].filter(Boolean).join(' ').trim();
    const qs = new URLSearchParams();
    qs.set('search_terms', terms);
    qs.set('search_simple', '1');
    qs.set('action', 'process');
    qs.set('json', '1');
    qs.set('page', String(page));
    qs.set('page_size', String(pageSize));
    qs.set('fields', OBF_PRODUCT_FIELDS);
    const url = `${this.baseUrl}/cgi/search.pl?${qs.toString()}`;
    try {
      const res = await this.fetchImpl(url, {
        headers: { 'User-Agent': OBF_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
        cache: 'no-store',
      });
      if (res.status === 429) throw new ObfHttpError('rate_limited', 429, 'OBF HTTP 429');
      if (!res.ok) throw new ObfHttpError('http', res.status, `OBF HTTP ${res.status}`);
      let data: ObfSearchResponseRaw;
      try {
        data = (await res.json()) as ObfSearchResponseRaw;
      } catch {
        throw new ObfHttpError('invalid_json', res.status, 'JSON invalide');
      }
      const rawProducts = Array.isArray(data.products) ? data.products : [];
      const expiresAt = new Date(now.getTime() + this.searchTtlMs).toISOString();
      await this.cacheSet({
        cacheKey,
        kind: 'search',
        query: queryText || `category:${category}`,
        status: rawProducts.length ? 'hit' : 'miss',
        httpStatus: res.status,
        payload: { count: typeof data.count === 'number' ? data.count : rawProducts.length, products: rawProducts.slice(0, pageSize) },
        fetchedAt: now.toISOString(),
        expiresAt,
        lastError: null,
      });
      const mapped = mapObfSearchProducts(rawProducts, pageSize);
      return {
        status: 'ok',
        products: mapped.products,
        total: typeof data.count === 'number' ? data.count : rawProducts.length,
        page,
        pageSize,
        source: 'open_beauty_facts',
        fetchedAt: now.toISOString(),
        expiresAt,
        notice,
      };
    } catch (e) {
      const { kind, httpStatus } = classifyError(e);
      await this.cacheSet({
        cacheKey,
        kind: 'search',
        query: queryText || `category:${category}`,
        status: 'error',
        httpStatus,
        payload: { errorKind: kind },
        fetchedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + this.errorTtlMs).toISOString(),
        lastError: e instanceof Error ? e.message.slice(0, 300) : 'erreur inconnue',
      });
      return { status: 'error', errorKind: kind, httpStatus, message: friendlyObfError(kind, httpStatus), source: 'open_beauty_facts', cached: false };
    }
  }
}

function retryAfterMsFromMessage(message: string): number | null {
  const m = /Retry-After (\d+)s/.exec(message);
  if (!m) return null;
  return Math.min(Number(m[1]) * 1000, 30 * 60 * 1000);
}

export function getObfClient(overrides: ObfClientOptions = {}): ObfClient {
  return new ObfClient(overrides);
}

// ---------------------------------------------------------------------------
// Fusion contrôlée & protection des données manuelles
// ---------------------------------------------------------------------------

export interface ProductMergeTarget {
  name: string;
  brand: string;
  category: string;
  routine_step: string;
  product_type: string;
  inci_text: string;
  image_url: string | null;
  source: string;
  source_url: string | null;
  manual_fields?: string[] | null;
  data_status?: string | null;
  source_id?: string | null;
}

export interface ObfMergeResult {
  /** Champs métier à écrire (uniquement ceux à modifier / initialiser). */
  fields: {
    name: string;
    brand: string;
    category: ProductCategory;
    routine_step: string;
    product_type: string;
    inci_text: string;
    image_url: string | null;
    source: string;
    source_url: string;
  };
  metadata: {
    source_id: string;
    obf_categories: string;
    photo_urls: string[];
    labels: string[];
    countries: string[];
    quantity: string;
    completeness: number;
    data_status: ObfDataStatus | 'manual';
    last_synced_at: string;
    obf_last_modified: string | null;
    raw_source: Record<string, unknown>;
  };
  skippedFields: string[];
  changedFields: string[];
}

/**
 * Calcule la fusion entre un produit local existant et une fiche OBF.
 * - Un champ listé dans manual_fields (ou un produit data_status='manual') n'est JAMAIS écrasé.
 * - Une donnée OBF vide n'efface jamais une donnée locale.
 * - Les métadonnées de provenance OBF sont toujours actualisées.
 */
export function mergeObfIntoExisting(existing: ProductMergeTarget | null, obf: ObfMappedProduct, now: Date = new Date()): ObfMergeResult {
  const manualFields = new Set((existing?.manual_fields || []).map((f) => f.toLowerCase()));
  const allProtected = !!existing && (existing.data_status === 'manual' || manualFields.has('*'));
  const isProtected = (field: string) => allProtected || manualFields.has(field);
  const skippedFields: string[] = [];
  const changedFields: string[] = [];

  const pick = <K extends 'name' | 'brand' | 'category' | 'routine_step' | 'product_type' | 'inci_text' | 'image_url'>(
    field: K,
    incoming: ObfMergeResult['fields'][K],
    current: ObfMergeResult['fields'][K],
    allowEmpty = false,
  ): ObfMergeResult['fields'][K] => {
    const incomingEmpty = incoming === null || incoming === undefined || incoming === '';
    if (!existing) return incoming;
    if (isProtected(field)) {
      if (!incomingEmpty && incoming !== current) skippedFields.push(field);
      return current;
    }
    if (incomingEmpty && !allowEmpty) return current;
    if (incoming !== current) changedFields.push(field);
    return incoming;
  };

  const obfNameIsFallback = obf.name === OBF_FALLBACK_NAME;
  let name = pick('name', obfNameIsFallback ? '' : obf.name, existing?.name || '', false);
  if (!existing && !name) name = obf.name;
  if (!name) name = existing?.name || obf.name;

  const brand = pick('brand', obf.brand, existing?.brand || '', false);
  const inci = pick('inci_text', obf.inciText, existing?.inci_text || '', false);

  // Catégorie : on ne dégrade pas une catégorie établie vers « other ».
  let category: ProductCategory;
  if (!existing) {
    category = obf.category;
  } else if (isProtected('category')) {
    category = existing.category as ProductCategory;
    if (obf.category !== existing.category) skippedFields.push('category');
  } else if (obf.category !== 'other' && obf.category !== existing.category) {
    category = obf.category;
    changedFields.push('category');
  } else {
    category = existing.category as ProductCategory;
  }

  const routineIncoming = stepForCategory(category, `${name} ${obf.obfCategories}`);
  let routineStep: string;
  if (!existing) routineStep = obf.routineStep || routineIncoming;
  else if (isProtected('routine_step')) {
    routineStep = existing.routine_step;
    if (routineIncoming !== existing.routine_step) skippedFields.push('routine_step');
  } else if (existing.routine_step && category === existing.category) {
    routineStep = existing.routine_step;
  } else {
    routineStep = routineIncoming;
    if (routineStep !== existing.routine_step) changedFields.push('routine_step');
  }

  const typeIncoming = obf.productType || productTypeForCategory(category);
  let productType: string;
  if (!existing) productType = typeIncoming;
  else if (isProtected('product_type')) {
    productType = existing.product_type;
    if (typeIncoming && typeIncoming !== existing.product_type) skippedFields.push('product_type');
  } else if (existing.product_type && existing.category === category) {
    productType = existing.product_type;
  } else {
    productType = typeIncoming;
    if (productType !== existing.product_type) changedFields.push('product_type');
  }

  const imageUrl = pick('image_url', obf.imageUrl, existing?.image_url ?? null, false);

  let source: string;
  if (!existing) source = 'open_beauty_facts';
  else if (existing.source === 'manual') source = 'manual';
  else source = 'open_beauty_facts';
  const sourceUrl = obf.sourceUrl;
  if (existing && existing.source_url !== sourceUrl) changedFields.push('source_url');
  if (existing && existing.source !== source) changedFields.push('source');

  // Statut des données : un produit manuel reste « manual » ; sinon on évalue la fiche finale.
  let dataStatus: ObfDataStatus | 'manual';
  if (allProtected) dataStatus = 'manual';
  else if (inci.length < 10) dataStatus = 'missing_inci';
  else if (
    name &&
    name !== OBF_FALLBACK_NAME &&
    brand &&
    imageUrl &&
    (obf.obfCategories || obf.categoriesTags.length || existing?.category)
  )
    dataStatus = 'complete';
  else dataStatus = 'partial';

  const metadata: ObfMergeResult['metadata'] = {
    source_id: obf.sourceId,
    obf_categories: obf.obfCategories,
    photo_urls: obf.photoUrls,
    labels: obf.labels,
    countries: obf.countries,
    quantity: obf.quantity,
    completeness: obf.completeness,
    data_status: dataStatus,
    last_synced_at: now.toISOString(),
    obf_last_modified: obf.lastModified,
    raw_source: obf.raw,
  };

  if (!existing) {
    changedFields.push('name', 'brand', 'category', 'routine_step', 'product_type', 'inci_text', 'image_url', 'source', 'source_url');
  } else {
    if (name !== existing.name) changedFields.push('name');
    if (brand !== existing.brand) changedFields.push('brand');
    if (inci !== existing.inci_text) changedFields.push('inci_text');
    if (imageUrl !== existing.image_url) changedFields.push('image_url');
    if (obf.completeness !== undefined && dataStatus !== existing.data_status) changedFields.push('data_status');
  }

  return {
    fields: {
      name,
      brand,
      category,
      routine_step: routineStep,
      product_type: productType,
      inci_text: inci,
      image_url: imageUrl,
      source,
      source_url: sourceUrl,
    },
    metadata,
    skippedFields: [...new Set(skippedFields)],
    changedFields: [...new Set(changedFields)],
  };
}

export type DuplicateMatch = 'barcode' | 'source_id' | 'name_brand';

/** Détection de doublon par code-barres, identifiant source OBF, puis nom + marque normalisés. */
export function findDuplicateProduct<T extends { id: string; barcode: string | null; source_id?: string | null; name: string; brand: string }>(
  list: T[],
  candidate: { barcode?: string | null; sourceId?: string | null; name: string; brand: string },
  excludeId?: string,
): { product: T; match: DuplicateMatch } | null {
  const barcode = candidate.barcode ? normalizeBarcode(candidate.barcode) : '';
  const sourceId = candidate.sourceId ? normalizeBarcode(candidate.sourceId) : '';
  const loose = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const name = loose(candidate.name || '');
  const brand = loose(candidate.brand || '');
  for (const p of list) {
    if (excludeId && p.id === excludeId) continue;
    if (barcode && p.barcode && normalizeBarcode(p.barcode) === barcode) return { product: p, match: 'barcode' };
  }
  if (sourceId) {
    for (const p of list) {
      if (excludeId && p.id === excludeId) continue;
      if (p.source_id && normalizeBarcode(p.source_id) === sourceId) return { product: p, match: 'source_id' };
    }
  }
  if (name && name !== loose(OBF_FALLBACK_NAME)) {
    for (const p of list) {
      if (excludeId && p.id === excludeId) continue;
      const pName = loose(p.name || '');
      const pBrand = loose(p.brand || '');
      if (pName !== name) continue;
      if (brand && pBrand) {
        if (brand === pBrand) return { product: p, match: 'name_brand' };
      } else if (!brand && !pBrand && name.length >= 10) {
        return { product: p, match: 'name_brand' };
      }
    }
  }
  return null;
}

export interface MissingField {
  field: string;
  label: string;
}

/** Liste honnête des informations manquantes sur une fiche produit (affichée dans l'UI et exploitable par l'IA). */
export function missingProductFields(p: {
  name?: string | null;
  brand?: string | null;
  barcode?: string | null;
  inci_text?: string | null;
  image_url?: string | null;
  category?: string | null;
  source_url?: string | null;
  source?: string | null;
}): MissingField[] {
  const missing: MissingField[] = [];
  if (!p.name || p.name === OBF_FALLBACK_NAME) missing.push({ field: 'name', label: 'Nom du produit' });
  if (!p.brand) missing.push({ field: 'brand', label: 'Marque' });
  if (!p.barcode) missing.push({ field: 'barcode', label: 'Code-barres' });
  if (!p.inci_text || p.inci_text.trim().length < 10) missing.push({ field: 'inci_text', label: 'Liste INCI complète' });
  if (!p.image_url) missing.push({ field: 'image_url', label: 'Photo du produit' });
  if (!p.category || p.category === 'other') missing.push({ field: 'category', label: 'Catégorie précise' });
  if (!p.source_url && sourceLabel(p.source) !== 'Saisie locale') missing.push({ field: 'source_url', label: 'Lien vers la fiche source' });
  return missing;
}
