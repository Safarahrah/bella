// Client UPCitemdb (essai gratuit, serveur uniquement) : dernier recours du scan cosmétique.
// Seuls `title` et `brand` sont lus et conservés ; la description, les images et les offres ne sont
// jamais analysées ni stockées. Les erreurs et limites de débit ne sont jamais mises en cache
// et ne sont jamais assimilées à une absence de produit.

import { query, queryOne } from './db';
import { normalizeBarcode } from './obf';

export const UPCITEMDB_DEFAULT_BASE_URL = 'https://api.upcitemdb.com/prod/trial';
/** Limite de l'essai gratuit : 100 requêtes combinées par jour (par IP). */
export const UPCITEMDB_DAILY_LIMIT = 100;

/** User-Agent identifiable : nom de l'application + contact (UPCITEMDB_CONTACT, sinon OBF_CONTACT). */
export function buildUpcItemDbUserAgent(contact?: string): string {
  const c = (contact || process.env.UPCITEMDB_CONTACT || process.env.OBF_CONTACT || 'dev@bella.local').trim();
  return `BELLA/1.0 (contact: ${c})`;
}

export type UpcItemDbErrorKind = 'rate_limited' | 'http' | 'network' | 'invalid_json' | 'timeout' | 'invalid_code';
export type UpcItemDbCacheStatus = 'hit' | 'miss';

export interface UpcItemDbIdentity {
  code: string;
  name: string;
  brand: string;
  source: 'upcitemdb';
  sourceLabel: 'UPCitemdb';
  sourceUrl: null;
}

export function friendlyUpcItemDbError(kind: UpcItemDbErrorKind, httpStatus?: number | null): string {
  switch (kind) {
    case 'rate_limited':
      return 'La limite de requêtes UPCitemdb est atteinte (100 recherches par jour en essai gratuit). Réessayez plus tard ou saisissez la liste INCI manuellement.';
    case 'timeout':
      return 'UPCitemdb n’a pas répondu à temps. Réessayez plus tard ou saisissez la liste INCI manuellement.';
    case 'invalid_json':
      return 'La réponse d’UPCitemdb est illisible ou inexploitable. Réessayez plus tard ou saisissez la liste INCI manuellement.';
    case 'network':
      return 'UPCitemdb est momentanément injoignable. Réessayez plus tard ou saisissez la liste INCI manuellement.';
    case 'invalid_code':
      return 'Code-barres invalide pour la recherche UPCitemdb. Saisissez la liste INCI manuellement.';
    case 'http':
    default:
      return `UPCitemdb est momentanément indisponible${httpStatus ? ` (erreur ${httpStatus})` : ''}. Réessayez plus tard ou saisissez la liste INCI manuellement.`;
  }
}

function cleanText(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
}

function cleanBrand(v: unknown): string {
  const b = cleanText(v);
  return /^(n\/?a|unknown|none|non communiqu[eé]e?)$/i.test(b) ? '' : b;
}

/**
 * Transforme un élément UPCitemdb en identité minimale : nom (`title`) et marque (`brand`) uniquement.
 * Aucun autre champ (description, images, offres, prix…) n'est lu. Retourne null si le titre manque.
 */
export function mapUpcItemDbItem(raw: unknown, fallbackCode = ''): UpcItemDbIdentity | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  const name = cleanText(item.title);
  if (!name) return null;
  return {
    code: normalizeBarcode(fallbackCode),
    name,
    brand: cleanBrand(item.brand),
    source: 'upcitemdb',
    sourceLabel: 'UPCitemdb',
    sourceUrl: null,
  };
}

export function upcItemDbCacheKey(code: string): string {
  return `upcitemdb:${normalizeBarcode(code)}`;
}

export interface UpcItemDbCacheEntry {
  cacheKey: string;
  query: string;
  status: UpcItemDbCacheStatus;
  httpStatus: number | null;
  payload: unknown;
  fetchedAt: string;
  expiresAt: string;
}

export interface UpcItemDbCacheStore {
  get(cacheKey: string, now: Date): Promise<UpcItemDbCacheEntry | null>;
  set(entry: UpcItemDbCacheEntry): Promise<void>;
}

