'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Camera, Upload, RefreshCw, Trash2, ShieldCheck, AlertTriangle, CheckCircle2, Info, Video, VideoOff, Save, ChevronDown, Sparkles, Lock, ScanFace,
} from 'lucide-react';
import { api, errMsg, formatDateFR } from '@/lib/client';
import { Alert, Disclaimer, EmptyState, LoadingBlock, PageHeader, ScoreRing, Spinner } from '@/components/ui';
import { DISCLAIMER_SCAN } from '@/lib/constants';
import { ScanPortrait } from '@/components/ScanPortrait';
import { RoutinePlan } from '@/components/RoutinePlan';
import {
  analyzeFaceImage, canvasToJpegDataUrl, loadImageFile, type FaceAnalysisResult,
} from '@/lib/face/analyzer';
import { buildRoutinePlan, type RoutineProfileInput } from '@/lib/face/routine-plan';

interface SavedScan {
  id: string;
  captured_at: string;
  overall_index: number;
  quality: { score: number };
  summary: { headline?: string };
  thumbUrl: string | null;
  imageUrl: string;
  indicators: Array<{ key: string; label: string; value: number }>;
}

interface FaceProfile extends RoutineProfileInput {
  consentFaceAt: string | null;
}

export default function FaceScanPage() {
  const [loading, setLoading] = useState(true);
  const [consent, setConsent] = useState<boolean | null>(null);
  const [profile, setProfile] = useState<FaceProfile | null>(null);
  const [scans, setScans] = useState<SavedScan[]>([]);
  const [result, setResult] = useState<FaceAnalysisResult | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanStep, setScanStep] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [openMethod, setOpenMethod] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const loadScans = useCallback(async () => {
    try {
      const d = await api<{ scans: SavedScan[] }>('/api/scan/face');
      setScans(d.scans || []);
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);

  useEffect(() => {
    Promise.all([
      api<{ profile: FaceProfile | null }>('/api/profile')
        .then((d) => { setProfile(d.profile); setConsent(!!d.profile?.consentFaceAt); })
        .catch(() => setConsent(false)),
      loadScans(),
    ]).finally(() => setLoading(false));
    return () => { stopCamera(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadScans]);

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setCameraOn(false);
  }

  // La balise <video> n'est montée qu'après setCameraOn(true) : on attache donc le flux
  // dans un effet, une fois la vidéo réellement présente dans le DOM.
  useEffect(() => {
    if (!cameraOn || previewUrl) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return;
    video.srcObject = stream;
    const played = video.play();
    if (played && typeof played.catch === 'function') {
      played.catch(() => {
        if (streamRef.current === stream) {
          setCameraError('La caméra est autorisée mais l’aperçu n’a pas pu démarrer. Réessayez ou importez une photo.');
        }
      });
    }
  }, [cameraOn, previewUrl]);

  async function startCamera() {
    setCameraError('');
    setCameraReady(false);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Votre navigateur ne permet pas l’accès à la caméra. Utilisez l’import d’une photo.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      streamRef.current = stream;
      // Monte d'abord <video>, puis l'effet ci-dessus affecte srcObject et lance play().
      setCameraOn(true);
    } catch {
      setCameraError('Impossible d’accéder à la caméra (autorisation refusée ou appareil indisponible). Vous pouvez importer une photo.');
    }
  }

  function captureFromCamera() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      setCameraError('La caméra n’a pas encore transmis d’image. Patientez une seconde puis réessayez.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // Miroir horizontal pour que la photo corresponde à ce que voit l'utilisateur.
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], 'capture-visage.jpg', { type: 'image/jpeg' });
      stopCamera();
      runAnalysis(file);
    }, 'image/jpeg', 0.92);
  }

  async function onFilePicked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await runAnalysis(file);
  }

  async function runAnalysis(file: File) {
    setError(''); setNotice(''); setSavedId(null); setResult(null); setPreviewUrl(null); setOpenMethod(null);
    setScanning(true);
    try {
      setScanStep('Lecture de la photo…');
      const img = await loadImageFile(file);
      setScanStep('Chargement du modèle de points de repère (première fois : quelques secondes)…');
      // Laisse le navigateur peindre l'état avant le calcul synchrone.
      await new Promise((r) => setTimeout(r, 30));
      setScanStep('Détection du visage et mesure des zones (100 % locale)…');
      await new Promise((r) => setTimeout(r, 30));
      const res = await analyzeFaceImage(img);
      setResult(res);
      setPreviewUrl(res.previewCanvas.toDataURL('image/jpeg', 0.86));
      if (!res.quality.faceDetected) setNotice('Aucun visage détecté : reprenez la photo de face, visage dégagé, avec une lumière suffisante.');
      else if (res.quality.faceCount > 1) setNotice('Plusieurs visages détectés : la photo doit contenir une seule personne.');
      else if (res.quality.score < 35) setNotice(`Qualité de photo insuffisante (${res.quality.score}/100) : suivez les conseils ci-dessous puis réessayez.`);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setScanning(false);
      setScanStep('');
    }
  }

  async function saveScan() {
    if (!result) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const payload = {
        imageData: canvasToJpegDataUrl(result.previewCanvas, 0.9),
        indicators: result.indicators.map((i) => ({
          key: i.key, label: i.label, value: i.value, confidence: i.confidence, description: i.description, method: i.method,
        })),
        quality: result.quality,
        summary: result.summary,
        overallIndex: result.overallIndex,
        modelInfo: result.modelInfo,
      };
      const d = await api<{ scan: SavedScan }>('/api/scan/face', { method: 'POST', body: JSON.stringify(payload) });
      setSavedId(d.scan.id);
      await loadScans();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  }

  async function deleteScan(id: string) {
    try {
      await api(`/api/scan/face/${id}`, { method: 'DELETE' });
      setScans((prev) => prev.filter((s) => s.id !== id));
      if (savedId === id) setSavedId(null);
    } catch (e) {
      setError(errMsg(e));
    }
  }

  if (loading) return <LoadingBlock />;

  if (consent === false) {
    return (
      <div>
        <PageHeader eyebrow="Analyses" title="Scan visage" subtitle="Des mesures réelles et explicables, calculées dans votre navigateur." />
        <EmptyState icon={<ScanFace size={26} />} title="Autorisez d’abord l’analyse de photos"
          action={<Link href="/profile" className="btn btn-primary">Ouvrir mon profil <Lock size={15} /></Link>}>
          Le scan visage nécessite votre consentement explicite. Rendez-vous dans « Profil de peau → Consentements », cochez « J’autorise l’analyse locale de mes photos de visage », enregistrez, puis revenez ici.
        </EmptyState>
        <Disclaimer>{DISCLAIMER_SCAN}</Disclaimer>
      </div>
    );
  }

  const valid = !!result && result.quality.faceDetected && result.quality.faceCount === 1 && result.quality.score >= 35;

  // Plan de routine personnalisé : calculé localement à partir des indices du scan et du bilan peau.
  const routinePlan = result && valid
    ? buildRoutinePlan({
        indicators: result.indicators.map((i) => ({ key: i.key, label: i.label, value: i.value })),
        overallIndex: result.overallIndex,
        profile,
      })
    : null;

  return (
    <div>
      <PageHeader
        eyebrow="Analyses"
        title="Scan visage"
        subtitle="478 points de repère détectés localement, puis mesures de couleur (Lab), de luminosité et de texture par zone. Aucune image n’est envoyée pour l’analyse."
        actions={result && <button className="btn btn-secondary" onClick={() => { setResult(null); setPreviewUrl(null); setSavedId(null); setNotice(''); setError(''); fileRef.current?.click(); }}><RefreshCw size={15} /> Nouvelle photo</button>}
      />
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}
      {notice && <div style={{ marginBottom: 16 }}><Alert kind="warning">{notice}</Alert></div>}

      <div className="grid lg:grid-cols-[1fr_1.35fr] gap-5" style={{ alignItems: 'start' }}>
        <div className="stack" style={{ gap: 16 }}>
          <section className="card">
            <h2 style={{ fontSize: 22, margin: '0 0 6px' }}>1. Prenez ou importez une photo</h2>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: '0 0 14px' }}>
              De face, visage dégagé, sans lunettes, lumière naturelle indirecte, sans flash, à hauteur des yeux. La photo reste sur votre appareil pendant l’analyse.
            </p>

            <div style={{ position: 'relative', borderRadius: 20, overflow: 'hidden', background: '#eef1ec', aspectRatio: '4 / 3', display: 'grid', placeItems: 'center', marginBottom: 14 }}>
              {previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={previewUrl} alt="Aperçu de la photo analysée" style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#1b2521' }} />
              ) : cameraOn ? (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  onLoadedData={() => setCameraReady(true)}
                  onPlaying={() => setCameraReady(true)}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)', display: 'block' }}
                  aria-label="Aperçu caméra en direct"
                />
              ) : (
                <div style={{ textAlign: 'center', padding: 22, color: 'var(--muted)' }}>
                  {scanning ? (
                    <div className="stack" style={{ alignItems: 'center', gap: 10 }}>
                      <span className="spin" style={{ width: 34, height: 34, borderWidth: 3, color: 'var(--forest)' }} aria-hidden="true" />
                      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink)' }}>Analyse en cours…</div>
                      <div style={{ fontSize: 12.5, maxWidth: 300 }}>{scanStep}</div>
                    </div>
                  ) : (
                    <>
                      <ScanFace size={38} color="#9aa39b" />
                      <p style={{ fontSize: 13.5, margin: '10px 0 0' }}>Aucune photo pour le moment.<br />Choisissez une option ci-dessous.</p>
                    </>
                  )}
                </div>
              )}
            </div>

            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={onFilePicked} style={{ display: 'none' }} aria-hidden="true" tabIndex={-1} />
            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-primary" onClick={() => fileRef.current?.click()} disabled={scanning}>
                <Upload size={16} /> Importer une photo
              </button>
              {cameraOn ? (
                <>
                  <button className="btn btn-clay" onClick={captureFromCamera} disabled={scanning || !cameraReady}><Camera size={16} /> Capturer</button>
                  <button className="btn btn-secondary" onClick={stopCamera}><VideoOff size={16} /> Fermer la caméra</button>
                </>
              ) : (
                <button className="btn btn-secondary" onClick={startCamera} disabled={scanning}><Video size={16} /> Utiliser la caméra</button>
              )}
            </div>
            {cameraError && <p className="field-error">{cameraError}</p>}
            <p className="hint" style={{ marginTop: 10 }}>Formats : JPEG, PNG ou WebP · 15 Mo maximum · 320 px minimum.</p>
          </section>

          <section className="card" style={{ textAlign: 'center' }}>
            <ScanPortrait variant="inline" />
            <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '4px 0 0' }}>
              Illustration du principe de scan (grille et repères sur photos d’exemple). Les indices réels sont calculés uniquement sur la photo que vous importez, dans votre navigateur.
            </p>
          </section>

          <section className="card" style={{ background: 'var(--gold-soft)', borderColor: '#efdcb2' }}>
            <h3 style={{ fontSize: 18, margin: '0 0 8px', display: 'flex', gap: 7, alignItems: 'center' }}><Sparkles size={17} /> Conseils pour des scans comparables</h3>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: '#5f4a1b', display: 'grid', gap: 5 }}>
              <li>Même endroit, même lumière, même distance à chaque scan.</li>
              <li>Visage sans maquillage de préférence, ou toujours avec le même.</li>
              <li>Attendez que l’appareil soit stable avant de déclencher.</li>
              <li>Un scan par mois suffit pour suivre une tendance.</li>
            </ul>
          </section>

          {result && result.quality.faceDetected && result.quality.faceCount === 1 && (
            <section className="card">
              <div className="row-between" style={{ marginBottom: 12 }}>
                <h2 style={{ fontSize: 22, margin: 0 }}>Qualité de la photo</h2>
                <span className={result.quality.score >= 70 ? 'badge' : result.quality.score >= 35 ? 'badge badge-gold' : 'badge badge-danger'}>{result.quality.score}/100</span>
              </div>
              <div className="stack" style={{ gap: 10 }}>
                {[
                  { label: 'Luminosité', value: result.quality.brightness },
                  { label: 'Netteté', value: result.quality.sharpness },
                  { label: 'Cadrage', value: result.quality.faceFill },
                  { label: 'Pose (face)', value: result.quality.pose },
                ].map((q) => (
                  <div key={q.label}>
                    <div className="row-between" style={{ fontSize: 13, marginBottom: 3 }}><span style={{ fontWeight: 600 }}>{q.label}</span><span style={{ color: 'var(--muted)', fontWeight: 700 }}>{q.value}/100</span></div>
                    <div style={{ height: 6, borderRadius: 99, background: '#ece6da', overflow: 'hidden' }}><div style={{ width: `${q.value}%`, height: '100%', background: q.value >= 65 ? 'var(--forest-2)' : q.value >= 40 ? '#c9973a' : 'var(--danger)' }} /></div>
                  </div>
                ))}
              </div>
              {result.quality.warnings.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <Alert kind="warning" title="Pour améliorer la photo">
                    <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{result.quality.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
                  </Alert>
                </div>
              )}
              <p style={{ fontSize: 12, color: 'var(--muted)', margin: '12px 0 0' }}>Détection MediaPipe Face Landmarker : {result.quality.landmarks} points · {result.quality.imageWidth}×{result.quality.imageHeight} px · calcul {Math.round(result.modelInfo.durationMs || 0)} ms.</p>
            </section>
          )}
        </div>

        <div className="stack" style={{ gap: 18 }}>
          {!result && (
            <section className="card" style={{ textAlign: 'center', padding: '38px 24px' }}>
              <div style={{ width: 64, height: 64, borderRadius: 20, background: 'var(--mint)', display: 'grid', placeItems: 'center', margin: '0 auto 12px' }}><Camera size={28} color="var(--forest)" /></div>
              <h2 style={{ fontSize: 24, margin: '0 0 6px' }}>Votre analyse apparaîtra ici</h2>
              <p style={{ color: 'var(--muted)', fontSize: 14, maxWidth: 440, margin: '0 auto' }}>
                Après l’import, vous verrez 9 indices expliqués un par un, la qualité de la photo et une synthèse par zone. Vous choisissez ensuite d’enregistrer ou non le scan.
              </p>
              <div className="grid sm:grid-cols-3 gap-3" style={{ marginTop: 20, textAlign: 'left' }}>
                {[
                  { t: 'Mesuré', d: 'Éclat, uniformité, rougeur relative, texture, micro-reliefs, brillance, symétrie, contour des yeux.' },
                  { t: 'Estimé', d: 'Confort hydratant et soutien de la barrière : composites explicites, pas des mesures cliniques.' },
                  { t: 'Jamais', d: 'Aucun diagnostic, aucune détection de maladie, aucune note de beauté, aucun résultat aléatoire.' },
                ].map((c) => (
                  <div key={c.t} style={{ background: 'var(--bg)', borderRadius: 14, padding: 12 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.07em', color: 'var(--forest)' }}>{c.t}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 3, lineHeight: 1.5 }}>{c.d}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {result && result.quality.faceDetected && result.quality.faceCount === 1 && (
            <>
              <section className="card">
                <div className="row" style={{ gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
                  <ScoreRing value={result.overallIndex} size={124} label="Indice global" />
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div className="eyebrow" style={{ marginBottom: 5 }}>Indice global indicatif</div>
                    <h2 style={{ fontSize: 24, margin: '0 0 6px' }}>{result.summary.headline}</h2>
                    <p style={{ fontSize: 13, color: 'var(--muted)', margin: 0 }}>{result.summary.notes}</p>
                  </div>
                </div>
                {result.summary.regionHighlights.length > 0 && (
                  <div className="grid sm:grid-cols-2 gap-3" style={{ marginTop: 16 }}>
                    {result.summary.regionHighlights.map((h, i) => (
                      <div key={i} style={{ display: 'flex', gap: 9, background: 'var(--bg)', borderRadius: 14, padding: '10px 12px' }}>
                        {h.observation.startsWith('Point fort') ? <CheckCircle2 size={17} color="var(--forest)" style={{ flexShrink: 0, marginTop: 2 }} /> : <Info size={17} color="#b8862b" style={{ flexShrink: 0, marginTop: 2 }} />}
                        <div>
                          <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em' }}>{h.region}</div>
                          <div style={{ fontSize: 13.5 }}>{h.observation}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="card">
                <div className="row-between" style={{ marginBottom: 12 }}>
                  <div>
                    <h2 style={{ fontSize: 23, margin: 0 }}>Vos 9 indicateurs</h2>
                    <p style={{ fontSize: 13, color: 'var(--muted)', margin: '3px 0 0' }}>Chaque valeur est relative à cette photo. Touchez un indicateur pour voir sa méthode de calcul.</p>
                  </div>
                </div>
                <div className="stack" style={{ gap: 10 }}>
                  {result.indicators.map((ind) => {
                    const open = openMethod === ind.key;
                    const tone = ind.value >= 75 ? '#1f5c4a' : ind.value >= 55 ? '#b8862b' : '#b3402f';
                    const soft = ind.value >= 75 ? '#eef6f1' : ind.value >= 55 ? 'var(--gold-soft)' : 'var(--danger-soft)';
                    return (
                      <div key={ind.key} style={{ border: '1px solid var(--line)', borderRadius: 16, overflow: 'hidden', background: '#fff' }}>
                        <button type="button" onClick={() => setOpenMethod(open ? null : ind.key)} aria-expanded={open}
                          style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', background: 'none', border: 0, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit' }}>
                          <span className="font-display" style={{ fontSize: 25, fontWeight: 600, color: tone, minWidth: 44, textAlign: 'center' }} aria-label={`${ind.value} sur 100`}>{ind.value}</span>
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: 14.5 }}>{ind.label}</strong>
                              <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 700 }}>confiance {Math.round(ind.confidence * 100)} %</span>
                            </span>
                            <span style={{ display: 'block', height: 7, borderRadius: 99, background: '#ece6da', marginTop: 6, overflow: 'hidden' }}>
                              <span style={{ display: 'block', height: '100%', width: `${ind.value}%`, background: tone, borderRadius: 99 }} />
                            </span>
                          </span>
                          <ChevronDown size={18} color="var(--muted)" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s', flexShrink: 0 }} />
                        </button>
                        {open && (
                          <div style={{ padding: '0 14px 14px 70px' }}>
                            <div style={{ background: soft, borderRadius: 12, padding: '10px 12px', fontSize: 13.5, marginBottom: 8 }}>{ind.description}</div>
                            <div style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.55 }}><strong style={{ color: 'var(--ink)' }}>Méthode :</strong> {ind.method}</div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="divider" />
                {savedId ? (
                  <Alert kind="success" title="Scan enregistré et chiffré">
                    Votre photo a été réencodée sans métadonnées, chiffrée (AES-256-GCM) et n’est accessible que par vous. Une seule photo est conservée par compte : ce scan a remplacé le précédent. Retrouvez l’évolution dans <Link href="/tracking" style={{ fontWeight: 800, textDecoration: 'underline' }}>Suivi & journal</Link>.
                  </Alert>
                ) : (
                  <div className="row-between">
                    <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: 0, maxWidth: 400 }}>
                      Une seule photo de visage est conservée par compte : enregistrer remplace la précédente, et l’ancienne n’est effacée qu’après la réussite du nouvel enregistrement. Le premier enregistrement consomme 1 scan du quota de votre plan. Rien n’est enregistré sans votre action.
                    </p>
                    <button className="btn btn-primary" onClick={saveScan} disabled={saving || !valid}>
                      {saving ? <Spinner label="Enregistrement sécurisé…" /> : <><Save size={16} /> Enregistrer ce scan</>}
                    </button>
                  </div>
                )}
                <Disclaimer>{DISCLAIMER_SCAN}</Disclaimer>
              </section>
            </>
          )}

          {result && !valid && (
            <Alert kind="warning" title="Photo non exploitable en l’état">
              {result.quality.faceCount > 1
                ? 'Plusieurs visages ont été détectés. Pour des raisons de confidentialité et de fiabilité, une photo ne doit contenir qu’une seule personne.'
                : !result.quality.faceDetected
                  ? 'Aucun visage n’a été détecté. Placez-vous face à l’objectif, visage dégagé et bien éclairé.'
                  : `Qualité de photo insuffisante (${result.quality.score}/100). Suivez les conseils de qualité puis reprenez une photo.`}
            </Alert>
          )}
        </div>
      </div>

      {routinePlan && (
        <div style={{ marginTop: 28 }}>
          <RoutinePlan plan={routinePlan} />
        </div>
      )}

      <section style={{ marginTop: 28 }}>
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h2 style={{ fontSize: 25, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}><ShieldCheck size={21} color="var(--forest)" /> Ma photo de scan enregistrée</h2>
          <span style={{ fontSize: 13, color: 'var(--muted)' }}>{scans.length === 0 ? 'Aucune photo' : '1 photo conservée'}</span>
        </div>
        {scans.length === 0 ? (
          <div className="card" style={{ color: 'var(--muted)', fontSize: 14 }}>Aucun scan enregistré pour le moment. Votre premier scan enregistré apparaîtra ici ; un nouvel enregistrement remplacera cette unique photo.</div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {scans.map((s) => (
              <article key={s.id} className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <div style={{ display: 'flex', gap: 14, padding: 14 }}>
                  {s.thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.thumbUrl} alt={`Scan du ${formatDateFR(s.captured_at)}`} width={84} height={84} style={{ width: 84, height: 84, objectFit: 'cover', borderRadius: 16, background: '#e9e4da', flexShrink: 0 }} />
                  ) : (
                    <div style={{ width: 84, height: 84, borderRadius: 16, background: 'var(--mint)', display: 'grid', placeItems: 'center', flexShrink: 0 }}><Camera size={26} color="var(--forest)" /></div>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 700 }}>{formatDateFR(s.captured_at)}</div>
                    <div className="row" style={{ gap: 6, margin: '5px 0' }}>
                      <span className="badge">Indice {s.overall_index}/100</span>
                      <span className="badge badge-muted">Photo {s.quality?.score ?? '—'}/100</span>
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.45, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{s.summary?.headline || 'Indicateurs esthétiques indicatifs.'}</div>
                  </div>
                </div>
                <div className="row-between" style={{ padding: '0 14px 12px' }}>
                  {savedId === s.id ? <span className="badge"><CheckCircle2 size={13} /> Nouveau</span> : <span />}
                  <button className="btn btn-ghost btn-sm" onClick={() => deleteScan(s.id)} style={{ color: 'var(--danger)' }} aria-label={`Supprimer le scan du ${formatDateFR(s.captured_at)}`}>
                    <Trash2 size={14} /> Supprimer
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
        {savedId && (
          <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 10, display: 'flex', gap: 6, alignItems: 'center' }}>
            <CheckCircle2 size={14} color="var(--forest)" /> Scan enregistré. La suppression efface immédiatement la photo chiffrée et ses indicateurs.
          </p>
        )}
      </section>

      {result?.quality.faceDetected && result.quality.warnings.length > 0 && (
        <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 18, display: 'flex', gap: 6, alignItems: 'flex-start' }}>
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 3 }} /> {result.quality.warnings.length} point(s) d’amélioration photo relevés pour ce scan.
        </p>
      )}
    </div>
  );
}
