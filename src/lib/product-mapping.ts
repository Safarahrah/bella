// Classification et libellés produits partagés (aucun accès base de données ici).

export type ProductCategory = 'cleanser' | 'moisturizer' | 'sunscreen' | 'treatment' | 'eye' | 'toner' | 'mask' | 'other';

export const PRODUCT_CATEGORIES: ProductCategory[] = ['cleanser', 'moisturizer', 'sunscreen', 'treatment', 'eye', 'toner', 'mask', 'other'];

export const CATEGORY_LABELS: Record<ProductCategory, string> = {
  cleanser: 'Nettoyants',
  moisturizer: 'Hydratants',
  sunscreen: 'Solaires',
  treatment: 'Soins ciblés',
  eye: 'Contour des yeux',
  toner: 'Toniques',
  mask: 'Masques',
  other: 'Autres',
};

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

export function stepForCategory(category: ProductCategory, text: string): string {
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

export function productTypeForCategory(category: ProductCategory): string {
  switch (category) {
    case 'sunscreen':
      return 'Produit solaire';
    case 'treatment':
      return 'Soin ciblé';
    case 'cleanser':
      return 'Nettoyant';
    case 'eye':
      return 'Contour des yeux';
    case 'toner':
      return 'Tonique';
    case 'mask':
      return 'Masque';
    case 'moisturizer':
      return 'Soin hydratant';
    default:
      return 'Soin';
  }
}

/** Catégories prioritaires pour un enrichissement progressif : peau, visage, corps, hygiène. */
const PRIORITY_RE = /visage|face|peau|skin|corps|body|hygi[eè]ne|hygiene|nettoyant|cleanser|hydrat|moisturi|solaire|sunscreen|soin|s[eé]rum|cr[eè]me|cream|lotion|gel|masque|mask|tonique|toner|contour|eye|baume|balm|huile|oil|shampoo|shampooing|gel douche|shower|deodorant|d[eé]odorant|savon|soap|dentifrice|toothpaste|apr[eè]s-shampooing|conditioner/i;

export function isPriorityObfCategory(text: string): boolean {
  return PRIORITY_RE.test(text || '');
}

/** Libellé lisible d'une source produit (corrige les variantes historiques). */
export function sourceLabel(source: string | null | undefined): string {
  const s = (source || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (s === 'open_beauty_facts' || s === 'openbeautyfacts' || s === 'obf') return 'Open Beauty Facts';
  if (s === 'upcitemdb' || s === 'upc_item_db' || s === 'upcitemdb_trial') return 'UPCitemdb';
  if (s === 'manual') return 'Saisie locale';
  return source || 'Source inconnue';
}
