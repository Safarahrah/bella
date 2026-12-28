'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Download, Trash2, ShieldCheck, UserRound, History, AlertTriangle, CheckCircle2, Lock, FileJson, ArrowRight, Eye,
} from 'lucide-react';
import { api, errMsg, formatDateFR, formatDateTimeFR } from '@/lib/client';
import { Alert, Disclaimer, LoadingBlock, PageHeader, Spinner } from '@/components/ui';

interface MeData {
  user: { id: string; email: string; name: string; role: string; plan: string; planLabel: string; created_at: string; hasPassword?: boolean; oauthProviders?: string[] } | null;
  profile: { consentAIAt: string | null; consentFaceAt: string | null; skinType?: string; updatedAt?: string } | null;
  subscription: { status: string; current_period_end: string | null; cancel_at_period_end: boolean } | null;
}

interface HistoryRow {
  id: string;
  created_at: string;
  snapshot: Record<string, unknown>;
}

const skinLabels: Record<string, string> = { dry: 'sèche', oily: 'grasse', combination: 'mixte', normal: 'normale' };
const sensLabels: Record<string, string> = { low: 'faible', moderate: 'modérée', high: 'élevée' };

export default function SettingsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [me, setMe] = useState<MeData | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [historyLocked, setHistoryLocked] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportInfo, setExportInfo] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    Promise.all([
      api<MeData>('/api/auth/me').then((d) => setMe(d)),
      api<{ history: HistoryRow[]; locked: boolean }>('/api/profile/history').then((d) => { setHistory(d.history || []); setHistoryLocked(!!d.locked); }).catch(() => undefined),
    ]).catch((e) => setError(errMsg(e))).finally(() => setLoading(false));
  }, []);

  async function exportData() {
    setError(''); setNotice(''); setExporting(true); setExportInfo('');
    try {
      const res = await fetch('/api/account', { credentials: 'same-origin' });
      if (!res.ok) {
        const ct = res.headers.get('content-type') || '';
        const data = ct.includes('application/json') ? await res.json().catch(() => ({})) : {};
        throw new Error((data as { error?: string }).error || `Erreur ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bella-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setExportInfo(`Export généré : ${(blob.size / 1024).toFixed(1)} Ko (JSON, format bella-export-v1).`);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setExporting(false);
    }
  }

  async function deleteAccount(e: React.FormEvent) {
    e.preventDefault();
    setDeleteError('');
    if (confirmText !== 'SUPPRIMER') { setDeleteError('Recopiez exactement SUPPRIMER pour confirmer.'); return; }
    setDeleting(true);
    try {
      const body = me?.user?.hasPassword === false ? { confirm: 'SUPPRIMER' } : { password, confirm: 'SUPPRIMER' };
      await api('/api/account', { method: 'DELETE', body: JSON.stringify(body) });
      router.push('/?compte=supprime');
      router.refresh();
    } catch (err) {
      setDeleteError(errMsg(err));
      setDeleting(false);
    }
  }

  if (loading) return <LoadingBlock />;
  if (!me?.user) return <Alert kind="danger">{error || 'Session expirée. Reconnectez-vous.'}</Alert>;

  const user = me.user;
  const p = me.profile;
  const googleOnly = user.hasPassword === false;
  const loginMethod = user.oauthProviders?.includes('google')
    ? (googleOnly ? 'Google' : 'Google + mot de passe')
    : 'E-mail et mot de passe';

  return (
    <div>
      <PageHeader
        eyebrow="Mon compte"
        title="Paramètres & données"
        subtitle="Votre compte, vos consentements, votre historique de profil, l’export complet et la suppression définitive. Vous gardez la main."
      />
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}
      {notice && <div style={{ marginBottom: 16 }}><Alert kind="success">{notice}</Alert></div>}

      <div className="grid lg:grid-cols-2 gap-5" style={{ alignItems: 'start' }}>
        <div className="stack" style={{ gap: 18 }}>
          <section className="card">
            <h2 style={{ fontSize: 23, margin: '0 0 12px', display: 'flex', gap: 8, alignItems: 'center' }}><UserRound size={20} color="var(--forest)" /> Compte</h2>
            <dl className="stack" style={{ gap: 10, margin: 0 }}>
              {[
                { k: 'Nom', v: user.name },
                { k: 'Adresse e-mail', v: user.email },
                { k: 'Méthode de connexion', v: loginMethod },
                { k: 'Rôle', v: user.role === 'admin' ? 'Administrateur' : 'Membre' },
                { k: 'Plan', v: `${user.planLabel}${me.subscription ? ` · ${me.subscription.status === 'active' ? 'actif' : me.subscription.status}` : ''}` },
                { k: 'Membre depuis', v: formatDateFR(user.created_at) },
              ].map((row) => (
                <div key={row.k} className="row-between" style={{ gap: 10, paddingBottom: 9, borderBottom: '1px solid #f0ebe1' }}>
                  <dt style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 700 }}>{row.k}</dt>
                  <dd style={{ margin: 0, fontSize: 14.5, fontWeight: 700, textAlign: 'right', overflowWrap: 'anywhere' }}>{row.v}</dd>
                </div>
              ))}
            </dl>
            <div className="row" style={{ gap: 8, marginTop: 14 }}>
              <Link href="/billing" className="btn btn-secondary btn-sm">Gérer l’abonnement</Link>
              <Link href="/profile" className="btn btn-ghost btn-sm">Modifier mon profil <ArrowRight size={14} /></Link>
            </div>
          </section>

          <section className="card">
            <h2 style={{ fontSize: 23, margin: '0 0 6px', display: 'flex', gap: 8, alignItems: 'center' }}><ShieldCheck size={20} color="var(--forest)" /> Consentements</h2>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: '0 0 12px' }}>Deux autorisations distinctes, modifiables dans votre profil à tout moment.</p>
            <div className="stack" style={{ gap: 10 }}>
              <div className="row-between" style={{ border: '1px solid var(--line)', borderRadius: 14, padding: '11px 13px', background: p?.consentFaceAt ? '#f0f7f3' : '#fff' }}>
                <div>
                  <strong style={{ fontSize: 14 }}>Analyse locale des photos de visage</strong>
                  <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{p?.consentFaceAt ? `Accordé le ${formatDateFR(p.consentFaceAt)}` : 'Non accordé — le scan visage est désactivé'}</div>
                </div>
                {p?.consentFaceAt ? <span className="badge"><CheckCircle2 size={12} /> Actif</span> : <span className="badge badge-muted"><Lock size={12} /> Inactif</span>}
              </div>
              <div className="row-between" style={{ border: '1px solid var(--line)', borderRadius: 14, padding: '11px 13px', background: p?.consentAIAt ? '#f0f7f3' : '#fff' }}>
                <div>
                  <strong style={{ fontSize: 14 }}>Assistant IA (résumé de profil)</strong>
                  <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{p?.consentAIAt ? `Accordé le ${formatDateFR(p.consentAIAt)}` : 'Non accordé — l’assistant est désactivé'}</div>
                </div>
                {p?.consentAIAt ? <span className="badge"><CheckCircle2 size={12} /> Actif</span> : <span className="badge badge-muted"><Lock size={12} /> Inactif</span>}
              </div>
            </div>
            <Link href="/profile" className="btn btn-secondary btn-sm" style={{ marginTop: 12 }}>Modifier mes consentements</Link>
          </section>

          <section className="card">
            <h2 style={{ fontSize: 23, margin: '0 0 6px', display: 'flex', gap: 8, alignItems: 'center' }}><History size={20} color="var(--forest)" /> Historique de mon profil</h2>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: '0 0 12px' }}>Une copie de votre profil est conservée à chaque modification, pour comprendre l’évolution de vos objectifs.</p>
            {historyLocked ? (
              <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>Historique réservé aux plans payants.</p>
            ) : history.length === 0 ? (
              <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>Aucune version antérieure : votre profil n’a pas encore été modifié.</p>
            ) : (
              <div className="stack" style={{ gap: 8, maxHeight: 280, overflowY: 'auto' }}>
                {history.map((h) => {
                  const s = h.snapshot || {};
                  const goals = Array.isArray(s.goals) ? (s.goals as string[]) : [];
                  return (
                    <div key={h.id} style={{ border: '1px solid var(--line)', borderRadius: 13, padding: '9px 12px', background: '#fff' }}>
                      <div className="row-between" style={{ marginBottom: 3 }}>
                        <span style={{ fontSize: 12.5, fontWeight: 800 }}>{formatDateTimeFR(h.created_at)}</span>
                        <span className="badge badge-muted">Peau {skinLabels[String(s.skin_type)] || String(s.skin_type || '—')}</span>
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Sensibilité {sensLabels[String(s.sensitivity)] || '—'} · {goals.length} objectif(s) · grossesse : {s.pregnancy ? 'oui' : 'non'}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="stack" style={{ gap: 18 }}>
          <section className="card" style={{ background: 'linear-gradient(145deg, #fffdf9, #f1ece2)' }}>
            <h2 style={{ fontSize: 23, margin: '0 0 6px', display: 'flex', gap: 8, alignItems: 'center' }}><FileJson size={20} color="var(--forest)" /> Exporter mes données</h2>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: '0 0 12px' }}>
              Téléchargez un fichier JSON complet : compte, profil et son historique, routines et coches, scans visage (indicateurs, sans les images), analyses cosmétiques et alimentaires, journal, rappels, notifications, conversations et messages, abonnements, paiements, événements d’usage et métadonnées de fichiers.
            </p>
            <button className="btn btn-primary" onClick={exportData} disabled={exporting}>
              {exporting ? <Spinner label="Génération de l’export…" /> : <><Download size={16} /> Exporter toutes mes données (JSON)</>}
            </button>
            {exportInfo && <p style={{ fontSize: 12.5, color: 'var(--forest)', fontWeight: 700, margin: '10px 0 0', display: 'flex', gap: 6, alignItems: 'center' }}><CheckCircle2 size={14} /> {exportInfo}</p>}
            <p className="hint" style={{ marginTop: 8 }}>L’export est généré à la demande, n’est pas stocké sur le serveur et contient des données personnelles : conservez-le en lieu sûr.</p>
          </section>

          <section className="card" style={{ borderColor: '#f1c9c1', background: '#fffafa' }}>
            <h2 style={{ fontSize: 23, margin: '0 0 6px', display: 'flex', gap: 8, alignItems: 'center', color: 'var(--danger)' }}><Trash2 size={20} /> Supprimer mon compte</h2>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: '0 0 12px' }}>
              La suppression est <strong>immédiate et définitive</strong> : profil, routines, journal, scans et analyses, conversations, notifications, abonnement local et photos chiffrées sont effacés. Les journaux d’audit de sécurité sont conservés sous forme pseudonymisée (identifiant utilisateur retiré). Aucune restauration n’est possible.
            </p>
            {!deleteOpen ? (
              <button className="btn btn-danger" onClick={() => setDeleteOpen(true)}><Trash2 size={16} /> Je souhaite supprimer mon compte</button>
            ) : (
              <form onSubmit={deleteAccount} className="stack" style={{ gap: 12 }}>
                <Alert kind="danger" title="Confirmation requise">
                  <span style={{ display: 'flex', gap: 7, alignItems: 'flex-start' }}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /> Cette action est irréversible. Si vous souhaitez d’abord conserver une copie, faites l’export avant de continuer.</span>
                </Alert>
                {googleOnly ? (
                  <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0, background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 12, padding: '10px 12px' }}>
                    Votre compte a été créé avec Google : il n’a pas de mot de passe BELLA. La confirmation renforcée ci-dessous suffit pour supprimer définitivement le compte et les données associées.
                  </p>
                ) : (
                  <div>
                    <label className="label" htmlFor="delete-password">Votre mot de passe</label>
                    <input id="delete-password" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••" />
                  </div>
                )}
                <div>
                  <label className="label" htmlFor="delete-confirm">Recopiez <strong>SUPPRIMER</strong> en majuscules</label>
                  <input id="delete-confirm" className="input" autoComplete="off" required value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="SUPPRIMER" />
                </div>
                {deleteError && <Alert kind="danger">{deleteError}</Alert>}
                <div className="row">
                  <button type="submit" className="btn btn-danger" disabled={deleting || confirmText !== 'SUPPRIMER' || (!googleOnly && !password)}>
                    {deleting ? <Spinner label="Suppression en cours…" /> : <><Trash2 size={16} /> Supprimer définitivement mon compte</>}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setDeleteOpen(false); setPassword(''); setConfirmText(''); setDeleteError(''); }} disabled={deleting}>Annuler</button>
                </div>
              </form>
            )}
            <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '12px 0 0', display: 'flex', gap: 6, alignItems: 'center' }}>
              <Eye size={13} /> Vous pouvez aussi supprimer un scan visage ou une conversation individuellement.
            </p>
          </section>

          <section className="card" style={{ background: 'var(--bg)' }}>
            <h3 style={{ fontSize: 18, margin: '0 0 8px', display: 'flex', gap: 7, alignItems: 'center' }}><Lock size={17} /> Sécurité de l’instance</h3>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: 'var(--muted)', display: 'grid', gap: 5 }}>
              <li>Mot de passe haché avec scrypt et sel aléatoire par compte.</li>
              <li>Connexion Google OAuth 2.0 (PKCE, état signé, jeton d’identité vérifié) ; aucun jeton Google n’est stocké.</li>
              <li>Session par cookie HttpOnly, SameSite=Lax, jeton stocké haché.</li>
              <li>Photos réencodées sans EXIF puis chiffrées en AES-256-GCM.</li>
              <li>Contrôle d’accès propriétaire sur chaque ressource ; aucune photo lisible par un administrateur.</li>
              <li>En-têtes de sécurité (CSP, HSTS en production, X-Frame-Options) et limitation de débit.</li>
            </ul>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '10px 0 0' }}>
              Détails techniques et limites : <Link href="/legal/privacy" style={{ color: 'var(--forest)', textDecoration: 'underline' }}>Confidentialité & données</Link> · <Link href="/legal/medical" style={{ color: 'var(--forest)', textDecoration: 'underline' }}>Limites médicales & IA</Link> · <Link href="/legal/sources" style={{ color: 'var(--forest)', textDecoration: 'underline' }}>Sources & licences</Link>.
            </p>
          </section>
        </div>
      </div>
      <Disclaimer>Les informations de cette page sont fournies pour vous permettre d’exercer vos droits sur vos données. Pour toute question, contactez l’éditeur de l’instance sur laquelle vous êtes inscrit.</Disclaimer>
    </div>
  );
}
