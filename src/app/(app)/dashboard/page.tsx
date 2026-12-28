'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  Camera, ScanBarcode, Apple, MessageCircle, ArrowRight, Sparkles, CalendarHeart, Bell,
  CheckCircle2, Circle, UserRound, TrendingUp, Sun, Moon, Lock, LineChart as LineIcon,
} from 'lucide-react';
import { api, errMsg, formatDateFR, todayISO } from '@/lib/client';
import { Alert, LoadingBlock, PageHeader, ScoreRing } from '@/components/ui';
import { RecommendationsPanel } from '@/components/RecommendationsPanel';
import { ScanPortrait } from '@/components/ScanPortrait';

interface RoutineStep { key: string; title: string; productName: string; brand: string; period: 'am' | 'pm'; frequency?: string; }
interface DashData {
  user: { name: string; planLabel: string; role: string };
  profile: { skinType: string; goals: string[]; updatedAt?: string } | null;
  planLimits: { progressCharts: boolean; faceScansPerMonth: number };
  usage: Record<string, { used: number; limit: number }>;
  routine: { id: string; name: string; am_steps: RoutineStep[]; pm_steps: RoutineStep[]; created_at: string } | null;
  logsToday: Array<{ period: string; step_key: string }>;
  latestFace: { id: string; thumbUrl: string | null; captured_at: string; overall_index: number; summary: { headline?: string } } | null;
  recentCosmetic: Array<{ id: string; product_snapshot: { name?: string; brand?: string }; score: number; created_at: string }>;
  recentFood: Array<{ id: string; product_snapshot: { name?: string; brand?: string }; score: number; analysis: { grade?: string }; created_at: string }>;
  journal: Array<{ entry_date: string; skin_feel: number | null; hydration: number | null; stress: number | null; sleep_hours: string | null; symptoms: string[] }>;
  unreadNotifications: number;
  notifications: Array<{ id: string; title: string; body: string; link: string | null; created_at: string }>;
}

const skinLabels: Record<string, string> = { dry: 'sèche', oily: 'grasse', combination: 'mixte', normal: 'normale' };
const usageLabels: Record<string, string> = { face_scan: 'Scans visage (30 j)', cosmetic_scan: 'Scans cosmétiques (jour)', food_scan: 'Scans alimentaires (jour)', assistant_message: 'Messages IA (jour)' };

