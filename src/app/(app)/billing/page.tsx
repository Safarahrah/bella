'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CreditCard, Check, ShieldCheck, ExternalLink, AlertTriangle, FlaskConical, Receipt, Sparkles, Info, Crown,
} from 'lucide-react';
import { api, errMsg, formatDateFR } from '@/lib/client';
import { Alert, LoadingBlock, PageHeader, Spinner } from '@/components/ui';
import { PLANS, formatPrice, type PlanId } from '@/lib/constants';

interface Subscription {
  plan: string;
  status: string;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  trial_end: string | null;
  has_stripe_customer: boolean;
}

interface Payment {
  id: string;
  amount_cents: number;
  currency: string;
  status: string;
  description: string | null;
  hosted_invoice_url: string | null;
  paid_at: string | null;
  created_at: string;
}

interface BillingInfo {
  configured: boolean;
  testMode: boolean;
  webhookConfigured: boolean;
  pricesConfigured: boolean;
  demoAllowed: boolean;
  checkoutAvailable: boolean;
  prices: { plus: boolean; pro: boolean };
}

interface BillingData {
  subscription: Subscription | null;
  payments: Payment[];
  billing: BillingInfo;
}

const STATUS_LABELS: Record<string, string> = {
  active: 'Actif', trialing: 'Période d’essai', past_due: 'Paiement en retard', canceled: 'Annulé', unpaid: 'Impayé', incomplete: 'Incomplet', incomplete_expired: 'Expiré', paused: 'En pause',
};

function planName(id: string): string {
  return PLANS.find((p) => p.id === id)?.name || (id === 'free' ? 'Découverte' : id);
}

