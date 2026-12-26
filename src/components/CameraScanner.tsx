'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { Spinner } from './ui';

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>>;
}

type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike;

/**
 * Scanner de code-barres via la caméra et l'API native BarcodeDetector.
 * Si le navigateur ne la prend pas en charge, un message clair invite à la saisie manuelle.
 */
export function CameraBarcodeScanner({ formats, onDetected, onCancel }: { formats: string[]; onDetected: (code: string) => void; onCancel: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(true);
  const formatsKey = formats.join(',');

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | null = null;
    let cancelled = false;

    (async () => {
      const BD = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
      if (!BD) {
        setError('La détection automatique de codes-barres n’est pas disponible dans ce navigateur (API BarcodeDetector). Saisissez le code à la main : le résultat est identique.');
        setStarting(false);
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('La caméra n’est pas accessible dans ce contexte. Saisissez le code-barres à la main.');
        setStarting(false);
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        let detector: BarcodeDetectorLike;
        try {
          detector = new BD({ formats: formatsKey.split(',') });
        } catch {
          detector = new BD({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
        }
        setStarting(false);
        timer = window.setInterval(async () => {
          const v = videoRef.current;
          if (!v || v.readyState < 2) return;
          try {
            const codes = await detector.detect(v);
            const raw = codes.find((c) => c.rawValue && c.rawValue.trim().length >= 6)?.rawValue.trim();
            if (raw) {
              if (timer) window.clearInterval(timer);
              timer = null;
              stream?.getTracks().forEach((t) => t.stop());
              onDetectedRef.current(raw);
            }
          } catch {
            // trame illisible : on réessaie à la suivante
          }
        }, 450);
      } catch {
        setError('Impossible d’accéder à la caméra (autorisation refusée ou appareil indisponible). Saisissez le code-barres à la main.');
        setStarting(false);
      }
    })();

    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [formatsKey]);

  return (
    <div className="card" style={{ padding: 16, background: '#173f34', color: '#fff', border: 'none' }}>
      <div className="row-between" style={{ marginBottom: 10 }}>
        <div className="row" style={{ gap: 8 }}><Camera size={18} color="#e8c37b" /><strong style={{ fontSize: 14.5 }}>Scanner un code-barres</strong></div>
        <button type="button" className="btn btn-ghost btn-icon" onClick={onCancel} aria-label="Fermer le scanner" style={{ color: '#fff' }}><X size={18} /></button>
      </div>
      {error ? (
        <p style={{ fontSize: 13, color: '#f6d8b0', margin: 0 }}>{error}</p>
      ) : (
        <>
          <div style={{ position: 'relative', borderRadius: 16, overflow: 'hidden', background: '#000', aspectRatio: '16 / 10' }}>
            <video ref={videoRef} playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} aria-label="Aperçu caméra pour scanner un code-barres" />
            <div style={{ position: 'absolute', inset: '22% 12%', border: '2px solid #e8c37b', borderRadius: 14, boxShadow: '0 0 0 999px rgba(0,0,0,.28)' }} />
          </div>
          <p style={{ fontSize: 12.5, color: 'rgba(255,255,255,.75)', margin: '10px 0 0', display: 'flex', alignItems: 'center', gap: 8 }}>
            {starting ? <Spinner label="Ouverture de la caméra…" /> : 'Placez le code-barres dans le cadre. La détection est locale et automatique.'}
          </p>
        </>
      )}
    </div>
  );
}
