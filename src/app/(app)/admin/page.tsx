'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ShieldCheck, Users, Camera, ScanBarcode, Apple, MessageCircle, NotebookPen, Activity, Server, CreditCard, Lock, UserX, UserCheck, ShieldAlert, RefreshCw,
} from 'lucide-react';
import { api, errMsg, formatDateFR, formatDateTimeFR } from '@/lib/client';
import { Alert, LoadingBlock, PageHeader, Spinner } from '@/components/ui';

interface AdminOverview {
  users: { total: string; new7: string; active7: string };
  counts: { cosmetics: string; food: string; face: string; messages: string; journal: string };
  plans: Array<{ plan: string; n: number }>;
  usersList: Array<{
    id: string; email: string; name: string; role: 'user' | 'admin'; email_verified: boolean; disabled_at: string | null;
    last_login_at: string | null; created_at: string; plan: string; subscription_status: string | null;
  }>;
  auditLogs: Array<{ id: string; action: string; entity_type: string | null; entity_id: string | null; metadata: Record<string, unknown> | null; created_at: string; actor_email: string | null }>;
  emails: Array<{ status: string; n: number }>;
  recentErrors: Array<{ day: string; n: number }>;
  avgCosmeticScore: number | null;
  config: { aiProvider: string; aiAvailable: boolean; billingConfigured: boolean; billingTestMode: boolean; billingWebhookConfigured: boolean };
}

const PLAN_NAMES: Record<string, string> = { free: 'Découverte', plus: 'Plus', pro: 'Pro' };

