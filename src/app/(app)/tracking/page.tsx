'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CalendarHeart, LineChart as LineIcon, Bell, Lock, Trash2, Pencil, Save, TrendingUp, TrendingDown, Minus, Info, ScrollText, Sparkles,
} from 'lucide-react';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend,
} from 'recharts';
import { api, errMsg, formatDateFR, todayISO, cx } from '@/lib/client';
import { Alert, Disclaimer, LoadingBlock, PageHeader, Spinner } from '@/components/ui';
import { JOURNAL_SYMPTOMS, PLAN_LIMITS, whatForPlan } from '@/lib/constants';

interface JournalEntry {
  id: string;
  entry_date: string;
  skin_feel: number | null;
  hydration: number | null;
  stress: number | null;
  sleep_hours: string | number | null;
  symptoms: string[];
  notes: string;
  created_at: string;
  updated_at: string;
}

interface FaceScan {
  id: string;
  captured_at: string;
  overall_index: number;
  indicators: Array<{ key: string; label: string; value: number }>;
  quality: { score: number };
}

interface Reminder {
  id?: string;
  kind: ReminderKind;
  time_of_day: string;
  days_of_week: number[];
  enabled: boolean;
}

type ReminderKind = 'am_routine' | 'pm_routine' | 'weekly_summary' | 'face_scan';

const REMINDER_META: Array<{ kind: ReminderKind; title: string; desc: string; defaultTime: string; defaultDays: number[] }> = [
  { kind: 'am_routine', title: 'Routine du matin', desc: 'Un rappel pour le nettoyage, les soins et la protection solaire.', defaultTime: '08:00', defaultDays: [1, 2, 3, 4, 5, 6, 7] },
  { kind: 'pm_routine', title: 'Routine du soir', desc: 'Le bon moment pour démaquiller et appliquer les soins du soir.', defaultTime: '20:30', defaultDays: [1, 2, 3, 4, 5, 6, 7] },
  { kind: 'face_scan', title: 'Scan visage mensuel', desc: 'Un rappel mensuel pour comparer vos indicateurs dans les mêmes conditions.', defaultTime: '10:00', defaultDays: [6] },
  { kind: 'weekly_summary', title: 'Résumé hebdomadaire', desc: 'Un point hebdomadaire sur vos tendances et habitudes.', defaultTime: '18:00', defaultDays: [7] },
];

const DAY_LABELS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

const SCALE_LABELS: Record<string, string[]> = {
  feel: ['Très inconfortable', 'Inconfortable', 'Moyen', 'Confortable', 'Très confortable'],
  hydra: ['Très déshydratée', 'Déshydratée', 'Moyenne', 'Bien hydratée', 'Très bien hydratée'],
  stress: ['Très faible', 'Faible', 'Moyen', 'Élevé', 'Très élevé'],
};

function Scale({ value, onChange, labels, name }: { value: number | null; onChange: (v: number | null) => void; labels: string[]; name: string }) {
  return (
    <div>
      <div className="row" style={{ gap: 6 }} role="group" aria-label={name}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" onClick={() => onChange(value === n ? null : n)} aria-pressed={value === n} aria-label={`${n} — ${labels[n - 1]}`}
            className="btn btn-sm" style={{ flex: 1, minWidth: 44, padding: '9px 6px', background: value === n ? 'var(--forest)' : '#fff', color: value === n ? '#fff' : 'var(--muted)', border: value === n ? '1px solid var(--forest)' : '1.5px solid var(--line)' }}>
            {n}
          </button>
        ))}
      </div>
      <div className="hint" style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <span>{labels[0]}</span>
        <span>{value ? labels[value - 1] : 'Non renseigné'}</span>
        <span>{labels[4]}</span>
      </div>
    </div>
  );
}

