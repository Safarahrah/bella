// Choix du moteur de détection de codes-barres / QR codes côté navigateur :
// 1. API native `window.BarcodeDetector` quand elle existe (Android Chrome, Chrome desktop récent, macOS…) ;
// 2. sinon le ponyfill `barcode-detector/ponyfill` (ZXing-C++ compilé en WebAssembly), chargé à la demande.
// Le WASM du ponyfill est émis par le bundler et servi depuis notre propre domaine :
// aucun appel à un CDN tiers, aucune image ne quitte l'appareil.

export interface DetectedBarcodeLike {
  rawValue: string;
  format?: string;
}

export interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcodeLike[]>;
}

export interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<readonly string[]>;
}

export type DetectorSource = 'native' | 'ponyfill';

export function getNativeBarcodeDetector(): BarcodeDetectorCtor | null {
  if (typeof window === 'undefined') return null;
  const BD = (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
  return typeof BD === 'function' ? (BD as BarcodeDetectorCtor) : null;
}

let ponyfillPromise: Promise<BarcodeDetectorCtor | null> | null = null;

/** Charge le ponyfill une seule fois ; en cas d'échec (réseau/WASM), un nouvel essai est permis. */
export function loadPonyfillBarcodeDetector(): Promise<BarcodeDetectorCtor | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (!ponyfillPromise) {
    ponyfillPromise = (async () => {
      const mod = await import('barcode-detector/ponyfill');
      const wasmUrl = new URL('zxing-wasm/reader/zxing_reader.wasm', import.meta.url).toString();
      mod.setZXingModuleOverrides({
        locateFile: (file: string, prefix: string) => (file.endsWith('.wasm') ? wasmUrl : prefix + file),
      });
      return mod.BarcodeDetector as unknown as BarcodeDetectorCtor;
    })().catch(() => {
      ponyfillPromise = null;
      return null;
    });
  }
  return ponyfillPromise;
}

/**
 * Retourne le détecteur à utiliser : natif s'il existe, sinon ponyfill.
 * Retourne null uniquement si le ponyfill n'a pas pu être chargé.
 */
export async function resolveBarcodeDetector(): Promise<{ ctor: BarcodeDetectorCtor; source: DetectorSource } | null> {
  const native = getNativeBarcodeDetector();
  if (native) return { ctor: native, source: 'native' };
  const ponyfill = await loadPonyfillBarcodeDetector();
  return ponyfill ? { ctor: ponyfill, source: 'ponyfill' } : null;
}
