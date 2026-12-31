import { query, queryOne } from './db';
import { parseInciList } from './inci';
import { analyzeCosmetic, type AnalysisProfile, type CosmeticAnalysis } from './engine/cosmetic';
import { guessCategory, sourceLabel, stepForCategory, type ProductCategory } from './product-mapping';
import {
  getObfClient,
  normalizeBarcode,
  mergeObfIntoExisting,
  findDuplicateProduct,
  type DuplicateMatch,
  type ObfClient,
  type ObfMappedProduct,
  type ProductMergeTarget,
  OBF_FALLBACK_NAME,
} from './obf';
import {
  friendlyUpcItemDbError,
  getUpcItemDbClient,
  type UpcItemDbClient,
  type UpcItemDbLookupResult,
} from './upcitemdb';

export { guessCategory, stepForCategory };
export { PRODUCT_CATEGORIES, CATEGORY_LABELS, sourceLabel } from './product-mapping';
export type { ProductCategory } from './product-mapping';

export type ProductDataStatus = 'unknown' | 'complete' | 'partial' | 'missing_inci' | 'manual';

export interface Product {
  id: string;
  barcode: string | null;
  name: string;
  brand: string;
  category: ProductCategory;
  routine_step: string;
  product_type: string;
  inci_text: string;
  image_url: string | null;
  source: string;
  source_url: string | null;
  created_at?: string;
  // Métadonnées d'enrichissement (migration 002). Optionnelles pour rester compatible
  // avec les objets produits construits dans les tests unitaires.
  source_id?: string | null;
  obf_categories?: string;
  photo_urls?: string[];
  labels?: string[];
  countries?: string[];
  quantity?: string;
  completeness?: number;
  data_status?: ProductDataStatus;
  manual_fields?: string[];
  last_fetched_at?: string | null;
  last_synced_at?: string | null;
  obf_last_modified?: string | null;
  raw_source?: Record<string, unknown>;
}

export interface ProductWithAnalysis extends Product {
  analysis: CosmeticAnalysis;
}

/** Champs métier qu'une synchronisation Open Beauty Facts ne doit jamais écraser après saisie manuelle. */
export const MANUAL_PROTECTED_FIELDS = ['name', 'brand', 'category', 'routine_step', 'product_type', 'inci_text', 'image_url'];

export const PENDING_PRODUCT_ID = 'pending';

export async function getProductById(id: string): Promise<Product | null> {
  return queryOne<Product>('SELECT * FROM products WHERE id = $1', [id]);
}

export async function listProducts(): Promise<Product[]> {
  return query<Product>('SELECT * FROM products ORDER BY category, brand, name');
}

export async function getProductByBarcode(barcode: string): Promise<Product | null> {
  return queryOne<Product>('SELECT * FROM products WHERE barcode = $1', [normalizeBarcode(barcode)]);
}

export interface SaveProductInput {
  barcode?: string | null;
  name: string;
  brand?: string;
  category: ProductCategory;
  routineStep?: string;
  productType?: string;
  inciText: string;
  imageUrl?: string | null;
  source: string;
  sourceUrl?: string | null;
}

/** Enregistre une fiche saisie localement. Une saisie manuelle devient prioritaire (jamais écrasée par OBF). */
export async function saveProduct(input: SaveProductInput): Promise<Product> {
  const ingredients = parseInciList(input.inciText);
  const isManual = input.source === 'manual';
  // Produit identifié via UPCitemdb puis INCI vérifiée par l'utilisateur : les champs restent protégés
  // face aux synchronisations Open Beauty Facts, comme une fiche manuelle.
  const isProtected = isManual || input.source === 'upcitemdb';
  const manualFields = isProtected ? [...MANUAL_PROTECTED_FIELDS] : [];
  const dataStatus: ProductDataStatus = isManual ? 'manual' : input.inciText.trim().length >= 10 ? 'complete' : 'missing_inci';
  const rows = await query<Product>(
    `INSERT INTO products (barcode, name, brand, category, routine_step, product_type, inci_text, ingredients, image_url, source, source_url, data_status, manual_fields, last_fetched_at, last_synced_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now(),now())
     ON CONFLICT (barcode) DO UPDATE SET
       name = EXCLUDED.name, brand = EXCLUDED.brand, category = EXCLUDED.category,
       routine_step = EXCLUDED.routine_step, product_type = EXCLUDED.product_type,
       inci_text = EXCLUDED.inci_text, ingredients = EXCLUDED.ingredients,
       image_url = EXCLUDED.image_url, source = EXCLUDED.source, source_url = EXCLUDED.source_url,
       data_status = EXCLUDED.data_status,
       manual_fields = CASE WHEN EXCLUDED.source IN ('manual', 'upcitemdb') THEN EXCLUDED.manual_fields ELSE products.manual_fields END,
       last_fetched_at = now(), last_synced_at = now()
     RETURNING *`,
    [
      input.barcode ? normalizeBarcode(input.barcode) : null,
      input.name,
      input.brand ?? '',
      input.category,
      input.routineStep ?? stepForCategory(input.category, `${input.name} ${input.productType ?? ''}`),
      input.productType ?? '',
      input.inciText,
      JSON.stringify(ingredients),
      input.imageUrl ?? null,
      input.source,
      input.sourceUrl ?? null,
      dataStatus,
      manualFields,
    ],
  );
  return rows[0];
}

