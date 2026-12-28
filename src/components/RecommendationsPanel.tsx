'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Sparkles, ShieldCheck, Sun, Moon, Clock, Plus, Check, AlertTriangle, ChevronDown, ArrowRight, Info, FlaskConical,
} from 'lucide-react';
import { api, errMsg, ApiError } from '@/lib/client';
import { Alert, LoadingBlock } from '@/components/ui';

interface Rec {
  productId: string;
  name: string;
  brand: string;
  category: string;
  routineStep: string;
  productType: string;
  imageUrl: string | null;
  barcode: string | null;
  source: string;
  sourceLabel: string;
  sourceUrl: string | null;
  dataStatus: string;
  score: number;
  grade: string;
  coverage: number;
  kind: 'verified';
  badge: string;
  generatedBy: string;
  period: 'am' | 'pm';
  stepKey: string;
  stepTitle: string;
  priority: 'essential' | 'optional';
  frequency: string;
  rationale: string;
  reasons: string[];
  cautions: string[];
  matchedActives: string[];
  missingInfo: string[];
}

interface Excluded {
  productId: string;
  name: string;
  brand: string;
  category: string;
  kind: 'allergen' | 'avoid' | 'pregnancy' | 'sensitivity' | 'other';
  reasons: string[];
}

interface RecResponse {
  hasProfile: boolean;
  recommendations: Rec[];
  gaps: Array<{ period: string; title: string; priority: string }>;
  excluded: Excluded[];
  routineComplete: boolean;
  routineHasSteps: boolean;
  summary: string;
  disclaimer: string;
  aiNote: string;
  checkedCount: number;
  alreadyInRoutineIds: string[];
}

const EXCLUDED_LABEL: Record<string, string> = {
  allergen: 'Allergène déclaré',
  avoid: 'Ingrédient à éviter',
  pregnancy: 'Grossesse / allaitement',
  sensitivity: 'Sensibilité',
  other: 'Non évaluable',
};

