import { describe, expect, it } from 'vitest';
import {
  QR_CODE_FORMAT,
  REQUIRED_SCANNER_FORMATS,
  classifyQrContent,
  extractBarcodeFromQr,
  isValidProductCode,
  resolveScannedProductCode,
  selectDetectorFormats,
} from '@/lib/scanner';

describe('scanner — validation des codes produits', () => {
  it('alimentaire : 6 à 14 chiffres uniquement', () => {
    expect(isValidProductCode('3017620422003', 'food')).toBe(true);
    expect(isValidProductCode(' 123456 ', 'food')).toBe(true);
    expect(isValidProductCode('12345', 'food')).toBe(false);
    expect(isValidProductCode('123456789012345', 'food')).toBe(false);
    expect(isValidProductCode('301762042200A', 'food')).toBe(false);
  });

  it('cosmétique : 4 à 32 caractères alphanumériques ou tirets', () => {
    expect(isValidProductCode('0787734079020', 'cosmetic')).toBe(true);
    expect(isValidProductCode('REF-3600-A', 'cosmetic')).toBe(true);
    expect(isValidProductCode('abc', 'cosmetic')).toBe(false);
    expect(isValidProductCode('x'.repeat(33), 'cosmetic')).toBe(false);
    expect(isValidProductCode('https://exemple.fr', 'cosmetic')).toBe(false);
  });
});

describe('scanner — extraction depuis un QR code', () => {
  it('accepte un QR ne contenant que le code numérique', () => {
    expect(extractBarcodeFromQr('3017620422003')).toBe('3017620422003');
    expect(extractBarcodeFromQr(' 3600542451625 ')).toBe('3600542451625');
    expect(extractBarcodeFromQr('123')).toBeNull();
  });

  it('extrait le code d’une URL de fiche Open Beauty Facts / Open Food Facts', () => {
    expect(extractBarcodeFromQr('https://world.openbeautyfacts.org/product/3600542451625/avene-cleanance')).toBe('3600542451625');
    expect(extractBarcodeFromQr('https://world.openfoodfacts.org/product/3017620422003/nutella')).toBe('3017620422003');
    expect(extractBarcodeFromQr('http://openbeautyfacts.org/0787734079020')).toBe('0787734079020');
    expect(extractBarcodeFromQr('https://world.openbeautyfacts.org/recherche?barcode=0787734079020')).toBe('0787734079020');
    expect(extractBarcodeFromQr('https://world.openbeautyfacts.org/recherche?code=0787734079020')).toBe('0787734079020');
  });

  it('refuse une URL générique, un autre domaine ou un schéma non http(s)', () => {
    expect(extractBarcodeFromQr('https://exemple.fr/product/3600542451625')).toBeNull();
    expect(extractBarcodeFromQr('https://openbeautyfacts.org.exemple.fr/product/3600542451625')).toBeNull();
    expect(extractBarcodeFromQr('https://evil-openbeautyfacts.org/product/3600542451625')).toBeNull();
    expect(extractBarcodeFromQr('javascript:alert(1)//openbeautyfacts.org/product/3600542451625')).toBeNull();
    expect(extractBarcodeFromQr('Bonjour BELLA')).toBeNull();
    expect(extractBarcodeFromQr('   ')).toBeNull();
  });
});

