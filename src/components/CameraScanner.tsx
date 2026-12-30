'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, Check, Copy, ExternalLink, RefreshCw, SwitchCamera, X } from 'lucide-react';
import { Spinner } from './ui';
import {
  QR_CODE_FORMAT,
  classifyQrContent,
  resolveScannedProductCode,
  selectDetectorFormats,
  type ProductScanKind,
  type QrContent,
} from '@/lib/scanner';
import { loadPonyfillBarcodeDetector, resolveBarcodeDetector, type BarcodeDetectorCtor, type BarcodeDetectorLike, type DetectorSource } from '@/lib/scanner-detector';

interface DetectedContent {
  content: Exclude<QrContent, { kind: 'empty' }>;
  format?: string;
}

/** Ouvre la caméra : caméra arrière sur mobile, webcam par défaut sur ordinateur. */
async function requestCameraStream(deviceId: string | null): Promise<MediaStream> {
  const video: MediaTrackConstraints = {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
  };
  try {
    return await navigator.mediaDevices.getUserMedia({ video, audio: false });
  } catch (e) {
    const name = e instanceof Error ? e.name : '';
    // Un choix explicite de caméra ou un refus/absence de caméra ne doit pas être masqué par un second essai.
    if (deviceId || name === 'NotAllowedError' || name === 'NotFoundError' || name === 'SecurityError') throw e;
    // Certains ordinateurs refusent facingMode ou les résolutions idéales : essai minimal.
    return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }
}

function cameraErrorMessage(e: unknown): string {
  const name = e instanceof Error ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Accès à la caméra refusé. Autorisez la caméra pour ce site (HTTPS requis), puis rouvrez le scanner — ou saisissez le code à la main.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'Aucune caméra utilisable n’a été détectée sur cet appareil. Saisissez le code à la main.';
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'La caméra est déjà utilisée par une autre application ou momentanément indisponible. Fermez l’autre application, puis rouvrez le scanner — ou saisissez le code à la main.';
  }
  return 'Impossible d’accéder à la caméra (autorisation refusée ou appareil indisponible). Saisissez le code à la main.';
}

function createDetector(BD: BarcodeDetectorCtor, formats: string[]): { detector: BarcodeDetectorLike; qrActive: boolean } {
  try {
    return { detector: new BD({ formats }), qrActive: formats.includes(QR_CODE_FORMAT) };
  } catch {
    // Certains navigateurs refusent un format isolé sans getSupportedFormats : on retente sans le QR.
    const linear = formats.filter((f) => f !== QR_CODE_FORMAT);
    if (linear.length && linear.length !== formats.length) {
      try {
        return { detector: new BD({ formats: linear }), qrActive: false };
      } catch {
        // dernier essai : formats par défaut du navigateur
      }
    }
    return { detector: new BD(), qrActive: false };
  }
}

/**
 * Scanner de codes-barres et de QR codes via la caméra.
 * Détecteur : API native `BarcodeDetector` si présente, sinon ponyfill `barcode-detector/ponyfill`
 * (WASM auto-hébergé). Un QR code contenant un code produit (numérique ou fiche Open Beauty / Food Facts)
 * est transmis à `onDetected` comme un code-barres ; tout autre QR est affiché (lien ouvrable, copie).
 * Si la caméra est refusée ou absente, un message clair invite à la saisie manuelle.
 */
