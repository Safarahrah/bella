'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft, Sparkles, ShieldCheck, AlertTriangle, Plus, Trash2, Flag, ExternalLink, Info, FlaskConical,
  CheckCircle2, Clock, Sun, Moon, Send, ScanBarcode, Globe,
} from 'lucide-react';
import { api, errMsg, cx, formatDateFR, formatDateTimeFR } from '@/lib/client';
import { Alert, Disclaimer, LoadingBlock, ScoreBar, ScoreRing } from '@/components/ui';

interface DetailProduct {
  id: string; barcode: string | null; name: string; brand: string; category: string; categoryLabel: string;
  routineStep: string; productType: string; inciText: string; imageUrl: string | null; photoUrls: string[];
  source: string; sourceLabel: string; sourceUrl: string | null; sourceId: string | null; dataStatus: string;
  completeness: number; labels: string[]; countries: string[]; quantity: string; obfCategories: string;
  lastSyncedAt: string | null; lastFetchedAt: string | null; obfLastModified: string | null; createdAt: string | null;
  hasInci: boolean; missingFields: Array<{ field: string; label: string }>;
}
interface Analysis {
  score: number; grade: string; headline: string;
  subscores: { safety: number; effectiveness: number; suitability: number };
  matched: Array<{ inci: string; canonical: string; displayName: string; functions: string[]; role: 'benefit' | 'caution' | 'neutral'; note: string; flags: Record<string, unknown> }>;
  unknown: string[]; breakdown: Array<{ axis: 'safety' | 'effectiveness' | 'suitability'; delta: number; reason: string }>;
  flags: string[]; recommendations: string[]; coverage: number; engineVersion: string;
}
interface DetailResponse {
  product: DetailProduct; analysis: Analysis | null;
  inRoutine: { id: string; period: 'am' | 'pm' | 'both'; createdAt: string } | null;
  routineEligible: boolean; routineEligibleReason?: string; licenseNote: string; disclaimer: string; hasProfile: boolean;
}
interface FeedbackRow { id: string; issue_type: string; message: string; status: string; created_at: string; }

const STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  complete: { label: 'Fiche complète', cls: 'badge' },
  partial: { label: 'Fiche partielle', cls: 'badge badge-gold' },
  missing_inci: { label: 'INCI manquante', cls: 'badge badge-clay' },
  manual: { label: 'Saisie locale', cls: 'badge badge-muted' },
  unknown: { label: 'Statut inconnu', cls: 'badge badge-muted' },
};
const ROLE_LABEL: Record<string, { label: string; cls: string }> = {
  benefit: { label: 'Bénéfique', cls: 'badge' },
  caution: { label: 'À surveiller', cls: 'badge badge-gold' },
  neutral: { label: 'Neutre', cls: 'badge badge-muted' },
};
const AXIS_LABEL: Record<string, string> = { safety: 'Sécurité', effectiveness: 'Efficacité', suitability: 'Adéquation' };
const ISSUE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'missing_inci', label: 'Liste INCI manquante' },
  { value: 'incorrect_inci', label: 'Liste INCI incorrecte ou incomplète' },
  { value: 'incorrect_name', label: 'Nom du produit incorrect' },
  { value: 'incorrect_brand', label: 'Marque incorrecte' },
  { value: 'missing_photo', label: 'Photo manquante ou incorrecte' },
  { value: 'other', label: 'Autre problème' },
];
const PERIOD_LABEL: Record<string, string> = { am: 'le matin', pm: 'le soir', both: 'matin et soir' };
const FEEDBACK_STATUS: Record<string, string> = { open: 'En attente de vérification', resolved: 'Vérifié / corrigé', dismissed: 'Non retenu' };
const FEEDBACK_ISSUE: Record<string, string> = Object.fromEntries(ISSUE_OPTIONS.map((o) => [o.value, o.label]));

