import { query, queryOne } from './db';
import { parseInciList } from './inci';
import { analyzeCosmetic, type AnalysisProfile, type CosmeticAnalysis } from './engine/cosmetic';

export type ProductCategory = 'cleanser' | 'moisturizer' | 'sunscreen' | 'treatment' | 'eye' | 'toner' | 'mask' | 'other';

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
}

export interface ProductWithAnalysis extends Product {
  analysis: CosmeticAnalysis;
}

const OBF_UA = 'BELLAApp/1.0 (local development; contact: dev@bella.local)';

interface ObfProduct {
  code?: string;
  product_name?: string;
  brands?: string;
  categories?: string;
  ingredients_text?: string;
  image_front_url?: string;
  image_url?: string;
}

export function guessCategory(text: string): ProductCategory {
  const t = (text || '').toLowerCase();
  if (/sunscreen|sun cream|sun gel|solaire|spf|anthelios|uvmune/.test(t)) return 'sunscreen';
  if (/cleanser|nettoyant|face wash|gel nettoyant|cleansing/.test(t)) return 'cleanser';
  if (/eye|contour/.test(t)) return 'eye';
  if (/serum|sérum|exfoliant|peeling|retinol|niacinamide|traitement|treatment|effaclar|bha|aha/.test(t)) return 'treatment';
  if (/moisturi|hydrat|cream|crème|baume|gel/.test(t)) return 'moisturizer';
  if (/toner|tonique|lotion/.test(t)) return 'toner';
  if (/mask|masque/.test(t)) return 'mask';
  return 'other';
}

function stepForCategory(category: ProductCategory, text: string): string {
  const t = text.toLowerCase();
  if (category === 'sunscreen') return 'Protection solaire';
  if (category === 'cleanser') return 'Nettoyant';
  if (category === 'eye') return 'Contour des yeux';
  if (category === 'moisturizer') return /baume|réparateur|reparateur/.test(t) ? 'Soin réparateur' : 'Hydratant';
  if (category === 'treatment') {
    if (/retinol|rétinol|rétinoïde|retinoide/.test(t)) return 'Rétinoïde';
    if (/exfoliant|bha|aha|peeling|salicylic/.test(t)) return 'Exfoliant';
    return 'Sérum';
  }
  if (category === 'toner') return 'Tonique';
  if (category === 'mask') return 'Masque';
  return 'Soin';
}

export async function getProductById(id: string): Promise<Product | null> {
  return queryOne<Product>('SELECT * FROM products WHERE id = $1', [id]);
}

export async function listProducts(): Promise<Product[]> {
  return query<Product>('SELECT * FROM products ORDER BY category, brand, name');
}

export async function saveProduct(input: {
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
}): Promise<Product> {
  const ingredients = parseInciList(input.inciText);
  const rows = await query<Product>(
    `INSERT INTO products (barcode, name, brand, category, routine_step, product_type, inci_text, ingredients, image_url, source, source_url, last_fetched_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
     ON CONFLICT (barcode) DO UPDATE SET
       name = EXCLUDED.name, brand = EXCLUDED.brand, category = EXCLUDED.category,
       routine_step = EXCLUDED.routine_step, product_type = EXCLUDED.product_type,
       inci_text = EXCLUDED.inci_text, ingredients = EXCLUDED.ingredients,
       image_url = EXCLUDED.image_url, source = EXCLUDED.source, source_url = EXCLUDED.source_url,
       last_fetched_at = now()
     RETURNING *`,
    [
      input.barcode ?? null,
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
    ],
  );
  return rows[0];
}