export default function TrackingPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [scans, setScans] = useState<FaceScan[]>([]);
  const [plan, setPlan] = useState<string>('free');
  const [reminders, setReminders] = useState<Record<string, { timeOfDay: string; daysOfWeek: number[]; enabled: boolean }>>({});
  const [remSaving, setRemSaving] = useState<string>('');
  const [remSaved, setRemSaved] = useState<string>('');

  // Formulaire journal
  const [entryDate, setEntryDate] = useState(todayISO());
  const [skinFeel, setSkinFeel] = useState<number | null>(null);
  const [hydration, setHydration] = useState<number | null>(null);
  const [stress, setStress] = useState<number | null>(null);
  const [sleepHours, setSleepHours] = useState('');
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [j, f, me, r] = await Promise.all([
        api<{ entries: JournalEntry[] }>('/api/journal?limit=90'),
        api<{ scans: FaceScan[] }>('/api/scan/face'),
        api<{ user: { plan: string } | null }>('/api/auth/me'),
        api<{ reminders: Reminder[] }>('/api/reminders'),
      ]);
      setEntries(j.entries || []);
      setScans(f.scans || []);
      setPlan(me.user?.plan || 'free');
      const map: Record<string, { timeOfDay: string; daysOfWeek: number[]; enabled: boolean }> = {};
      for (const m of REMINDER_META) map[m.kind] = { timeOfDay: m.defaultTime, daysOfWeek: m.defaultDays, enabled: false };
      for (const rem of r.reminders || []) map[rem.kind] = { timeOfDay: rem.time_of_day, daysOfWeek: rem.days_of_week, enabled: rem.enabled };
      setReminders(map);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  // Pré-remplit le formulaire si une entrée existe déjà pour la date choisie.
  useEffect(() => {
    const existing = entries.find((e) => e.entry_date.slice(0, 10) === entryDate);
    if (existing) {
      setSkinFeel(existing.skin_feel); setHydration(existing.hydration); setStress(existing.stress);
      setSleepHours(existing.sleep_hours !== null && existing.sleep_hours !== undefined ? String(Number(existing.sleep_hours)) : '');
      setSymptoms(existing.symptoms || []); setNotes(existing.notes || '');
      setEditingId(existing.id);
    } else {
      setEditingId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryDate, entries.length]);

  function resetFormForDate(date: string) {
    setEntryDate(date);
    const existing = entries.find((e) => e.entry_date.slice(0, 10) === date);
    if (!existing) {
      setSkinFeel(null); setHydration(null); setStress(null); setSleepHours(''); setSymptoms([]); setNotes(''); setEditingId(null);
    }
  }

  async function saveEntry(e: React.FormEvent) {
    e.preventDefault();
    setError(''); setNotice(''); setSaving(true);
    try {
      const sleepVal = sleepHours.trim() === '' ? null : Number(sleepHours.replace(',', '.'));
      await api('/api/journal', {
        method: 'POST',
        body: JSON.stringify({
          entryDate, skinFeel, hydration, stress,
          sleepHours: sleepVal !== null && Number.isFinite(sleepVal) ? sleepVal : null,
          symptoms, notes,
        }),
      });
      setNotice(`Entrée du ${formatDateFR(entryDate)} enregistrée.`);
      const j = await api<{ entries: JournalEntry[] }>('/api/journal?limit=90');
      setEntries(j.entries || []);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  }

  async function deleteEntry(id: string) {
    if (!window.confirm('Supprimer cette entrée de journal ?')) return;
    try {
      await api(`/api/journal?id=${id}`, { method: 'DELETE' });
      setEntries((prev) => prev.filter((e) => e.id !== id));
      if (editingId === id) { setSkinFeel(null); setHydration(null); setStress(null); setSleepHours(''); setSymptoms([]); setNotes(''); setEditingId(null); }
    } catch (err) {
      setError(errMsg(err));
    }
  }

  function loadEntryIntoForm(en: JournalEntry) {
    setEntryDate(en.entry_date.slice(0, 10));
    setSkinFeel(en.skin_feel); setHydration(en.hydration); setStress(en.stress);
    setSleepHours(en.sleep_hours !== null && en.sleep_hours !== undefined ? String(Number(en.sleep_hours)) : '');
    setSymptoms(en.symptoms || []); setNotes(en.notes || ''); setEditingId(en.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function saveReminder(kind: ReminderKind) {
    const r = reminders[kind];
    if (!r) return;
    if (r.daysOfWeek.length === 0) { setError('Choisissez au moins un jour pour ce rappel.'); return; }
    setRemSaving(kind); setError(''); setRemSaved('');
    try {
      await api('/api/reminders', { method: 'PUT', body: JSON.stringify({ kind, timeOfDay: r.timeOfDay, daysOfWeek: r.daysOfWeek, enabled: r.enabled }) });
      setRemSaved(kind);
      setTimeout(() => setRemSaved((v) => (v === kind ? '' : v)), 2500);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setRemSaving('');
    }
  }

  function updateReminder(kind: ReminderKind, patch: Partial<{ timeOfDay: string; daysOfWeek: number[]; enabled: boolean }>) {
    setReminders((prev) => ({ ...prev, [kind]: { ...prev[kind], ...patch } }));
    setRemSaved('');
  }

  const limits = PLAN_LIMITS[whatForPlan(plan)];
  const chartsAllowed = limits.progressCharts;
  const compareAllowed = limits.historyCompare;

  const journalChart = useMemo(
    () => [...entries].sort((a, b) => a.entry_date.localeCompare(b.entry_date)).slice(-30).map((e) => ({
      date: formatDateFR(e.entry_date, { day: '2-digit', month: '2-digit' }),
      Confort: e.skin_feel, Hydratation: e.hydration, Stress: e.stress,
    })),
    [entries],
  );

  const faceChart = useMemo(
    () => [...scans].sort((a, b) => new Date(a.captured_at).getTime() - new Date(b.captured_at).getTime()).map((s) => {
      const get = (k: string) => s.indicators?.find((i) => i.key === k)?.value ?? null;
      return {
        date: formatDateFR(s.captured_at, { day: '2-digit', month: 'short' }),
        Global: s.overall_index,
        Uniformité: get('evenness'),
        Éclat: get('radiance'),
        Confort: get('redness'),
      };
    }),
    [scans],
  );

  const comparison = useMemo(() => {
    if (scans.length < 2) return null;
    const [latest, prev] = scans; // déjà triés du plus récent au plus ancien
    const rows = (latest.indicators || []).map((i) => {
      const before = prev.indicators?.find((p) => p.key === i.key)?.value ?? null;
      return { key: i.key, label: i.label, now: i.value, before, delta: before === null ? null : i.value - before };
    });
    return { latest, prev, rows, overallDelta: latest.overall_index - prev.overall_index };
  }, [scans]);

  if (loading) return <LoadingBlock />;

  return (
    <div>
      <PageHeader
        eyebrow="Quotidien"
        title="Suivi & journal"
        subtitle="Notez comment se sent votre peau, suivez vos habitudes et observez vos scans dans le temps — sans obsession du chiffre."
        actions={<Link href="/scan/face" className="btn btn-secondary"><Sparkles size={15} /> Nouveau scan visage</Link>}
      />
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}
      {notice && <div style={{ marginBottom: 16 }}><Alert kind="success">{notice}</Alert></div>}

      <div className="grid lg:grid-cols-[1.1fr_1fr] gap-5" style={{ alignItems: 'start' }}>
        {/* ---------------- Journal du jour ---------------- */}
        <form className="card" onSubmit={saveEntry}>
          <div className="row-between" style={{ marginBottom: 14 }}>
            <div>
              <h2 style={{ fontSize: 24, margin: 0, display: 'flex', gap: 8, alignItems: 'center' }}><CalendarHeart size={21} color="var(--forest)" /> Mon journal</h2>
              <p style={{ fontSize: 13, color: 'var(--muted)', margin: '3px 0 0' }}>Une entrée par jour. Une seule question suffit pour commencer : comment se sent votre peau ?</p>
            </div>
            {editingId && <span className="badge badge-gold">Entrée existante — modification</span>}
          </div>
          <div className="stack" style={{ gap: 16 }}>
            <div>
              <label className="label" htmlFor="journal-date">Date</label>
              <input id="journal-date" type="date" className="input" max={todayISO()} value={entryDate} onChange={(e) => resetFormForDate(e.target.value)} />
            </div>
            <div>
              <div className="label">Confort de la peau aujourd’hui</div>
              <Scale value={skinFeel} onChange={setSkinFeel} labels={SCALE_LABELS.feel} name="Confort de la peau" />
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <div className="label">Sensation d’hydratation</div>
                <Scale value={hydration} onChange={setHydration} labels={SCALE_LABELS.hydra} name="Hydratation" />
              </div>
              <div>
                <div className="label">Niveau de stress perçu</div>
                <Scale value={stress} onChange={setStress} labels={SCALE_LABELS.stress} name="Stress" />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="journal-sleep">Heures de sommeil (facultatif)</label>
              <input id="journal-sleep" className="input" type="number" inputMode="decimal" min={0} max={24} step={0.5} placeholder="Ex. 7.5" value={sleepHours} onChange={(e) => setSleepHours(e.target.value)} style={{ maxWidth: 180 }} />
            </div>
            <div>
              <div className="label">Ce que vous observez (facultatif)</div>
              <div className="flex flex-wrap gap-2">
                {JOURNAL_SYMPTOMS.map((s) => {
                  const on = symptoms.includes(s);
                  return (
                    <button key={s} type="button" aria-pressed={on}
                      onClick={() => setSymptoms((prev) => on ? prev.filter((x) => x !== s) : s === 'Aucun symptôme particulier' ? ['Aucun symptôme particulier'] : [...prev.filter((x) => x !== 'Aucun symptôme particulier'), s])}
                      className="rounded-full border px-3.5 py-1.5 text-[13px] font-semibold"
                      style={{ borderColor: on ? 'var(--forest)' : 'var(--line)', background: on ? 'var(--forest)' : '#fff', color: on ? '#fff' : 'var(--ink)' }}>
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <label className="label" htmlFor="journal-notes">Notes libres (facultatif)</label>
              <textarea id="journal-notes" className="textarea" style={{ minHeight: 90 }} maxLength={2000} placeholder="Nouveau produit introduit, nuit courte, exposition au soleil, période de stress…" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <div className="row-between">
              <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Vos notes sont privées et incluses dans votre export de données.</span>
              <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? <Spinner label="Enregistrement…" /> : <><Save size={16} /> Enregistrer l’entrée</>}</button>
            </div>
          </div>
        </form>

        {/* ---------------- Rappels ---------------- */}
        <div className="stack" style={{ gap: 18 }}>
          <section className="card">
            <h2 style={{ fontSize: 24, margin: '0 0 4px', display: 'flex', gap: 8, alignItems: 'center' }}><Bell size={20} color="var(--forest)" /> Rappels</h2>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 14px' }}>
              Les rappels créent une notification dans BELLA et, lorsqu’un fournisseur e-mail est configuré sur l’instance, un e-mail. Sans fournisseur e-mail, seules les notifications in-app sont créées. Le planificateur (endpoint cron) doit être appelé toutes les 15 minutes.
            </p>
            <div className="stack" style={{ gap: 12 }}>
              {REMINDER_META.map((m) => {
                const r = reminders[m.kind] || { timeOfDay: m.defaultTime, daysOfWeek: m.defaultDays, enabled: false };
                return (
                  <div key={m.kind} style={{ border: '1px solid var(--line)', borderRadius: 16, padding: '13px 14px', background: r.enabled ? '#f5faf7' : '#fff', borderColor: r.enabled ? '#c6e0d3' : 'var(--line)' }}>
                    <div className="row-between" style={{ alignItems: 'flex-start' }}>
                      <label className="row" style={{ gap: 9, cursor: 'pointer', alignItems: 'flex-start', flexWrap: 'nowrap', flex: 1 }}>
                        <input type="checkbox" checked={r.enabled} onChange={(e) => updateReminder(m.kind, { enabled: e.target.checked })} style={{ marginTop: 4, width: 17, height: 17, accentColor: 'var(--forest)' }} />
                        <span>
                          <strong style={{ display: 'block', fontSize: 14.5 }}>{m.title}</strong>
                          <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{m.desc}</span>
                        </span>
                      </label>
                      <input type="time" className="input" aria-label={`Heure du rappel ${m.title}`} value={r.timeOfDay} onChange={(e) => updateReminder(m.kind, { timeOfDay: e.target.value })} style={{ width: 112, padding: '7px 9px', fontSize: 13.5 }} />
                    </div>
                    <div className="row-between" style={{ marginTop: 10 }}>
                      <div className="row" style={{ gap: 5 }} role="group" aria-label={`Jours du rappel ${m.title}`}>
                        {DAY_LABELS.map((d, idx) => {
                          const day = idx + 1;
                          const on = r.daysOfWeek.includes(day);
                          return (
                            <button key={day} type="button" aria-pressed={on} aria-label={`Jour ${day}`} onClick={() => updateReminder(m.kind, { daysOfWeek: on ? r.daysOfWeek.filter((x) => x !== day) : [...r.daysOfWeek, day].sort((a, b) => a - b) })}
                              style={{ width: 30, height: 30, borderRadius: 9, border: '1px solid ' + (on ? 'var(--forest)' : 'var(--line)'), background: on ? 'var(--forest)' : '#fff', color: on ? '#fff' : 'var(--muted)', fontSize: 12, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>{d}</button>
                          );
                        })}
                      </div>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => saveReminder(m.kind)} disabled={remSaving === m.kind}>
                        {remSaving === m.kind ? <Spinner /> : remSaved === m.kind ? 'Enregistré ✓' : 'Enregistrer'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="card" style={{ background: 'var(--bg)' }}>
            <h3 style={{ fontSize: 17, margin: '0 0 8px', display: 'flex', gap: 7, alignItems: 'center' }}><Info size={16} /> Honnêteté des courbes</h3>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: 0, lineHeight: 1.6 }}>
              Le journal est déclaratif : il reflète votre ressenti, pas une mesure clinique. Les scans visage dépendent fortement de la lumière et de l’appareil. Une variation d’un scan à l’autre n’est pas nécessairement un changement de peau. Regardez la tendance sur plusieurs semaines, pas la dernière valeur.
            </p>
          </section>
        </div>
      </div>

      {/* ---------------- Graphiques ---------------- */}
      <section style={{ marginTop: 26 }}>
        <div className="row-between" style={{ marginBottom: 14 }}>
          <div>
            <h2 style={{ fontSize: 27, margin: 0, display: 'flex', gap: 8, alignItems: 'center' }}><LineIcon size={23} color="var(--forest)" /> Tendances</h2>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: '4px 0 0' }}>Graphiques interactifs sur vos données réelles.</p>
          </div>
          {!chartsAllowed && <span className="badge badge-gold"><Lock size={12} /> Inclus dans les plans Plus et Pro</span>}
        </div>

        <div className="grid lg:grid-cols-2 gap-5">
          <div className="card" style={{ position: 'relative', overflow: 'hidden' }}>
            <h3 style={{ fontSize: 21, margin: '0 0 2px' }}>Journal — 30 derniers relevés</h3>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 10px' }}>Confort, hydratation et stress (1 à 5).</p>
            {entries.length === 0 ? (
              <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>Enregistrez une première entrée de journal pour voir apparaître la courbe.</p>
            ) : !chartsAllowed ? (
              <>
                <div style={{ filter: 'blur(5px)', opacity: .55, pointerEvents: 'none', userSelect: 'none' }} aria-hidden="true">
                  {[62, 70, 66, 78, 74, 82, 80, 86].map((h, i) => <div key={i} style={{ display: 'inline-block', width: '11%', marginRight: '1.5%', height: h * 1.7, background: 'linear-gradient(180deg, var(--forest-2), var(--mint))', borderRadius: '8px 8px 2px 2px', verticalAlign: 'bottom' }} />)}
                </div>
                <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(255,253,249,.55)', padding: 20, textAlign: 'center' }}>
                  <div>
                    <Lock size={26} color="#8a6417" />
                    <div style={{ fontWeight: 800, margin: '8px 0 6px' }}>Graphiques avancés — plans Plus et Pro</div>
                    <Link href="/billing" className="btn btn-primary btn-sm">Voir les plans</Link>
                  </div>
                </div>
              </>
            ) : (
              <div style={{ width: '100%', height: 260 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={journalChart} margin={{ top: 8, right: 12, left: -22, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#ece6da" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#5f6d66' }} />
                    <YAxis domain={[1, 5]} ticks={[1, 2, 3, 4, 5]} tick={{ fontSize: 11, fill: '#5f6d66' }} />
                    <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e6dfd2', fontSize: 12.5 }} />
                    <Legend wrapperStyle={{ fontSize: 12.5 }} />
                    <Line type="monotone" dataKey="Confort" stroke="#1f5c4a" strokeWidth={2.5} connectNulls dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="Hydratation" stroke="#2f7a64" strokeWidth={2} strokeDasharray="5 4" connectNulls dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="Stress" stroke="#e9785b" strokeWidth={2} connectNulls dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="card" style={{ position: 'relative', overflow: 'hidden' }}>
            <h3 style={{ fontSize: 21, margin: '0 0 2px' }}>Scan visage — évolution des indices</h3>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 10px' }}>Indice global et trois indicateurs clés, dans l’ordre chronologique.</p>
            {scans.length === 0 ? (
              <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>Aucun scan visage enregistré. <Link href="/scan/face" style={{ color: 'var(--forest)', fontWeight: 700 }}>Faire un premier scan</Link></p>
            ) : !chartsAllowed ? (
              <>
                <div style={{ filter: 'blur(5px)', opacity: .55, pointerEvents: 'none', userSelect: 'none', height: 200, display: 'flex', alignItems: 'flex-end', gap: 8 }} aria-hidden="true">
                  {[54, 66, 61, 72, 68, 78].map((h, i) => <div key={i} style={{ flex: 1, height: h * 2.4, background: 'linear-gradient(180deg, var(--clay), var(--clay-soft))', borderRadius: '8px 8px 2px 2px' }} />)}
                </div>
                <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(255,253,249,.55)', padding: 20, textAlign: 'center' }}>
                  <div>
                    <Lock size={26} color="#8a6417" />
                    <div style={{ fontWeight: 800, margin: '8px 0 6px' }}>Graphiques avancés — plans Plus et Pro</div>
                    <Link href="/billing" className="btn btn-primary btn-sm">Voir les plans</Link>
                  </div>
                </div>
              </>
            ) : (
              <div style={{ width: '100%', height: 260 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={faceChart} margin={{ top: 8, right: 12, left: -22, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#ece6da" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#5f6d66' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#5f6d66' }} />
                    <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e6dfd2', fontSize: 12.5 }} />
                    <Legend wrapperStyle={{ fontSize: 12.5 }} />
                    <Line type="monotone" dataKey="Global" stroke="#1c2a24" strokeWidth={2.5} connectNulls dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="Uniformité" stroke="#1f5c4a" strokeWidth={1.8} connectNulls dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="Éclat" stroke="#b8862b" strokeWidth={1.8} connectNulls dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="Confort" stroke="#e9785b" strokeWidth={1.8} connectNulls dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ---------------- Comparaison des scans ---------------- */}
      <section style={{ marginTop: 24 }}>
        <div className="card">
          <div className="row-between" style={{ marginBottom: 10 }}>
            <div>
              <h3 style={{ fontSize: 21, margin: 0, display: 'flex', gap: 8, alignItems: 'center' }}><TrendingUp size={19} color="var(--forest)" /> Comparaison des deux derniers scans</h3>
              <p style={{ fontSize: 13, color: 'var(--muted)', margin: '3px 0 0' }}>Écart entre votre dernier scan et le précédent, indicateur par indicateur.</p>
            </div>
            {!compareAllowed && <span className="badge badge-gold"><Lock size={12} /> Plan Plus / Pro</span>}
          </div>
          {!compareAllowed ? (
            <div style={{ background: 'var(--bg)', borderRadius: 16, padding: 18, textAlign: 'center' }}>
              <p style={{ fontSize: 14, color: 'var(--muted)', margin: '0 0 10px' }}>La comparaison avant/après entre scans est incluse dans les plans Plus et Pro. Vos scans restent bien sûr conservés.</p>
              <Link href="/billing" className="btn btn-primary btn-sm">Découvrir les plans</Link>
            </div>
          ) : !comparison ? (
            <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>Il faut au moins deux scans enregistrés pour comparer. Réalisez un scan par mois, dans des conditions similaires.</p>
          ) : (
            <>
              <div className="row" style={{ gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
                <span className="badge badge-muted">Précédent : {formatDateFR(comparison.prev.captured_at)}</span>
                <span className="badge">Dernier : {formatDateFR(comparison.latest.captured_at)}</span>
                <span className={comparison.overallDelta > 0 ? 'badge' : comparison.overallDelta < 0 ? 'badge badge-clay' : 'badge badge-muted'}>
                  Indice global : {comparison.overallDelta > 0 ? '+' : ''}{comparison.overallDelta} pt{Math.abs(comparison.overallDelta) > 1 ? 's' : ''}
                </span>
              </div>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Indicateur</th><th>Précédent</th><th>Dernier</th><th>Écart</th></tr></thead>
                  <tbody>
                    {comparison.rows.map((r) => (
                      <tr key={r.key}>
                        <td style={{ fontWeight: 600 }}>{r.label}</td>
                        <td>{r.before ?? '—'}</td>
                        <td style={{ fontWeight: 700 }}>{r.now}</td>
                        <td>
                          {r.delta === null ? '—' : (
                            <span className="row" style={{ gap: 4, color: r.delta > 0 ? 'var(--forest)' : r.delta < 0 ? 'var(--danger)' : 'var(--muted)', fontWeight: 700 }}>
                              {r.delta > 0 ? <TrendingUp size={14} /> : r.delta < 0 ? <TrendingDown size={14} /> : <Minus size={14} />} {r.delta > 0 ? '+' : ''}{r.delta}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '10px 0 0' }}>
                <Info size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
                Un écart de quelques points peut venir de la lumière, de l’angle ou du maquillage. Interprétez les variations supérieures à la marge d’erreur de la photo (qualité {comparison.latest.quality?.score}/100 et {comparison.prev.quality?.score}/100).
              </p>
            </>
          )}
        </div>
      </section>

      {/* ---------------- Historique du journal ---------------- */}
      <section style={{ marginTop: 24 }}>
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h2 style={{ fontSize: 25, margin: 0, display: 'flex', gap: 8, alignItems: 'center' }}><ScrollText size={21} color="var(--forest)" /> Historique du journal</h2>
          <span style={{ fontSize: 13, color: 'var(--muted)' }}>{entries.length} entrée{entries.length > 1 ? 's' : ''}</span>
        </div>
        {entries.length === 0 ? (
          <div className="card" style={{ fontSize: 14, color: 'var(--muted)' }}>Aucune entrée de journal pour le moment. Le formulaire ci-dessus crée votre première entrée.</div>
        ) : (
          <div className="card" style={{ padding: '8px 18px' }}>
            {entries.slice(0, 30).map((en) => (
              <div key={en.id} className="row-between" style={{ padding: '13px 0', borderBottom: '1px solid #f0ebe1', alignItems: 'flex-start' }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="row" style={{ gap: 8, marginBottom: 4 }}>
                    <strong style={{ fontSize: 14.5 }}>{formatDateFR(en.entry_date.slice(0, 10))}</strong>
                    {en.skin_feel !== null && <span className="badge">Confort {en.skin_feel}/5</span>}
                    {en.hydration !== null && <span className="badge badge-muted">Hydratation {en.hydration}/5</span>}
                    {en.stress !== null && <span className="badge badge-gold">Stress {en.stress}/5</span>}
                    {en.sleep_hours !== null && <span className="badge badge-muted">{Number(en.sleep_hours)} h de sommeil</span>}
                  </div>
                  {en.symptoms.length > 0 && <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Observations : {en.symptoms.join(', ')}</div>}
                  {en.notes && <div style={{ fontSize: 13.5, color: '#3d4b45', marginTop: 3 }}>{en.notes}</div>}
                </div>
                <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => loadEntryIntoForm(en)} aria-label={`Modifier l’entrée du ${formatDateFR(en.entry_date.slice(0, 10))}`}><Pencil size={14} /> Modifier</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => deleteEntry(en.id)} style={{ color: 'var(--danger)' }} aria-label={`Supprimer l’entrée du ${formatDateFR(en.entry_date.slice(0, 10))}`}><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <Disclaimer>
        Le journal est un outil d’observation personnelle. Les indices et graphiques sont indicatifs, non médicaux, et ne permettent pas de diagnostiquer ou de suivre une maladie de la peau. En cas de symptôme persistant ou inquiétant, consultez un professionnel de santé.
      </Disclaimer>
    </div>
  );
}