export function CameraBarcodeScanner({
  formats,
  kind,
  onDetected,
  onCancel,
}: {
  formats: string[];
  kind: ProductScanKind;
  onDetected: (code: string) => void;
  onCancel: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const activeDeviceRef = useRef<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(true);
  const [detected, setDetected] = useState<DetectedContent | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'ok' | 'error'>('idle');
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [cameras, setCameras] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [attempt, setAttempt] = useState(0);
  const [qrSupported, setQrSupported] = useState(true);
  const [detectorReady, setDetectorReady] = useState(true);
  const formatsKey = formats.join(',');

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | null = null;
    let cancelled = false;

    const stopStream = () => {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
      const video = videoRef.current;
      if (video && video.srcObject) video.srcObject = null;
    };
    const stopLoop = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };
    // Fermeture de l'onglet / de la fenêtre : on coupe immédiatement la caméra.
    const handlePageHide = () => {
      cancelled = true;
      stopLoop();
      stopStream();
    };
    window.addEventListener('pagehide', handlePageHide);

    (async () => {
      setError('');
      setDetected(null);
      setCopyState('idle');
      setStarting(true);
      setCameras([]);
      setDetectorReady(true);

      if (!navigator.mediaDevices?.getUserMedia) {
        setError('La caméra n’est pas accessible dans ce contexte (HTTPS requis, ou navigateur sans accès caméra). Saisissez le code à la main.');
        setStarting(false);
        return;
      }

      // Détecteur : API native si disponible, sinon ponyfill barcode-detector (ZXing WASM auto-hébergé).
      // Si l'API native existe mais ne prend en charge aucun de nos formats, on bascule sur le ponyfill.
      const requestedFormats = formatsKey ? formatsKey.split(',') : [];
      const buildDetector = async (ctor: BarcodeDetectorCtor): Promise<{ detector: BarcodeDetectorLike; qrActive: boolean } | null> => {
        let supported: readonly string[] | null = null;
        try {
          if (typeof ctor.getSupportedFormats === 'function') supported = await ctor.getSupportedFormats();
        } catch {
          supported = null;
        }
        const usable = selectDetectorFormats(requestedFormats, supported);
        if (usable.length === 0) return null;
        try {
          return createDetector(ctor, usable);
        } catch {
          return null;
        }
      };

      const resolved = await resolveBarcodeDetector();
      if (cancelled) return;

      let detector: BarcodeDetectorLike | null = null;
      let qrActive = false;
      let source: DetectorSource | null = resolved?.source ?? null;
      if (resolved) {
        const created = await buildDetector(resolved.ctor);
        if (cancelled) return;
        if (created) {
          detector = created.detector;
          qrActive = created.qrActive;
        } else if (resolved.source === 'native') {
          const ponyfill = await loadPonyfillBarcodeDetector();
          if (cancelled) return;
          if (ponyfill) {
            const fallback = await buildDetector(ponyfill);
            if (cancelled) return;
            if (fallback) {
              detector = fallback.detector;
              qrActive = fallback.qrActive;
              source = 'ponyfill';
            }
          }
        }
      }
      if (cancelled) return;
      setQrSupported(qrActive);
      setDetectorReady(detector !== null);

      try {
        stream = await requestCameraStream(deviceId);
        if (cancelled) {
          stopStream();
          return;
        }
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        if (cancelled) {
          stopStream();
          return;
        }
        let activeId = '';
        try {
          activeId = stream.getVideoTracks()[0]?.getSettings?.().deviceId || '';
        } catch {
          activeId = '';
        }
        activeDeviceRef.current = activeId || deviceId;
        setStarting(false);

        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          if (!cancelled) {
            const videoInputs = devices
              .filter((d) => d.kind === 'videoinput' && d.deviceId)
              .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Caméra ${i + 1}` }));
            setCameras(videoInputs.length > 1 ? videoInputs : []);
          }
        } catch {
          // la liste des caméras est un confort : le scan fonctionne sans elle
        }

        let nativeFailures = 0;
        let switchingDetector = false;
        const tick = async () => {
          if (cancelled) return;
          const v = videoRef.current;
          const activeDetector = detector;
          if (activeDetector && v && v.readyState >= 2 && v.videoWidth > 0) {
            try {
              const codes = await activeDetector.detect(v);
              if (cancelled) return;
              nativeFailures = 0;
              const hit = codes.find((c) => typeof c.rawValue === 'string' && c.rawValue.trim().length >= 4);
              if (hit) {
                const raw = hit.rawValue.trim();
                if (typeof navigator.vibrate === 'function') navigator.vibrate(40);
                const code = resolveScannedProductCode(raw, hit.format, kind);
                if (code) {
                  stopLoop();
                  stopStream();
                  onDetectedRef.current(code);
                  return;
                }
                const content = classifyQrContent(raw);
                if (content.kind !== 'empty') {
                  stopLoop();
                  stopStream();
                  setDetected({ content, format: hit.format });
                  return;
                }
              }
            } catch {
              // Trame illisible : on réessaie à la suivante. Une API native qui échoue en boucle
              // (implémentation partielle selon le navigateur) est remplacée par le ponyfill ZXing.
              if (source === 'native' && !switchingDetector) {
                nativeFailures += 1;
                if (nativeFailures >= 5) {
                  switchingDetector = true;
                  try {
                    const ponyfill = await loadPonyfillBarcodeDetector();
                    if (!cancelled && ponyfill) {
                      const fallback = await buildDetector(ponyfill);
                      if (!cancelled && fallback) {
                        detector = fallback.detector;
                        qrActive = fallback.qrActive;
                        source = 'ponyfill';
                        nativeFailures = 0;
                        setQrSupported(fallback.qrActive);
                        setDetectorReady(true);
                      }
                    }
                  } catch {
                    // le nouvel essai suivant retentera la bascule
                  } finally {
                    switchingDetector = false;
                  }
                }
              }
            }
          }
          if (!cancelled) timer = window.setTimeout(tick, 300);
        };
        timer = window.setTimeout(tick, 200);
      } catch (e) {
        if (cancelled) return;
        stopStream();
        setError(cameraErrorMessage(e));
        setStarting(false);
      }
    })();

    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', handlePageHide);
      stopLoop();
      stopStream();
    };
  }, [formatsKey, kind, deviceId, attempt]);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  function switchCamera() {
    if (cameras.length < 2) return;
    const currentIndex = cameras.findIndex((c) => c.deviceId === activeDeviceRef.current);
    const current = currentIndex >= 0 ? currentIndex : 0;
    const next = cameras[(current + 1) % cameras.length];
    if (next && next.deviceId && next.deviceId !== activeDeviceRef.current) setDeviceId(next.deviceId);
  }

  function resetScan() {
    setDetected(null);
    setCopyState('idle');
    setAttempt((n) => n + 1);
  }

  async function copyDetected() {
    if (!detected) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('presse-papiers indisponible');
      await navigator.clipboard.writeText(detected.content.value);
      setCopyState('ok');
    } catch {
      setCopyState('error');
    }
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopyState('idle'), 2200);
  }

  const isQr = detected?.format === QR_CODE_FORMAT;
  const valueStyle = { wordBreak: 'break-word', overflowWrap: 'anywhere' } as const;

  return (
    <div className="card" style={{ padding: 16, background: '#173f34', color: '#fff', border: 'none' }}>
      <div className="row-between" style={{ marginBottom: 10, gap: 8 }}>
        <div className="row" style={{ gap: 8, minWidth: 0 }}>
          <Camera size={18} color="#e8c37b" style={{ flexShrink: 0 }} />
          <strong style={{ fontSize: 14.5, lineHeight: 1.25 }}>{qrSupported ? 'Scanner un code-barres ou un QR code' : 'Scanner un code-barres'}</strong>
        </div>
        <div className="row" style={{ gap: 2, flexShrink: 0 }}>
          {!error && cameras.length > 1 && (
            <button type="button" className="btn btn-ghost btn-icon" onClick={switchCamera} aria-label="Changer de caméra" title="Changer de caméra" style={{ color: '#fff' }}>
              <SwitchCamera size={18} />
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-icon" onClick={onCancel} aria-label="Fermer le scanner" style={{ color: '#fff' }}>
            <X size={18} />
          </button>
        </div>
      </div>

      {error ? (
        <p role="alert" style={{ fontSize: 13, color: '#f6d8b0', margin: 0, lineHeight: 1.5 }}>{error}</p>
      ) : detected ? (
        <div role="status" aria-live="polite" style={{ background: 'rgba(255,255,255,.08)', borderRadius: 16, padding: 14 }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '.08em', textTransform: 'uppercase', color: '#e8c37b', marginBottom: 6 }}>
            {isQr ? 'QR code détecté' : 'Code détecté'}
          </div>
          <div style={{ maxHeight: 132, overflowY: 'auto', fontSize: 14, lineHeight: 1.5 }}>
            {detected.content.kind === 'url' ? (
              <a href={detected.content.href} target="_blank" rel="noopener noreferrer" style={{ color: '#f4dca8', textDecoration: 'underline', ...valueStyle }}>
                {detected.content.value}
              </a>
            ) : (
              <span style={{ color: '#fff', userSelect: 'text', ...valueStyle }}>{detected.content.value}</span>
            )}
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            {detected.content.kind === 'url' && (
              <a className="btn btn-secondary btn-sm" href={detected.content.href} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={14} /> Ouvrir le lien
              </a>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={copyDetected}>
              {copyState === 'ok' ? <Check size={14} /> : <Copy size={14} />}
              {copyState === 'ok' ? 'Copié' : copyState === 'error' ? 'Copie impossible' : 'Copier'}
            </button>
            <button type="button" className="btn btn-sm" onClick={resetScan} style={{ background: '#e8c37b', color: '#173f34', border: '1px solid #e8c37b' }}>
              <RefreshCw size={14} /> Scanner à nouveau
            </button>
          </div>
          <p style={{ fontSize: 12, color: 'rgba(255,255,255,.68)', margin: '10px 0 0', lineHeight: 1.45 }}>
            {copyState === 'error'
              ? 'Copie automatique impossible dans ce contexte : sélectionnez le texte ci-dessus pour le copier.'
              : isQr
                ? 'Ce QR code ne correspond pas à un code produit BELLA. Ouvrez le lien, copiez le contenu ou scannez un autre code.'
                : 'Ce code n’est pas reconnu comme un code produit pour ce scan. Copiez-le ou scannez un autre code.'}
          </p>
        </div>
      ) : (
        <>
          <div style={{ position: 'relative', borderRadius: 16, overflow: 'hidden', background: '#000', aspectRatio: '16 / 10' }}>
            <video ref={videoRef} playsInline muted autoPlay style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }} aria-label="Aperçu caméra pour scanner un code-barres ou un QR code" />
            <div aria-hidden="true" style={{ position: 'absolute', inset: '10% 22%', border: '2px solid #e8c37b', borderRadius: 14, boxShadow: '0 0 0 999px rgba(0,0,0,.28)', pointerEvents: 'none' }} />
          </div>
          <p style={{ fontSize: 12.5, color: 'rgba(255,255,255,.78)', margin: '10px 0 0', display: 'flex', alignItems: 'center', gap: 8, lineHeight: 1.45 }}>
            {starting ? <Spinner label="Ouverture de la caméra…" /> : !detectorReady
              ? 'Détection automatique momentanément indisponible : saisissez le code à la main ou fermez le scanner.'
              : qrSupported
                ? 'Placez le code-barres ou le QR code dans le cadre. La détection est locale et automatique.'
                : 'Placez le code-barres dans le cadre. La détection est locale et automatique.'}
          </p>
        </>
      )}
    </div>
  );
}