// ---------------------------------------------------------------------------
// Journal des synchronisations Open Beauty Facts
// ---------------------------------------------------------------------------

export interface ObfSyncRunInput {
  mode: 'barcode' | 'search' | 'import';
  query: string;
  status: 'success' | 'partial' | 'error';
  fetched?: number;
  imported?: number;
  updated?: number;
  skipped?: number;
  failed?: number;
  details?: Record<string, unknown>;
  startedAt?: Date;
}

/** Journalise une synchronisation OBF sans jamais faire échouer l'appelant. */
export async function recordObfSyncRun(input: ObfSyncRunInput): Promise<void> {
  try {
    await query(
      `INSERT INTO obf_sync_runs (mode, query, status, fetched, imported, updated, skipped, failed, details, started_at, finished_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())`,
      [
        input.mode,
        (input.query || '').slice(0, 200),
        input.status,
        input.fetched ?? 0,
        input.imported ?? 0,
        input.updated ?? 0,
        input.skipped ?? 0,
        input.failed ?? 0,
        JSON.stringify(input.details ?? {}),
        (input.startedAt ?? new Date()).toISOString(),
      ],
    );
  } catch (e) {
    console.warn('[obf] journal de synchronisation non enregistré:', e instanceof Error ? e.message : 'erreur inconnue');
  }
}

// ---------------------------------------------------------------------------
// Import contrôlé (anti-doublon, fusion protégeant les données manuelles)
// ---------------------------------------------------------------------------

export interface ImportObfOutcome {
  action: 'imported' | 'updated' | 'skipped';
  product: Product;
  match?: DuplicateMatch;
  duplicateOf?: string;
  skippedFields: string[];
  changedFields: string[];
}

function toMergeTarget(p: Product): ProductMergeTarget {
  return {
    name: p.name,
    brand: p.brand,
    category: p.category,
    routine_step: p.routine_step,
    product_type: p.product_type,
    inci_text: p.inci_text,
    image_url: p.image_url,
    source: p.source,
    source_url: p.source_url,
    manual_fields: p.manual_fields || [],
    data_status: p.data_status,
    source_id: p.source_id,
  };
}

/**
 * Importe ou met à jour une fiche Open Beauty Facts dans le catalogue local.
 * - Détecte les doublons par code-barres, identifiant source OBF puis nom + marque
 *   (un même nom/marque avec un code-barres différent n'est pas fusionné : variante distincte).
 * - Ne remplace jamais un champ saisi/vérifié manuellement (`manual_fields`, `data_status='manual'`).
 * - Une valeur OBF absente n'efface jamais une valeur locale.
 */