export default function AdminPage() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [selfId, setSelfId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const d = await api<AdminOverview>('/api/admin/overview');
      setData(d);
    } catch (e) {
      const msg = errMsg(e);
      if (msg.toLowerCase().includes('administrateur')) setForbidden(true); else setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    api<{ user: { id: string } | null }>('/api/auth/me').then((d) => setSelfId(d.user?.id || null)).catch(() => undefined);
    load();
  }, [load]);

  async function patchUser(id: string, patch: { disabled?: boolean; role?: 'user' | 'admin' }, label: string) {
    if (!window.confirm(`${label} ?`)) return;
    setBusyId(id); setError('');
    try {
      await api(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      await load();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusyId('');
    }
  }

  if (loading) return <LoadingBlock />;

  if (forbidden) {
    return (
      <div>
        <PageHeader eyebrow="Administration" title="Espace réservé" />
        <div className="card" style={{ textAlign: 'center', padding: '40px 24px' }}>
          <div style={{ width: 60, height: 60, borderRadius: 18, background: 'var(--danger-soft)', display: 'grid', placeItems: 'center', margin: '0 auto 12px' }}><Lock size={26} color="var(--danger)" /></div>
          <h2 style={{ fontSize: 23, margin: '0 0 6px' }}>Accès administrateur requis</h2>
          <p style={{ color: 'var(--muted)', fontSize: 14.5, maxWidth: 480, margin: '0 auto 16px' }}>Cette page est réservée aux comptes ayant le rôle administrateur. Le contrôle est effectué côté serveur sur chaque requête ; masquer ce lien ne suffirait pas.</p>
          <Link href="/dashboard" className="btn btn-primary">Retour à mon espace</Link>
        </div>
      </div>
    );
  }

  if (!data) return <div><Alert kind="danger">{error || 'Impossible de charger les données d’administration.'}</Alert></div>;

  const stats = [
    { label: 'Utilisateurs inscrits', value: data.users.total, icon: Users, sub: `${data.users.new7} nouveaux sur 7 jours` },
    { label: 'Actifs (connexion 7 j)', value: data.users.active7, icon: Activity, sub: 'Connexions récentes' },
    { label: 'Scans visage', value: data.counts.face, icon: Camera, sub: 'Total enregistré' },
    { label: 'Scans cosmétiques', value: data.counts.cosmetics, icon: ScanBarcode, sub: data.avgCosmeticScore !== null ? `Score moyen ${data.avgCosmeticScore}/100` : 'Aucun score' },
    { label: 'Scans alimentaires', value: data.counts.food, icon: Apple, sub: 'Open Food Facts' },
    { label: 'Réponses assistant', value: data.counts.messages, icon: MessageCircle, sub: 'Toutes conversations' },
    { label: 'Entrées de journal', value: data.counts.journal, icon: NotebookPen, sub: 'Tous utilisateurs' },
  ];
  const maxDay = Math.max(1, ...data.recentErrors.map((d) => d.n));

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Tableau de bord administrateur"
        subtitle="Vue agrégée de la plateforme, gestion des comptes et journal d’audit. Aucun contenu de photo, de message privé ou de journal intime n’est affiché ici."
        actions={<button className="btn btn-secondary" onClick={() => { setLoading(true); load(); }}><RefreshCw size={15} /> Actualiser</button>}
      />
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}

      <div className="grid-4" style={{ marginBottom: 18 }}>
        {stats.slice(0, 4).map((s) => (
          <div key={s.label} className="card" style={{ padding: 18 }}>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <span style={{ width: 36, height: 36, borderRadius: 11, background: 'var(--mint)', display: 'grid', placeItems: 'center', color: 'var(--forest)' }}><s.icon size={17} /></span>
            </div>
            <div className="font-display" style={{ fontSize: 32, lineHeight: 1 }}>{s.value}</div>
            <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4 }}>{s.label}</div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{s.sub}</div>
          </div>
        ))}
      </div>
      <div className="grid-4" style={{ marginBottom: 20 }}>
        {stats.slice(4).map((s) => (
          <div key={s.label} className="card" style={{ padding: 18 }}>
            <div className="row" style={{ gap: 8, marginBottom: 6 }}><s.icon size={16} color="var(--forest)" /><span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>{s.label}</span></div>
            <div className="font-display" style={{ fontSize: 28, lineHeight: 1 }}>{s.value}</div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>{s.sub}</div>
          </div>
        ))}
        <div className="card" style={{ padding: 18, gridColumn: 'span 1' }}>
          <div className="row" style={{ gap: 8, marginBottom: 8 }}><Server size={16} color="var(--forest)" /><span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>Configuration serveur</span></div>
          <div className="row" style={{ gap: 6 }}>
            <span className={data.config.aiAvailable ? 'badge' : 'badge badge-clay'}>IA : {data.config.aiProvider}{data.config.aiAvailable ? ' · disponible' : ' · à vérifier'}</span>
            <span className={data.config.billingConfigured && data.config.billingTestMode && data.config.billingWebhookConfigured ? 'badge' : 'badge badge-muted'}>
              <CreditCard size={12} /> Stripe : {!data.config.billingConfigured ? 'non configuré' : !data.config.billingTestMode ? 'clé non-test refusée' : data.config.billingWebhookConfigured ? 'test + webhook' : 'test sans webhook'}
            </span>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 8 }}>Répartition des plans : {data.plans.length ? data.plans.map((p) => `${PLAN_NAMES[p.plan] || p.plan} ${p.n}`).join(' · ') : '—'}</div>
        </div>
      </div>

      <div className="grid lg:grid-cols-[1.55fr_1fr] gap-5" style={{ alignItems: 'start', marginBottom: 20 }}>
        <section className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="row-between" style={{ padding: '16px 18px', borderBottom: '1px solid var(--line)' }}>
            <div>
              <h2 style={{ fontSize: 21, margin: 0 }}>Comptes utilisateurs</h2>
              <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '2px 0 0' }}>100 comptes les plus récents · actions journalisées dans l’audit.</p>
            </div>
            <span className="badge badge-muted">{data.usersList.length} affichés</span>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Utilisateur</th><th>Rôle / plan</th><th>Dernière connexion</th><th>Statut</th><th>Actions</th></tr></thead>
              <tbody>
                {data.usersList.map((u) => {
                  const isSelf = u.id === selfId;
                  return (
                    <tr key={u.id}>
                      <td>
                        <div style={{ fontWeight: 700 }}>{u.name}{isSelf ? ' (vous)' : ''}</div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>{u.email}</div>
                      </td>
                      <td>
                        <div className="row" style={{ gap: 5 }}>
                          <span className={u.role === 'admin' ? 'badge badge-gold' : 'badge badge-muted'}>{u.role === 'admin' ? 'Admin' : 'Membre'}</span>
                          <span className="badge">{PLAN_NAMES[u.plan] || u.plan}</span>
                        </div>
                      </td>
                      <td>{u.last_login_at ? formatDateTimeFR(u.last_login_at) : '—'}<div style={{ fontSize: 11.5, color: 'var(--muted)' }}>Inscrit le {formatDateFR(u.created_at)}</div></td>
                      <td>{u.disabled_at ? <span className="badge badge-danger">Désactivé</span> : <span className="badge">Actif</span>}</td>
                      <td>
                        <div className="row" style={{ gap: 5 }}>
                          <button type="button" className="btn btn-secondary btn-sm" disabled={busyId === u.id || isSelf} title={isSelf ? 'Vous ne pouvez pas modifier votre propre rôle ou statut ici' : undefined}
                            onClick={() => patchUser(u.id, { disabled: !u.disabled_at }, u.disabled_at ? `Réactiver le compte de ${u.name}` : `Désactiver le compte de ${u.name} (ses sessions seront fermées)`)}>
                            {u.disabled_at ? <UserCheck size={13} /> : <UserX size={13} />} {u.disabled_at ? 'Réactiver' : 'Désactiver'}
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" disabled={busyId === u.id || isSelf}
                            onClick={() => patchUser(u.id, { role: u.role === 'admin' ? 'user' : 'admin' }, u.role === 'admin' ? `Retirer le rôle administrateur à ${u.name}` : `Donner le rôle administrateur à ${u.name}`)}>
                            {u.role === 'admin' ? 'Retirer admin' : 'Promouvoir admin'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <div className="stack" style={{ gap: 18 }}>
          <section className="card">
            <h2 style={{ fontSize: 21, margin: '0 0 4px', display: 'flex', gap: 8, alignItems: 'center' }}><Camera size={18} color="var(--forest)" /> Scans visage par jour</h2>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '0 0 12px' }}>14 derniers jours (volume agrégé, aucun contenu).</p>
            {data.recentErrors.length === 0 ? <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>Aucun scan visage enregistré.</p> : (
              <div className="flex items-end gap-2" style={{ height: 90 }}>
                {data.recentErrors.map((d) => (
                  <div key={String(d.day)} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }} title={`${String(d.day).slice(0, 10)} : ${d.n} scan(s)`}>
                    <div style={{ width: '100%', maxWidth: 26, height: `${Math.max(4, (d.n / maxDay) * 64)}px`, borderRadius: '7px 7px 3px 3px', background: 'var(--forest-2)', opacity: .85 }} />
                    <span style={{ fontSize: 10, color: 'var(--muted)' }}>{String(d.day).slice(8, 10)}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <h2 style={{ fontSize: 21, margin: '0 0 10px', display: 'flex', gap: 8, alignItems: 'center' }}><ShieldCheck size={18} color="var(--forest)" /> File d’e-mails</h2>
            {data.emails.length === 0 ? <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>Aucun e-mail en file : aucun rappel n’a encore été déclenché.</p> : (
              <div className="row" style={{ gap: 6 }}>
                {data.emails.map((e) => <span key={e.status} className={e.status === 'failed' ? 'badge badge-danger' : e.status === 'sent' ? 'badge' : 'badge badge-muted'}>{e.status} : {e.n}</span>)}
              </div>
            )}
            <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '10px 0 0' }}>Sans fournisseur e-mail configuré (<code>RESEND_API_KEY</code>), les e-mails sont marqués <code>skipped_not_configured</code> et les notifications in-app restent créées.</p>
          </section>

          <section className="card" style={{ background: 'var(--bg)' }}>
            <h3 style={{ fontSize: 17, margin: '0 0 8px', display: 'flex', gap: 7, alignItems: 'center' }}><ShieldAlert size={16} /> Principes de l’espace admin</h3>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: 'var(--muted)', display: 'grid', gap: 5 }}>
              <li>Accès refusé aux non-admins côté API (403) sur chaque endpoint <code>/api/admin/*</code>.</li>
              <li>Impossible de désactiver ou rétrograder son propre compte, ni de supprimer le dernier admin actif.</li>
              <li>Aucun accès aux photos chiffrées, aux conversations ni au contenu du journal des utilisateurs.</li>
              <li>Toute action de modération est inscrite dans le journal d’audit ci-dessous.</li>
            </ul>
          </section>
        </div>
      </div>

      <section className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="row-between" style={{ padding: '16px 18px', borderBottom: '1px solid var(--line)' }}>
          <div>
            <h2 style={{ fontSize: 21, margin: 0 }}>Journal d’audit</h2>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '2px 0 0' }}>80 derniers événements de sécurité et d’activité. Les adresses IP sont stockées hachées et ne figurent pas ici.</p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Date</th><th>Acteur</th><th>Action</th><th>Entité</th><th>Métadonnées</th></tr></thead>
            <tbody>
              {data.auditLogs.length === 0 ? (
                <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>Aucun événement journalisé.</td></tr>
              ) : data.auditLogs.map((a) => (
                <tr key={a.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDateTimeFR(a.created_at)}</td>
                  <td>{a.actor_email || <span style={{ color: 'var(--muted)' }}>— (système / anonymisé)</span>}</td>
                  <td><code style={{ fontSize: 12, background: 'var(--bg)', padding: '2px 6px', borderRadius: 6 }}>{a.action}</code></td>
                  <td style={{ fontSize: 12.5, color: 'var(--muted)' }}>{a.entity_type || '—'}{a.entity_id ? <span style={{ display: 'block', fontSize: 11 }}>{String(a.entity_id).slice(0, 18)}…</span> : null}</td>
                  <td style={{ fontSize: 12, color: 'var(--muted)', maxWidth: 300, overflowWrap: 'anywhere' }}>{a.metadata ? JSON.stringify(a.metadata).slice(0, 160) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