/** Recherche un produit par code-barres : base locale puis Open Beauty Facts (ODbL). */
export async function lookupCosmeticBarcode(barcode: string): Promise<{ product: Product; analysisSource: string; notice?: string } | null> {
  const clean = barcode.replace(/[^0-9A-Za-z]/g, '');
  if (!clean) return null;
  const existing = await queryOne<Product>('SELECT * FROM products WHERE barcode = $1', [clean]);
  if (existing) {
    if (existing.inci_text && existing.inci_text.length > 20) {
      return { product: existing, analysisSource: existing.source, notice: 'Produit trouvé dans le catalogue local.' };
    }
  }
  // Open Beauty Facts
  try {
    const res = await fetch(
      `https://world.openbeautyfacts.org/api/v2/product/${encodeURIComponent(clean)}.json?fields=code,product_name,brands,categories,ingredients_text,image_front_url,image_url`,
      { headers: { 'User-Agent': OBF_UA }, signal: AbortSignal.timeout(12000), cache: 'no-store' },
    );
    if (!res.ok) throw new Error(`OBF HTTP ${res.status}`);
    const data = (await res.json()) as { status?: number; product?: ObfProduct };
    if (data.status !== 1 || !data.product) {
      if (existing) return { product: existing, analysisSource: existing.source, notice: 'Produit local sans liste INCI complète ; Open Beauty Facts ne le connaît pas.' };
      return null;
    }
    const p = data.product;
    const inci = (p.ingredients_text || '').replace(/\s+/g, ' ').trim();
    if (!inci || inci.length < 10) {
      if (existing) return { product: existing, analysisSource: existing.source, notice: 'Open Beauty Facts ne fournit pas de liste INCI pour ce produit.' };
      return {
        product: {
          id: 'pending',
          barcode: clean,
          name: p.product_name || 'Produit sans nom',
          brand: (p.brands || '').split(',')[0].trim(),
          category: guessCategory(`${p.product_name || ''} ${p.categories || ''}`),
          routine_step: '',
          product_type: '',
          inci_text: '',
          image_url: p.image_front_url || p.image_url || null,
          source: 'open_beauty_facts',
          source_url: `https://world.openbeautyfacts.org/product/${clean}`,
        },
        analysisSource: 'open_beauty_facts',
        notice: 'Fiche Open Beauty Facts trouvée, mais sans liste INCI : impossible de l’analyser. Saisissez la liste INCI manuellement.',
      };
    }
    const category = existing?.category || guessCategory(`${p.product_name || ''} ${p.categories || ''} ${p.brands || ''}`);
    const typeText = `${p.product_name || ''} ${p.categories || ''}`;
    const product = existing
      ? await saveProduct({
          barcode: clean,
          name: existing.name || p.product_name || 'Produit',
          brand: existing.brand || (p.brands || '').split(',')[0].trim(),
          category: existing.category,
          routineStep: existing.routine_step,
          productType: existing.product_type,
          inciText: inci,
          imageUrl: existing.image_url || p.image_front_url || p.image_url || null,
          source: 'open_beauty_facts',
          sourceUrl: `https://world.openbeautyfacts.org/product/${clean}`,
        })
      : await saveProduct({
          barcode: clean,
          name: p.product_name || 'Produit sans nom',
          brand: (p.brands || '').split(',')[0].trim(),
          category,
          routineStep: stepForCategory(category, typeText),
          productType: category === 'sunscreen' ? 'Produit solaire' : category === 'treatment' ? 'Soin ciblé' : category === 'cleanser' ? 'Nettoyant' : 'Soin hydratant',
          inciText: inci,
          imageUrl: p.image_front_url || p.image_url || null,
          source: 'open_beauty_facts',
          sourceUrl: `https://world.openbeautyfacts.org/product/${clean}`,
        });
    return { product, analysisSource: 'open_beauty_facts', notice: 'Fiche récupérée depuis Open Beauty Facts (base collaborative, données possiblement incomplètes).' };
  } catch (e) {
    if (existing) return { product: existing, analysisSource: existing.source, notice: 'Open Beauty Facts indisponible ; analyse basée sur la fiche locale.' };
    console.error('[obf] erreur:', e instanceof Error ? e.message : 'inconnue');
    return null;
  }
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