describe('scanner — résolution selon le format détecté', () => {
  it('un QR code numérique ou une fiche produit est résolu comme code-barres', () => {
    expect(resolveScannedProductCode('3017620422003', QR_CODE_FORMAT, 'food')).toBe('3017620422003');
    expect(resolveScannedProductCode('https://world.openfoodfacts.org/product/3017620422003/nutella', QR_CODE_FORMAT, 'food')).toBe('3017620422003');
    expect(resolveScannedProductCode('https://world.openbeautyfacts.org/product/0787734079020/paula', QR_CODE_FORMAT, 'cosmetic')).toBe('0787734079020');
  });

  it('un QR code générique n’est jamais interprété comme un code produit', () => {
    expect(resolveScannedProductCode('https://exemple.fr/promo', QR_CODE_FORMAT, 'cosmetic')).toBeNull();
    expect(resolveScannedProductCode('Bonjour', QR_CODE_FORMAT, 'cosmetic')).toBeNull();
    expect(resolveScannedProductCode('12345', QR_CODE_FORMAT, 'food')).toBeNull();
    expect(resolveScannedProductCode('https://world.openbeautyfacts.org/product/1234/produit-court', QR_CODE_FORMAT, 'food')).toBeNull();
  });

  it('un code-barres linéaire reste validé par le format du scan', () => {
    expect(resolveScannedProductCode('0787734079020', 'ean_13', 'cosmetic')).toBe('0787734079020');
    expect(resolveScannedProductCode('REF-3600-A', 'code_128', 'cosmetic')).toBe('REF-3600-A');
    expect(resolveScannedProductCode('REF-3600-A', 'code_128', 'food')).toBeNull();
    expect(resolveScannedProductCode('3017620422003', 'ean_13', 'food')).toBe('3017620422003');
    expect(resolveScannedProductCode('   ', 'ean_13', 'food')).toBeNull();
  });
});

describe('scanner — contenu QR et formats BarcodeDetector', () => {
  it('classe les URL http(s) comme liens ouvrables et le reste comme texte brut', () => {
    expect(classifyQrContent('https://exemple.fr/promo?a=1')).toEqual({ kind: 'url', value: 'https://exemple.fr/promo?a=1', href: 'https://exemple.fr/promo?a=1' });
    expect(classifyQrContent('http://exemple.fr')).toEqual({ kind: 'url', value: 'http://exemple.fr', href: 'http://exemple.fr/' });
    expect(classifyQrContent('javascript:alert(1)')).toEqual({ kind: 'text', value: 'javascript:alert(1)' });
    expect(classifyQrContent('data:text/html,<h1>x</h1>')).toEqual({ kind: 'text', value: 'data:text/html,<h1>x</h1>' });
    expect(classifyQrContent('  Bonjour BELLA  ')).toEqual({ kind: 'text', value: 'Bonjour BELLA' });
    expect(classifyQrContent('   ')).toEqual({ kind: 'empty' });
  });

  it('ajoute qr_code aux formats demandés et filtre sur les formats pris en charge', () => {
    expect(selectDetectorFormats(['ean_13', 'upc_a'], null)).toEqual(['ean_13', 'upc_a', 'qr_code', 'ean_8', 'code_128']);
    expect(selectDetectorFormats(['ean_13', 'qr_code'], [])).toEqual(['ean_13', 'qr_code', 'ean_8', 'code_128', 'upc_a']);
    expect(selectDetectorFormats(['ean_13', 'code_128'], ['ean_13', 'qr_code'])).toEqual(['ean_13', 'qr_code']);
    expect(selectDetectorFormats(['ean_13'], ['ean_13'])).toEqual(['ean_13']);
    expect(selectDetectorFormats(['code_39'], ['ean_13'])).toEqual(['ean_13']);
    expect(selectDetectorFormats(['code_39'], ['aztec'])).toEqual([]);
  });

  it('demande toujours les cinq formats indispensables quand le détecteur les prend en charge', () => {
    const available = ['aztec', 'qr_code', 'ean_13', 'ean_8', 'upc_e', 'upc_a', 'code_128', 'code_39'];
    const selected = selectDetectorFormats(['ean_13'], available);
    expect(selected).toEqual(['ean_13', 'qr_code', 'ean_8', 'code_128', 'upc_a']);
    expect(selected).toEqual(expect.arrayContaining([...REQUIRED_SCANNER_FORMATS]));
    for (const f of ['qr_code', 'ean_13', 'ean_8', 'code_128', 'upc_a']) expect(selected).toContain(f);
  });
});