export default function ProductDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id as string;
  const [data, setData] = useState<DetailResponse | null>(null);
  const [feedback, setFeedback] = useState<FeedbackRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Ajout à la routine
  const [period, setPeriod] = useState<'am' | 'pm' | 'both'>('both');
  const [busyRoutine, setBusyRoutine] = useState(false);
  const [routineMsg, setRoutineMsg] = useState<{ kind: 'success' | 'warning' | 'danger'; text: string } | null>(null);

  // Signalement
  const [issueType, setIssueType] = useState('missing_inci');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ kind: 'success' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const d = await api<DetailResponse>(`/api/products/${id}`);
      setData(d);
      if (d.inRoutine) setPeriod(d.inRoutine.period);
      else if (d.analysis) {
        const step = d.product.routineStep.toLowerCase();
        if (step.includes('spf') || step.includes('solaire') || step.includes('protection')) setPeriod('am');
      }
      const fb = await api<{ feedback: FeedbackRow[] }>(`/api/products/${id}/feedback`).catch(() => ({ feedback: [] }));
      setFeedback(fb.feedback || []);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  async function addToRoutine() {
    if (busyRoutine || !data) return;
    setBusyRoutine(true); setRoutineMsg(null);
    try {
      const res = await api<{ warnings?: string[]; notice?: string; item?: { period: string } }>('/api/routine/products', {
        method: 'POST', body: JSON.stringify({ productId: data.product.id, period }),
      });
      const warnings = res.warnings || [];
      setData((prev) => prev ? { ...prev, inRoutine: { id: 'local', period, createdAt: prev.inRoutine?.createdAt || new Date().toISOString() } } : prev);
      setRoutineMsg({
        kind: warnings.length ? 'warning' : 'success',
        text: `${res.notice || 'Produit ajouté à votre routine.'}${warnings.length ? ` Points de vigilance : ${warnings.join(' ')}` : ''}`,
      });
    } catch (e) {
      setRoutineMsg({ kind: 'danger', text: errMsg(e) });
    } finally {
      setBusyRoutine(false);
    }
  }

  async function updatePeriod(next: 'am' | 'pm' | 'both') {
    setPeriod(next);
    if (!data?.inRoutine || busyRoutine) return;
    setBusyRoutine(true); setRoutineMsg(null);
    try {
      const res = await api<{ notice?: string; warnings?: string[] }>('/api/routine/products', {
        method: 'PATCH', body: JSON.stringify({ productId: data.product.id, period: next }),
      });
      setData((prev) => prev && prev.inRoutine ? { ...prev, inRoutine: { ...prev.inRoutine, period: next } } : prev);
      setRoutineMsg({ kind: res.warnings?.length ? 'warning' : 'success', text: res.notice || `Période mise à jour : ${PERIOD_LABEL[next]}.` });
    } catch (e) {
      setRoutineMsg({ kind: 'danger', text: errMsg(e) });
    } finally {
      setBusyRoutine(false);
    }
  }

  async function removeFromRoutine() {
    if (busyRoutine || !data) return;
    setBusyRoutine(true); setRoutineMsg(null);
    try {
      await api(`/api/routine/products?productId=${encodeURIComponent(data.product.id)}`, { method: 'DELETE' });
      setData((prev) => prev ? { ...prev, inRoutine: null } : prev);
      setRoutineMsg({ kind: 'success', text: 'Produit retiré de votre routine.' });
    } catch (e) {
      setRoutineMsg({ kind: 'danger', text: errMsg(e) });
    } finally {
      setBusyRoutine(false);
    }
  }

  async function submitFeedback(e: React.FormEvent) {
    e.preventDefault();
    if (sending) return;
    setSending(true); setFeedbackMsg(null);
    try {
      const d = await api<{ feedback: FeedbackRow; notice?: string }>(`/api/products/${id}/feedback`, {
        method: 'POST', body: JSON.stringify({ issueType, message: message.trim() }),
      });
      setFeedback((prev) => [d.feedback, ...prev]);
      setMessage('');
      setFeedbackMsg({ kind: 'success', text: d.notice || 'Merci, votre signalement a été enregistré.' });
    } catch (err) {
      setFeedbackMsg({ kind: 'danger', text: errMsg(err) });
    } finally {
      setSending(false);
    }
  }

  if (loading) return <LoadingBlock label="Chargement de la fiche produit…" />;
  if (error || !data) {
    return (
      <div>
        <Link href="/catalog" className="btn btn-ghost btn-sm" style={{ marginBottom: 14 }}><ArrowLeft size={15} /> Retour au catalogue</Link>
        <Alert kind="danger">{error || 'Produit introuvable.'}</Alert>
      </div>
    );
  }

  const p = data.product;
  const a = data.analysis;
  const st = STATUS_LABEL[p.dataStatus] || STATUS_LABEL.unknown;
  const title = p.name || 'Produit sans nom';

  return (
    <div>
      <Link href="/catalog" className="btn btn-ghost btn-sm" style={{ marginBottom: 12 }}><ArrowLeft size={15} /> Retour au catalogue</Link>

      <section className="card" style={{ marginBottom: 18, padding: 22 }}>
        <div className="row" style={{ alignItems: 'flex-start', gap: 20, flexWrap: 'wrap' }}>
          {p.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.imageUrl} alt={`Photo de ${title}`} width={148} height={148} referrerPolicy="no-referrer" style={{ width: 148, height: 148, objectFit: 'contain', borderRadius: 20, background: '#fff', border: '1px solid var(--line)', flexShrink: 0 }} />
          ) : (
            <div style={{ width: 148, height: 148, borderRadius: 20, background: 'var(--mint)', display: 'grid', placeItems: 'center', flexShrink: 0 }}><FlaskConical size={44} color="var(--forest)" /></div>
          )}
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ fontSize: 12, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--muted)' }}>{p.brand || 'Marque non renseignée'}</div>
            <h1 style={{ fontSize: 'clamp(28px, 4vw, 40px)', margin: '4px 0 10px', overflowWrap: 'anywhere' }}>{title}</h1>
            <div className="row" style={{ gap: 6, marginBottom: 10 }}>
              <span className="badge badge-muted">{p.categoryLabel}</span>
              {p.productType && <span className="badge badge-gold">{p.productType}</span>}
              <span className={st.cls}>{st.label}</span>
              {p.barcode && <span className="badge badge-muted">Code-barres {p.barcode}</span>}
              {p.quantity && <span className="badge badge-muted">{p.quantity}</span>}
            </div>
            <div className="row" style={{ gap: 10, fontSize: 13, color: 'var(--muted)' }}>
              <span className="row" style={{ gap: 5 }}>{p.source === 'open_beauty_facts' ? <Globe size={14} /> : <CheckCircle2 size={14} />} Source : <strong style={{ color: 'var(--ink)' }}>{p.sourceLabel}</strong></span>
              {p.lastSyncedAt && <span className="row" style={{ gap: 5 }}><Clock size={14} /> Dernière synchronisation : {formatDateFR(p.lastSyncedAt)}</span>}
            </div>
            <div className="row" style={{ gap: 10, marginTop: 12 }}>
              {p.sourceUrl && (
                <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">
                  Voir la fiche source <ExternalLink size={13} />
                </a>
              )}
              {p.barcode && <Link href="/scan/cosmetic" className="btn btn-ghost btn-sm"><ScanBarcode size={14} /> Analyser par code-barres</Link>}
            </div>
          </div>
        </div>
      </section>

      <div className="grid lg:grid-cols-[1.45fr_1fr] gap-5" style={{ alignItems: 'start' }}>
        <div className="stack" style={{ gap: 18, minWidth: 0 }}>
          {a ? (
            <>
              <section className="card">
                <div className="row-between" style={{ alignItems: 'flex-start', marginBottom: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="eyebrow" style={{ marginBottom: 4 }}>Compatibilité indicative</div>
                    <h2 style={{ fontSize: 25, margin: 0 }}>Analyse avec votre profil</h2>
                  </div>
                  <ShieldCheck size={22} color="var(--forest)" aria-hidden="true" />
                </div>
                <div className="row" style={{ gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                    <ScoreRing value={a.score} size={116} label="Score d’adéquation" />
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>Score d’adéquation</span>
                  </div>
                  <div style={{ flex: 1, minWidth: 210 }}>
                    <p style={{ fontSize: 14.5, margin: '0 0 12px', color: '#33423b' }}>{a.headline}</p>
                    <div className="stack" style={{ gap: 9 }}>
                      <ScoreBar label="Sécurité" value={a.subscores.safety} />
                      <ScoreBar label="Efficacité" value={a.subscores.effectiveness} />
                      <ScoreBar label="Adéquation" value={a.subscores.suitability} />
                    </div>
                  </div>
                </div>
                <div className="row" style={{ gap: 6, marginTop: 14 }}>
                  <span className="badge badge-muted">Grade {a.grade}</span>
                  <span className="badge badge-muted">Reconnaissance INCI {Math.round(a.coverage * 100)} %</span>
                  <span className="badge badge-muted">Moteur {a.engineVersion}</span>
                  {!data.hasProfile && <span className="badge badge-gold">Profil non renseigné : analyse par défaut</span>}
                </div>
                {!data.hasProfile && (
                  <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '8px 0 0' }}>
                    Complétez votre <Link href="/profile" style={{ color: 'var(--forest)', fontWeight: 700 }}>profil de peau</Link> pour une analyse réellement personnalisée (allergies, grossesse, sensibilité).
                  </p>
                )}
                {a.flags.length > 0 && (
                  <div className="stack" style={{ gap: 8, marginTop: 14 }}>
                    {a.flags.map((f, i) => (
                      <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: 'var(--gold-soft)', border: '1px solid #efdcb2', borderRadius: 12, padding: '9px 12px', fontSize: 13, color: '#6d4f12' }}>
                        <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} /> <span>{f}</span>
                      </div>
                    ))}
                  </div>
                )}
                {a.breakdown.length > 0 && (
                  <details style={{ marginTop: 14 }}>
                    <summary style={{ cursor: 'pointer', fontWeight: 800, fontSize: 13.5 }}>Détail du calcul du score ({a.breakdown.length} critères)</summary>
                    <ul style={{ margin: '10px 0 0', padding: 0, listStyle: 'none', display: 'grid', gap: 6 }}>
                      {[...a.breakdown].sort((x, y) => y.delta - x.delta).map((b, i) => (
                        <li key={i} style={{ display: 'flex', gap: 8, fontSize: 12.5, color: '#3d4b45', alignItems: 'flex-start' }}>
                          <span className={cx('badge', b.delta > 0 ? '' : b.delta < 0 ? 'badge-clay' : 'badge-muted')} style={{ flexShrink: 0, minWidth: 64, justifyContent: 'center' }}>
                            {b.delta > 0 ? '+' : ''}{b.delta} · {AXIS_LABEL[b.axis] || b.axis}
                          </span>
                          <span>{b.reason}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                <Disclaimer>{data.disclaimer}</Disclaimer>
              </section>

              <section className="card">
                <h2 style={{ fontSize: 24, margin: '0 0 4px' }}>Ce que dit la liste INCI</h2>
                <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 12px' }}>
                  {a.matched.length} ingrédient{a.matched.length > 1 ? 's' : ''} reconnu{a.matched.length > 1 ? 's' : ''} sur {a.matched.length + a.unknown.length} · ingrédients bénéfiques, neutres ou à surveiller selon les connaissances de BELLA et votre profil.
                </p>
                {a.matched.length > 0 ? (
                  <div className="stack" style={{ gap: 10 }}>
                    {a.matched.map((m) => {
                      const role = ROLE_LABEL[m.role] || ROLE_LABEL.neutral;
                      return (
                        <div key={m.inci} style={{ border: '1px solid var(--line)', borderRadius: 14, padding: '10px 12px', background: '#fffdf9' }}>
                          <div className="row-between" style={{ gap: 8 }}>
                            <strong style={{ fontSize: 14.5 }}>{m.displayName}</strong>
                            <span className={role.cls}>{role.label}</span>
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                            INCI : {m.inci}{m.functions.length ? ` · ${m.functions.join(', ')}` : ''}
                          </div>
                          {m.note && <p style={{ fontSize: 13, margin: '6px 0 0', color: '#3d4b45' }}>{m.note}</p>}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p style={{ fontSize: 13.5, color: '#8a4a20', margin: 0 }}>Aucun ingrédient de cette liste n’est reconnu par la base BELLA : le score n’est pas fiable, vérifiez l’orthographe ou la composition.</p>
                )}
                {a.unknown.length > 0 && (
                  <div style={{ marginTop: 12 }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 6 }}>Non reconnus ({a.unknown.length})</div>
                    <div className="row" style={{ gap: 6 }}>
                      {a.unknown.slice(0, 24).map((u) => <span key={u} className="badge badge-muted">{u}</span>)}
                      {a.unknown.length > 24 && <span style={{ fontSize: 12, color: 'var(--muted)' }}>+ {a.unknown.length - 24} autres</span>}
                    </div>
                  </div>
                )}
              </section>
            </>
          ) : (
            <section className="card">
              <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                <AlertTriangle size={20} color="#a2432c" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <h2 style={{ fontSize: 23, margin: '0 0 4px' }}>Analyse impossible : liste INCI manquante</h2>
                  <p style={{ fontSize: 14, color: 'var(--muted)', margin: 0 }}>
                    Cette fiche existe dans le catalogue local, mais Open Beauty Facts ne fournit pas de composition pour ce produit. Aucun score n’est affiché et le produit ne peut pas être ajouté à votre routine tant que la liste INCI n’est pas complétée. Vous pouvez la signaler ci-contre ou analyser une liste INCI saisie manuellement.
                  </p>
                  <Link href="/scan/cosmetic" className="btn btn-secondary btn-sm" style={{ marginTop: 12 }}><ScanBarcode size={14} /> Saisir une liste INCI</Link>
                </div>
              </div>
            </section>
          )}

          <section className="card">
            <h2 style={{ fontSize: 24, margin: '0 0 4px' }}>Liste INCI complète</h2>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '0 0 10px' }}>Telle que fournie par la source, sans reformulation ni invention.</p>
            {p.inciText ? (
              <p style={{ fontSize: 13.5, lineHeight: 1.7, color: '#33423b', background: 'var(--bg)', borderRadius: 14, padding: '12px 14px', margin: 0, overflowWrap: 'anywhere' }}>{p.inciText}</p>
            ) : (
              <p style={{ fontSize: 13.5, color: '#8a4a20', margin: 0 }}>Aucune liste INCI enregistrée pour ce produit.</p>
            )}
            {a && a.recommendations.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 6 }}>Conseils d’usage liés à la formule</div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: '#3d4b45', display: 'grid', gap: 4 }}>
                  {a.recommendations.map((r, i) => <li key={i}>{r}</li>)}
                </ul>
              </div>
            )}
          </section>
        </div>

        <aside className="stack" style={{ gap: 18, minWidth: 0 }}>
          <section className="card">
            <h2 style={{ fontSize: 22, margin: '0 0 6px' }}>Ajouter à ma routine</h2>
            {data.inRoutine ? (
              <p style={{ fontSize: 13.5, color: 'var(--forest-dark)', margin: '0 0 10px', display: 'flex', gap: 6, alignItems: 'center' }}>
                <CheckCircle2 size={16} /> Dans votre routine ({PERIOD_LABEL[data.inRoutine.period]}).
              </p>
            ) : (
              <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: '0 0 10px' }}>
                Ajoutez ce produit à votre routine actuelle. Il sera pris en compte dans vos recommandations et vos alertes de compatibilité.
              </p>
            )}
            {data.routineEligible ? (
              <>
                <div className="seg" role="group" aria-label="Période d’utilisation" style={{ marginBottom: 12 }}>
                  {(['am', 'pm', 'both'] as const).map((v) => (
                    <button key={v} type="button" className={period === v ? 'on' : ''} aria-pressed={period === v} onClick={() => updatePeriod(v)} disabled={busyRoutine}>
                      {v === 'am' ? <><Sun size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />Matin</> : v === 'pm' ? <><Moon size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />Soir</> : 'Matin et soir'}
                    </button>
                  ))}
                </div>
                {data.inRoutine ? (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={removeFromRoutine} disabled={busyRoutine}>
                    <Trash2 size={14} /> Retirer de ma routine
                  </button>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={addToRoutine} disabled={busyRoutine} style={{ width: '100%' }}>
                    <Plus size={16} /> {busyRoutine ? 'Ajout…' : 'Ajouter à ma routine'}
                  </button>
                )}
              </>
            ) : (
              <Alert kind="warning">{data.routineEligibleReason || 'Ce produit ne peut pas être ajouté à la routine.'}</Alert>
            )}
            {routineMsg && <div style={{ marginTop: 12 }}><Alert kind={routineMsg.kind}>{routineMsg.text}</Alert></div>}
          </section>

          <section className="card">
            <h2 style={{ fontSize: 22, margin: '0 0 6px' }}>Signaler une information</h2>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 12px' }}>Une composition manquante ou erronée ? Dites-le-nous : votre signalement est enregistré et rattaché à votre compte pour vérification.</p>
            <form onSubmit={submitFeedback} className="stack" style={{ gap: 10 }}>
              <div>
                <label className="label" htmlFor="feedback-type">Type de problème</label>
                <select id="feedback-type" className="select" value={issueType} onChange={(e) => setIssueType(e.target.value)}>
                  {ISSUE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="feedback-message">Détails (facultatif)</label>
                <textarea id="feedback-message" className="textarea" style={{ minHeight: 76 }} maxLength={1000} placeholder="Ex. : la liste INCI est celle d’une autre variante…" value={message} onChange={(e) => setMessage(e.target.value)} />
              </div>
              {feedbackMsg && <Alert kind={feedbackMsg.kind}>{feedbackMsg.text}</Alert>}
              <button type="submit" className="btn btn-secondary btn-sm" disabled={sending} style={{ justifySelf: 'flex-start' }}>
                <Send size={14} /> {sending ? 'Envoi…' : 'Envoyer le signalement'}
              </button>
            </form>
            {feedback.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 6 }}>Vos signalements sur cette fiche</div>
                <div className="stack" style={{ gap: 8 }}>
                  {feedback.map((f) => (
                    <div key={f.id} style={{ fontSize: 12.5, background: 'var(--bg)', borderRadius: 12, padding: '8px 10px', overflowWrap: 'anywhere' }}>
                      <div className="row-between" style={{ gap: 6 }}>
                        <strong>{FEEDBACK_ISSUE[f.issue_type] || f.issue_type}</strong>
                        <span className="badge badge-muted">{FEEDBACK_STATUS[f.status] || f.status}</span>
                      </div>
                      {f.message && <div style={{ marginTop: 3, color: '#3d4b45' }}>{f.message}</div>}
                      <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>{formatDateTimeFR(f.created_at)}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="card">
            <h2 style={{ fontSize: 22, margin: '0 0 8px' }}>Provenance & fraîcheur</h2>
            <dl style={{ margin: 0, display: 'grid', gap: 8, fontSize: 13 }}>
              {[
                ['Source', p.sourceLabel],
                ['Identifiant source', p.sourceId || '—'],
                ['Code-barres', p.barcode || '—'],
                ['Complétude de la fiche', `${p.completeness}/100`],
                ['Dernière synchronisation', p.lastSyncedAt ? formatDateFR(p.lastSyncedAt) : '—'],
                ['Dernière modification à la source', p.obfLastModified ? formatDateFR(p.obfLastModified) : '—'],
                ['Catégories source', p.obfCategories || '—'],
                ['Labels', p.labels.length ? p.labels.join(', ') : '—'],
                ['Pays', p.countries.length ? p.countries.join(', ') : '—'],
              ].map(([k, v]) => (
                <div key={k} className="row-between" style={{ alignItems: 'flex-start', gap: 10 }}>
                  <dt style={{ color: 'var(--muted)', flexShrink: 0 }}>{k}</dt>
                  <dd style={{ margin: 0, fontWeight: 700, textAlign: 'right', overflowWrap: 'anywhere', minWidth: 0 }}>{v}</dd>
                </div>
              ))}
            </dl>
            {p.missingFields.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 6 }}>Informations manquantes</div>
                <div className="row" style={{ gap: 6 }}>
                  {p.missingFields.map((m) => <span key={m.field} className="badge badge-gold">{m.label}</span>)}
                </div>
              </div>
            )}
            <p style={{ fontSize: 12, color: 'var(--muted)', margin: '12px 0 0', lineHeight: 1.55 }}><Info size={12} style={{ display: 'inline', verticalAlign: '-1px' }} /> {data.licenseNote}</p>
          </section>
        </aside>
      </div>

      <Disclaimer>
        La compatibilité affichée est indicative : elle repose sur la liste INCI disponible et les connaissances intégrées à BELLA, sans diagnostic ni garantie de tolérance individuelle. Les données Open Beauty Facts sont collaboratives et peuvent être incomplètes ou erronées ; en cas de doute, consultez un professionnel de santé ou le fabricant.
      </Disclaimer>
    </div>
  );
}
