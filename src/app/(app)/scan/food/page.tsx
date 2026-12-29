'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Apple, Camera, Sparkles, History, RefreshCw, ExternalLink, ShieldAlert, AlertTriangle, CheckCircle2, Info, FlaskConical, Scale,
} from 'lucide-react';
import { api, errMsg, formatDateFR } from '@/lib/client';
import { Alert, Disclaimer, LoadingBlock, PageHeader, ScoreRing, Spinner } from '@/components/ui';
import { CameraBarcodeScanner } from '@/components/CameraScanner';
import { DISCLAIMER_FOOD } from '@/lib/constants';

interface FoodProduct {
  barcode: string;
  name: string;
  brand: string;
  imageUrl?: string | null;
  nutriscoreGrade?: string | null;
  novaGroup?: number | null;
  ingredientsText: string;
  additives: Array<{ name: string; risk?: string }>;
  nutriments: Record<string, number | string>;
  allergens: string[];
  categories: string;
  sourceUrl: string;
}

interface FoodAnalysis {
  score: number;
  grade: string;
  headline: string;
  breakdown: Array<{ factor: string; impact: number; detail: string }>;
  highlights: string[];
  cautions: string[];
  alerts: string[];
  processing: string;
  engineVersion: string;
}

interface FoodScanRow {
  id: string;
  barcode: string;
  product_snapshot: FoodProduct;
  score: number;
  analysis: FoodAnalysis;
  created_at: string;
}

const EXAMPLES = [
  { code: '3017620422003', label: 'Pâte à tartiner (Nutella)' },
  { code: '5449000000996', label: 'Soda (Coca-Cola)' },
  { code: '8076800195057', label: 'Pâtes (Barilla)' },
];

const NUTRI_LABELS: Array<{ key: string; label: string; unit: string }> = [
  { key: 'energy-kcal_100g', label: 'Énergie', unit: 'kcal' },
  { key: 'sugars_100g', label: 'Sucres', unit: 'g' },
  { key: 'saturated-fat_100g', label: 'Graisses saturées', unit: 'g' },
  { key: 'salt_100g', label: 'Sel', unit: 'g' },
  { key: 'fiber_100g', label: 'Fibres', unit: 'g' },
  { key: 'proteins_100g', label: 'Protéines', unit: 'g' },
];

function nutrient(n: Record<string, number | string>, key: string): string | null {
  const alt = key.replace('_100g', '');
  const v = n[key] ?? n[alt];
  if (v === undefined || v === null || v === '') return null;
  const num = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(num)) return null;
  return num >= 10 ? num.toFixed(0) : num.toFixed(1);
}