/** Cache persistant PostgreSQL (table upcitemdb_cache). Défaillance silencieuse : on continue sans cache. */
export const pgUpcItemDbCacheStore: UpcItemDbCacheStore = {
  async get(cacheKey, now) {
    try {
      const row = await queryOne<{
        cache_key: string;
        query: string;
        status: UpcItemDbCacheStatus;
        http_status: number | null;
        payload: unknown;
        fetched_at: Date | string;
        expires_at: Date | string;
      }>(
        `SELECT cache_key, query, status, http_status, payload, fetched_at, expires_at
           FROM upcitemdb_cache WHERE cache_key = $1 AND expires_at > $2`,
        [cacheKey, now.toISOString()],
      );
      if (!row) return null;
      return {
        cacheKey: row.cache_key,
        query: row.query,
        status: row.status,
        httpStatus: row.http_status,
        payload: row.payload,
        fetchedAt: new Date(row.fetched_at).toISOString(),
        expiresAt: new Date(row.expires_at).toISOString(),
      };
    } catch (e) {
      console.warn('[upcitemdb] cache illisible:', e instanceof Error ? e.message : 'erreur inconnue');
      return null;
    }
  },
  async set(entry) {
    try {
      await query(
        `INSERT INTO upcitemdb_cache (cache_key, query, status, http_status, payload, fetched_at, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (cache_key) DO UPDATE SET
           query = EXCLUDED.query, status = EXCLUDED.status, http_status = EXCLUDED.http_status,
           payload = EXCLUDED.payload, fetched_at = EXCLUDED.fetched_at, expires_at = EXCLUDED.expires_at`,
        [
          entry.cacheKey,
          entry.query,
          entry.status,
          entry.httpStatus,
          entry.payload === null || entry.payload === undefined ? null : JSON.stringify(entry.payload),
          entry.fetchedAt,
          entry.expiresAt,
        ],
      );
    } catch (e) {
      console.warn('[upcitemdb] cache non enregistré:', e instanceof Error ? e.message : 'erreur inconnue');
    }
  },
};

export type UpcItemDbLookupResult =
  | {
      status: 'identified';
      code: string;
      product: UpcItemDbIdentity;
      source: 'cache' | 'upcitemdb';
      fetchedAt: string;
      expiresAt: string;
    }
  | { status: 'not_found'; code: string; source: 'cache' | 'upcitemdb'; message: string; fetchedAt: string; expiresAt: string }
  | {
      status: 'error';
      code: string;
      source: 'upcitemdb';
      errorKind: UpcItemDbErrorKind;
      httpStatus: number | null;
      message: string;
      cached: false;
    };

export interface UpcItemDbClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  cache?: UpcItemDbCacheStore;
  now?: () => Date;
  timeoutMs?: number;
  productTtlMs?: number;
  missTtlMs?: number;
  userAgent?: string;
}

export class UpcItemDbError extends Error {
  kind: UpcItemDbErrorKind;
  httpStatus: number | null;
  constructor(kind: UpcItemDbErrorKind, httpStatus: number | null, message: string) {
    super(message);
    this.name = 'UpcItemDbError';
    this.kind = kind;
    this.httpStatus = httpStatus;
  }
}

function classifyError(e: unknown): { kind: UpcItemDbErrorKind; httpStatus: number | null } {
  if (e instanceof UpcItemDbError) return { kind: e.kind, httpStatus: e.httpStatus };
  const name = e instanceof Error ? e.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') return { kind: 'timeout', httpStatus: null };
  return { kind: 'network', httpStatus: null };
}

function retryAfterMs(res: Response): number | null {
  try {
    const h = res.headers?.get?.('retry-after');
    if (!h) return null;
    const sec = Number(h);
    if (Number.isFinite(sec) && sec > 0) return Math.min(sec * 1000, 24 * 3600_000);
    const at = Date.parse(h);
    if (Number.isFinite(at)) return Math.min(Math.max(1000, at - Date.now()), 24 * 3600_000);
  } catch {
    // en-tête illisible
  }
  return null;
}

export class UpcItemDbClient {
  readonly baseUrl: string;
  readonly fetchImpl: typeof fetch;
  readonly cache: UpcItemDbCacheStore;
  readonly now: () => Date;
  readonly timeoutMs: number;
  readonly productTtlMs: number;
  readonly missTtlMs: number;
  readonly userAgent: string;

