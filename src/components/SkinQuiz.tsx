'use client';

// Bilan peau express : questionnaire guidé, une question par écran, avec barre de progression
// et écran de relecture avant enregistrement dans le profil de peau (PUT /api/profile).
// Inspiré des parcours d'entretien cutané (Lovi) et du bilan de peau avant scan (Perfect Corp) :
// les réponses rendent l'analyse cosmétique et les recommandations personnalisées.
import { useMemo, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Baby, Check, ClipboardList, HeartPulse, ShieldCheck, Sparkles, Target, UserRound, SlidersHorizontal,
} from 'lucide-react';
import { api, errMsg, cx } from '@/lib/client';
import { Alert, Spinner } from '@/components/ui';
import {
  MAX_CONCERNS, MAX_GOALS, MAX_IMPERFECTIONS, QUIZ_OPTION_LISTS, QUIZ_QUESTION_COUNT, QUIZ_STEPS,
  answersFromProfile, isQuizStepComplete, labelFor, mergeQuizIntoProfile, profileSummaryLines, quizStepHint, toggleLimited,
  type QuizStepId, type SkinProfileLike, type SkinQuizAnswers,
} from '@/lib/skin-quiz';

interface SkinQuizProps {
  /** Profil existant (préremplit le bilan) ou null pour un premier bilan. */
  existing: SkinProfileLike | null;
  /** Appelé après l'enregistrement réussi avec le profil renvoyé par le serveur. */
  onSaved: (profile: SkinProfileLike) => void;
  /** Fourni quand le questionnaire est affiché dans un panneau que l'on peut refermer. */
  onCancel?: () => void;
}

