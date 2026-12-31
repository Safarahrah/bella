'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ScanBarcode, Camera, Type, Upload, Sparkles, AlertTriangle, CheckCircle2, Info, ShieldAlert, FlaskConical, FileText, History, Trash2, RefreshCw, BookOpen, Microscope, ArrowRight, ClipboardList,
} from 'lucide-react';
import { api, errMsg, formatDateFR, cx, ApiError } from '@/lib/client';
import { Alert, Disclaimer, EmptyState, LoadingBlock, PageHeader, ScoreBar, ScoreRing, Spinner } from '@/components/ui';
import { CameraBarcodeScanner } from '@/components/CameraScanner';
import { SkinQuiz } from '@/components/SkinQuiz';
import { profileSummaryShort, type SkinProfileLike } from '@/lib/skin-quiz';
import { sourceLabel } from '@/lib/product-mapping';
import { DISCLAIMER_INGREDIENTS } from '@/lib/constants';

interface MatchedIngredient {
  inci: string;
  canonical: string;
  displayName: string;
  functions: string[];
  role: 'benefit' | 'caution' | 'neutral';
  note: string;
}

interface CosmeticAnalysis {
  score: number;
  grade: string;
  headline: string;
  subscores: { safety: number; effectiveness: number; suitability: number };
  matched: MatchedIngredient[];
  unknown: string[];
  breakdown: Array<{ axis: 'safety' | 'effectiveness' | 'suitability'; delta: number; reason: string }>;
  flags: string[];
  recommendations: string[];
  coverage: number;
  engineVersion: string;
}

interface ScanRow {
  id: string;
  product_id?: string | null;
  barcode: string | null;
  input_type: 'barcode' | 'inci';
  source: string;
  score: number;
  subscores: CosmeticAnalysis['subscores'];
  analysis: CosmeticAnalysis;
  product_snapshot: { name?: string; brand?: string; category?: string; inciText?: string; imageUrl?: string | null; source?: string; sourceUrl?: string | null };
  created_at: string;
}

interface IdentifiedProduct {
  barcode: string;
  name: string;
  brand: string;
  source: string;
  sourceLabel: string;
  notice?: string;
}

const CATEGORIES = [
  { id: 'cleanser', label: 'Nettoyant' },
  { id: 'moisturizer', label: 'Hydratant / crème' },
  { id: 'sunscreen', label: 'Solaire' },
  { id: 'treatment', label: 'Soin ciblé / sérum' },
  { id: 'eye', label: 'Contour des yeux' },
  { id: 'toner', label: 'Lotion tonique' },
  { id: 'mask', label: 'Masque' },
  { id: 'other', label: 'Autre / je ne sais pas' },
] as const;

const AXIS_LABELS: Record<string, { label: string; weight: string; color: string }> = {
  safety: { label: 'Sécurité', weight: '40 %', color: '#1f5c4a' },
  effectiveness: { label: 'Efficacité', weight: '35 %', color: '#b8862b' },
  suitability: { label: 'Adéquation au profil', weight: '25 %', color: '#a5523a' },
};

function categoryLabel(id?: string): string {
  return CATEGORIES.find((c) => c.id === id)?.label || 'Produit';
}

