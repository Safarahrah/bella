import { queryOne } from './db';
import type { FoodProduct } from './engine/food';

const UA = 'BELLAApp/1.0 (local development; contact: dev@bella.local)';
const FIELDS = 'code,product_name,product_name_fr,brands,nutriscore_grade,nova_group,ingredients_text,ingredients_text_fr,additives_tags,additives_original_tags,nutriments,allergens_tags,allergens,categories,image_front_url,image_url';

interface OffRaw {
  code?: string;
  product_name?: string;
  product_name_fr?: string;
  brands?: string;
  nutriscore_grade?: string;
  nova_group?: number | string;
  ingredients_text?: string;
  ingredients_text_fr?: string;
  additives_tags?: string[];
  additives_original_tags?: string[];
  nutriments?: Record<string, number | string>;
  allergens_tags?: string[];
  allergens?: string;
  categories?: string;
  image_front_url?: string;
  image_url?: string;
}

function normalizeAllergens(raw: OffRaw): string[] {
  const tags = (raw.allergens_tags || []).map((t) => t.replace(/^[a-z]{2}:/, '').replace(/-/g, ' ').trim());
  if (tags.length) return [...new Set(tags)];
  if (raw.allergens) return raw.allergens.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}

function normalizeAdditives(raw: OffRaw): Array<{ name: string }> {
  const tags = raw.additives_tags || raw.additives_original_tags || [];
  return tags.map((t) => ({ name: t.replace(/^[a-z]{2}:/, '').replace(/-/g, ' ').toUpperCase() }));
}

function mapRow(row: Record<string, unknown>): FoodProduct {
  return {
    barcode: String(row.barcode),
    name: String(row.name || ''),
    brand: String(row.brand || ''),
    imageUrl: (row.image_url as string) || null,
    nutriscoreGrade: (row.nutriscore_grade as string) || null,
    novaGroup: row.nova_group === null || row.nova_group === undefined ? null : Number(row.nova_group),
    ingredientsText: String(row.ingredients_text || ''),
    additives: Array.isArray(row.additives) ? (row.additives as Array<{ name: string }>) : [],
    nutriments: (row.nutriments as Record<string, number | string>) || {},
    allergens: Array.isArray(row.allergens) ? (row.allergens as string[]) : [],
    categories: String(row.categories || ''),
    sourceUrl: (row.source_url as string) || `https://world.openfoodfacts.org/product/${row.barcode}`,
  };
}

/** Recherche un produit alimentaire : cache local puis Open Food Facts (base ouverte ODbL). */
export async function lookupFoodBarcode(barcode: string): Promise<{ product: FoodProduct; source: 'cache' | 'open_food_facts'; notice?: string } | null> {
  const clean = barcode.replace(/\D/g, '');
  if (clean.length < 6 || clean.length > 14) return null;
  const cached = await queryOne('SELECT * FROM food_products WHERE barcode = $1', [clean]);
  if (cached) {
    // Cache de 30 jours
    const fetched = new Date(String(cached.fetched_at)).getTime();
    if (Date.now() - fetched < 30 * 86400 * 1000) return { product: mapRow(cached), source: 'cache' };
  }
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${clean}.json?fields=${FIELDS}`, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(12000),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`OFF HTTP ${res.status}`);
    const data = (await res.json()) as { status?: number; product?: OffRaw };
    if (data.status !== 1 || !data.product) {
      if (cached) return { product: mapRow(cached), source: 'cache', notice: 'Produit absent d’Open Food Facts ; données en cache utilisées.' };
      return null;
    }
    const p = data.product;
    const product: FoodProduct = {
      barcode: clean,
      name: (p.product_name_fr || p.product_name || 'Produit sans nom').trim(),
      brand: (p.brands || '').split(',')[0].trim(),
      imageUrl: p.image_front_url || p.image_url || null,
      nutriscoreGrade: (p.nutriscore_grade || '').toLowerCase() || null,
      novaGroup: p.nova_group ? Number(p.nova_group) : null,
      ingredientsText: (p.ingredients_text_fr || p.ingredients_text || '').replace(/\s+/g, ' ').trim(),
      additives: normalizeAdditives(p),
      nutriments: p.nutriments || {},
      allergens: normalizeAllergens(p),
      categories: p.categories || '',
      sourceUrl: `https://world.openfoodfacts.org/product/${clean}`,
    };
    await queryOne(
      `INSERT INTO food_products (barcode, name, brand, image_url, nutriscore_grade, nova_group, ingredients_text, additives, nutriments, allergens, categories, source_url, fetched_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now())
       ON CONFLICT (barcode) DO UPDATE SET
         name = EXCLUDED.name, brand = EXCLUDED.brand, image_url = EXCLUDED.image_url,
         nutriscore_grade = EXCLUDED.nutriscore_grade, nova_group = EXCLUDED.nova_group,
         ingredients_text = EXCLUDED.ingredients_text, additives = EXCLUDED.additives,
         nutriments = EXCLUDED.nutriments, allergens = EXCLUDED.allergens,
         categories = EXCLUDED.categories, source_url = EXCLUDED.source_url, fetched_at = now()`,
      [
        product.barcode,
        product.name,
        product.brand,
        product.imageUrl,
        product.nutriscoreGrade,
        product.novaGroup,
        product.ingredientsText,
        JSON.stringify(product.additives),
        JSON.stringify(product.nutriments),
        JSON.stringify(product.allergens),
        product.categories,
        product.sourceUrl,
      ],
    );
    return { product, source: 'open_food_facts', notice: 'Données Open Food Facts (base collaborative, informations possiblement incomplètes).' };
  } catch (e) {
    if (cached) return { product: mapRow(cached), source: 'cache', notice: 'Open Food Facts indisponible ; données en cache utilisées.' };
    console.error('[off] erreur:', e instanceof Error ? e.message : 'inconnue');
    return null;
  }
}