function OptionCard({ selected, label, hint, onClick }: { selected: boolean; label: string; hint?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className="text-left rounded-2xl border p-4 transition"
      style={{
        borderColor: selected ? 'var(--forest)' : 'var(--line)',
        background: selected ? '#eef6f1' : '#fff',
        boxShadow: selected ? 'inset 0 0 0 1px var(--forest)' : 'none',
        fontFamily: 'inherit',
        cursor: 'pointer',
      }}
    >
      <div className="row-between" style={{ marginBottom: hint ? 3 : 0, gap: 8 }}>
        <strong style={{ fontSize: 15.5 }}>{label}</strong>
        {selected && (
          <span style={{ width: 20, height: 20, borderRadius: 99, background: 'var(--forest)', color: '#fff', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
            <Check size={13} />
          </span>
        )}
      </div>
      {hint && <span style={{ fontSize: 13, color: 'var(--muted)' }}>{hint}</span>}
    </button>
  );
}

function QuizChip({ on, disabled, label, onClick }: { on: boolean; disabled?: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[13.5px] font-semibold transition"
      style={{
        borderColor: on ? 'var(--forest)' : 'var(--line)',
        background: on ? 'var(--forest)' : '#fff',
        color: on ? '#fff' : 'var(--ink)',
        opacity: disabled ? 0.45 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        fontFamily: 'inherit',
      }}
    >
      {on && <Check size={14} />} {label}
    </button>
  );
}

export function SkinQuiz({ existing, onSaved, onCancel }: SkinQuizProps) {
  const [answers, setAnswers] = useState<SkinQuizAnswers>(() => answersFromProfile(existing));
  const [stepIndex, setStepIndex] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const totalScreens = QUIZ_QUESTION_COUNT + 1; // 6 questions + écran de revue
  const isReview = stepIndex >= QUIZ_QUESTION_COUNT;
  const step = isReview ? null : QUIZ_STEPS[stepIndex];
  const progressPercent = Math.round(((stepIndex + 1) / totalScreens) * 100);
  const preview = useMemo(() => mergeQuizIntoProfile(existing, answers), [existing, answers]);
  const summaryLines = useMemo(() => profileSummaryLines(preview), [preview]);

  function update<K extends keyof SkinQuizAnswers>(key: K, value: SkinQuizAnswers[K]) {
    setAnswers((a) => ({ ...a, [key]: value }));
  }

  function next() {
    if (!step) return;
    if (!isQuizStepComplete(step.id, answers)) return;
    setError('');
    setStepIndex((i) => Math.min(QUIZ_QUESTION_COUNT, i + 1));
  }

  function back() {
    setError('');
    setStepIndex((i) => Math.max(0, i - 1));
  }

  async function save() {
    setError('');
    setSaving(true);
    try {
      const d = await api<{ profile: SkinProfileLike }>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify(mergeQuizIntoProfile(existing, answers)),
      });
      onSaved(d.profile);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  }

  function renderStep(id: QuizStepId) {
    if (id === 'skin-type') {
      return (
        <div className="grid sm:grid-cols-2 gap-3" role="group" aria-label="Type de peau">
          {QUIZ_OPTION_LISTS.skinTypes.map((t) => (
            <OptionCard key={t.id} selected={answers.skinType === t.id} label={t.label} hint={t.hint} onClick={() => update('skinType', t.id)} />
          ))}
        </div>
      );
    }
    if (id === 'sensitivity') {
      return (
        <div className="grid sm:grid-cols-3 gap-3" role="group" aria-label="Sensibilité de la peau">
          {QUIZ_OPTION_LISTS.sensitivity.map((s) => (
            <OptionCard key={s.id} selected={answers.sensitivity === s.id} label={s.label} hint={s.hint} onClick={() => update('sensitivity', s.id)} />
          ))}
        </div>
      );
    }
    if (id === 'concerns') {
      const atMax = answers.concerns.length >= MAX_CONCERNS;
      return (
        <div className="stack" style={{ gap: 14 }}>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Préoccupations">
            {QUIZ_OPTION_LISTS.concerns.map((c) => {
              const on = answers.concerns.includes(c.id);
              return (
                <QuizChip key={c.id} on={on} disabled={!on && atMax} label={c.label}
                  onClick={() => update('concerns', toggleLimited(answers.concerns, c.id, MAX_CONCERNS))} />
              );
            })}
          </div>
          <div className="hint">{answers.concerns.length}/{MAX_CONCERNS} sélectionnée(s).</div>
          <div>
            <div className="label" style={{ marginBottom: 8 }}>Imperfections que vous observez (facultatif)</div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Imperfections observées">
              {QUIZ_OPTION_LISTS.imperfections.map((i) => {
                const on = answers.imperfections.includes(i.id);
                const atMax = answers.imperfections.length >= MAX_IMPERFECTIONS;
                return (
                  <QuizChip key={i.id} on={on} disabled={!on && i.id !== 'none' && atMax} label={i.label}
                    onClick={() => {
                      if (i.id === 'none') {
                        update('imperfections', answers.imperfections.includes('none') ? [] : ['none']);
                        return;
                      }
                      update('imperfections', toggleLimited(answers.imperfections.filter((x) => x !== 'none'), i.id, MAX_IMPERFECTIONS));
                    }} />
                );
              })}
            </div>
          </div>
        </div>
      );
    }
    if (id === 'goals') {
      const atMax = answers.goals.length >= MAX_GOALS;
      return (
        <div className="stack" style={{ gap: 12 }}>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Objectifs">
            {QUIZ_OPTION_LISTS.goals.map((g) => {
              const on = answers.goals.includes(g.id);
              return (
                <QuizChip key={g.id} on={on} disabled={!on && atMax} label={g.label}
                  onClick={() => update('goals', toggleLimited(answers.goals, g.id, MAX_GOALS))} />
              );
            })}
          </div>
          <div className="hint">{answers.goals.length}/{MAX_GOALS} sélectionné(s).</div>
        </div>
      );
    }
    if (id === 'habits') {
      return (
        <div className="stack" style={{ gap: 18 }}>
          <div>
            <div className="label" style={{ marginBottom: 8 }}>Habitudes actuelles</div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Habitudes actuelles">
              {QUIZ_OPTION_LISTS.habits.map((h) => {
                const on = answers.habits.includes(h.id);
                return <QuizChip key={h.id} on={on} label={h.label}
                  onClick={() => update('habits', on ? answers.habits.filter((x) => x !== h.id) : [...answers.habits, h.id])} />;
              })}
            </div>
          </div>
          <div>
            <div className="label" style={{ marginBottom: 8 }}>Préférences de produits</div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Préférences de produits">
              {QUIZ_OPTION_LISTS.preferences.map((p) => {
                const on = answers.preferences.includes(p.id);
                return <QuizChip key={p.id} on={on} label={p.label}
                  onClick={() => update('preferences', on ? answers.preferences.filter((x) => x !== p.id) : [...answers.preferences, p.id])} />;
              })}
            </div>
          </div>
        </div>
      );
    }
    // precautions
    return (
      <div className="stack" style={{ gap: 16 }}>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="row rounded-2xl border p-4" style={{ borderColor: answers.pregnancy ? 'var(--forest)' : 'var(--line)', background: answers.pregnancy ? '#eef6f1' : '#fff', cursor: 'pointer', alignItems: 'flex-start', gap: 10, flexWrap: 'nowrap' }}>
            <input type="checkbox" checked={answers.pregnancy} onChange={(e) => update('pregnancy', e.target.checked)} style={{ marginTop: 3, width: 17, height: 17, accentColor: 'var(--forest)' }} />
            <span><strong style={{ display: 'block', fontSize: 14.5 }}><Baby size={15} style={{ display: 'inline', marginRight: 5 }} />Je suis enceinte</strong><span style={{ fontSize: 13, color: 'var(--muted)' }}>Les rétinoïdes et actifs déconseillés seront signalés.</span></span>
          </label>
          <label className="row rounded-2xl border p-4" style={{ borderColor: answers.breastfeeding ? 'var(--forest)' : 'var(--line)', background: answers.breastfeeding ? '#eef6f1' : '#fff', cursor: 'pointer', alignItems: 'flex-start', gap: 10, flexWrap: 'nowrap' }}>
            <input type="checkbox" checked={answers.breastfeeding} onChange={(e) => update('breastfeeding', e.target.checked)} style={{ marginTop: 3, width: 17, height: 17, accentColor: 'var(--forest)' }} />
            <span><strong style={{ display: 'block', fontSize: 14.5 }}><HeartPulse size={15} style={{ display: 'inline', marginRight: 5 }} />J’allaite</strong><span style={{ fontSize: 13, color: 'var(--muted)' }}>Même prudence que pendant la grossesse.</span></span>
          </label>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor="quiz-allergies">Allergies connues (facultatif)</label>
            <input id="quiz-allergies" className="input" maxLength={500} value={answers.knownAllergies} onChange={(e) => update('knownAllergies', e.target.value)} placeholder="Ex. : parfum, nickel, arachide." />
          </div>
          <div>
            <label className="label" htmlFor="quiz-avoid">Ingrédients à éviter (facultatif)</label>
            <input id="quiz-avoid" className="input" maxLength={500} value={answers.avoidIngredients} onChange={(e) => update('avoidIngredients', e.target.value)} placeholder="Ex. : parfum, huile de coco, alcool denat." />
          </div>
        </div>
        <p className="hint" style={{ margin: 0 }}>BELLA ne remplace pas un bilan médical ou allergologique. Ces informations restent dans votre profil et sont modifiables à tout moment.</p>
      </div>
    );
  }

  const stepDone = step ? isQuizStepComplete(step.id, answers) : true;
  const hint = step ? quizStepHint(step.id, answers) : null;

  return (
    <section
      className="card"
      aria-label="Bilan peau express"
      style={{ marginTop: 14, padding: 20, background: '#fff', boxShadow: 'none', border: '1px solid var(--line)' }}
    >
      <div className="row-between" style={{ gap: 10, marginBottom: 10, alignItems: 'flex-start' }}>
        <div className="row" style={{ gap: 10, alignItems: 'flex-start', minWidth: 0 }}>
          <div style={{ width: 38, height: 38, borderRadius: 12, background: 'var(--mint)', color: 'var(--forest)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
            <ClipboardList size={18} />
          </div>
          <div>
            <div className="eyebrow">Bilan peau express · {QUIZ_QUESTION_COUNT} questions</div>
            <h3 style={{ fontSize: 21, margin: '2px 0 0' }}>{isReview ? 'Votre bilan peau' : step?.title}</h3>
          </div>
        </div>
        {onCancel && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>Fermer</button>
        )}
      </div>

      <div style={{ marginBottom: 16 }}>
        <div className="row-between" style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 5 }}>
          <span>{isReview ? 'Relecture avant enregistrement' : `Étape ${stepIndex + 1} sur ${QUIZ_QUESTION_COUNT}`}</span>
          <span>{progressPercent} %</span>
        </div>
        <div role="progressbar" aria-label="Progression du bilan peau" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent}
          style={{ height: 7, borderRadius: 99, background: 'var(--line)', overflow: 'hidden' }}>
          <div style={{ width: `${progressPercent}%`, height: '100%', background: 'var(--forest)', transition: 'width .25s ease' }} />
        </div>
      </div>

      {error && <div style={{ marginBottom: 14 }}><Alert kind="danger">{error}</Alert></div>}

      {isReview ? (
        <div className="stack" style={{ gap: 14 }}>
          <p style={{ fontSize: 14, color: '#33423b', margin: 0 }}>
            Voici ce que BELLA utilisera pour analyser la sécurité, l’efficacité et l’adéquation des produits à votre peau. Vous pourrez modifier ce bilan à tout moment.
          </p>
          <div className="grid sm:grid-cols-2 gap-3">
            <div style={{ border: '1px solid var(--line)', borderRadius: 14, padding: '11px 13px' }}>
              <div className="eyebrow" style={{ marginBottom: 4 }}><UserRound size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />Peau</div>
              <div style={{ fontSize: 14, fontWeight: 700 }}>{labelFor(QUIZ_OPTION_LISTS.skinTypes, answers.skinType)}</div>
              <div style={{ fontSize: 13, color: 'var(--muted)' }}>Sensibilité {labelFor(QUIZ_OPTION_LISTS.sensitivity, answers.sensitivity).toLowerCase()}</div>
            </div>
            <div style={{ border: '1px solid var(--line)', borderRadius: 14, padding: '11px 13px' }}>
              <div className="eyebrow" style={{ marginBottom: 4 }}><Target size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />Objectifs</div>
              <div style={{ fontSize: 13.5 }}>{answers.goals.map((g) => labelFor(QUIZ_OPTION_LISTS.goals, g)).join(' · ') || '—'}</div>
            </div>
            <div style={{ border: '1px solid var(--line)', borderRadius: 14, padding: '11px 13px' }}>
              <div className="eyebrow" style={{ marginBottom: 4 }}><Sparkles size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />Préoccupations</div>
              <div style={{ fontSize: 13.5 }}>{answers.concerns.map((c) => labelFor(QUIZ_OPTION_LISTS.concerns, c)).join(' · ') || '—'}</div>
              {answers.imperfections.length > 0 && (
                <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 4 }}>Imperfections : {answers.imperfections.map((i) => labelFor(QUIZ_OPTION_LISTS.imperfections, i)).join(', ')}</div>
              )}
            </div>
            <div style={{ border: '1px solid var(--line)', borderRadius: 14, padding: '11px 13px' }}>
              <div className="eyebrow" style={{ marginBottom: 4 }}><SlidersHorizontal size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />Habitudes et préférences</div>
              <div style={{ fontSize: 13.5 }}>
                {[...answers.habits.map((h) => labelFor(QUIZ_OPTION_LISTS.habits, h)), ...answers.preferences.map((p) => labelFor(QUIZ_OPTION_LISTS.preferences, p))].join(' · ') || 'Aucune précision'}
              </div>
            </div>
          </div>
          <div style={{ border: '1px solid var(--line)', borderRadius: 14, padding: '11px 13px' }}>
            <div className="eyebrow" style={{ marginBottom: 4 }}><ShieldCheck size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />Précautions</div>
            <div style={{ fontSize: 13.5 }}>
              {[
                answers.pregnancy ? 'Grossesse' : '',
                answers.breastfeeding ? 'Allaitement' : '',
                answers.knownAllergies.trim() ? `Allergies : ${answers.knownAllergies.trim()}` : '',
                answers.avoidIngredients.trim() ? `À éviter : ${answers.avoidIngredients.trim()}` : '',
              ].filter(Boolean).join(' · ') || 'Aucune précaution particulière'}
            </div>
          </div>
          <div className="hint">Aperçu du profil appliqué : {summaryLines.join(' — ')}</div>
        </div>
      ) : (
        <div className="stack" style={{ gap: 14 }}>
          <div>
            <h4 id="skin-quiz-question" style={{ fontSize: 18, margin: '0 0 4px' }}>{step?.question}</h4>
            <p className="hint" style={{ margin: 0, fontSize: 13 }}>{step?.help}</p>
          </div>
          <div role="group" aria-labelledby="skin-quiz-question">{step && renderStep(step.id)}</div>
          {hint && <div className="hint" role="status" style={{ color: 'var(--muted)' }}>{hint}</div>}
        </div>
      )}

      <div className="row-between" style={{ marginTop: 18, gap: 10, flexWrap: 'wrap' }}>
        <div>
          {stepIndex > 0 && (
            <button type="button" className="btn btn-secondary" onClick={back} disabled={saving}>
              <ArrowLeft size={15} /> Retour
            </button>
          )}
        </div>
        <div className="row" style={{ gap: 8 }}>
          {!isReview ? (
            <button type="button" className="btn btn-primary" onClick={next} disabled={!stepDone}>
              Continuer <ArrowRight size={15} />
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>
              {saving ? <Spinner label="Enregistrement…" /> : <><Check size={16} /> Enregistrer mon bilan peau</>}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
