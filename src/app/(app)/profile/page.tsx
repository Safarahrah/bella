'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Sparkles, Check, HeartPulse, Baby, ShieldCheck, UserRound, Target, SlidersHorizontal, ArrowRight, RotateCcw } from 'lucide-react';
import { api, errMsg, cx } from '@/lib/client';
import { Alert, LoadingBlock, PageHeader, Spinner } from '@/components/ui';
import {
  SKIN_TYPES, SENSITIVITY_LEVELS, CONCERNS, GOALS, IMPERFECTIONS, HABIT_OPTIONS, PRODUCT_PREFERENCES,
} from '@/lib/constants';

interface ProfileForm {
  skinType: 'dry' | 'oily' | 'combination' | 'normal';
  sensitivity: 'low' | 'moderate' | 'high';
  concerns: string[];
  goals: string[];
  imperfections: string[];
  habits: string[];
  currentProducts: string;
  preferences: string[];
  knownAllergies: string;
  pregnancy: boolean;
  breastfeeding: boolean;
  avoidIngredients: string;
  notes: string;
  consentAI: boolean;
  consentFace: boolean;
}

const EMPTY: ProfileForm = {
  skinType: 'normal', sensitivity: 'moderate', concerns: [], goals: ['hydrate', 'protect'], imperfections: [], habits: [],
  currentProducts: '', preferences: [], knownAllergies: '', pregnancy: false, breastfeeding: false, avoidIngredients: '',
  notes: '', consentAI: false, consentFace: false,
};

function Chips({ options, selected, onToggle }: { options: readonly { id: string; label: string }[]; selected: string[]; onToggle: (id: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = selected.includes(o.id);
        return (
          <button key={o.id} type="button" onClick={() => onToggle(o.id)} aria-pressed={on}
            className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[13.5px] font-semibold transition"
            style={{ borderColor: on ? 'var(--forest)' : 'var(--line)', background: on ? 'var(--forest)' : '#fff', color: on ? '#fff' : 'var(--ink)' }}>
            {on && <Check size={14} />} {o.label}
          </button>
        );
      })}
    </div>
  );
}