  constructor(opts: UpcItemDbClientOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? (process.env.UPCITEMDB_BASE_URL || UPCITEMDB_DEFAULT_BASE_URL)).replace(/\/+$/, '');
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.cache = opts.cache ?? pgUpcItemDbCacheStore;
    this.now = opts.now ?? (() => new Date());
    const configuredTimeout = Number(process.env.UPCITEMDB_TIMEOUT_MS || 10000);
    this.timeoutMs = opts.timeoutMs ?? (Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 10000);
    // Les fiches produits changent rarement ; une absence valide est gardée 24 h pour économiser le quota.
    this.productTtlMs = opts.productTtlMs ?? 30 * 86400_000;
    this.missTtlMs = opts.missTtlMs ?? 24 * 3600_000;
    this.userAgent = opts.userAgent ?? (process.env.UPCITEMDB_USER_AGENT?.trim() || buildUpcItemDbUserAgent());
  }

  private async cacheGet(key: string): Promise<UpcItemDbCacheEntry | null> {
    try {
      return await this.cache.get(key, this.now());
    } catch {
      return null;
    }
  }

  private async cacheSet(entry: UpcItemDbCacheEntry): Promise<void> {
    try {
      await this.cache.set(entry);
    } catch {
      // le cache ne doit jamais faire échouer une requête
    }
  }

  /** Recherche un code-barres : cache d'abord, puis API d'essai UPCitemdb (nom + marque uniquement). */
  async lookup(rawCode: string): Promise<UpcItemDbLookupResult> {
    const code = normalizeBarcode(rawCode);
    if (code.length < 4 || code.length > 32) {
      return {
        status: 'error', code, source: 'upcitemdb', errorKind: 'invalid_code', httpStatus: null,
        message: friendlyUpcItemDbError('invalid_code'), cached: false,
      };
    }
    const key = upcItemDbCacheKey(code);
    const cached = await this.cacheGet(key);
    if (cached) {
      if (cached.status === 'hit' && cached.payload) {
        const identity = mapUpcItemDbItem(cached.payload, code);
        if (identity) {
          return { status: 'identified', code, product: identity, source: 'cache', fetchedAt: cached.fetchedAt, expiresAt: cached.expiresAt };
        }
      } else if (cached.status === 'miss') {
        return {
          status: 'not_found', code, source: 'cache',
          message: 'Produit absent d’UPCitemdb (absence mise en cache).',
          fetchedAt: cached.fetchedAt, expiresAt: cached.expiresAt,
        };
      }
    }

    const now = this.now();
    const url = `${this.baseUrl}/lookup?upc=${encodeURIComponent(code)}`;
    try {
      const res = await this.fetchImpl(url, {
        headers: { 'User-Agent': this.userAgent, Accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
        cache: 'no-store',
      });
      if (res.status === 429) {
        const ra = retryAfterMs(res);
        throw new UpcItemDbError('rate_limited', 429, `UPCitemdb HTTP 429${ra ? ` (Retry-After ${Math.round(ra / 1000)}s)` : ''}`);
      }
      let data: unknown = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      const obj = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
      const bodyCode = typeof obj?.code === 'string' ? obj.code.toUpperCase() : '';
      if (bodyCode === 'EXCEED_LIMIT' || bodyCode === 'TOO_FAST') {
        // Certaines réponses de quota arrivent avec un statut HTTP autre que 429 : jamais une absence.
        throw new UpcItemDbError('rate_limited', res.status, `UPCitemdb ${bodyCode}`);
      }
      if (bodyCode === 'INVALID_QUERY') throw new UpcItemDbError('invalid_code', res.status, 'Requête UPCitemdb invalide');
      if (!res.ok) throw new UpcItemDbError('http', res.status, `UPCitemdb HTTP ${res.status}`);
      if (!obj) throw new UpcItemDbError('invalid_json', res.status, 'JSON invalide');
      if (bodyCode !== 'OK') throw new UpcItemDbError('invalid_json', res.status, 'Réponse UPCitemdb inattendue');
      const items = Array.isArray(obj.items) ? obj.items : null;
      if (!items) throw new UpcItemDbError('invalid_json', res.status, 'Réponse UPCitemdb sans liste items');

      if (items.length === 0) {
        const totalNum = typeof obj.total === 'number' ? obj.total : Number(obj.total);
        if (Number.isFinite(totalNum) && totalNum > 0) {
          throw new UpcItemDbError('invalid_json', res.status, 'Réponse UPCitemdb incohérente (total > 0 sans article)');
        }
        // Absence valide (code OK, aucun article) : mise en cache courte pour préserver le quota.
        const expiresAt = new Date(now.getTime() + this.missTtlMs).toISOString();
        await this.cacheSet({
          cacheKey: key, query: code, status: 'miss', httpStatus: res.status,
          payload: { total: 0 }, fetchedAt: now.toISOString(), expiresAt,
        });
        return {
          status: 'not_found', code, source: 'upcitemdb',
          message: 'Produit absent d’UPCitemdb.', fetchedAt: now.toISOString(), expiresAt,
        };
      }

      let identity: UpcItemDbIdentity | null = null;
      for (const item of items) {
        identity = mapUpcItemDbItem(item, code);
        if (identity) break;
      }
      if (!identity) throw new UpcItemDbError('invalid_json', res.status, 'Réponse UPCitemdb sans nom exploitable');
      const expiresAt = new Date(now.getTime() + this.productTtlMs).toISOString();
      // On ne met en cache que le titre et la marque : jamais la description ni les autres champs.
      await this.cacheSet({
        cacheKey: key, query: code, status: 'hit', httpStatus: res.status,
        payload: { title: identity.name, brand: identity.brand }, fetchedAt: now.toISOString(), expiresAt,
      });
      return { status: 'identified', code, product: identity, source: 'upcitemdb', fetchedAt: now.toISOString(), expiresAt };
    } catch (e) {
      const { kind, httpStatus } = classifyError(e);
      const message = friendlyUpcItemDbError(kind, httpStatus);
      // Aucune erreur (réseau, timeout, HTTP, JSON, 429, limite atteinte) n'est mise en cache.
      console.warn(`[upcitemdb] échec lookup ${code}: kind=${kind} httpStatus=${httpStatus ?? 'aucun'} message=${e instanceof Error ? e.message.slice(0, 160) : 'erreur inconnue'}`);
      return { status: 'error', code, source: 'upcitemdb', errorKind: kind, httpStatus, message, cached: false };
    }
  }
}

export function getUpcItemDbClient(overrides: UpcItemDbClientOptions = {}): UpcItemDbClient {
  return new UpcItemDbClient(overrides);
}