export async function importObfProduct(obf: ObfMappedProduct, existingByBarcode?: Product | null): Promise<ImportObfOutcome> {
  let duplicate: { product: Product; match: DuplicateMatch } | null = null;
  if (existingByBarcode) {
    duplicate = { product: existingByBarcode, match: 'barcode' };
  } else {
    const nameForLookup = obf.name === OBF_FALLBACK_NAME ? '' : obf.name;
    const candidates = await query<Product>(
      `SELECT * FROM products
        WHERE ($1 <> '' AND barcode = $1)
           OR ($2 <> '' AND source_id = $2)
           OR ($3 <> '' AND lower(name) = lower($3))
        LIMIT 60`,
      [obf.code || '', obf.sourceId || '', nameForLookup],
    );
    const found = findDuplicateProduct(
      candidates,
      { barcode: obf.code, sourceId: obf.sourceId, name: obf.name, brand: obf.brand },
    );
    if (found) {
      if (found.match === 'name_brand') {
        // Même nom + marque mais code-barres différent : produit distinct (format, variante…).
        const sameBarcode = !found.product.barcode || !obf.code || found.product.barcode === obf.code;
        if (sameBarcode) duplicate = found;
      } else {
        duplicate = found;
      }
    }
  }

  const now = new Date();
  const merged = mergeObfIntoExisting(duplicate ? toMergeTarget(duplicate.product) : null, obf, now);
  const ingredients = parseInciList(merged.fields.inci_text);

  if (!duplicate) {
    const rows = await query<Product>(
      `INSERT INTO products (
         barcode, name, brand, category, routine_step, product_type, inci_text, ingredients, image_url,
         source, source_url, source_id, obf_categories, photo_urls, labels, countries, quantity,
         completeness, data_status, manual_fields, last_fetched_at, last_synced_at, obf_last_modified, raw_source
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,now(),$21,$22,$23)
       RETURNING *`,
      [
        obf.code || null,
        merged.fields.name,
        merged.fields.brand,
        merged.fields.category,
        merged.fields.routine_step,
        merged.fields.product_type,
        merged.fields.inci_text,
        JSON.stringify(ingredients),
        merged.fields.image_url,
        merged.fields.source,
        merged.fields.source_url,
        merged.metadata.source_id,
        merged.metadata.obf_categories,
        JSON.stringify(merged.metadata.photo_urls),
        JSON.stringify(merged.metadata.labels),
        JSON.stringify(merged.metadata.countries),
        merged.metadata.quantity,
        merged.metadata.completeness,
        merged.metadata.data_status,
        [],
        merged.metadata.last_synced_at,
        merged.metadata.obf_last_modified,
        JSON.stringify(merged.metadata.raw_source),
      ],
    );
    return { action: 'imported', product: rows[0], skippedFields: merged.skippedFields, changedFields: merged.changedFields };
  }

  const rows = await query<Product>(
    `UPDATE products SET
       name = $2, brand = $3, category = $4, routine_step = $5, product_type = $6,
       inci_text = $7, ingredients = $8, image_url = $9, source = $10, source_url = $11,
       source_id = $12, obf_categories = $13, photo_urls = $14, labels = $15, countries = $16,
       quantity = $17, completeness = $18, data_status = $19, last_synced_at = $20,
       obf_last_modified = $21, raw_source = $22, last_fetched_at = now()
     WHERE id = $1
     RETURNING *`,
    [
      duplicate.product.id,
      merged.fields.name,
      merged.fields.brand,
      merged.fields.category,
      merged.fields.routine_step,
      merged.fields.product_type,
      merged.fields.inci_text,
      JSON.stringify(ingredients),
      merged.fields.image_url,
      merged.fields.source,
      merged.fields.source_url,
      merged.metadata.source_id,
      merged.metadata.obf_categories,
      JSON.stringify(merged.metadata.photo_urls),
      JSON.stringify(merged.metadata.labels),
      JSON.stringify(merged.metadata.countries),
      merged.metadata.quantity,
      merged.metadata.completeness,
      merged.metadata.data_status,
      merged.metadata.last_synced_at,
      merged.metadata.obf_last_modified,
      JSON.stringify(merged.metadata.raw_source),
    ],
  );
  return {
    action: merged.changedFields.length > 0 ? 'updated' : 'skipped',
    product: rows[0],
    match: duplicate.match,
    duplicateOf: duplicate.product.id,
    skippedFields: merged.skippedFields,
    changedFields: merged.changedFields,
  };
}

// ---------------------------------------------------------------------------
// Recherche par code-barres : local puis Open Beauty Facts (cache + import contrôlé)
// ---------------------------------------------------------------------------