function SectionCard({ icon, title, subtitle, children }: { icon: React.ReactNode; title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="card">
      <div className="row" style={{ alignItems: 'flex-start', gap: 12, marginBottom: 18, flexWrap: 'nowrap' }}>
        <div style={{ width: 40, height: 40, borderRadius: 13, background: 'var(--mint)', color: 'var(--forest)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>{icon}</div>
        <div>
          <h2 style={{ fontSize: 23, margin: 0 }}>{title}</h2>
          {subtitle && <p style={{ color: 'var(--muted)', fontSize: 13.5, margin: '4px 0 0' }}>{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

export default function ProfilePage() {
  const router = useRouter();
  const [form, setForm] = useState<ProfileForm>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [fromWelcome, setFromWelcome] = useState(false);

  useEffect(() => {
    setFromWelcome(new URLSearchParams(window.location.search).get('bienvenue') === '1');
    api<{ profile: (Record<string, unknown> & { consentAIAt?: string | null; consentFaceAt?: string | null }) | null }>('/api/profile')
      .then((d) => {
        if (!d.profile) { setIsNew(true); return; }
        const p = d.profile;
        setForm({
          skinType: (p.skinType as ProfileForm['skinType']) || 'normal',
          sensitivity: (p.sensitivity as ProfileForm['sensitivity']) || 'moderate',
          concerns: (p.concerns as string[]) || [],
          goals: (p.goals as string[]) || [],
          imperfections: (p.imperfections as string[]) || [],
          habits: (p.habits as string[]) || [],
          currentProducts: (p.currentProducts as string) || '',
          preferences: (p.preferences as string[]) || [],
          knownAllergies: (p.knownAllergies as string) || '',
          pregnancy: !!p.pregnancy,
          breastfeeding: !!p.breastfeeding,
          avoidIngredients: (p.avoidIngredients as string) || '',
          notes: (p.notes as string) || '',
          consentAI: !!p.consentAIAt,
          consentFace: !!p.consentFaceAt,
        });
      })
      .catch((e) => setError(errMsg(e)))
      .finally(() => setLoading(false));
  }, []);

  function toggle(key: 'concerns' | 'goals' | 'imperfections' | 'habits' | 'preferences', id: string) {
    setSaved(false);
    setForm((f) => {
      const has = f[key].includes(id);
      if (key === 'imperfections' && id === 'none') return { ...f, imperfections: has ? [] : ['none'] };
      const next = has ? f[key].filter((x) => x !== id) : [...f[key], id];
      if (key === 'imperfections') return { ...f, imperfections: next.filter((x) => x !== 'none') };
      return { ...f, [key]: next };
    });
  }

  const completion = useMemo(() => {
    const checks = [!!form.skinType, form.concerns.length > 0, form.goals.length > 0, form.habits.length > 0];
    return Math.round((checks.filter(Boolean).length / checks.length) * 100);
  }, [form]);

  async function save(thenRoutine = false) {
    setError(''); setSaved(false); setSaving(true);
    try {
      await api('/api/profile', { method: 'PUT', body: JSON.stringify(form) });
      setSaved(true);
      setIsNew(false);
      if (thenRoutine) {
        await api('/api/routine', { method: 'POST' });
        router.push('/routine');
        router.refresh();
        return;
      }
      router.refresh();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingBlock />;

  return (
    <div>
      <PageHeader
        eyebrow="Mon compte"
        title="Profil de peau"
        subtitle="Plus votre profil est précis, plus la routine et les analyses sont pertinentes. Vous pouvez modifier ou retirer chaque information à tout moment."
        actions={isNew ? undefined : <span className="badge">Complétion {completion} %</span>}
      />
      {fromWelcome && isNew && <div style={{ marginBottom: 16 }}><Alert kind="success" title="Votre compte est prêt">Commencez par compléter votre profil, puis générez votre première routine.</Alert></div>}
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}
      {saved && <div style={{ marginBottom: 16 }}><Alert kind="success">Profil enregistré. Pensez à régénérer votre routine pour tenir compte des changements.</Alert></div>}

      <div className="stack" style={{ gap: 20 }}>
        <SectionCard icon={<UserRound size={19} />} title="Votre peau au quotidien" subtitle="Deux questions pour orienter la tolérance et les textures.">
          <div className="stack" style={{ gap: 20 }}>
            <div>
              <div className="label">Type de peau ressenti</div>
              <div className="grid sm:grid-cols-2 gap-3">
                {SKIN_TYPES.map((t) => {
                  const on = form.skinType === t.id;
                  return (
                    <button key={t.id} type="button" onClick={() => { setForm({ ...form, skinType: t.id }); setSaved(false); }} aria-pressed={on}
                      className="text-left rounded-2xl border p-4 transition"
                      style={{ borderColor: on ? 'var(--forest)' : 'var(--line)', background: on ? '#eef6f1' : '#fff', boxShadow: on ? 'inset 0 0 0 1px var(--forest)' : 'none' }}>
                      <div className="row-between" style={{ marginBottom: 3 }}>
                        <strong style={{ fontSize: 15.5 }}>{t.label}</strong>
                        {on && <span style={{ width: 20, height: 20, borderRadius: 99, background: 'var(--forest)', color: '#fff', display: 'grid', placeItems: 'center' }}><Check size={13} /></span>}
                      </div>
                      <span style={{ fontSize: 13, color: 'var(--muted)' }}>{t.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div className="label">Sensibilité de votre peau</div>
              <div className="grid sm:grid-cols-3 gap-3">
                {SENSITIVITY_LEVELS.map((s) => {
                  const on = form.sensitivity === s.id;
                  return (
                    <button key={s.id} type="button" onClick={() => { setForm({ ...form, sensitivity: s.id }); setSaved(false); }} aria-pressed={on}
                      className="text-left rounded-2xl border p-4 transition"
                      style={{ borderColor: on ? 'var(--forest)' : 'var(--line)', background: on ? '#eef6f1' : '#fff', boxShadow: on ? 'inset 0 0 0 1px var(--forest)' : 'none' }}>
                      <strong style={{ fontSize: 15 }}>{s.label}</strong>
                      <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 3 }}>{s.hint}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </SectionCard>

        <SectionCard icon={<Target size={19} />} title="Vos préoccupations et objectifs" subtitle="Choisissez ce qui compte le plus pour vous en ce moment (2 à 4 éléments suffisent).">
          <div className="stack" style={{ gap: 20 }}>
            <div>
              <div className="label">Ce qui vous préoccupe aujourd’hui</div>
              <Chips options={CONCERNS.map((c) => ({ id: c.id, label: c.label }))} selected={form.concerns} onToggle={(id) => toggle('concerns', id)} />
            </div>
            <div>
              <div className="label">Vos objectifs</div>
              <Chips options={GOALS} selected={form.goals} onToggle={(id) => toggle('goals', id)} />
            </div>
            <div>
              <div className="label">Imperfections que vous observez (facultatif)</div>
              <Chips options={IMPERFECTIONS} selected={form.imperfections} onToggle={(id) => toggle('imperfections', id)} />
            </div>
          </div>
        </SectionCard>

        <SectionCard icon={<SlidersHorizontal size={19} />} title="Habitudes, préférences et produits actuels" subtitle="Vos habitudes nuancent les conseils ; vos préférences filtrent les textures et les formules.">
          <div className="stack" style={{ gap: 20 }}>
            <div>
              <div className="label">Habitudes actuelles</div>
              <Chips options={HABIT_OPTIONS} selected={form.habits} onToggle={(id) => toggle('habits', id)} />
            </div>
            <div>
              <div className="label">Préférences de produits</div>
              <Chips options={PRODUCT_PREFERENCES} selected={form.preferences} onToggle={(id) => toggle('preferences', id)} />
            </div>
            <div>
              <label className="label" htmlFor="currentProducts">Produits que vous utilisez actuellement</label>
              <textarea id="currentProducts" className="textarea" maxLength={2000} value={form.currentProducts} onChange={(e) => { setForm({ ...form, currentProducts: e.target.value }); setSaved(false); }} placeholder="Ex. : nettoyant doux, sérum niacinamide, crème hydratante, SPF 50…" />
              <div className="hint">Texte libre, utilisé pour l’assistant IA et comme contexte général. Ne partagez pas d’informations médicales sensibles inutiles.</div>
            </div>
          </div>
        </SectionCard>

        <SectionCard icon={<HeartPulse size={19} />} title="Sécurité et précautions" subtitle="Ces informations servent à écarter les ingrédients inadaptés. Elles ne sont jamais utilisées à des fins publicitaires.">
          <div className="stack" style={{ gap: 18 }}>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="row rounded-2xl border p-4" style={{ borderColor: form.pregnancy ? 'var(--forest)' : 'var(--line)', background: form.pregnancy ? '#eef6f1' : '#fff', cursor: 'pointer', alignItems: 'flex-start', gap: 10, flexWrap: 'nowrap' }}>
                <input type="checkbox" checked={form.pregnancy} onChange={(e) => { setForm({ ...form, pregnancy: e.target.checked }); setSaved(false); }} style={{ marginTop: 3, width: 17, height: 17, accentColor: 'var(--forest)' }} />
                <span><strong style={{ display: 'block', fontSize: 14.5 }}><Baby size={15} style={{ display: 'inline', marginRight: 5 }} />Je suis enceinte</strong><span style={{ fontSize: 13, color: 'var(--muted)' }}>Les rétinoïdes seront exclus et les actifs à prudence signalés.</span></span>
              </label>
              <label className="row rounded-2xl border p-4" style={{ borderColor: form.breastfeeding ? 'var(--forest)' : 'var(--line)', background: form.breastfeeding ? '#eef6f1' : '#fff', cursor: 'pointer', alignItems: 'flex-start', gap: 10, flexWrap: 'nowrap' }}>
                <input type="checkbox" checked={form.breastfeeding} onChange={(e) => { setForm({ ...form, breastfeeding: e.target.checked }); setSaved(false); }} style={{ marginTop: 3, width: 17, height: 17, accentColor: 'var(--forest)' }} />
                <span><strong style={{ display: 'block', fontSize: 14.5 }}>J’allaite</strong><span style={{ fontSize: 13, color: 'var(--muted)' }}>Même prudence que pendant la grossesse.</span></span>
              </label>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="label" htmlFor="knownAllergies">Allergies connues (facultatif)</label>
                <input id="knownAllergies" className="input" maxLength={500} value={form.knownAllergies} onChange={(e) => { setForm({ ...form, knownAllergies: e.target.value }); setSaved(false); }} placeholder="Ex. : parfum, nickel, arachide…" />
                <div className="hint">Séparez par des virgules. BELLA ne remplace pas un bilan allergologique.</div>
              </div>
              <div>
                <label className="label" htmlFor="avoidIngredients">Ingrédients à éviter (facultatif)</label>
                <input id="avoidIngredients" className="input" maxLength={500} value={form.avoidIngredients} onChange={(e) => { setForm({ ...form, avoidIngredients: e.target.value }); setSaved(false); }} placeholder="Ex. : parfum, huile de coco, alcool denat…" />
                <div className="hint">Les formules contenant ces termes seront signalées.</div>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="notes">Notes libres à l’attention de l’assistant (facultatif)</label>
              <textarea id="notes" className="textarea" style={{ minHeight: 85 }} maxLength={2000} value={form.notes} onChange={(e) => { setForm({ ...form, notes: e.target.value }); setSaved(false); }} placeholder="Contexte utile : climat, activité, traitements en cours (sans données médicales détaillées)…" />
            </div>
          </div>
        </SectionCard>

        <SectionCard icon={<ShieldCheck size={19} />} title="Consentements" subtitle="Deux autorisations distinctes. Vous pouvez les retirer à tout moment ; les données déjà créées restent supprimables.">
          <div className="stack" style={{ gap: 12 }}>
            <label className="row rounded-2xl border p-4" style={{ borderColor: form.consentFace ? 'var(--forest)' : 'var(--line)', background: form.consentFace ? '#eef6f1' : '#fff', cursor: 'pointer', alignItems: 'flex-start', gap: 11, flexWrap: 'nowrap' }}>
              <input type="checkbox" checked={form.consentFace} onChange={(e) => { setForm({ ...form, consentFace: e.target.checked }); setSaved(false); }} style={{ marginTop: 3, width: 17, height: 17, accentColor: 'var(--forest)' }} />
              <span><strong style={{ display: 'block', fontSize: 14.5 }}>J’autorise l’analyse locale de mes photos de visage</strong><span style={{ fontSize: 13, color: 'var(--muted)' }}>Les mesures sont calculées dans mon navigateur. Les photos sont réencodées sans métadonnées, chiffrées et accessibles uniquement par moi.</span></span>
            </label>
            <label className="row rounded-2xl border p-4" style={{ borderColor: form.consentAI ? 'var(--forest)' : 'var(--line)', background: form.consentAI ? '#eef6f1' : '#fff', cursor: 'pointer', alignItems: 'flex-start', gap: 11, flexWrap: 'nowrap' }}>
              <input type="checkbox" checked={form.consentAI} onChange={(e) => { setForm({ ...form, consentAI: e.target.checked }); setSaved(false); }} style={{ marginTop: 3, width: 17, height: 17, accentColor: 'var(--forest)' }} />
              <span><strong style={{ display: 'block', fontSize: 14.5 }}>J’autorise l’assistant IA à utiliser un résumé de mon profil</strong><span style={{ fontSize: 13, color: 'var(--muted)' }}>Le fournisseur d’IA configuré sur cette instance reçoit un résumé textuel de mon profil et mes messages. Aucune photo ne lui est transmise. Sans ce consentement, l’assistant reste désactivé.</span></span>
            </label>
          </div>
        </SectionCard>

        <div className="row-between card" style={{ position: 'sticky', bottom: 14, zIndex: 5, padding: '16px 20px', boxShadow: '0 16px 40px -22px rgba(28,42,36,.35)' }}>
          <div style={{ fontSize: 13, color: 'var(--muted)', maxWidth: 460 }}>
            {isNew ? 'Premier enregistrement : votre routine pourra être générée immédiatement.' : 'Modifier votre profil désactive l’ancienne routine ; régénérez-la pour l’actualiser.'}
          </div>
          <div className="row">
            {!isNew && <Link href="/routine" className="btn btn-ghost">Voir ma routine</Link>}
            <button className="btn btn-secondary" disabled={saving} onClick={() => save(false)}>
              {saving ? <Spinner label="Enregistrement…" /> : 'Enregistrer'}
            </button>
            <button className="btn btn-primary" disabled={saving || form.goals.length === 0} onClick={() => save(true)} title={form.goals.length === 0 ? 'Choisissez au moins un objectif' : undefined}>
              {saving ? <Spinner /> : <Sparkles size={16} />} Enregistrer et générer ma routine <ArrowRight size={15} />
            </button>
          </div>
        </div>
        {(isNew || fromWelcome) && (
          <p style={{ fontSize: 12.5, color: 'var(--muted)', display: 'flex', gap: 6, alignItems: 'center' }}>
            <RotateCcw size={13} /> Vous pourrez régénérer votre routine après chaque modification de votre profil.
          </p>
        )}
      </div>
    </div>
  );
}