export default function FoodScanPage() {
  const [barcode, setBarcode] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<FoodScanRow | null>(null);
  const [history, setHistory] = useState<FoodScanRow[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      const d = await api<{ scans: FoodScanRow[] }>('/api/scan/food');
      setHistory(d.scans || []);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setHistoryLoaded(true);
    }
  }, []);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  async function analyze(codeRaw?: string) {
    const code = (codeRaw ?? barcode).trim().replace(/\s+/g, '');
    if (!/^[0-9]{6,14}$/.test(code)) {
      setError('Saisissez un code-barres alimentaire valide (6 à 14 chiffres, sans lettres).');
      return;
    }
    setError(''); setNotice(''); setBusy(true);
    try {
      const d = await api<{ scan: FoodScanRow; notice?: string; source?: string }>('/api/scan/food', { method: 'POST', body: JSON.stringify({ barcode: code }) });
      setResult(d.scan);
      setBarcode(code);
      setNotice(d.notice || (d.source === 'cache' ? 'Produit servi depuis le cache local Open Food Facts (rafraîchi tous les 30 jours).' : ''));
      await loadHistory();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const p = result?.product_snapshot;
  const a = result?.analysis;
  const ns = (p?.nutriscoreGrade || '').toLowerCase();

  return (
    <div>
      <PageHeader
        eyebrow="Analyses"
        title="Scanner alimentaire"
        subtitle="Un code-barres, une fiche Open Food Facts réelle, et un repère de bien-être expliqué : Nutri-Score, NOVA, additifs, sucres, sel, allergènes — replacés dans le contexte de votre peau."
        actions={result && <button className="btn btn-secondary" onClick={() => { setResult(null); setNotice(''); setError(''); }}><RefreshCw size={15} /> Nouvelle analyse</button>}
      />
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}
      {notice && <div style={{ marginBottom: 16 }}><Alert kind="info">{notice}</Alert></div>}

      <div className="grid lg:grid-cols-[1fr_1.3fr] gap-5" style={{ alignItems: 'start' }}>
        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
          <section className="card">
            <h2 style={{ fontSize: 22, margin: '0 0 6px' }}>Code-barres du produit</h2>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: '0 0 12px' }}>Les données proviennent d’Open Food Facts, base collaborative ouverte. Seul le code-barres est envoyé à cette base ; aucune donnée de votre profil ne la quitte.</p>
            <div className="row" style={{ gap: 8, flexWrap: 'nowrap', marginBottom: 10 }}>
              <input className="input" inputMode="numeric" autoComplete="off" placeholder="Ex. 3017620422003" aria-label="Code-barres alimentaire" value={barcode} onChange={(e) => setBarcode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') analyze(); }} />
              <button type="button" className="btn btn-secondary btn-icon" onClick={() => setCameraOpen((v) => !v)} aria-label="Scanner avec la caméra" title="Scanner avec la caméra (code-barres ou QR code)"><Camera size={18} /></button>
            </div>
            {cameraOpen && (
              <div style={{ marginBottom: 12 }}>
                <CameraBarcodeScanner
                  kind="food"
                  formats={['ean_13', 'ean_8', 'upc_a', 'upc_e']}
                  onDetected={(code) => { setCameraOpen(false); setBarcode(code); analyze(code); }}
                  onCancel={() => setCameraOpen(false)}
                />
              </div>
            )}
            <button className="btn btn-primary" onClick={() => analyze()} disabled={busy || !barcode.trim()} style={{ width: '100%' }}>
              {busy ? <Spinner label="Recherche Open Food Facts…" /> : <><Apple size={16} /> Analyser ce produit</>}
            </button>
            <div className="divider" />
            <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.07em', marginBottom: 8 }}>Essayer avec un produit connu</div>
            <div className="row" style={{ gap: 7 }}>
              {EXAMPLES.map((ex) => (
                <button key={ex.code} type="button" className="btn btn-secondary btn-sm" onClick={() => { setBarcode(ex.code); analyze(ex.code); }} disabled={busy}>{ex.label}</button>
              ))}
            </div>
            <p className="hint" style={{ marginTop: 8 }}>Ces codes-barres correspondent à des fiches publiques d’Open Food Facts ; leur contenu peut évoluer.</p>
          </section>

          <section className="card" style={{ background: 'var(--bg)' }}>
            <h3 style={{ fontSize: 18, margin: '0 0 10px', display: 'flex', gap: 7, alignItems: 'center' }}><Scale size={17} /> Comment lire le repère alimentaire</h3>
            <div className="stack" style={{ gap: 8, fontSize: 13.5, color: 'var(--muted)' }}>
              <div><strong style={{ color: 'var(--ink)' }}>Base 68/100</strong>, puis ajustements explicites : Nutri-Score, groupe NOVA, nombre d’additifs, sucres, graisses saturées, sel, fibres, protéines.</div>
              <div><strong style={{ color: 'var(--ink)' }}>Profil pris en compte</strong> — allergies déclarées (alerte), grossesse/allaitement (alcool), préoccupations d’imperfections (sucres élevés : prudence, sans causalité systématique).</div>
              <div><strong style={{ color: 'var(--ink)' }}>Sans interdits</strong> — un score bas n’est pas une condamnation : c’est un repère de fréquence et de portion dans une alimentation variée.</div>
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
                  <button key={h.id} type="button" onClick={() => { setResult(h); setNotice(''); setError(''); }}
                    className="row-between" style={{ width: '100%', textAlign: 'left', background: result?.id === h.id ? '#eef6f1' : '#fff', border: '1px solid var(--line)', borderRadius: 14, padding: '10px 12px', cursor: 'pointer', fontFamily: 'inherit' }}>
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 13.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.product_snapshot?.brand ? `${h.product_snapshot.brand} · ` : ''}{h.product_snapshot?.name || 'Produit'}</span>
                      <span style={{ display: 'block', fontSize: 12, color: 'var(--muted)' }}>{formatDateFR(h.created_at)} · {h.barcode}</span>
                    </span>
                    <span className={h.score >= 70 ? 'badge' : h.score >= 50 ? 'badge badge-gold' : 'badge badge-clay'}>{h.score}/100</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="stack" style={{ gap: 18, minWidth: 0 }}>
          {!result || !p || !a ? (
            <section className="card" style={{ textAlign: 'center', padding: '38px 24px' }}>
              <div style={{ width: 64, height: 64, borderRadius: 20, background: 'var(--gold-soft)', display: 'grid', placeItems: 'center', margin: '0 auto 12px' }}><Apple size={28} color="#8a6417" /></div>
              <h2 style={{ fontSize: 24, margin: '0 0 6px' }}>Le repère alimentaire s’affichera ici</h2>
              <p style={{ color: 'var(--muted)', fontSize: 14, maxWidth: 460, margin: '0 auto' }}>
                Fiche produit réelle, Nutri-Score et groupe NOVA issus d’Open Food Facts, décomposition du score facteur par facteur, points favorables, points de prudence et alertes liées à votre profil.
              </p>
            </section>
          ) : (
            <>
              <section className="card">
                <div className="row" style={{ gap: 18, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
                  <ScoreRing value={result.score} size={118} label="Repère alimentaire" />
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div className="eyebrow" style={{ marginBottom: 4 }}>Open Food Facts · {a.processing}</div>
                    <h2 style={{ fontSize: 26, margin: '0 0 4px' }}>{p.brand ? `${p.brand} — ` : ''}{p.name || 'Produit alimentaire'}</h2>
                    <div className="row" style={{ gap: 8, marginBottom: 8 }}>
                      <span className={result.score >= 70 ? 'badge' : result.score >= 50 ? 'badge badge-gold' : 'badge badge-clay'}>{a.grade}</span>
                      {ns && <span className="badge badge-muted">Nutri-Score {ns.toUpperCase()}</span>}
                      {p.novaGroup && <span className="badge badge-muted">NOVA {p.novaGroup}</span>}
                      <span className="badge badge-muted">{p.barcode}</span>
                    </div>
                    <p style={{ fontSize: 14, margin: 0, color: '#33423b' }}>{a.headline}</p>
                  </div>
                  {p.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.imageUrl} alt={`Photo du produit ${p.name}`} width={92} height={92} style={{ width: 92, height: 92, objectFit: 'contain', borderRadius: 16, background: '#fff', border: '1px solid var(--line)', flexShrink: 0 }} />
                  )}
                </div>
                {p.categories && <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: 0 }}>Catégories : {p.categories.split(',').slice(0, 6).join(' · ')}</p>}
              </section>

              {a.alerts.length > 0 && (
                <section className="stack" style={{ gap: 9 }}>
                  {a.alerts.map((al) => <Alert key={al} kind="danger" title="Alerte liée à votre profil"><span style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><ShieldAlert size={17} style={{ flexShrink: 0, marginTop: 2 }} /> {al}</span></Alert>)}
                </section>
              )}

              <div className="grid sm:grid-cols-2 gap-4">
                <section className="card" style={{ background: '#f0f7f3', borderColor: '#c6e0d3' }}>
                  <h2 style={{ fontSize: 20, margin: '0 0 10px', display: 'flex', gap: 7, alignItems: 'center' }}><CheckCircle2 size={18} color="var(--forest)" /> Points favorables</h2>
                  {a.highlights.length === 0 ? <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>Aucun point particulièrement favorable identifié.</p> : (
                    <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 5, fontSize: 13.5 }}>{a.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
                  )}
                </section>
                <section className="card" style={{ background: 'var(--gold-soft)', borderColor: '#efdcb2' }}>
                  <h2 style={{ fontSize: 20, margin: '0 0 10px', display: 'flex', gap: 7, alignItems: 'center' }}><AlertTriangle size={18} color="#8a6417" /> Points de prudence</h2>
                  {a.cautions.length === 0 ? <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>Aucun point de prudence particulier.</p> : (
                    <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 5, fontSize: 13.5, color: '#5f4a1b' }}>{a.cautions.map((c) => <li key={c}>{c}</li>)}</ul>
                  )}
                </section>
              </div>

              <section className="card">
                <h2 style={{ fontSize: 22, margin: '0 0 4px' }}>Décomposition du repère</h2>
                <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 12px' }}>Score de départ : 68/100. Chaque facteur ajoute ou retire des points selon les données de la fiche.</p>
                <div className="stack" style={{ gap: 7 }}>
                  {a.breakdown.map((b, i) => (
                    <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '9px 11px', borderRadius: 12, background: b.impact >= 0 ? '#f0f7f3' : 'var(--danger-soft)' }}>
                      <span style={{ fontSize: 13, fontWeight: 800, minWidth: 42, color: b.impact >= 0 ? 'var(--forest)' : 'var(--danger)' }}>{b.impact > 0 ? '+' : ''}{b.impact}</span>
                      <span style={{ fontSize: 13.5, color: '#33423b', flex: 1 }}>
                        <span style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--muted)', display: 'block' }}>{b.factor}</span>
                        {b.detail}
                      </span>
                    </div>
                  ))}
                </div>
                <p style={{ fontSize: 12, color: 'var(--muted)', margin: '12px 0 0' }}>Moteur {a.engineVersion} · calcul déterministe et explicable.</p>
              </section>

              <section className="card">
                <h2 style={{ fontSize: 22, margin: '0 0 12px' }}>Valeurs nutritionnelles (pour 100 g / 100 ml)</h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {NUTRI_LABELS.map((n) => {
                    const v = nutrient(p.nutriments || {}, n.key);
                    return (
                      <div key={n.key} style={{ background: 'var(--bg)', borderRadius: 14, padding: '10px 12px' }}>
                        <div style={{ fontSize: 11.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.05em', color: 'var(--muted)' }}>{n.label}</div>
                        <div className="font-display" style={{ fontSize: 22, marginTop: 2 }}>{v !== null ? `${v} ${n.unit}` : '—'}</div>
                      </div>
                    );
                  })}
                </div>
                {p.additives.length > 0 && (
                  <>
                    <h3 style={{ fontSize: 17, margin: '18px 0 8px', display: 'flex', gap: 7, alignItems: 'center' }}><FlaskConical size={16} /> Additifs déclarés ({p.additives.length})</h3>
                    <div className="row" style={{ gap: 6 }}>
                      {p.additives.map((ad, i) => <span key={`${ad.name}-${i}`} className="badge badge-muted" title={ad.risk || undefined}>{ad.name}</span>)}
                    </div>
                  </>
                )}
                {p.allergens.length > 0 && (
                  <>
                    <h3 style={{ fontSize: 17, margin: '18px 0 8px' }}>Allergènes déclarés</h3>
                    <div className="row" style={{ gap: 6 }}>
                      {p.allergens.map((al) => <span key={al} className="badge badge-gold">{al}</span>)}
                    </div>
                  </>
                )}
                {p.ingredientsText && (
                  <details style={{ marginTop: 16 }}>
                    <summary style={{ cursor: 'pointer', fontSize: 13.5, fontWeight: 700, color: 'var(--muted)' }}><Info size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />Liste d’ingrédients (données Open Food Facts)</summary>
                    <p style={{ fontSize: 13, color: '#4a5a53', margin: '8px 0 0', lineHeight: 1.6 }}>{p.ingredientsText}</p>
                  </details>
                )}
                <p style={{ fontSize: 12.5, margin: '12px 0 0' }}>
                  <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--forest)', fontWeight: 700 }}>Voir la fiche source sur Open Food Facts <ExternalLink size={12} style={{ display: 'inline', verticalAlign: '-1px' }} /></a>
                </p>
                <Disclaimer>{DISCLAIMER_FOOD}</Disclaimer>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