export function RecommendationsPanel({
  compact = false,
  maxOptional,
  onAdded,
  showWhenNoProfile = true,
  title = 'Recommandations pour vous',
}: {
  compact?: boolean;
  maxOptional?: number;
  onAdded?: () => void;
  showWhenNoProfile?: boolean;
  title?: string;
}) {
  const [data, setData] = useState<RecResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [noProfile, setNoProfile] = useState(false);
  const [periods, setPeriods] = useState<Record<string, 'am' | 'pm' | 'both'>>({});
  const [adding, setAdding] = useState('');
  const [added, setAdded] = useState<Record<string, 'am' | 'pm' | 'both'>>({});
  const [notice, setNotice] = useState<{ kind: 'success' | 'warning' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const qs = maxOptional !== undefined ? `?maxOptional=${maxOptional}` : '';
      const d = await api<RecResponse>(`/api/recommendations${qs}`);
      setData(d);
      setNoProfile(false);
      setPeriods((prev) => {
        const next = { ...prev };
        for (const r of d.recommendations) if (!next[r.productId]) next[r.productId] = r.period;
        return next;
      });
    } catch (e) {
      if (e instanceof ApiError && e.status === 400) setNoProfile(true);
      else setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [maxOptional]);

  useEffect(() => { load(); }, [load]);

  async function addToRoutine(rec: Rec) {
    if (adding) return;
    const period = periods[rec.productId] || rec.period;
    setAdding(rec.productId); setNotice(null);
    try {
      const res = await api<{ warnings?: string[]; notice?: string }>('/api/routine/products', {
        method: 'POST',
        body: JSON.stringify({ productId: rec.productId, period }),
      });
      setAdded((prev) => ({ ...prev, [rec.productId]: period }));
      const warnings = res.warnings || [];
      setNotice({
        kind: warnings.length ? 'warning' : 'success',
        text: `${res.notice || 'Produit ajouté à votre routine.'}${warnings.length ? ` À lire : ${warnings.slice(0, 2).join(' ')}` : ''}`,
      });
      onAdded?.();
    } catch (e) {
      setNotice({ kind: 'danger', text: errMsg(e) });
    } finally {
      setAdding('');
    }
  }

  if (loading && !data) return <div className="card"><LoadingBlock label="Calcul des recommandations selon votre profil…" /></div>;
  if (noProfile) {
    if (!showWhenNoProfile) return null;
    return (
      <section className="card">
        <h2 style={{ fontSize: 23, margin: '0 0 6px' }}>{title}</h2>
        <p style={{ color: 'var(--muted)', fontSize: 14, margin: '0 0 12px' }}>
          Complétez votre profil de peau (type, sensibilité, objectifs, allergies, ingrédients à éviter) pour recevoir des propositions personnalisées et vérifiées.
        </p>
        <Link href="/profile" className="btn btn-primary btn-sm">Compléter mon profil <ArrowRight size={15} /></Link>
      </section>
    );
  }
  if (error) return <section className="card"><Alert kind="danger">{error}</Alert></section>;
  if (!data) return null;

  const shown = compact ? data.recommendations.slice(0, 3) : data.recommendations;
  const excludedSafety = data.excluded.filter((e) => e.kind === 'allergen' || e.kind === 'avoid' || e.kind === 'pregnancy');

  return (
    <section className="card" id="recommandations" style={{ padding: 22 }}>
      <div className="row-between" style={{ alignItems: 'flex-start', marginBottom: 8 }}>
        <div style={{ minWidth: 0 }}>
          <div className="eyebrow" style={{ marginBottom: 4 }}>Personnalisé · vérifié par règles</div>
          <h2 style={{ fontSize: 25, margin: 0 }}>{title}</h2>
        </div>
        <span className="badge"><ShieldCheck size={13} /> {data.checkedCount} produits analysés</span>
      </div>
      <p style={{ fontSize: 14, color: '#33423b', margin: '0 0 12px' }}>{data.summary}</p>

      {notice && (
        <div style={{ marginBottom: 12 }}>
          <Alert kind={notice.kind === 'success' ? 'success' : notice.kind}>{notice.text}</Alert>
        </div>
      )}

      {data.recommendations.length === 0 ? (
        <div style={{ background: 'var(--mint)', borderRadius: 16, padding: '14px 16px', fontSize: 13.5, color: 'var(--forest-dark)' }}>
          <strong>Aucun produit à ajouter.</strong> Votre routine couvre les étapes essentielles : inutile d’acheter un soin supplémentaire.
          {data.excluded.length > 0 && <span> Les produits incompatibles avec votre profil sont détaillés ci-dessous.</span>}
        </div>
      ) : (
        <div className="stack" style={{ gap: 14 }}>
          {shown.map((r) => {
            const isAdded = !!added[r.productId];
            return (
              <article key={r.productId} style={{ border: '1px solid var(--line)', borderRadius: 20, padding: 16, background: '#fffdf9', minWidth: 0 }}>
                <div className="row" style={{ alignItems: 'flex-start', gap: 12, flexWrap: 'nowrap' }}>
                  {r.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.imageUrl} alt={`Photo de ${r.name}`} width={62} height={62} referrerPolicy="no-referrer" style={{ width: 62, height: 62, objectFit: 'contain', borderRadius: 14, background: '#fff', border: '1px solid var(--line)', flexShrink: 0 }} />
                  ) : (
                    <div style={{ width: 62, height: 62, borderRadius: 14, background: 'var(--mint)', display: 'grid', placeItems: 'center', flexShrink: 0 }}><FlaskConical size={24} color="var(--forest)" /></div>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row" style={{ gap: 6, marginBottom: 4 }}>
                      <span className="badge"><ShieldCheck size={12} /> {r.badge}</span>
                      <span className="badge badge-gold">{r.period === 'am' ? <Sun size={12} /> : <Moon size={12} />} {r.stepTitle}</span>
                      <span className="badge badge-muted">{r.score}/100</span>
                    </div>
                    <div style={{ fontSize: 11.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.07em', color: 'var(--muted)' }}>{r.brand || 'Marque non renseignée'}</div>
                    <h3 style={{ fontSize: 19, margin: '2px 0 4px', lineHeight: 1.25, overflowWrap: 'anywhere' }}>
                      <Link href={`/catalog/${r.productId}`} style={{ textDecoration: 'none' }}>{r.name}</Link>
                    </h3>
                    <div className="row" style={{ gap: 6, fontSize: 12, color: 'var(--muted)' }}>
                      <span className="row" style={{ gap: 4 }}><Clock size={12} /> {r.frequency}</span>
                    </div>
                  </div>
                </div>

                <div style={{ fontSize: 13, color: '#33423b', background: 'var(--bg)', borderRadius: 14, padding: '10px 12px', marginTop: 12 }}>
                  <div style={{ fontWeight: 800, fontSize: 12.5, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}><Sparkles size={13} color="var(--forest)" /> Pourquoi cette proposition</div>
                  <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 3 }}>
                    {r.reasons.map((reason, i) => <li key={i}>{reason}</li>)}
                  </ul>
                </div>

                {(r.matchedActives.length > 0 || r.missingInfo.length > 0) && (
                  <div className="row" style={{ gap: 6, marginTop: 10 }}>
                    {r.matchedActives.slice(0, 4).map((a) => <span key={a} className="badge badge-muted">{a}</span>)}
                    {r.missingInfo.length > 0 && <span className="badge badge-gold">Infos manquantes : {r.missingInfo.join(', ')}</span>}
                  </div>
                )}

                {r.cautions.length > 0 && (
                  <div style={{ marginTop: 10, fontSize: 12.5, color: '#7a4b1a', display: 'flex', gap: 7, alignItems: 'flex-start' }}>
                    <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                    <ul style={{ margin: 0, paddingLeft: 16, display: 'grid', gap: 2 }}>
                      {r.cautions.slice(0, 3).map((c, i) => <li key={i}>{c}</li>)}
                    </ul>
                  </div>
                )}

                <div className="row-between" style={{ marginTop: 12, gap: 10 }}>
                  <Link href={`/catalog/${r.productId}`} className="btn btn-secondary btn-sm">Voir la fiche <ArrowRight size={14} /></Link>
                  {isAdded ? (
                    <span className="badge"><Check size={13} /> Ajouté à votre routine ({added[r.productId] === 'both' ? 'matin et soir' : added[r.productId] === 'am' ? 'matin' : 'soir'})</span>
                  ) : (
                    <div className="row" style={{ gap: 6 }}>
                      <select
                        className="select"
                        aria-label={`Période pour ${r.name}`}
                        value={periods[r.productId] || r.period}
                        onChange={(e) => setPeriods((p) => ({ ...p, [r.productId]: e.target.value as 'am' | 'pm' | 'both' }))}
                        style={{ width: 'auto', padding: '7px 10px', fontSize: 12.5, borderRadius: 999 }}
                      >
                        <option value="am">Matin</option>
                        <option value="pm">Soir</option>
                        <option value="both">Matin et soir</option>
                      </select>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => addToRoutine(r)} disabled={adding === r.productId}>
                        {adding === r.productId ? 'Ajout…' : <><Plus size={15} /> Ajouter à ma routine</>}
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
          {compact && data.recommendations.length > shown.length && (
            <Link href="/routine#recommandations" className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }}>
              Voir les {data.recommendations.length} recommandations <ArrowRight size={14} />
            </Link>
          )}
        </div>
      )}

      {excludedSafety.length > 0 && (
        <details style={{ marginTop: 14 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 800, fontSize: 13.5, color: 'var(--ink)', listStyle: 'none', display: 'flex', alignItems: 'center', gap: 7 }}>
            <ChevronDown size={15} aria-hidden="true" /> Produits écartés pour votre sécurité ({excludedSafety.length})
          </summary>
          <div className="stack" style={{ gap: 8, marginTop: 10 }}>
            {excludedSafety.map((e) => (
              <div key={e.productId} style={{ fontSize: 12.5, color: '#5b3a17', background: 'var(--gold-soft)', border: '1px solid #efdcb2', borderRadius: 12, padding: '9px 12px' }}>
                <strong>{e.brand ? `${e.brand} — ` : ''}{e.name}</strong> <span className="badge badge-clay" style={{ marginLeft: 4 }}>{EXCLUDED_LABEL[e.kind] || e.kind}</span>
                <div style={{ marginTop: 3 }}>{e.reasons.slice(0, 2).join(' ')}</div>
              </div>
            ))}
            <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0 }}>
              Ces produits ne sont jamais proposés par les règles BELLA tant que l’allergie ou l’ingrédient à éviter est déclaré dans votre profil.
            </p>
          </div>
        </details>
      )}

      <div style={{ marginTop: 14, fontSize: 12, color: 'var(--muted)', lineHeight: 1.55, display: 'grid', gap: 6 }}>
        <span className="row" style={{ gap: 6, alignItems: 'flex-start', flexWrap: 'nowrap' }}><Info size={13} style={{ flexShrink: 0, marginTop: 3 }} /> {data.disclaimer}</span>
        <span className="row" style={{ gap: 6, alignItems: 'flex-start', flexWrap: 'nowrap' }}><Sparkles size={13} style={{ flexShrink: 0, marginTop: 3 }} /> {data.aiNote}</span>
      </div>
    </section>
  );
}
