'use client';

import Link from 'next/link';
import {
  AlertTriangle, CalendarCheck, CalendarRange, CheckCircle2, Info, Moon, ShieldAlert, ShieldCheck, Sparkles, Sun, XCircle,
} from 'lucide-react';
import type { RoutinePlan as RoutinePlanModel, RoutineStep } from '@/lib/face/routine-plan';

function StepList({ steps }: { steps: RoutineStep[] }) {
  return (
    <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
      {steps.map((step, i) => (
        <li key={step.key} style={{ display: 'flex', gap: 11 }}>
          <span
            aria-hidden="true"
            style={{
              width: 26, height: 26, borderRadius: 99, background: 'var(--mint)', color: 'var(--forest)',
              display: 'grid', placeItems: 'center', fontSize: 12.5, fontWeight: 800, flexShrink: 0, marginTop: 1,
            }}
          >
            {i + 1}
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: 14.5, marginBottom: 2 }}>{step.title}</div>
            <div style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.55 }}>{step.detail}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function RoutinePlan({ plan }: { plan: RoutinePlanModel }) {
  return (
    <section aria-labelledby="routine-plan-title" style={{ display: 'grid', gap: 18 }}>
      {/* En-tête */}
      <div className="card" style={{ background: 'linear-gradient(135deg, #eef6f1 0%, #fbf7ee 100%)', borderColor: '#d8e6dc' }}>
        <div className="row-between" style={{ alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
          <div style={{ maxWidth: 680 }}>
            <div className="eyebrow" style={{ marginBottom: 5, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={14} /> Après votre analyse
            </div>
            <h2 id="routine-plan-title" style={{ fontSize: 26, margin: '0 0 6px' }}>Votre plan de routine personnalisé</h2>
            <p style={{ fontSize: 14.5, margin: '0 0 10px', fontWeight: 700, color: 'var(--forest)' }}>{plan.headline}</p>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {plan.profileUsed ? (
                <span className="badge"><CheckCircle2 size={13} /> Bilan peau pris en compte : {plan.profileSummary}</span>
              ) : (
                <span className="badge badge-gold"><Info size={13} /> Profil par défaut : complétez votre bilan peau</span>
              )}
              {plan.focusAreas.map((f) => (
                <span key={f.key} className="badge badge-muted">{f.label} · {f.value}/100</span>
              ))}
            </div>
          </div>
          <Link href="/profile" className="btn btn-secondary btn-sm">
            {plan.profileUsed ? 'Modifier mon profil / bilan peau' : 'Faire mon bilan peau'}
          </Link>
        </div>

        {/* Orientation dermatologue */}
        <div
          style={{
            marginTop: 16, borderRadius: 16, padding: '13px 15px',
            background: plan.dermatologist.recommended ? '#fdf1ec' : '#ffffff',
            border: `1px solid ${plan.dermatologist.recommended ? '#efc9ba' : 'var(--line)'}`,
          }}
        >
          <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start' }}>
            {plan.dermatologist.recommended
              ? <ShieldAlert size={19} color="var(--danger)" style={{ flexShrink: 0, marginTop: 1 }} />
              : <ShieldCheck size={19} color="var(--forest)" style={{ flexShrink: 0, marginTop: 1 }} />}
            <div>
              <div style={{ fontWeight: 800, fontSize: 14.5, marginBottom: 3 }}>
                {plan.dermatologist.recommended ? 'Avis dermatologique recommandé en complément' : 'Quand consulter un dermatologue'}
              </div>
              <p style={{ fontSize: 13.5, margin: '0 0 6px', lineHeight: 1.55 }}>{plan.dermatologist.message}</p>
              {plan.dermatologist.reasons.length > 0 && (
                <ul style={{ margin: '0 0 6px', paddingLeft: 18, fontSize: 13, color: 'var(--danger)' }}>
                  {plan.dermatologist.reasons.map((r) => <li key={r}>{r}</li>)}
                </ul>
              )}
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.55 }}>
                {plan.dermatologist.redFlags.map((r) => <li key={r}>{r}</li>)}
              </ul>
            </div>
          </div>
        </div>
      </div>

      {/* Matin / Soir */}
      <div className="grid md:grid-cols-2 gap-5" style={{ alignItems: 'start' }}>
        <section className="card" aria-labelledby="routine-morning-title">
          <h3 id="routine-morning-title" style={{ fontSize: 20, margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sun size={19} color="#b8862b" /> Matin
          </h3>
          <StepList steps={plan.morning} />
        </section>
        <section className="card" aria-labelledby="routine-evening-title">
          <h3 id="routine-evening-title" style={{ fontSize: 20, margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Moon size={19} color="var(--forest)" /> Soir
          </h3>
          <StepList steps={plan.evening} />
        </section>
      </div>

      {/* Chaque semaine */}
      <section className="card" aria-labelledby="routine-weekly-title">
        <h3 id="routine-weekly-title" style={{ fontSize: 20, margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
          <CalendarRange size={19} color="var(--forest)" /> Chaque semaine
        </h3>
        <div className="grid md:grid-cols-3 gap-4">
          {plan.weekly.map((step) => (
            <div key={step.key} style={{ background: 'var(--bg)', borderRadius: 14, padding: '12px 13px' }}>
              <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 4 }}>{step.title}</div>
              <div style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.55 }}>{step.detail}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Ingrédients */}
      <div className="grid md:grid-cols-2 gap-5" style={{ alignItems: 'start' }}>
        <section className="card" aria-labelledby="routine-favor-title">
          <h3 id="routine-favor-title" style={{ fontSize: 20, margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={19} color="var(--forest)" /> Ingrédients à privilégier
          </h3>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
            {plan.favor.map((f) => (
              <li key={f.ingredient} style={{ background: '#f3f8f4', borderRadius: 12, padding: '10px 12px' }}>
                <div style={{ fontWeight: 800, fontSize: 14 }}>{f.ingredient}</div>
                <div style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.5, marginTop: 2 }}>{f.reason}</div>
              </li>
            ))}
          </ul>
        </section>
        <section className="card" aria-labelledby="routine-avoid-title">
          <h3 id="routine-avoid-title" style={{ fontSize: 20, margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <XCircle size={19} color="var(--danger)" /> Ingrédients et gestes à éviter
          </h3>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
            {plan.avoid.map((a) => (
              <li key={a.ingredient} style={{ background: '#fcf4ef', borderRadius: 12, padding: '10px 12px' }}>
                <div style={{ fontWeight: 800, fontSize: 14 }}>{a.ingredient}</div>
                <div style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.5, marginTop: 2 }}>{a.reason}</div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Précautions */}
      {plan.precautions.length > 0 && (
        <section className="card" aria-labelledby="routine-precautions-title">
          <h3 id="routine-precautions-title" style={{ fontSize: 20, margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={19} color="#b8862b" /> Précautions qui vous concernent
          </h3>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.6, display: 'grid', gap: 5 }}>
            {plan.precautions.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </section>
      )}

      {/* Suivi 4–8 semaines */}
      <section className="card" aria-labelledby="routine-followup-title">
        <h3 id="routine-followup-title" style={{ fontSize: 20, margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
          <CalendarCheck size={19} color="var(--forest)" /> {plan.followUp.title}
        </h3>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.6, display: 'grid', gap: 6 }}>
          {plan.followUp.points.map((p) => <li key={p}>{p}</li>)}
        </ul>
      </section>

      {/* Avertissement et sources */}
      <div style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.55 }}>
        <p style={{ margin: '0 0 8px' }}><strong style={{ color: 'var(--ink)' }}>À lire :</strong> {plan.disclaimer}</p>
        <details>
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Repères et sources consultés</summary>
          <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
            {plan.sources.map((s) => <li key={s}>{s}</li>)}
          </ul>
        </details>
      </div>
    </section>
  );
}