export type CosmeticLookupOutcome =
  | {
      status: 'found';
      product: Product;
      analysisSource: string;
      notice: string;
      imported: boolean;
      fromCache: boolean;
      obf?: ObfMappedProduct;
    }
  | { status: 'incomplete'; pending: Product; obf: ObfMappedProduct; notice: string; fromCache: boolean; obfSource: 'cache' | 'open_beauty_facts' }
  | {
      status: 'identified';
      barcode: string;
      name: string;
      brand: string;
      source: 'upcitemdb';
      sourceLabel: string;
      notice: string;
      fromCache: boolean;
    }
  | { status: 'not_found'; message: string; fromCache?: boolean; obfSource?: 'cache' | 'open_beauty_facts'; upcSource?: 'cache' | 'upcitemdb' }
  | { status: 'error'; message: string; kind: string; httpStatus: number | null; fromCache?: boolean; obfSource?: 'cache' | 'open_beauty_facts'; upcSource?: 'cache' | 'upcitemdb' };

export interface CosmeticLookupOptions {
  client?: Pick<ObfClient, 'lookupProduct'>;
  upcClient?: Pick<UpcItemDbClient, 'lookup'>;
  getExisting?: (code: string) => Promise<Product | null>;
  /** Désactive l'écriture dans obf_sync_runs (tests unitaires sans base de données). */
  recordSync?: boolean;
}

function pendingFromObf(obf: ObfMappedProduct): Product {
  return {
    id: PENDING_PRODUCT_ID,
    barcode: obf.code,
    name: obf.name === OBF_FALLBACK_NAME ? 'Produit sans nom' : obf.name,
    brand: obf.brand,
    category: obf.category,
    routine_step: '',
    product_type: '',
    inci_text: '',
    image_url: obf.imageUrl,
    source: 'open_beauty_facts',
    source_url: obf.sourceUrl,
    source_id: obf.sourceId,
    photo_urls: obf.photoUrls,
    labels: obf.labels,
    countries: obf.countries,
    quantity: obf.quantity,
    completeness: obf.completeness,
    data_status: 'missing_inci',
  };
}

/**
 * Recherche détaillée par code-barres : catalogue local → Open Beauty Facts → UPCitemdb (dernier recours).
 * - Fiche locale avec INCI suffisante : réponse immédiate, aucun appel réseau.
 * - Sinon : cache OBF puis API v2, import/mise à jour contrôlée, journalisation.
 * - Produit connu d'OBF mais sans INCI : fiche « incomplète » (non analysable).
 * - Absent d'OBF : UPCitemdb (essai gratuit) fournit uniquement titre + marque pour demander la photo INCI.
 * - Une erreur ou une limite atteinte n'est jamais assimilée à une absence de produit.
 */