export default function DashboardPage() {
  const [data, setData] = useState<DashData | null>(null);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [localLogs, setLocalLogs] = useState<Array<{ period: string; step_key: string }>>([]);

  const load = useCallback(async () => {
    try {
      const d = await api<DashData>('/api/dashboard');
      setData(d);
      setLocalLogs(d.logsToday);
    } catch (e) { setError(errMsg(e)); }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function toggleStep(period: 'am' | 'pm', stepKey: string) {
    if (!data || busyKey) return;
    const done = localLogs.some((l) => l.period === period && l.step_key === stepKey);
    setBusyKey(period + stepKey);
    try {
      await api('/api/routine/logs', { method: 'POST', body: JSON.stringify({ logDate: todayISO(), period, stepKey, completed: !done }) });
      setLocalLogs((prev) => done ? prev.filter((l) => !(l.period === period && l.step_key === stepKey)) : [...prev, { period, step_key: stepKey }]);
    } catch (e) { setError(errMsg(e)); } finally { setBusyKey(''); }
  }

  async function markAllRead() {
    try {
      await api('/api/notifications', { method: 'PATCH', body: JSON.stringify({ all: true }) });
      await load();
    } catch (e) { setError(errMsg(e)); }
  }

  if (error && !data) return <Alert kind="danger">{error}</Alert>;
  if (!data) return <LoadingBlock />;

  const amSteps = data.routine?.am_steps || [];
  const pmSteps = data.routine?.pm_steps || [];
  const totalSteps = amSteps.length + pmSteps.length;
  const doneSteps = localLogs.length;
  const pct = totalSteps ? Math.round((doneSteps / totalSteps) * 100) : 0;

  return (
    <div>
      <PageHeader
        eyebrow="Vue d’ensemble"
        title={`Bonjour ${data.user.name?.split(' ')[0] || ''} 👋`}
        subtitle="Votre espace peau en un coup d’œil : routine du jour, derniers scans et tendances."
        actions={<Link href="/assistant" className="btn btn-primary"><MessageCircle size={16} /> Demander à l’assistant</Link>}
      />
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}

      {!data.profile && (
        <div style={{ marginBottom: 20 }}>
          <Alert kind="warning" title="Première étape : votre profil de peau">
            Renseignez votre type de peau et vos objectifs pour débloquer la routine personnalisée, les analyses adaptées et l’assistant IA. <Link href="/profile" style={{ fontWeight: 800, textDecoration: 'underline' }}>Compléter mon profil →</Link>
          </Alert>
        </div>
      )}

      <div className="grid-4" style={{ marginBottom: 20 }}>
        {[
          { label: 'Profil de peau', value: data.profile ? `Peau ${skinLabels[data.profile.skinType] || data.profile.skinType}` : 'À compléter', icon: UserRound, href: '/profile', tone: 'var(--mint)' },
          { label: 'Routine du jour', value: totalSteps ? `${doneSteps}/${totalSteps} étapes` : 'À générer', icon: Sparkles, href: '/routine', tone: 'var(--gold-soft)' },
          { label: 'Dernier scan visage', value: data.latestFace ? `Indice ${data.latestFace.overall_index}/100` : 'Aucun scan', icon: Camera, href: '/scan/face', tone: 'var(--clay-soft)' },
          { label: 'Journal', value: data.journal.length ? `${data.journal.length} jour${data.journal.length > 1 ? 's' : ''} récents` : 'À commencer', icon: CalendarHeart, href: '/tracking', tone: 'var(--mint)' },
        ].map((c) => (
          <Link key={c.label} href={c.href} className="card card-hover no-underline" style={{ padding: 20, display: 'block' }}>
            <div className="row-between" style={{ marginBottom: 12 }}>
              <span style={{ width: 38, height: 38, borderRadius: 12, background: c.tone, display: 'grid', placeItems: 'center', color: 'var(--forest-dark)' }}><c.icon size={18} /></span>
              <ArrowRight size={16} color="var(--muted)" />
            </div>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>{c.label}</div>
            <div className="font-display" style={{ fontSize: 24, marginTop: 3 }}>{c.value}</div>
          </Link>
        ))}
      </div>

      <div className="grid lg:grid-cols-[1.45fr_1fr] gap-5" style={{ alignItems: 'start' }}>
        <div className="stack" style={{ gap: 20 }}>
          <section className="card">
            <div className="row-between" style={{ marginBottom: 14 }}>
              <div>
                <h2 style={{ fontSize: 25, margin: 0 }}>Votre routine aujourd’hui</h2>
                <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: 13.5 }}>{data.routine ? `${doneSteps} étape${doneSteps > 1 ? 's' : ''} sur ${totalSteps} cochée${doneSteps > 1 ? 's' : ''}` : 'Aucune routine active pour le moment.'}</p>
              </div>
              <Link href="/routine" className="btn btn-secondary btn-sm">Ouvrir la routine <ArrowRight size={14} /></Link>
            </div>
            {!data.routine ? (
              <div style={{ background: 'var(--bg)', borderRadius: 18, padding: 22, textAlign: 'center' }}>
                <p style={{ margin: '0 0 12px', color: 'var(--muted)', fontSize: 14.5 }}>Générez une routine matin et soir adaptée à votre profil en un clic.</p>
                <Link href="/routine" className="btn btn-primary btn-sm"><Sparkles size={15} /> Générer ma routine</Link>
              </div>
            ) : (
              <>
                <div style={{ height: 8, borderRadius: 99, background: '#ece6da', overflow: 'hidden', marginBottom: 16 }}>
                  <div style={{ height: '100%', width: `${pct}%`, background: 'var(--forest)', borderRadius: 99, transition: 'width .3s' }} />
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  {[{ period: 'am' as const, title: 'Matin', icon: Sun, steps: amSteps }, { period: 'pm' as const, title: 'Soir', icon: Moon, steps: pmSteps }].map((grp) => (
                    <div key={grp.period}>
                      <div className="row" style={{ gap: 7, fontWeight: 800, fontSize: 13.5, marginBottom: 8, color: grp.period === 'am' ? '#8a6417' : 'var(--forest)' }}>
                        <grp.icon size={16} /> {grp.title}
                      </div>
                      <div className="stack" style={{ gap: 7 }}>
                        {grp.steps.map((s) => {
                          const done = localLogs.some((l) => l.period === grp.period && l.step_key === s.key);
                          return (
                            <button key={s.key} type="button" onClick={() => toggleStep(grp.period, s.key)} disabled={busyKey === grp.period + s.key}
                              className={`check-row w-full text-left ${done ? 'done' : ''}`} style={{ cursor: 'pointer', padding: '9px 11px', fontFamily: 'inherit' }} aria-pressed={done}>
                              {done ? <CheckCircle2 size={19} color="var(--forest)" style={{ flexShrink: 0, marginTop: 2 }} /> : <Circle size={19} color="#b9b1a4" style={{ flexShrink: 0, marginTop: 2 }} />}
                              <span style={{ minWidth: 0 }}>
                                <span className="check-title" style={{ display: 'block', fontSize: 13.5, fontWeight: 700 }}>{s.title}</span>
                                <span style={{ fontSize: 12, color: 'var(--muted)' }}>{s.brand} · {s.productName}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          <section className="card">
            <div className="row-between" style={{ marginBottom: 12 }}>
              <div>
                <h2 style={{ fontSize: 25, margin: 0 }}>Vos tendances récentes</h2>
                <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: 13.5 }}>Confort de la peau sur les 14 derniers jours (journal).</p>
              </div>
              <Link href="/tracking" className="btn btn-secondary btn-sm"><LineIcon size={14} /> Ouvrir le suivi</Link>
            </div>
            {!data.planLimits.progressCharts && (
              <div style={{ marginBottom: 12 }}>
                <Alert kind="info"><span className="inline-flex items-center gap-1.5"><Lock size={14} /> Les graphiques avancés sont inclus dans les plans Plus et Pro. Voici un aperçu simplifié de vos données.</span></Alert>
              </div>
            )}
            {data.journal.length === 0 ? (
              <p style={{ color: 'var(--muted)', fontSize: 14 }}>Aucune entrée de journal pour l’instant. Notez comment se sent votre peau aujourd’hui pour commencer à voir des tendances.</p>
            ) : (
              <div className="flex items-end gap-1.5" style={{ height: 110, paddingTop: 8 }} aria-label="Aperçu du confort cutané">
                {data.journal.map((j) => (
                  <div key={j.entry_date} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, minWidth: 0 }} title={`${formatDateFR(j.entry_date)} — confort ${j.skin_feel ?? '—'}/5`}>
                    <div style={{ width: '100%', maxWidth: 28, height: `${((j.skin_feel || 0) / 5) * 80}px`, minHeight: 4, borderRadius: '7px 7px 3px 3px', background: j.skin_feel && j.skin_feel >= 4 ? 'var(--forest-2)' : j.skin_feel === 3 ? 'var(--gold)' : 'var(--clay)', opacity: .9 }} />
                    <span style={{ fontSize: 10, color: 'var(--muted)' }}>{j.entry_date.slice(8, 10)}</span>
                  </div>
                ))}
              </div>
            )}
            {data.journal.length > 0 && (
              <div className="row" style={{ marginTop: 12, gap: 14, fontSize: 12, color: 'var(--muted)' }}>
                <span className="row" style={{ gap: 5 }}><i style={{ width: 9, height: 9, borderRadius: 99, background: 'var(--forest-2)', display: 'inline-block' }} /> Confort ≥ 4/5</span>
                <span className="row" style={{ gap: 5 }}><i style={{ width: 9, height: 9, borderRadius: 99, background: 'var(--gold)', display: 'inline-block' }} /> 3/5</span>
                <span className="row" style={{ gap: 5 }}><i style={{ width: 9, height: 9, borderRadius: 99, background: 'var(--clay)', display: 'inline-block' }} /> ≤ 2/5</span>
              </div>
            )}
          </section>

          <section className="card">
            <h2 style={{ fontSize: 25, margin: '0 0 12px' }}>Dernières analyses</h2>
            <div className="grid sm:grid-cols-2 gap-5">
              <div>
                <div style={{ fontSize: 12, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.07em', color: 'var(--muted)', marginBottom: 8 }}>Cosmétiques</div>
                {data.recentCosmetic.length === 0 ? <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>Aucune analyse cosmétique. <Link href="/scan/cosmetic" style={{ color: 'var(--forest)', fontWeight: 700 }}>Scanner un produit</Link></p> : (
                  <div className="stack" style={{ gap: 8 }}>
                    {data.recentCosmetic.map((s) => (
                      <div key={s.id} className="row-between" style={{ padding: '9px 0', borderBottom: '1px solid #f0ebe1' }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.product_snapshot?.brand} · {s.product_snapshot?.name}</div>
                          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{formatDateFR(s.created_at)}</div>
                        </div>
                        <span className="badge">{s.score}/100</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <div style={{ fontSize: 12, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.07em', color: 'var(--muted)', marginBottom: 8 }}>Aliments</div>
                {data.recentFood.length === 0 ? <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>Aucune analyse alimentaire. <Link href="/scan/food" style={{ color: 'var(--forest)', fontWeight: 700 }}>Scanner un code-barres</Link></p> : (
                  <div className="stack" style={{ gap: 8 }}>
                    {data.recentFood.map((s) => (
                      <div key={s.id} className="row-between" style={{ padding: '9px 0', borderBottom: '1px solid #f0ebe1' }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.product_snapshot?.brand} · {s.product_snapshot?.name}</div>
                          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{formatDateFR(s.created_at)}</div>
                        </div>
                        <span className="badge badge-gold">{s.score}/100</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        <div className="stack" style={{ gap: 20 }}>
          <section className="card" style={{ textAlign: 'center' }}>
            <div className="row-between" style={{ textAlign: 'left', marginBottom: 8 }}>
              <div>
                <h2 style={{ fontSize: 22, margin: 0 }}>Dernier scan visage</h2>
                <p style={{ margin: '3px 0 0', color: 'var(--muted)', fontSize: 13 }}>{data.latestFace ? formatDateFR(data.latestFace.captured_at) : 'Mettez à jour votre suivi'}</p>
              </div>
              <Camera size={19} color="var(--forest)" />
            </div>
            {data.latestFace ? (
              <>
                <div style={{ display: 'flex', justifyContent: 'center', margin: '10px 0 8px' }}><ScoreRing value={data.latestFace.overall_index} size={132} label="Indice global" /></div>
                <div style={{ fontSize: 14, fontWeight: 700 }}>Indice global indicatif</div>
                <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '4px 0 14px' }}>{data.latestFace.summary?.headline || 'Indicateurs esthétiques, non médicaux.'}</p>
                <Link href="/scan/face" className="btn btn-secondary btn-sm">Voir mes scans</Link>
              </>
            ) : (
              <>
                <ScanPortrait variant="inline" />
                <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>Réalisez une photo de face, bien éclairée, pour obtenir vos premiers indices explicables. L’illustration ci-dessus montre le principe du scan, pas vos mesures.</p>
                <Link href="/scan/face" className="btn btn-primary btn-sm"><Camera size={15} /> Faire mon premier scan</Link>
              </>
            )}
            <p style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 12, marginBottom: 0 }}>Indicateurs esthétiques indicatifs — pas un diagnostic médical.</p>
          </section>

          <section className="card">
            <h2 style={{ fontSize: 22, margin: '0 0 12px' }}>Quotas du plan {data.user.planLabel}</h2>
            <div className="stack" style={{ gap: 11 }}>
              {Object.entries(usageLabels).map(([key, label]) => {
                const u = data.usage[key];
                if (!u) return null;
                const p = Math.min(100, Math.round((u.used / u.limit) * 100));
                return (
                  <div key={key}>
                    <div className="row-between" style={{ fontSize: 13, marginBottom: 4, gap: 6 }}>
                      <span style={{ fontWeight: 600 }}>{label}</span>
                      <span style={{ color: p >= 100 ? 'var(--danger)' : 'var(--muted)', fontWeight: 700 }}>{u.used}/{u.limit}</span>
                    </div>
                    <div style={{ height: 6, borderRadius: 99, background: '#ece6da', overflow: 'hidden' }}><div style={{ width: `${p}%`, height: '100%', background: p >= 100 ? 'var(--danger)' : 'var(--forest-2)' }} /></div>
                  </div>
                );
              })}
            </div>
            <Link href="/billing" className="btn btn-secondary btn-sm" style={{ width: '100%', marginTop: 14 }}><TrendingUp size={15} /> Gérer mon abonnement</Link>
          </section>

          <section className="card">
            <div className="row-between" style={{ marginBottom: 10 }}>
              <h2 style={{ fontSize: 22, margin: 0 }}><Bell size={17} style={{ display: 'inline', marginRight: 6, verticalAlign: '-2px' }} />Notifications</h2>
              {data.unreadNotifications > 0 && <button className="btn btn-ghost btn-sm" onClick={markAllRead}>Tout marquer lu</button>}
            </div>
            {data.notifications.length === 0 ? <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>Aucune notification pour le moment.</p> : (
              <div className="stack" style={{ gap: 10 }}>
                {data.notifications.map((n) => (
                  <div key={n.id} style={{ padding: '10px 12px', borderRadius: 14, background: 'var(--bg)' }}>
                    <div style={{ fontSize: 13.5, fontWeight: 800 }}>{n.title}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{n.body}</div>
                    {n.link && <Link href={n.link} style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--forest)' }}>Ouvrir →</Link>}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card" style={{ background: 'linear-gradient(145deg, #1f5c4a, #173f34)', color: '#fff', border: 'none' }}>
            <h2 style={{ fontSize: 23, margin: '0 0 6px', color: '#fff' }}>Un doute sur un produit ?</h2>
            <p style={{ fontSize: 13.5, color: 'rgba(255,255,255,.78)', marginBottom: 14 }}>Scannez un code-barres cosmétique ou une liste INCI pour voir si la formule correspond à votre profil.</p>
            <div className="row" style={{ gap: 8 }}>
              <Link href="/scan/cosmetic" className="btn btn-clay btn-sm"><ScanBarcode size={15} /> Scanner</Link>
              <Link href="/scan/food" className="btn btn-sm" style={{ background: 'rgba(255,255,255,.12)', color: '#fff' }}><Apple size={15} /> Aliment</Link>
            </div>
          </section>
        </div>
      </div>

      <div style={{ marginTop: 20 }}>
        <RecommendationsPanel compact title="Recommandations pour vous" />
      </div>
    </div>
  );
}