export default function CosmeticScanPage() {
  const [tab, setTab] = useState<'barcode' | 'inci'>('barcode');
  const [barcode, setBarcode] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [productName, setProductName] = useState('');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState<string>('other');
  const [inci, setInci] = useState('');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [missingProduct, setMissingProduct] = useState(false);
  // Code-barres scanné absent ou identifié sans INCI : la liste INCI vérifiée sera enregistrée sous ce code.
  const [pendingBarcode, setPendingBarcode] = useState('');
  // Produit identifié (Open Beauty Facts incomplet ou UPCitemdb) : nom + marque connus, liste INCI demandée.
  const [identified, setIdentified] = useState<IdentifiedProduct | null>(null);
  // Erreur technique / limite atteinte : la saisie manuelle reste proposée en secours.
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<ScanRow | null>(null);
  const [history, setHistory] = useState<ScanRow[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [tabAxis, setTabAxis] = useState<'all' | 'safety' | 'effectiveness' | 'suitability'>('all');
  const [profile, setProfile] = useState<SkinProfileLike | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [quizOpen, setQuizOpen] = useState(false);
  // Profil réellement utilisé pour le résultat affiché (figé au moment de l'analyse).
  const [resultProfileShort, setResultProfileShort] = useState('');
  const ocrInputRef = useRef<HTMLInputElement | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const d = await api<{ scans: ScanRow[] }>('/api/scan/cosmetic');
      setHistory(d.scans || []);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setHistoryLoaded(true);
    }
  }, []);

  const loadProfile = useCallback(async () => {
    try {
      const d = await api<{ profile: SkinProfileLike | null }>('/api/profile');
      setProfile(d.profile || null);
    } catch {
      setProfile(null);
    } finally {
      setProfileLoaded(true);
    }
  }, []);

  useEffect(() => { loadHistory(); loadProfile(); }, [loadHistory, loadProfile]);

  async function analyzeBarcode(codeRaw?: string) {
    const code = (codeRaw ?? barcode).trim();
    if (!/^[0-9A-Za-z-]{4,32}$/.test(code)) {
      setError('Saisissez un code-barres valide (4 à 32 caractères, chiffres uniquement en général).');
      return;
    }
    // Un code-barres précédemment introuvable ne doit pas être rattaché à tort à un autre code.
    setPendingBarcode(''); setIdentified(null); setFallbackOpen(false);
    setError(''); setMissingProduct(false); setNotice(''); setBusy(true); setTabAxis('all');
    const normalizedCode = code.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
    try {
      const d = await api<{ scan?: ScanRow; identified?: IdentifiedProduct; notice?: string }>('/api/scan/cosmetic', { method: 'POST', body: JSON.stringify({ barcode: code }) });
      if (d.identified) {
        // Produit identifié sans liste INCI (Open Beauty Facts incomplet ou UPCitemdb) : on demande la photo INCI.
        setResult(null); setResultProfileShort('');
        setIdentified(d.identified);
        setPendingBarcode(d.identified.barcode || normalizedCode);
        setProductName(d.identified.name);
        setBrand(d.identified.brand);
        setBarcode(d.identified.barcode || code);
        setNotice('');
        return;
      }
      if (!d.scan) {
        setError('Réponse inattendue du serveur. Réessayez ou saisissez la liste INCI manuellement.');
        setFallbackOpen(true);
        setPendingBarcode(normalizedCode);
        return;
      }
      setResult(d.scan);
      setResultProfileShort(profileSummaryShort(profile));
      setNotice(d.notice || '');
      setBarcode(code);
      setPendingBarcode('');
      await loadHistory();
    } catch (e) {
      setError(errMsg(e));
      setPendingBarcode(normalizedCode);
      if (e instanceof ApiError && e.status === 404) {
        setMissingProduct(true);
        setFallbackOpen(false);
      } else {
        // Erreur technique ou limite atteinte : jamais « produit introuvable », la saisie manuelle reste en secours.
        setMissingProduct(false);
        setFallbackOpen(true);
      }
    } finally {
      setBusy(false);
    }
  }

  function openInciTab(withPhoto = false) {
    setTab('inci');
    setMissingProduct(false);
    setError('');
    if (withPhoto) {
      window.setTimeout(() => ocrInputRef.current?.click(), 80);
    } else {
      window.setTimeout(() => document.getElementById('cosmetic-inci')?.focus(), 80);
    }
  }

  async function analyzeInci() {
    if (inci.trim().length < 8) {
      setError('Saisissez la liste INCI complète (au moins quelques ingrédients), ou photographiez l’étiquette.');
      return;
    }
    setError(''); setMissingProduct(false); setFallbackOpen(false); setNotice(''); setBusy(true); setTabAxis('all');
    try {
      const d = await api<{ scan: ScanRow; notice?: string }>('/api/scan/cosmetic', {
        method: 'POST',
        body: JSON.stringify({
          inciText: inci.trim(),
          productName: productName.trim() || undefined,
          brand: brand.trim() || undefined,
          category,
          barcode: pendingBarcode || undefined,
          identitySource: pendingBarcode && identified ? identified.source : undefined,
        }),
      });
      setResult(d.scan);
      setResultProfileShort(profileSummaryShort(profile));
      setNotice(d.notice || '');
      if (pendingBarcode) setBarcode(pendingBarcode);
      setPendingBarcode('');
      setIdentified(null);
      await loadHistory();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function onOcrFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(''); setNotice(''); setOcrBusy(true); setOcrProgress(0);
    try {
      const Tesseract = await import('tesseract.js');
      const worker = await Tesseract.createWorker('eng', 1, {
        logger: (m: { status: string; progress: number }) => {
          if (m.status === 'recognizing text') setOcrProgress(Math.min(99, Math.round(m.progress * 100)));
        },
      });
      try {
        const { data } = await worker.recognize(file);
        const cleaned = (data.text || '')
          .replace(/\r/g, '')
          .split('\n')
          .map((l) => l.replace(/^[\s•*\-–—.]+/, '').replace(/\s{2,}/g, ' ').trim())
          .filter((l) => l.length > 2)
          .join(', ')
          .replace(/,\s*,+/g, ', ')
          .replace(/\s+,/g, ',')
          .trim();
        if (cleaned.length < 8) {
          setError('Aucun texte exploitable n’a été reconnu sur cette photo. Rapprochez-vous de l’étiquette, évitez les reflets et réessayez, ou saisissez la liste à la main.');
        } else {
          setInci((prev) => (prev.trim() ? `${prev.trim()}, ${cleaned}` : cleaned));
          setNotice('Texte reconnu par OCR (Tesseract.js) et ajouté au champ INCI. Relisez et corrigez les erreurs de reconnaissance avant d’analyser.');
        }
      } finally {
        await worker.terminate().catch(() => undefined);
      }
    } catch (e) {
      console.error('[ocr] échec', e);
      setError('La reconnaissance de texte (OCR) a échoué. Vérifiez votre connexion (les modèles de langue sont chargés depuis un CDN public), ou saisissez la liste INCI à la main.');
    } finally {
      setOcrBusy(false); setOcrProgress(0);
    }
  }

  const a = result?.analysis;
  const breakdown = (a?.breakdown || []).filter((b) => tabAxis === 'all' || b.axis === tabAxis);
  const snapshot = result?.product_snapshot || {};

  return (
    <div>
      <PageHeader
        eyebrow="Analyses"
        title="Scanner cosmétique"
        subtitle="Code-barres Open Beauty Facts ou liste INCI : sécurité, efficacité et adéquation à votre profil, avec le détail de chaque point de score."
        actions={(result || identified) && <button className="btn btn-secondary" onClick={() => { setResult(null); setResultProfileShort(''); setNotice(''); setError(''); setMissingProduct(false); setFallbackOpen(false); setPendingBarcode(''); setIdentified(null); setProductName(''); setBrand(''); setInci(''); }}><RefreshCw size={15} /> Nouvelle analyse</button>}
      />
      {error && (
        <div style={{ marginBottom: 16 }}>
          <Alert kind={missingProduct ? 'warning' : 'danger'} title={missingProduct ? 'Produit introuvable' : 'Recherche indisponible'}>
            {error}
            {(missingProduct || fallbackOpen) && (
              <div style={{ marginTop: 10 }}>
                <div style={{ fontSize: 13, marginBottom: 8, color: 'var(--muted)' }}>
                  {missingProduct
                    ? 'Ce n’est pas une erreur technique : ce code-barres n’est référencé ni dans notre catalogue, ni dans Open Beauty Facts, ni dans UPCitemdb. Aucun produit n’est inventé. Vous pouvez analyser le produit avec sa vraie liste d’ingrédients :'
                    : 'La recherche automatique n’a pas abouti (erreur technique ou limite de requêtes atteinte — il ne s’agit pas d’un produit introuvable). Vous pouvez tout de même analyser le produit avec sa vraie liste d’ingrédients :'}
                </div>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => openInciTab(false)}><Type size={14} /> Saisir la liste INCI à la main</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => openInciTab(true)}><Camera size={14} /> Photographier la liste des ingrédients</button>
                </div>
              </div>
            )}
          </Alert>
        </div>
      )}
      {identified && (
        <div style={{ marginBottom: 16 }}>
          <Alert kind="success" title="Produit identifié">
            <div className="stack" style={{ gap: 4 }}>
              <div>
                Source : <strong>{identified.sourceLabel}</strong>
                {identified.brand ? <> · Marque : <strong>{identified.brand}</strong></> : null}
                {identified.barcode ? <> · Code-barres : <strong>{identified.barcode}</strong></> : null}
              </div>
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--ink)' }}>{identified.name}</div>
              <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                {identified.source === 'upcitemdb'
                  ? 'UPCitemdb ne fournit que le nom et la marque, sans composition : BELLA n’analyse donc pas à partir d’une description. Pour analyser ce produit, photographiez la liste INCI au dos de l’emballage (ou saisissez-la), relisez-la et corrigez-la, puis validez : elle sera enregistrée dans votre catalogue sous ce code-barres.'
                  : 'La fiche Open Beauty Facts trouvée ne contient pas de liste INCI exploitable. Pour analyser ce produit, photographiez la liste INCI au dos de l’emballage (ou saisissez-la), relisez-la et corrigez-la, puis validez : elle sera enregistrée dans votre catalogue sous ce code-barres.'}
              </div>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => openInciTab(true)}><Camera size={14} /> Photographier la liste INCI</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => openInciTab(false)}><Type size={14} /> Saisir la liste INCI à la main</button>
              </div>
            </div>
          </Alert>
        </div>
      )}
      {notice && <div style={{ marginBottom: 16 }}><Alert kind="info">{notice}</Alert></div>}

      {profileLoaded && (
        <section className="card" style={{ marginBottom: 16, ...(profile ? {} : { background: 'var(--mint)', borderColor: '#c2e2d3' }) }} aria-label="Bilan peau">
          {profile ? (
            <div className="row-between" style={{ gap: 12, flexWrap: 'wrap' }}>
              <div style={{ minWidth: 0 }}>
                <div className="eyebrow" style={{ marginBottom: 4 }}>Bilan peau pris en compte</div>
                <div style={{ fontSize: 15, fontWeight: 700 }}>{profileSummaryShort(profile)}</div>
                <div className="hint" style={{ marginTop: 3 }}>Le score d’adéquation et les recommandations sont calculés avec ce profil. Modifiable à tout moment.</div>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setQuizOpen((v) => !v)} aria-expanded={quizOpen}>
                {quizOpen ? 'Fermer le bilan' : 'Modifier mon bilan peau'}
              </button>
            </div>
          ) : (
            <div className="row-between" style={{ gap: 14, flexWrap: 'wrap' }}>
              <div style={{ minWidth: 0, flex: '1 1 340px' }}>
                <div className="eyebrow" style={{ marginBottom: 4 }}>Avant de scanner · Bilan peau express</div>
                <h2 style={{ fontSize: 21, margin: '0 0 6px' }}>6 questions pour personnaliser l’analyse</h2>
                <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0, lineHeight: 1.55 }}>
                  Comme un entretien cutané en cabine : type de peau, sensibilité, préoccupations, objectifs, habitudes et précautions. BELLA s’en sert pour évaluer la sécurité, l’efficacité et surtout l’<strong style={{ color: 'var(--ink)' }}>adéquation</strong> de chaque formule à votre peau — aucune photo n’est envoyée.
                </p>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => setQuizOpen((v) => !v)} aria-expanded={quizOpen}>
                <ClipboardList size={16} /> {quizOpen ? 'Fermer le bilan' : 'Démarrer le bilan peau'}
              </button>
            </div>
          )}
          {quizOpen && (
            <SkinQuiz
              existing={profile}
              onSaved={(p) => {
                setProfile(p);
                setQuizOpen(false);
                setNotice(
                  result
                    ? 'Bilan peau enregistré. Relancez l’analyse pour appliquer votre nouveau profil.'
                    : 'Bilan peau enregistré : vos analyses suivantes utilisent votre profil (type de peau, sensibilité, préoccupations, précautions).',
                );
              }}
              onCancel={() => setQuizOpen(false)}
            />
          )}
        </section>
      )}

      <div className="grid lg:grid-cols-[1fr_1.3fr] gap-5" style={{ alignItems: 'start' }}>
        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
          <section className="card">
            <div className="seg" role="tablist" aria-label="Méthode de saisie" style={{ marginBottom: 16 }}>
              <button type="button" role="tab" aria-selected={tab === 'barcode'} className={cx(tab === 'barcode' && 'on')} onClick={() => setTab('barcode')}><ScanBarcode size={15} style={{ display: 'inline', marginRight: 6, verticalAlign: '-2px' }} />Code-barres</button>
              <button type="button" role="tab" aria-selected={tab === 'inci'} className={cx(tab === 'inci' && 'on')} onClick={() => setTab('inci')}><Type size={15} style={{ display: 'inline', marginRight: 6, verticalAlign: '-2px' }} />Liste INCI</button>
            </div>

            {tab === 'barcode' ? (
              <div className="stack" style={{ gap: 12 }}>
                <div>
                  <label className="label" htmlFor="cosmetic-barcode">Code-barres du produit (EAN-13, UPC…)</label>
                  <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                    <input id="cosmetic-barcode" className="input" inputMode="numeric" autoComplete="off" placeholder="Ex. 3600542451625" value={barcode} onChange={(e) => setBarcode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') analyzeBarcode(); }} />
                    <button type="button" className="btn btn-secondary btn-icon" onClick={() => setCameraOpen((v) => !v)} aria-label="Scanner avec la caméra" title="Scanner avec la caméra (code-barres ou QR code)"><Camera size={18} /></button>
                  </div>
                  <div className="hint">La fiche est recherchée dans notre catalogue local, puis Open Beauty Facts (base ouverte collaborative), puis UPCitemdb en dernier recours (nom et marque uniquement). Aucune donnée de votre profil ne leur est transmise.</div>
                </div>
                {cameraOpen && (
                  <CameraBarcodeScanner
                    kind="cosmetic"
                    formats={['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128']}
                    onDetected={(code) => { setCameraOpen(false); setBarcode(code); analyzeBarcode(code); }}
                    onCancel={() => setCameraOpen(false)}
                  />
                )}
                <button className="btn btn-primary" onClick={() => analyzeBarcode()} disabled={busy || !barcode.trim()}>
                  {busy ? <Spinner label="Analyse…" /> : <><Sparkles size={16} /> Analyser ce produit</>}
                </button>
                <div className="divider" style={{ margin: '6px 0' }} />
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                  <strong style={{ color: 'var(--ink)' }}>Produit introuvable ou incomplet ?</strong> Passez à l’onglet « Liste INCI », recopiez ou photographiez la liste d’ingrédients au dos du produit, vérifiez-la : elle sera analysée et enregistrée dans votre catalogue sous le code-barres scanné.
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <Link href="/catalog" className="btn btn-secondary btn-sm"><BookOpen size={14} /> Parcourir le catalogue local</Link>
                </div>
              </div>
            ) : (
              <div className="stack" style={{ gap: 12 }}>
                {pendingBarcode && (
                  <Alert kind="info">
                    {identified ? (
                      <>
                        Code-barres <strong>{pendingBarcode}</strong> : produit identifié via <strong>{identified.sourceLabel}</strong> ({identified.name}{identified.brand ? ` — ${identified.brand}` : ''}). Photographiez l’étiquette ou saisissez la liste INCI, <strong>relisez-la et corrigez-la</strong>, puis validez : elle sera analysée et enregistrée dans votre catalogue sous ce code-barres (sans photo).
                      </>
                    ) : (
                      <>
                        Code-barres <strong>{pendingBarcode}</strong> : produit non référencé dans le catalogue local, Open Beauty Facts et UPCitemdb. Photographiez l’étiquette ou saisissez la liste INCI, <strong>relisez-la et corrigez-la</strong>, puis validez : elle sera analysée et enregistrée dans votre catalogue sous ce code-barres.
                      </>
                    )}
                  </Alert>
                )}
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="cosmetic-name">Nom du produit (facultatif)</label>
                    <input id="cosmetic-name" className="input" maxLength={200} placeholder="Ex. Sérum niacinamide" value={productName} onChange={(e) => setProductName(e.target.value)} />
                  </div>
                  <div>
                    <label className="label" htmlFor="cosmetic-brand">Marque (facultatif)</label>
                    <input id="cosmetic-brand" className="input" maxLength={120} placeholder="Ex. Ma marque" value={brand} onChange={(e) => setBrand(e.target.value)} />
                  </div>
                </div>
                <div>
                  <label className="label" htmlFor="cosmetic-category">Catégorie du produit</label>
                  <select id="cosmetic-category" className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
                    {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                  <div className="hint">La catégorie oriente les règles d’efficacité (un solaire doit contenir des filtres UV, un nettoyant des tensioactifs, etc.).</div>
                </div>
                <div>
                  <label className="label" htmlFor="cosmetic-inci">Liste INCI (ingrédients dans l’ordre de l’étiquette)</label>
                  <textarea id="cosmetic-inci" className="textarea" style={{ minHeight: 150 }} maxLength={8000} placeholder="Aqua, Glycerin, Niacinamide, Cetearyl Alcohol, Tocopherol…" value={inci} onChange={(e) => setInci(e.target.value)} />
                  <div className="hint">Séparez par des virgules ou des retours à la ligne. {inci.trim().length} caractères saisis.</div>
                </div>
                <input ref={ocrInputRef} type="file" accept="image/*" capture="environment" onChange={onOcrFile} style={{ display: 'none' }} aria-hidden="true" tabIndex={-1} />
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => ocrInputRef.current?.click()} disabled={ocrBusy}>
                    {ocrBusy ? <Spinner label={`OCR ${ocrProgress ? `${ocrProgress} %` : '…'}`} /> : <><Upload size={15} /> Photographier / importer l’étiquette (OCR)</>}
                  </button>
                  {inci && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setInci('')}>Effacer</button>}
                </div>
                <p className="hint" style={{ marginTop: -4 }}>L’OCR (Tesseract.js) s’exécute dans votre navigateur. Relisez toujours le texte reconnu : les listes INCI serrées sont sources d’erreurs.</p>
                <button className="btn btn-primary" onClick={analyzeInci} disabled={busy || ocrBusy || inci.trim().length < 8}>
                  {busy ? <Spinner label="Analyse de la formule…" /> : <><Sparkles size={16} /> {pendingBarcode ? 'Vérifier et enregistrer ce produit' : 'Analyser cette formule'}</>}
                </button>
              </div>
            )}
          </section>

          <section className="card" style={{ background: 'var(--bg)' }}>
            <h3 style={{ fontSize: 18, margin: '0 0 10px', display: 'flex', gap: 7, alignItems: 'center' }}><Microscope size={17} /> Comment le score est construit</h3>
            <div className="stack" style={{ gap: 8, fontSize: 13.5, color: 'var(--muted)' }}>
              <div><strong style={{ color: 'var(--ink)' }}>Sécurité · 40 %</strong> — irritation, parfums/allergènes, comédogénicité, grossesse/allaitement, ingrédients interdits, vos allergies et exclusions.</div>
              <div><strong style={{ color: 'var(--ink)' }}>Efficacité · 35 %</strong> — actifs présents alignés avec vos préoccupations et objectifs, cohérence avec la catégorie du produit.</div>
              <div><strong style={{ color: 'var(--ink)' }}>Adéquation · 25 %</strong> — type de peau, sensibilité, préférences de texture et de formule.</div>
              <div style={{ fontSize: 12.5 }}>Chaque point gagné ou perdu est listé dans le détail ci-contre. Les ingrédients absents de notre base sont comptés comme « inconnus » et le taux de reconnaissance est affiché.</div>
            </div>
          </section>

          <section className="card">
            <div className="row-between" style={{ marginBottom: 10 }}>
              <h3 style={{ fontSize: 18, margin: 0, display: 'flex', gap: 7, alignItems: 'center' }}><History size={17} /> Mes analyses récentes</h3>
              <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{history.length}</span>
            </div>
            {!historyLoaded ? <Spinner label="Chargement…" /> : history.length === 0 ? (
              <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>Aucune analyse pour le moment.</p>
            ) : (
              <div className="stack" style={{ gap: 8 }}>
                {history.slice(0, 8).map((h) => (
                  <button key={h.id} type="button" onClick={() => { setResult(h); setResultProfileShort(''); setTabAxis('all'); setNotice(''); setError(''); setMissingProduct(false); setFallbackOpen(false); setPendingBarcode(''); setIdentified(null); }}
                    className="row-between" style={{ width: '100%', textAlign: 'left', background: result?.id === h.id ? '#eef6f1' : '#fff', border: '1px solid var(--line)', borderRadius: 14, padding: '10px 12px', cursor: 'pointer', fontFamily: 'inherit' }}>
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 13.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.product_snapshot?.brand ? `${h.product_snapshot.brand} · ` : ''}{h.product_snapshot?.name || 'Produit'}</span>
                      <span style={{ display: 'block', fontSize: 12, color: 'var(--muted)' }}>{formatDateFR(h.created_at)} · {h.input_type === 'barcode' ? 'Code-barres' : 'INCI manuelle'}</span>
                    </span>
                    <span className={h.score >= 75 ? 'badge' : h.score >= 50 ? 'badge badge-gold' : 'badge badge-clay'}>{h.score}/100</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="stack" style={{ gap: 18, minWidth: 0 }}>
          {!result || !a ? (
            <section className="card" style={{ textAlign: 'center', padding: '38px 24px' }}>
              <div style={{ width: 64, height: 64, borderRadius: 20, background: 'var(--clay-soft)', display: 'grid', placeItems: 'center', margin: '0 auto 12px' }}><ScanBarcode size={28} color="#a2432c" /></div>
              <h2 style={{ fontSize: 24, margin: '0 0 6px' }}>Le résultat de l’analyse s’affichera ici</h2>
              <p style={{ color: 'var(--muted)', fontSize: 14, maxWidth: 460, margin: '0 auto' }}>
                Vous obtiendrez un score global sur 100, trois sous-scores argumentés, les ingrédients à retenir ou à surveiller, les points de vigilance liés à votre profil et des recommandations d’usage.
              </p>
            </section>
          ) : (
            <>
              <section className="card">
                <div className="row" style={{ gap: 18, alignItems: 'center', flexWrap: 'wrap', marginBottom: 16 }}>
                  <ScoreRing value={result.score} size={118} label="Score global" />
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div className="eyebrow" style={{ marginBottom: 4 }}>{categoryLabel(snapshot.category)} · {sourceLabel(snapshot.source || result.source)}</div>
                    <h2 style={{ fontSize: 26, margin: '0 0 4px' }}>{snapshot.brand ? `${snapshot.brand} — ` : ''}{snapshot.name || 'Produit analysé'}</h2>
                    <div className="row" style={{ gap: 8, marginBottom: 8 }}>
                      <span className={result.score >= 75 ? 'badge' : result.score >= 50 ? 'badge badge-gold' : 'badge badge-clay'}>{a.grade}</span>
                      <span className="badge badge-muted">Reconnaissance {Math.round((a.coverage || 0) * 100)} %</span>
                      {result.barcode && <span className="badge badge-muted">{result.barcode}</span>}
                    </div>
                    {resultProfileShort && (
                      <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 8, overflowWrap: 'anywhere' }}>
                        Profil pris en compte : <strong style={{ color: 'var(--ink)' }}>{resultProfileShort}</strong>
                      </div>
                    )}
                    <p style={{ fontSize: 14, margin: 0, color: '#33423b' }}>{a.headline}</p>
                    {result.product_id && (
                      <div className="row" style={{ gap: 8, marginTop: 10 }}>
                        <Link href={`/catalog/${result.product_id}`} className="btn btn-secondary btn-sm">Voir la fiche produit complète <ArrowRight size={14} /></Link>
                      </div>
                    )}
                  </div>
                </div>
                <div className="grid sm:grid-cols-3 gap-4">
                  <ScoreBar label={`Sécurité (${AXIS_LABELS.safety.weight})`} value={a.subscores.safety} />
                  <ScoreBar label={`Efficacité (${AXIS_LABELS.effectiveness.weight})`} value={a.subscores.effectiveness} />
                  <ScoreBar label={`Adéquation (${AXIS_LABELS.suitability.weight})`} value={a.subscores.suitability} />
                </div>
                <p style={{ fontSize: 12, color: 'var(--muted)', margin: '12px 0 0' }}>Score global = 40 % sécurité + 35 % efficacité + 25 % adéquation · moteur {a.engineVersion} · profil pris en compte au moment de l’analyse.</p>
              </section>

              {a.flags.length > 0 && (
                <section className="stack" style={{ gap: 9 }}>
                  {a.flags.map((f) => (
                    <Alert key={f} kind={f.includes('interdit') || f.includes('Allergie') || f.includes('Grossesse / allaitement : éviter') ? 'danger' : f.includes('Parfum') || f.includes('Grossesse') || f.includes('plusieurs actifs') || f.includes('Plusieurs actifs') ? 'warning' : 'info'}>
                      {f}
                    </Alert>
                  ))}
                </section>
              )}

              {a.recommendations.length > 0 && (
                <section className="card" style={{ background: 'var(--mint)', borderColor: '#c2e2d3' }}>
                  <h2 style={{ fontSize: 21, margin: '0 0 10px', display: 'flex', gap: 7, alignItems: 'center' }}><Sparkles size={18} /> Recommandations pour vous</h2>
                  <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6, fontSize: 14 }}>
                    {a.recommendations.map((r) => <li key={r}>{r}</li>)}
                  </ul>
                </section>
              )}

              <section className="card">
                <h2 style={{ fontSize: 22, margin: '0 0 4px' }}>Détail du score</h2>
                <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 12px' }}>Chaque ligne indique l’axe concerné, l’impact en points et la raison. Rien n’est masqué.</p>
                <div className="row" style={{ gap: 6, marginBottom: 12 }}>
                  {(['all', 'safety', 'effectiveness', 'suitability'] as const).map((k) => (
                    <button key={k} type="button" onClick={() => setTabAxis(k)} className={cx('btn btn-sm', tabAxis === k ? 'btn-primary' : 'btn-secondary')}>
                      {k === 'all' ? 'Tout' : AXIS_LABELS[k].label}
                    </button>
                  ))}
                </div>
                {breakdown.length === 0 ? (
                  <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>Aucun ajustement sur cet axe : la formule n’a déclenché aucune règle particulière.</p>
                ) : (
                  <div className="stack" style={{ gap: 7 }}>
                    {breakdown.map((b, i) => (
                      <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '9px 11px', borderRadius: 12, background: b.delta >= 0 ? '#f0f7f3' : 'var(--danger-soft)' }}>
                        <span style={{ fontSize: 13, fontWeight: 800, minWidth: 42, color: b.delta >= 0 ? 'var(--forest)' : 'var(--danger)' }}>{b.delta > 0 ? '+' : ''}{b.delta}</span>
                        <span style={{ fontSize: 13.5, color: '#33423b', flex: 1 }}>
                          <span style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--muted)', display: 'block' }}>{AXIS_LABELS[b.axis].label}</span>
                          {b.reason}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="card">
                <div className="row-between" style={{ marginBottom: 12 }}>
                  <h2 style={{ fontSize: 22, margin: 0 }}>Lecture de la formule</h2>
                  <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{a.matched.length} ingrédient(s) reconnu(s) · {a.unknown.length} inconnu(s)</span>
                </div>
                {a.matched.length === 0 ? (
                  <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>Aucun ingrédient de la liste n’a été reconnu dans notre base interne. L’analyse est donc très limitée : vérifiez l’orthographe ou la lisibilité de la liste.</p>
                ) : (
                  <div className="stack" style={{ gap: 8 }}>
                    {a.matched.map((m) => (
                      <div key={m.canonical} style={{ border: '1px solid var(--line)', borderRadius: 14, padding: '11px 13px', background: '#fff' }}>
                        <div className="row-between" style={{ gap: 8, alignItems: 'flex-start' }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 14, fontWeight: 800 }}>{m.displayName}</div>
                            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{m.inci}{m.functions.length ? ` · ${m.functions.join(', ')}` : ''}</div>
                          </div>
                          {m.role === 'benefit' ? <span className="badge"><CheckCircle2 size={12} /> Atout</span> : m.role === 'caution' ? <span className="badge badge-clay"><AlertTriangle size={12} /> Vigilance</span> : <span className="badge badge-muted">Neutre</span>}
                        </div>
                        <p style={{ fontSize: 13, color: '#4a5a53', margin: '7px 0 0' }}>{m.note}</p>
                      </div>
                    ))}
                  </div>
                )}
                {a.unknown.length > 0 && (
                  <details style={{ marginTop: 12 }}>
                    <summary style={{ cursor: 'pointer', fontSize: 13.5, fontWeight: 700, color: 'var(--muted)' }}>Voir les {a.unknown.length} ingrédient(s) non reconnu(s) (non évalués)</summary>
                    <p style={{ fontSize: 13, color: 'var(--muted)', margin: '8px 0 0', lineHeight: 1.6 }}>{a.unknown.join(' · ')}</p>
                  </details>
                )}
                {snapshot.sourceUrl && (
                  <p style={{ fontSize: 12, color: 'var(--muted)', margin: '12px 0 0' }}>
                    Source des données produit : <a href={snapshot.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--forest)', textDecoration: 'underline' }}>fiche {sourceLabel(snapshot.source)}</a>{snapshot.source === 'open_beauty_facts' ? ' (licence ODbL)' : ''}.
                  </p>
                )}
                <Disclaimer>{DISCLAIMER_INGREDIENTS}</Disclaimer>
              </section>
            </>
          )}
          {result && (
            <p style={{ fontSize: 12.5, color: 'var(--muted)', display: 'flex', gap: 6, alignItems: 'center' }}>
              <FileText size={14} /> Cette analyse est enregistrée dans votre historique. Elle sera recalculée si vous relancez l’analyse après modification de votre profil.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
