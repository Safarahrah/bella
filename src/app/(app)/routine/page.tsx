'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  Sparkles, Sun, Moon, RefreshCw, CheckCircle2, Circle, ArrowRight, Info, AlertTriangle, ShieldAlert, Clock, Lightbulb, UserRound,
} from 'lucide-react';
import { api, errMsg, todayISO, cx } from '@/lib/client';
import { Alert, EmptyState, LoadingBlock, PageHeader, Spinner } from '@/components/ui';
import { DISCLAIMER_ROUTINE } from '@/lib/constants';

interface Step {
  key: string; period: 'am' | 'pm'; order: number; title: string; productId: string; productName: string; brand: string; category: string;
  frequency: string; instructions: string; rationale: string; keyActives: string[]; cautions: string[]; score: number;
}
interface AlertItem { level: 'info' | 'warning' | 'danger'; title: string; message: string; }
interface Routine {
  id: string; name: string; am_steps: Step[]; pm_steps: Step[]; alerts: AlertItem[]; profile_snapshot: { summary?: string; generatedAt?: string }; engine_version: string; created_at: string;
}
interface Profile { skinType: string; sensitivity: string; goals: string[] }

export default function RoutinePage() {
  const [routine, setRoutine] = useState<Routine | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [logs, setLogs] = useState<Array<{ log_date: string; period: string; step_key: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const today = todayISO();

  const load = useCallback(async () => {
    try {
      const d = await api<{ routine: Routine | null; profile: Profile | null; logs: Array<{ log_date: string; period: string; step_key: string }> }>('/api/routine');
      setRoutine(d.routine);
      setProfile(d.profile);
      setLogs(d.logs || []);
    } catch (e) { setError(errMsg(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function generate() {
    setError(''); setGenerating(true);
    try {
      await api('/api/routine', { method: 'POST' });
      await load();
    } catch (e) { setError(errMsg(e)); } finally { setGenerating(false); }
  }

  async function toggle(period: 'am' | 'pm', stepKey: string) {
    if (busy) return;
    const done = logs.some((l) => l.log_date === today && l.period === period && l.step_key === stepKey);
    setBusy(period + stepKey);
    try {
      await api('/api/routine/logs', { method: 'POST', body: JSON.stringify({ logDate: today, period, stepKey, completed: !done }) });
      if (done) setLogs((prev) => prev.filter((l) => !(l.log_date === today && l.period === period && l.step_key === stepKey)));
      else setLogs((prev) => [...prev, { log_date: today, period, step_key: stepKey }]);
    } catch (e) { setError(errMsg(e)); } finally { setBusy(''); }
  }

  if (loading) return <LoadingBlock />;

  const header = (
    <PageHeader
      eyebrow="Quotidien"
      title="Ma routine personnalisée"
      subtitle="Une routine n’est pas un traitement : elle soutient votre peau au quotidien. Introduisez les actifs un par un et arrêtez en cas d’irritation."
      actions={routine && <button className="btn btn-secondary" onClick={generate} disabled={generating}>{generating ? <Spinner label="Génération…" /> : <><RefreshCw size={15} /> Régénérer</>}</button>}
    />
  );

  if (!profile) {
    return (
      <div>
        {header}
        <EmptyState icon={<UserRound size={26} />} title="Commencez par votre profil de peau" action={<Link href="/profile" className="btn btn-primary">Compléter mon profil <ArrowRight size={16} /></Link>}>
          La routine est construite à partir de votre type de peau, de votre sensibilité, de vos objectifs et de vos précautions (grossesse, allergies, ingrédients à éviter).
        </EmptyState>
      </div>
    );
  }

  if (!routine) {
    return (
      <div>
        {header}
        {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}
        <EmptyState icon={<Sparkles size={26} />} title={generating ? 'Nous composons votre routine…' : 'Votre routine est prête à être générée'}
          action={<button className="btn btn-primary btn-lg" onClick={generate} disabled={generating}>{generating ? <Spinner label="Analyse du catalogue…" /> : <><Sparkles size={17} /> Générer ma routine</>}</button>}>
          Le moteur compare les produits du catalogue à votre profil sur trois axes (sécurité, efficacité, adéquation), puis sélectionne les étapes du matin et du soir avec leurs précautions.
        </EmptyState>
      </div>
    );
  }

  const done = (period: string, key: string) => logs.some((l) => l.log_date === today && l.period === period && l.step_key === key);
  const total = routine.am_steps.length + routine.pm_steps.length;
  const doneCount = [...routine.am_steps, ...routine.pm_steps].filter((s) => done(s.period, s.key)).length;
  // 14 derniers jours pour l'historique d'observance
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (13 - i));
    const iso = d.toISOString().slice(0, 10);
    const count = logs.filter((l) => l.log_date === iso).length;
    return { iso, count };
  });

  const renderStep = (s: Step) => {
    const isDone = done(s.period, s.key);
    return (
      <article key={s.key} className={cx('card', isDone && 'done')} style={{ padding: 20, background: isDone ? '#f3f8f5' : undefined, borderColor: isDone ? '#c6e0d3' : undefined }}>
        <div className="row" style={{ alignItems: 'flex-start', gap: 12, flexWrap: 'nowrap' }}>
          <button type="button" onClick={() => toggle(s.period, s.key)} disabled={busy === s.period + s.key} aria-label={isDone ? `Marquer comme non fait : ${s.title}` : `Marquer comme fait : ${s.title}`} aria-pressed={isDone}
            style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', color: isDone ? 'var(--forest)' : '#b9b1a4', marginTop: 2, flexShrink: 0 }}>
            {isDone ? <CheckCircle2 size={25} /> : <Circle size={25} />}
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="row-between" style={{ alignItems: 'flex-start', marginBottom: 4 }}>
              <div>
                <div style={{ fontSize: 11.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--muted)' }}>Étape {s.order} · {s.title}</div>
                <h3 style={{ fontSize: 21, margin: '3px 0 2px', textDecoration: isDone ? 'line-through' : 'none', opacity: isDone ? .7 : 1 }}>{s.brand || 'Produit'} — {s.productName}</h3>
              </div>
              <span className="badge badge-muted" title="Score d’adéquation de ce produit à votre profil">{s.score}/100</span>
            </div>
            <div className="row" style={{ gap: 6, marginBottom: 10 }}>
              <span className="badge badge-gold"><Clock size={12} /> {s.frequency}</span>
              {s.keyActives.slice(0, 4).map((a) => <span key={a} className="badge">{a}</span>)}
            </div>
            <p style={{ fontSize: 14, margin: '0 0 8px', color: '#33423b' }}>{s.instructions}</p>
            <div style={{ fontSize: 13, color: 'var(--muted)', background: 'var(--bg)', borderRadius: 12, padding: '9px 12px', display: 'flex', gap: 8 }}>
              <Lightbulb size={15} style={{ flexShrink: 0, marginTop: 2, color: 'var(--forest)' }} />
              <span><strong>Pourquoi :</strong> {s.rationale}</span>
            </div>
            {s.cautions.length > 0 && (
              <ul style={{ margin: '10px 0 0', paddingLeft: 18, fontSize: 12.5, color: '#7a4b1a' }}>
                {s.cautions.map((c, i) => <li key={i}>{c}</li>)}
              </ul>
            )}
          </div>
        </div>
      </article>
    );
  };

  const groupIcon = (level: AlertItem['level']) => level === 'danger' ? <ShieldAlert size={18} /> : level === 'warning' ? <AlertTriangle size={18} /> : <Info size={18} />;

  return (
    <div>
      {header}
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}
      <div className="grid lg:grid-cols-[1.5fr_1fr] gap-5" style={{ alignItems: 'start' }}>
        <div className="stack" style={{ gap: 20 }}>
          {routine.alerts.length > 0 && (
            <div className="stack" style={{ gap: 10 }}>
              {routine.alerts.map((a, i) => <Alert key={i} kind={a.level} title={a.title}>{a.message}</Alert>)}
            </div>
          )}
          <section>
            <div className="row-between" style={{ marginBottom: 12 }}>
              <h2 style={{ fontSize: 27, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}><Sun size={22} color="#b8862b" /> Le matin</h2>
              <span style={{ fontSize: 13, color: 'var(--muted)' }}>{routine.am_steps.length} étapes</span>
            </div>
            <div className="stack" style={{ gap: 12 }}>{routine.am_steps.map(renderStep)}</div>
          </section>
          <section>
            <div className="row-between" style={{ marginBottom: 12 }}>
              <h2 style={{ fontSize: 27, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}><Moon size={22} color="var(--forest)" /> Le soir</h2>
              <span style={{ fontSize: 13, color: 'var(--muted)' }}>{routine.pm_steps.length} étapes</span>
            </div>
            <div className="stack" style={{ gap: 12 }}>{routine.pm_steps.map(renderStep)}</div>
          </section>
          <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.6 }}>{DISCLAIMER_ROUTINE}</p>
        </div>

        <aside className="stack" style={{ gap: 18 }}>
          <section className="card">
            <h2 style={{ fontSize: 22, margin: '0 0 4px' }}>Suivi du jour</h2>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 12px' }}>{doneCount} / {total} étapes cochées aujourd’hui. Cochez au fur et à mesure, sans culpabiliser si vous en sautez une.</p>
            <div style={{ height: 9, borderRadius: 99, background: '#ece6da', overflow: 'hidden', marginBottom: 16 }}><div style={{ height: '100%', width: `${total ? (doneCount / total) * 100 : 0}%`, background: 'var(--forest)', transition: 'width .3s' }} /></div>
            <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.07em', marginBottom: 8 }}>14 derniers jours</div>
            <div className="flex items-end gap-1.5" style={{ height: 62 }}>
              {days.map((d) => (
                <div key={d.iso} title={`${d.iso} : ${d.count} étape(s)`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
                  <div style={{ width: '100%', height: `${Math.min(44, (d.count / Math.max(1, total)) * 48 + (d.count ? 6 : 2))}px`, background: d.count === 0 ? '#ece6da' : d.count >= total ? 'var(--forest)' : 'var(--forest-2)', borderRadius: 5, opacity: d.count === 0 ? 1 : .9 }} />
                  <span style={{ fontSize: 9.5, color: 'var(--muted)' }}>{d.iso.slice(8, 10)}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="card" style={{ background: 'var(--gold-soft)', borderColor: '#efdcb2' }}>
            <h2 style={{ fontSize: 21, margin: '0 0 6px' }}>Le bon tempo</h2>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: '#5f4a1b', display: 'grid', gap: 6 }}>
              <li>Un seul nouveau produit à la fois, pendant 1 à 2 semaines.</li>
              <li>Actifs forts le soir, jamais deux le même soir.</li>
              <li>SPF le matin, même quand il fait gris.</li>
              <li>Si ça brûle, tiraille ou desquame : pause et hydratation.</li>
            </ul>
          </section>

          <section className="card">
            <h2 style={{ fontSize: 21, margin: '0 0 8px' }}>Votre profil associé</h2>
            {routine.profile_snapshot?.summary && <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: '0 0 10px' }}>{routine.profile_snapshot.summary}</p>}
            <div className="row" style={{ gap: 6, marginBottom: 12 }}>
              {routine.am_steps.concat(routine.pm_steps).slice(0, 4).map((s) => <span key={s.productId} className="badge badge-muted">{s.category}</span>)}
            </div>
            <div className="row">
              <Link href="/profile" className="btn btn-secondary btn-sm">Modifier mon profil</Link>
              <Link href="/catalog" className="btn btn-ghost btn-sm">Explorer le catalogue <ArrowRight size={14} /></Link>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