export async function lookupCosmeticBarcodeOutcome(
  barcode: string,
  opts: CosmeticLookupOptions = {},
): Promise<CosmeticLookupOutcome> {
  const clean = normalizeBarcode(barcode);
  if (clean.length < 4 || clean.length > 32) {
    return { status: 'not_found', message: 'Code-barres invalide. Saisissez la liste INCI manuellement.' };
  }
  const existing = opts.getExisting ? await opts.getExisting(clean) : await getProductByBarcode(clean);
  if (existing && existing.inci_text && existing.inci_text.length > 20) {
    return {
      status: 'found',
      product: existing,
      analysisSource: existing.source,
      notice: 'Produit trouvé dans le catalogue local.',
      imported: false,
      fromCache: false,
    };
  }

  const recordRun: typeof recordObfSyncRun = opts.recordSync === false
    ? async () => undefined
    : recordObfSyncRun;
  const client = opts.client ?? getObfClient();
  const res = await client.lookupProduct(clean);

  if (res.status === 'found') {
    const fromCache = res.source === 'cache';
    if (res.product.inciText.length < 10) {
      await recordRun({
        mode: 'barcode', query: clean, status: 'partial', fetched: 1, skipped: 1,
        details: { reason: 'missing_inci', source: res.source },
      });
      if (existing) {
        return {
          status: 'found', product: existing, analysisSource: existing.source,
          notice: 'Open Beauty Facts ne fournit pas de liste INCI pour ce produit.',
          imported: false, fromCache, obf: res.product,
        };
      }
      return {
        status: 'incomplete',
        pending: pendingFromObf(res.product),
        obf: res.product,
        notice: 'Produit identifié via Open Beauty Facts, mais sans liste INCI : pour l’analyser, photographiez la liste INCI au dos du produit ou saisissez-la, vérifiez-la puis enregistrez-la.',
        fromCache,
        obfSource: res.source,
      };
    }
    const out = await importObfProduct(res.product, existing);
    await recordRun({
      mode: 'barcode', query: clean, status: 'success', fetched: 1,
      imported: out.action === 'imported' ? 1 : 0,
      updated: out.action === 'updated' ? 1 : 0,
      skipped: out.action === 'skipped' ? 1 : 0,
      details: { source: res.source, match: out.match ?? null, changed: out.changedFields, skippedFields: out.skippedFields },
    });
    return {
      status: 'found',
      product: out.product,
      analysisSource: 'open_beauty_facts',
      notice: `Fiche récupérée depuis ${fromCache ? 'le cache ' : ''}Open Beauty Facts (base collaborative, données possiblement incomplètes).`,
      imported: out.action === 'imported',
      fromCache,
      obf: res.product,
    };
  }

  if (res.status === 'not_found') {
    if (res.source !== 'cache') {
      await recordRun({ mode: 'barcode', query: clean, status: 'success', fetched: 1, skipped: 1, details: { reason: 'not_found' } });
    }
    if (existing) {
      return {
        status: 'found', product: existing, analysisSource: existing.source,
        notice: 'Produit local sans liste INCI complète ; Open Beauty Facts ne le connaît pas.',
        imported: false, fromCache: res.source === 'cache',
      };
    }
  } else if (res.source !== 'cache') {
    // Erreur réseau, HTTP, JSON, limite de débit ou délai dépassé côté Open Beauty Facts.
    await recordRun({
      mode: 'barcode', query: clean, status: 'error', fetched: 0, failed: 1,
      details: { errorKind: res.errorKind, httpStatus: res.httpStatus },
    });
    if (existing) {
      return {
        status: 'found', product: existing, analysisSource: existing.source,
        notice: 'Open Beauty Facts indisponible ; analyse basée sur la fiche locale.',
        imported: false, fromCache: false,
      };
    }
  }

  // Dernier recours : UPCitemdb, serveur uniquement, titre + marque seulement (jamais la description).
  const upcClient = opts.upcClient ?? getUpcItemDbClient();
  let upcRes: UpcItemDbLookupResult;
  try {
    upcRes = await upcClient.lookup(clean);
  } catch {
    upcRes = {
      status: 'error', code: clean, source: 'upcitemdb', errorKind: 'network', httpStatus: null,
      message: friendlyUpcItemDbError('network'), cached: false,
    };
  }

  if (upcRes.status === 'identified') {
    return {
      status: 'identified',
      barcode: clean,
      name: upcRes.product.name,
      brand: upcRes.product.brand,
      source: 'upcitemdb',
      sourceLabel: sourceLabel('upcitemdb'),
      notice: 'Produit identifié via UPCitemdb (nom et marque uniquement). Pour l’analyser, photographiez la liste INCI au dos du produit, vérifiez-la puis enregistrez-la.',
      fromCache: upcRes.source === 'cache',
    };
  }

  if (res.status === 'not_found' && upcRes.status === 'not_found') {
    return {
      status: 'not_found',
      message: 'Produit introuvable dans le catalogue local, Open Beauty Facts et UPCitemdb. Vous pouvez saisir la liste INCI manuellement.',
      fromCache: res.source === 'cache' && upcRes.source === 'cache',
      obfSource: res.source,
      upcSource: upcRes.source,
    };
  }

  if (res.status === 'error') {
    const obfMsg = res.message.replace(/[.\s]+$/, '');
    const upcDetail = upcRes.status === 'error' ? upcRes.message.replace(/[.\s]+$/, '') : 'produit absent de la base de secours';
    return {
      status: 'error',
      message: `Recherche indisponible : ${obfMsg}. Recherche de secours UPCitemdb indisponible : ${upcDetail}. Vous pouvez saisir la liste INCI manuellement.`,
      kind: upcRes.status === 'error' && upcRes.errorKind === 'rate_limited' ? 'rate_limited' : res.errorKind,
      httpStatus: (upcRes.status === 'error' ? upcRes.httpStatus : null) ?? res.httpStatus,
      fromCache: false,
      obfSource: res.source,
      upcSource: upcRes.status === 'error' ? upcRes.source : upcRes.source,
    };
  }

  // Ici : OBF a répondu une absence valide, mais UPCitemdb a échoué ou atteint sa limite.
  const upcError = upcRes as Extract<UpcItemDbLookupResult, { status: 'error' }>;
  return {
    status: 'error',
    message: `Produit absent d’Open Beauty Facts, mais la recherche de secours UPCitemdb a échoué : ${upcError.message.replace(/[.\s]+$/, '')}.`,
    kind: upcError.errorKind,
    httpStatus: upcError.httpStatus,
    fromCache: false,
    obfSource: res.source,
    upcSource: upcError.source,
  };
}

