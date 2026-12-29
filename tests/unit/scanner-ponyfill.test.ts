import { beforeAll, describe, expect, it } from 'vitest';
import { REQUIRED_SCANNER_FORMATS, resolveScannedProductCode, QR_CODE_FORMAT } from '@/lib/scanner';

// Le ponyfill `barcode-detector/ponyfill` (ZXing-C++) utilise DOMRectReadOnly pour construire
// ses DetectedBarcode ; Node ne fournit pas cette classe, on la stubbe pour le test.
beforeAll(() => {
  if (typeof (globalThis as { DOMRectReadOnly?: unknown }).DOMRectReadOnly === 'undefined') {
    class DOMRectReadOnlyStub {
      constructor(
        public x = 0,
        public y = 0,
        public width = 0,
        public height = 0,
      ) {}
      get left() { return this.x; }
      get top() { return this.y; }
      get right() { return this.x + this.width; }
      get bottom() { return this.y + this.height; }
    }
    (globalThis as { DOMRectReadOnly?: unknown }).DOMRectReadOnly = DOMRectReadOnlyStub;
  }
});

describe('scanner — ponyfill barcode-detector (ZXing WASM)', () => {
  it('annonce les cinq formats indispensables : qr_code, ean_13, ean_8, code_128, upc_a', async () => {
    const { BarcodeDetector } = await import('barcode-detector/ponyfill');
    const formats = await BarcodeDetector.getSupportedFormats();
    expect([...REQUIRED_SCANNER_FORMATS]).toEqual(['qr_code', 'ean_13', 'ean_8', 'code_128', 'upc_a']);
    for (const f of REQUIRED_SCANNER_FORMATS) expect(formats).toContain(f);
    const detector = new BarcodeDetector({ formats: [...REQUIRED_SCANNER_FORMATS] });
    expect(typeof detector.detect).toBe('function');
  });

  it('décode réellement un QR code, un EAN-13, un EAN-8 et un Code 128', async () => {
    const { BarcodeDetector } = await import('barcode-detector/ponyfill');
    const { writeBarcode } = await import('zxing-wasm/writer');
    const detector = new BarcodeDetector({ formats: [...REQUIRED_SCANNER_FORMATS] });
    const cases: Array<{ text: string; writerFormat: string; expectedFormat: string }> = [
      { text: 'https://exemple.fr/bonjour-bella', writerFormat: 'QRCode', expectedFormat: QR_CODE_FORMAT },
      { text: '3017620422003', writerFormat: 'EAN13', expectedFormat: 'ean_13' },
      { text: '96385074', writerFormat: 'EAN8', expectedFormat: 'ean_8' },
      { text: 'REF-3600-A', writerFormat: 'Code128', expectedFormat: 'code_128' },
    ];
    for (const c of cases) {
      const written = await writeBarcode(c.text, { format: c.writerFormat as never, scale: 3 });
      expect(written.error).toBeFalsy();
      const results = await detector.detect(written.image as Blob);
      expect(results.length).toBeGreaterThan(0);
      expect(results[0].format).toBe(c.expectedFormat);
      expect(results[0].rawValue).toBe(c.text);
    }
  });

  it('un QR produit décodé par le ponyfill est résolu comme code-barres', async () => {
    const { BarcodeDetector } = await import('barcode-detector/ponyfill');
    const { writeBarcode } = await import('zxing-wasm/writer');
    const detector = new BarcodeDetector({ formats: [...REQUIRED_SCANNER_FORMATS] });
    const written = await writeBarcode('https://world.openbeautyfacts.org/product/0787734079020/produit-test', { format: 'QRCode' as never, scale: 3 });
    const [hit] = await detector.detect(written.image as Blob);
    expect(hit.format).toBe(QR_CODE_FORMAT);
    expect(resolveScannedProductCode(hit.rawValue, hit.format, 'cosmetic')).toBe('0787734079020');
  });
});
