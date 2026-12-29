// Logique pure du scanner caméra (API native BarcodeDetector) : formats, extraction d'un code
// produit depuis un QR code ou un code-barres, et classement du contenu QR. Aucun accès au DOM.

export const QR_CODE_FORMAT = 'qr_code';

/** Formats de codes-barres linéaires lus par le scanner caméra. */
export const LINEAR_BARCODE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] as const;

/** Formats indispensables du scanner (QR + codes-barres retail et Code 128), toujours demandés au détecteur. */
export const REQUIRED_SCANNER_FORMATS = ['qr_code', 'ean_13', 'ean_8', 'code_128', 'upc_a'] as const;

export type ProductScanKind = 'food' | 'cosmetic';

const FOOD_CODE_RE = /^[0-9]{6,14}$/;
const COSMETIC_CODE_RE = /^[0-9A-Za-z-]{4,32}$/;
const NUMERIC_CODE_RE = /^[0-9]{4,14}$/;

/** Hôtes des fiches produit Open Beauty Facts / Open Food Facts (sous-domaines inclus). */
const PRODUCT_HOSTS = ['openbeautyfacts.org', 'openfoodfacts.org'];

/** Vrai si la valeur respecte le format de code-barres accepté par le scan concerné. */
export function isValidProductCode(value: string, kind: ProductScanKind): boolean {
  const v = value.trim();
  return kind === 'food' ? FOOD_CODE_RE.test(v) : COSMETIC_CODE_RE.test(v);
}

function isProductHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return PRODUCT_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

/**
 * Extrait un code-barres numérique d'un contenu QR :
 * - QR ne contenant que 4 à 14 chiffres ;
 * - URL http(s) d'une fiche Open Beauty Facts / Open Food Facts (/product/<code>… ou ?barcode=<code>).
 * Retourne null pour tout autre contenu (texte libre, URL générique, autre schéma).
 */
export function extractBarcodeFromQr(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (NUMERIC_CODE_RE.test(text)) return text;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (!isProductHost(url.hostname)) return null;
  const segments = url.pathname.split('/').filter(Boolean);
  const productIndex = segments.findIndex((s) => s.toLowerCase() === 'product');
  const candidates = [
    productIndex >= 0 ? segments[productIndex + 1] : segments[0],
    url.searchParams.get('barcode'),
    url.searchParams.get('code'),
  ];
  for (const candidate of candidates) {
    const value = (candidate || '').trim();
    if (NUMERIC_CODE_RE.test(value)) return value;
  }
  return null;
}

/**
 * Résout un code produit exploitable à partir d'une détection BarcodeDetector.
 * Un QR code n'est accepté que s'il encode un code numérique ou une fiche OFF/OBF ;
 * un code-barres linéaire doit respecter le format du scan (alimentaire ou cosmétique).
 */
export function resolveScannedProductCode(raw: string, format: string | undefined, kind: ProductScanKind): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (format === QR_CODE_FORMAT) {
    const extracted = extractBarcodeFromQr(text);
    return extracted && isValidProductCode(extracted, kind) ? extracted : null;
  }
  return isValidProductCode(text, kind) ? text : null;
}

export type QrContent =
  | { kind: 'url'; value: string; href: string }
  | { kind: 'text'; value: string }
  | { kind: 'empty' };

/** Classe un contenu QR non produit : lien http(s) ouvrable ou texte brut (jamais de schéma exécutable). */
export function classifyQrContent(raw: string): QrContent {
  const text = raw.trim();
  if (!text) return { kind: 'empty' };
  try {
    const url = new URL(text);
    if (url.protocol === 'http:' || url.protocol === 'https:') return { kind: 'url', value: text, href: url.href };
  } catch {
    // texte libre
  }
  return { kind: 'text', value: text };
}

/**
 * Liste de formats à transmettre au BarcodeDetector : formats demandés par la page
 * + formats indispensables du scanner (qr_code, ean_13, ean_8, code_128, upc_a),
 * filtrés sur ceux réellement pris en charge quand le navigateur expose getSupportedFormats().
 */
export function selectDetectorFormats(requested: readonly string[], supported: readonly string[] | null | undefined): string[] {
  const wanted = Array.from(new Set([...requested, ...REQUIRED_SCANNER_FORMATS]));
  if (!supported || supported.length === 0) return wanted;
  const supportedSet = new Set(supported);
  return wanted.filter((f) => supportedSet.has(f));
}