/** Recherche un produit par code-barres : base locale puis Open Beauty Facts (ODbL). */
export async function lookupCosmeticBarcode(barcode: string): Promise<{ product: Product; analysisSource: string; notice?: string } | null> {
  const out = await lookupCosmeticBarcodeOutcome(barcode);
  if (out.status === 'found') return { product: out.product, analysisSource: out.analysisSource, notice: out.notice };
  return null;
}

// ---------------------------------------------------------------------------
// Recherche locale enrichie (nom, marque, code-barres, type, catégorie OBF)
// ---------------------------------------------------------------------------

export interface ProductSearchParams {
  q?: string;
  category?: string;
  brand?: string;
  page?: number;
  pageSize?: number;
}

export interface ProductSearchResult {
  products: Product[];
  total: number;
  page: number;
  pageSize: number;
  paginated: boolean;
}

function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (m) => `\\${m}`);
}

/** Recherche dans le catalogue local par nom, marque, type, étape, catégorie OBF ou code-barres. */
export async function searchLocalProducts(params: ProductSearchParams = {}): Promise<ProductSearchResult> {
  const q = (params.q || '').trim().replace(/^#/, '').slice(0, 120);
  const category = (params.category || '').trim().toLowerCase().slice(0, 40);
  const brand = (params.brand || '').trim().slice(0, 80);
  const paginated = params.page !== undefined || params.pageSize !== undefined;
  const page = Math.max(1, Math.trunc(Number(params.page) || 1));
  const pageSize = Math.max(1, Math.min(48, Math.trunc(Number(params.pageSize) || 24)));
  const like = `%${escapeLike(q)}%`;
  const brandLike = `%${escapeLike(brand)}%`;

  const where = `WHERE ($1 = '' OR p.name ILIKE $2 ESCAPE '\\' OR p.brand ILIKE $2 ESCAPE '\\' OR p.product_type ILIKE $2 ESCAPE '\\'
                    OR p.routine_step ILIKE $2 ESCAPE '\\' OR p.obf_categories ILIKE $2 ESCAPE '\\'
                    OR COALESCE(p.barcode, '') ILIKE $2 ESCAPE '\\' OR COALESCE(p.source_id, '') ILIKE $2 ESCAPE '\\')
               AND ($3 = '' OR p.category = $3)
               AND ($4 = '' OR p.brand ILIKE $5 ESCAPE '\\')`;
  const baseParams = [q, like, category, brand, brandLike];

  const countRow = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM products p ${where}`, baseParams);
  const total = countRow?.n ?? 0;

  const orderBy = `ORDER BY p.category, p.brand, p.name`;
  if (!paginated) {
    const products = await query<Product>(`SELECT p.* FROM products p ${where} ${orderBy}`, baseParams);
    return { products, total, page: 1, pageSize: total || pageSize, paginated: false };
  }
  const offset = (page - 1) * pageSize;
  const products = await query<Product>(
    `SELECT p.* FROM products p ${where} ${orderBy} LIMIT $6 OFFSET $7`,
    [...baseParams, pageSize, offset],
  );
  return { products, total, page, pageSize, paginated: true };
}

export function analyzeProduct(product: Product, profile: AnalysisProfile): CosmeticAnalysis {
  return analyzeCosmetic(product.inci_text, profile, { category: product.category, productName: product.name, brand: product.brand });
}

export async function listProductsForProfile(profile: AnalysisProfile): Promise<ProductWithAnalysis[]> {
  const products = await listProducts();
  return products
    .filter((p) => p.inci_text)
    .map((p) => ({ ...p, analysis: analyzeProduct(p, profile) }))
    .sort((a, b) => b.analysis.score - a.analysis.score);
}