export default function BillingPage() {
  const router = useRouter();
  const [data, setData] = useState<BillingData | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyPlan, setBusyPlan] = useState('');
  const [portalBusy, setPortalBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api<BillingData>('/api/billing/status');
      setData(d);
    } catch (e) { setError(errMsg(e)); }
  }, []);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('demo') === '1') setNotice(`Mode démonstration : le plan ${planName(sp.get('plan') || '')} a été activé sans paiement réel (ALLOW_BILLING_DEMO=true). Aucune carte n’a été débitée.`);
    else if (sp.get('checkout') === 'success') setNotice('Paiement test Stripe terminé. La confirmation définitive arrive par webhook signé : actualisez la page dans quelques secondes si le plan n’est pas encore à jour.');
    else if (sp.get('checkout') === 'cancel') setNotice('Paiement annulé : aucun montant n’a été débité et votre plan n’a pas changé.');
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function choosePlan(plan: 'plus' | 'pro') {
    if (!data) return;
    setError(''); setNotice(''); setBusyPlan(plan);
    try {
      const d = await api<{ url?: string; demo?: boolean; notice?: string }>('/api/billing/checkout', { method: 'POST', body: JSON.stringify({ plan }) });
      if (d.demo && d.url) {
        router.push(d.url);
        router.refresh();
        return;
      }
      if (d.url) {
        window.location.href = d.url;
        return;
      }
      setError('Réponse inattendue du serveur de paiement.');
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusyPlan('');
    }
  }

  async function openPortal() {
    setError(''); setPortalBusy(true);
    try {
      const d = await api<{ url?: string }>('/api/billing/portal', { method: 'POST' });
      if (d.url) window.location.href = d.url;
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setPortalBusy(false);
    }
  }

  if (error && !data) return <div><Alert kind="danger">{error}</Alert></div>;
  if (!data) return <LoadingBlock />;

  const sub = data.subscription;
  const currentPlan = (sub?.plan || 'free') as PlanId;
  const b = data.billing;
  const checkoutUsable = b.checkoutAvailable && b.testMode;

  return (
    <div>
      <PageHeader
        eyebrow="Mon compte"
        title="Abonnement & facturation"
        subtitle="Passez d’un plan à l’autre quand vous le souhaitez. Les paiements sont opérés par Stripe, uniquement en mode test sur cette installation."
        actions={<Link href="/dashboard" className="btn btn-ghost btn-sm">Retour à la vue d’ensemble</Link>}
      />
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}
      {notice && <div style={{ marginBottom: 16 }}><Alert kind="success">{notice}</Alert></div>}

      {/* ---------- État de la facturation ---------- */}
      {!checkoutUsable && (
        <div style={{ marginBottom: 18 }}>
          <Alert kind="warning" title="Paiements en ligne indisponibles sur cette installation">
            {!b.configured && <>Aucune clé Stripe n’est configurée (<code>STRIPE_SECRET_KEY</code> manquante). </>}
            {b.configured && !b.testMode && <>La clé Stripe fournie n’est pas une clé de test (<code>sk_test_…</code>) : les paiements réels sont refusés par sécurité. </>}
            {b.configured && b.testMode && !b.webhookConfigured && <>Le secret de webhook (<code>STRIPE_WEBHOOK_SECRET</code>) n’est pas configuré : sans lui, les abonnements ne peuvent pas être activés de façon fiable. </>}
            {b.configured && b.testMode && !b.pricesConfigured && <>Les identifiants de prix (<code>STRIPE_PRICE_PLUS_MONTHLY</code>, <code>STRIPE_PRICE_PRO_MONTHLY</code>) ne sont pas configurés. </>}
            Aucun paiement ne peut être effectué et aucun plan payant ne peut être souscrit pour le moment. {b.demoAllowed ? 'Le mode démonstration explicite est activé : un changement de plan peut être simulé sans aucun paiement réel.' : 'Configurez Stripe en mode test (voir docs/BELLA_DEPLOYMENT.md) pour activer les abonnements.'}
          </Alert>
        </div>
      )}
      {checkoutUsable && (
        <div style={{ marginBottom: 18 }}>
          <Alert kind="info" title="Stripe en mode test">
            Cette installation utilise Stripe en mode test : aucune transaction réelle n’est possible. Utilisez les cartes de test Stripe (par ex. 4242 4242 4242 4242). Les abonnements sont activés uniquement à la réception d’un webhook signé.
          </Alert>
        </div>
      )}

      {/* ---------- Abonnement actuel ---------- */}
      <section className="card" style={{ marginBottom: 20, background: 'linear-gradient(135deg, #1f5c4a, #173f34)', color: '#fff', border: 'none' }}>
        <div className="row-between" style={{ alignItems: 'flex-start' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '.12em', textTransform: 'uppercase', color: '#e8c37b', marginBottom: 8 }}>Votre abonnement</div>
            <h2 style={{ fontSize: 'clamp(28px, 4vw, 40px)', margin: '0 0 8px', color: '#fff', display: 'flex', alignItems: 'center', gap: 10 }}>
              <Crown size={26} color="#e8c37b" /> Plan {planName(currentPlan)}
            </h2>
            <div className="row" style={{ gap: 8 }}>
              <span className="badge" style={{ background: 'rgba(255,255,255,.14)', color: '#fff' }}>{STATUS_LABELS[sub?.status || 'active'] || sub?.status || 'Actif'}</span>
              {sub?.current_period_end && <span className="badge" style={{ background: 'rgba(255,255,255,.14)', color: '#fff' }}>{sub.cancel_at_period_end ? 'Se termine le' : 'Renouvellement le'} {formatDateFR(sub.current_period_end)}</span>}
              {sub?.cancel_at_period_end && <span className="badge badge-gold">Résilié en fin de période</span>}
            </div>
          </div>
          <div className="row" style={{ gap: 8 }}>
            {sub?.has_stripe_customer && checkoutUsable && (
              <button className="btn btn-secondary" onClick={openPortal} disabled={portalBusy}>
                {portalBusy ? <Spinner label="Ouverture…" /> : <><ExternalLink size={15} /> Gérer / résilier via Stripe</>}
              </button>
            )}
          </div>
        </div>
        <p style={{ fontSize: 13, color: 'rgba(255,255,255,.78)', margin: '14px 0 0', maxWidth: 640 }}>
          Le portail de facturation Stripe permet de mettre à jour votre moyen de paiement, télécharger vos factures et résilier. La résiliation prend effet à la fin de la période en cours : vous gardez vos avantages jusqu’à cette date.
        </p>
      </section>

      {/* ---------- Plans ---------- */}
      <div className="grid md:grid-cols-3 gap-5 items-stretch" style={{ marginBottom: 24 }}>
        {PLANS.map((p) => {
          const isCurrent = p.id === currentPlan;
          const paid = p.id === 'plus' || p.id === 'pro';
          return (
            <div key={p.id} className="card" style={{ padding: 26, position: 'relative', borderColor: isCurrent ? 'var(--forest)' : p.featured ? '#c9dccf' : 'var(--line)', borderWidth: isCurrent ? 2 : 1, display: 'flex', flexDirection: 'column' }}>
              {isCurrent && <span className="badge" style={{ position: 'absolute', top: -13, left: 24 }}><Check size={13} /> Votre plan actuel</span>}
              {!isCurrent && p.featured && <span className="badge badge-clay" style={{ position: 'absolute', top: -13, left: 24 }}>Le plus choisi</span>}
              <div className="eyebrow" style={{ color: p.featured ? 'var(--clay)' : 'var(--forest)' }}>{p.name}</div>
              <div className="font-display" style={{ fontSize: 40, margin: '10px 0 4px' }}>{formatPrice(p.priceMonthly)}</div>
              <p style={{ color: 'var(--muted)', fontSize: 14, minHeight: 44, margin: 0 }}>{p.tagline}</p>
              <div className="divider" />
              <ul className="stack" style={{ gap: 9, listStyle: 'none', padding: 0, margin: '0 0 22px', flex: 1 }}>
                {p.highlights.map((h) => (
                  <li key={h} className="row" style={{ gap: 8, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                    <Check size={16} color="var(--forest)" style={{ flexShrink: 0, marginTop: 3 }} />
                    <span style={{ fontSize: 14 }}>{h}</span>
                  </li>
                ))}
              </ul>
              {isCurrent ? (
                <button className="btn btn-secondary" disabled style={{ width: '100%' }}><Check size={16} /> Plan actuel</button>
              ) : paid ? (
                <>
                  <button className={p.featured ? 'btn btn-primary' : 'btn btn-secondary'} style={{ width: '100%' }} disabled={!!busyPlan || !(checkoutUsable || b.demoAllowed)} onClick={() => choosePlan(p.id as 'plus' | 'pro')}>
                    {busyPlan === p.id ? <Spinner label="Redirection…" /> : checkoutUsable ? <><CreditCard size={16} /> Choisir {p.name} — paiement test</> : b.demoAllowed ? <><FlaskConical size={16} /> Simuler {p.name} (démo, sans paiement)</> : <>Indisponible — Stripe non configuré</>}
                  </button>
                  {checkoutUsable && <p className="hint" style={{ textAlign: 'center', marginTop: 8 }}>Vous serez redirigé vers le paiement sécurisé Stripe (mode test).</p>}
                </>
              ) : (
                <button className="btn btn-secondary" disabled style={{ width: '100%' }}>Inclus dans votre compte</button>
              )}
            </div>
          );
        })}
      </div>

      {/* ---------- Historique des paiements ---------- */}
      <section className="card" style={{ marginBottom: 20 }}>
        <h2 style={{ fontSize: 22, margin: '0 0 4px', display: 'flex', gap: 8, alignItems: 'center' }}><Receipt size={19} color="var(--forest)" /> Historique des paiements</h2>
        <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 12px' }}>Alimenté par les événements de facturation Stripe reçus par webhook signé.</p>
        {data.payments.length === 0 ? (
          <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>Aucun paiement enregistré pour le moment.</p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Date</th><th>Description</th><th>Montant</th><th>Statut</th><th>Facture</th></tr></thead>
              <tbody>
                {data.payments.map((pay) => (
                  <tr key={pay.id}>
                    <td>{formatDateFR(pay.paid_at || pay.created_at)}</td>
                    <td>{pay.description || 'Abonnement BELLA'}</td>
                    <td style={{ fontWeight: 700 }}>{((pay.amount_cents || 0) / 100).toFixed(2).replace('.', ',')} {(pay.currency || 'eur').toUpperCase()}</td>
                    <td><span className={pay.status === 'paid' ? 'badge' : 'badge badge-gold'}>{pay.status === 'paid' ? 'Payé' : pay.status}</span></td>
                    <td>{pay.hosted_invoice_url ? <a href={pay.hosted_invoice_url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--forest)', fontWeight: 700 }}>Voir <ExternalLink size={12} style={{ display: 'inline', verticalAlign: '-1px' }} /></a> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card" style={{ background: 'var(--bg)' }}>
        <div className="grid sm:grid-cols-2 gap-5">
          <div>
            <h3 style={{ fontSize: 18, margin: '0 0 8px', display: 'flex', gap: 7, alignItems: 'center' }}><Sparkles size={17} /> Ce que change votre plan</h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0, lineHeight: 1.6 }}>Les quotas sont vérifiés côté serveur à chaque scan et message : scans visage sur 30 jours glissants, scans cosmétiques/alimentaires et messages IA sur la journée. Les graphiques et la comparaison de scans sont réservés aux plans Plus et Pro.</p>
          </div>
          <div>
            <h3 style={{ fontSize: 18, margin: '0 0 8px', display: 'flex', gap: 7, alignItems: 'center' }}><ShieldCheck size={17} /> Vos droits</h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0, lineHeight: 1.6 }}>
              Vous pouvez résilier à tout moment via le portail Stripe. Pour supprimer vos données ou votre compte, rendez-vous dans <Link href="/settings" style={{ color: 'var(--forest)', fontWeight: 700, textDecoration: 'underline' }}>Paramètres & données</Link>. Consultez aussi les <Link href="/legal/terms" style={{ color: 'var(--forest)', fontWeight: 700, textDecoration: 'underline' }}>conditions d’utilisation</Link>.
            </p>
          </div>
        </div>
        {!b.webhookConfigured && (
          <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '14px 0 0', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
            <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} /> Rappel technique : sur une installation connectée à Stripe, le webhook <code>/api/billing/webhook</code> doit être déclaré dans le tableau de bord Stripe avec les événements <code>checkout.session.completed</code>, <code>customer.subscription.*</code> et <code>invoice.paid</code> / <code>invoice.payment_failed</code>. Sans cela, le plan ne serait pas synchronisé.
          </p>
        )}
        {!checkoutUsable && <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '10px 0 0', display: 'flex', gap: 6, alignItems: 'center' }}><AlertTriangle size={14} /> État serveur : clé {b.configured ? (b.testMode ? 'test détectée' : 'non-test refusée') : 'absente'} · webhook {b.webhookConfigured ? 'configuré' : 'absent'} · prix {b.pricesConfigured ? 'configurés' : 'absents'} · démo {b.demoAllowed ? 'autorisée' : 'désactivée'}.</p>}
      </section>
    </div>
  );
}
