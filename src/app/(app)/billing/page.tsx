'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  CreditCard, Check, ShieldCheck, ExternalLink, AlertTriangle, FlaskConical, Receipt, Sparkles, Info, Crown,
} from 'lucide-react';
import { api, errMsg, formatDateFR } from '@/lib/client';
import { Alert, LoadingBlock, PageHeader, Spinner } from '@/components/ui';
import { PLANS, PLAN_PRICE_DISPLAY, formatUsd } from '@/lib/constants';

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
  prices: { pro: boolean };
}

interface BillingData {
  subscription: Subscription | null;
  payments: Payment[];
  activePro: boolean;
  billing: BillingInfo;
}

const STATUS_KEYS: Record<string, string> = {
  active: 'active', trialing: 'trialing', past_due: 'past_due', canceled: 'canceled',
  unpaid: 'unpaid', incomplete: 'incomplete', incomplete_expired: 'incomplete_expired', paused: 'paused',
};

export default function BillingPage() {
  const t = useTranslations('billing');
  const tp = useTranslations('home.pricing');
  const tpro = useTranslations('home.pricing.plans.pro');
  const router = useRouter();
  const [data, setData] = useState<BillingData | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'warning' | 'info'; text: string } | null>(null);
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
    if (sp.get('required') === '1') setNotice({ kind: 'warning', text: t('notice.required') });
    else if (sp.get('welcome') === '1') setNotice({ kind: 'success', text: t('notice.welcome') });
    else if (sp.get('demo') === '1') setNotice({ kind: 'success', text: t('notice.demo') });
    else if (sp.get('checkout') === 'success') setNotice({ kind: 'success', text: t('notice.success') });
    else if (sp.get('checkout') === 'cancel') setNotice({ kind: 'info', text: t('notice.cancel') });
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function choosePlan(plan: 'pro') {
    if (!data) return;
    setError(''); setNotice(null); setBusyPlan(plan);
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
      setError(t('unexpected'));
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
  const activePro = data.activePro;
  const b = data.billing;
  const checkoutUsable = b.checkoutAvailable && b.testMode;
  const highlights = tpro.raw('highlights') as string[];
  const statusLabel = (s: string) => (STATUS_KEYS[s] ? t(`status.${STATUS_KEYS[s]}`) : s);
  const planButtonDisabled = !!busyPlan || !(checkoutUsable || b.demoAllowed);

  return (
    <div>
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('title')}
        subtitle={t('subtitle')}
        actions={<Link href="/dashboard" className="btn btn-ghost btn-sm">{t('back')}</Link>}
      />
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}
      {notice && <div style={{ marginBottom: 16 }}><Alert kind={notice.kind}>{notice.text}</Alert></div>}

      {/* ---------- État de la facturation ---------- */}
      {!checkoutUsable && (
        <div style={{ marginBottom: 18 }}>
          <Alert kind="warning" title={t('unavailable.title')}>
            {!b.configured && <>{t.rich('unavailable.missingKey', { code: (chunks) => <code>{chunks}</code> })} </>}
            {b.configured && !b.testMode && <>{t.rich('unavailable.notTestKey', { code: (chunks) => <code>{chunks}</code> })} </>}
            {b.configured && b.testMode && !b.webhookConfigured && <>{t.rich('unavailable.missingWebhook', { code: (chunks) => <code>{chunks}</code> })} </>}
            {b.configured && b.testMode && !b.pricesConfigured && <>{t.rich('unavailable.missingPrice', { code: (chunks) => <code>{chunks}</code> })} </>}
            {t('unavailable.noPayment')} {b.demoAllowed ? t('unavailable.demoOn') : t('unavailable.demoOff')}
          </Alert>
        </div>
      )}
      {checkoutUsable && (
        <div style={{ marginBottom: 18 }}>
          <Alert kind="info" title={t('testMode.title')}>
            {t('testMode.text')}
          </Alert>
        </div>
      )}

      {/* ---------- Abonnement actuel ---------- */}
      <section className="card" style={{ marginBottom: 20, background: 'linear-gradient(135deg, #1f5c4a, #173f34)', color: '#fff', border: 'none' }}>
        <div className="row-between" style={{ alignItems: 'flex-start' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '.12em', textTransform: 'uppercase', color: '#e8c37b', marginBottom: 8 }}>{t('current.eyebrow')}</div>
            <h2 style={{ fontSize: 'clamp(28px, 4vw, 40px)', margin: '0 0 8px', color: '#fff', display: 'flex', alignItems: 'center', gap: 10 }}>
              <Crown size={26} color="#e8c37b" /> {activePro ? t('current.pro') : t('current.none')}
            </h2>
            <div className="row" style={{ gap: 8 }}>
              {activePro && (
                <span className="badge" style={{ background: 'rgba(255,255,255,.14)', color: '#fff' }}>{statusLabel(sub?.status || 'active')}</span>
              )}
              {!activePro && sub?.status && sub.status !== 'active' && (
                <span className="badge" style={{ background: 'rgba(255,255,255,.14)', color: '#fff' }}>{statusLabel(sub.status)}</span>
              )}
              {activePro && sub?.current_period_end && (
                <span className="badge" style={{ background: 'rgba(255,255,255,.14)', color: '#fff' }}>
                  {t(sub.cancel_at_period_end ? 'current.endsOn' : 'current.renewsOn', { date: formatDateFR(sub.current_period_end) })}
                </span>
              )}
              {activePro && sub?.cancel_at_period_end && <span className="badge badge-gold">{t('current.canceledEnd')}</span>}
            </div>
          </div>
          <div className="row" style={{ gap: 8 }}>
            {sub?.has_stripe_customer && checkoutUsable && (
              <button className="btn btn-secondary" onClick={openPortal} disabled={portalBusy}>
                {portalBusy ? <Spinner label={t('current.portalBusy')} /> : <><ExternalLink size={15} /> {t('current.portal')}</>}
              </button>
            )}
          </div>
        </div>
        <p style={{ fontSize: 13, color: 'rgba(255,255,255,.78)', margin: '14px 0 0', maxWidth: 640 }}>
          {t('current.portalText')}
        </p>
      </section>

      {/* ---------- Offre unique Pro ---------- */}
      <div className="grid md:grid-cols-1 gap-5 items-stretch" style={{ marginBottom: 24, maxWidth: 560 }}>
        {PLANS.map((p) => {
          const isCurrent = activePro;
          return (
            <div key={p.id} className="card" style={{ padding: 26, position: 'relative', borderColor: isCurrent ? 'var(--forest)' : '#c9dccf', borderWidth: isCurrent ? 2 : 1, display: 'flex', flexDirection: 'column' }}>
              {isCurrent && <span className="badge" style={{ position: 'absolute', top: -13, left: 24 }}><Check size={13} /> {t('plan.badgeCurrent')}</span>}
              {!isCurrent && p.featured && <span className="badge badge-clay" style={{ position: 'absolute', top: -13, left: 24 }}>{t('plan.badgeFeatured')}</span>}
              <div className="eyebrow" style={{ color: 'var(--clay)' }}>{tpro('name')}</div>
              <div className="font-display" style={{ fontSize: 40, margin: '10px 0 4px' }}>{tp('perMonth', { price: PLAN_PRICE_DISPLAY })}</div>
              <p style={{ color: 'var(--muted)', fontSize: 14, minHeight: 44, margin: 0 }}>{tpro('tagline')}</p>
              <div className="divider" />
              <ul className="stack" style={{ gap: 9, listStyle: 'none', padding: 0, margin: '0 0 22px', flex: 1 }}>
                {highlights.map((h) => (
                  <li key={h} className="row" style={{ gap: 8, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                    <Check size={16} color="var(--forest)" style={{ flexShrink: 0, marginTop: 3 }} />
                    <span style={{ fontSize: 14 }}>{h}</span>
                  </li>
                ))}
              </ul>
              {isCurrent ? (
                <button className="btn btn-secondary" disabled style={{ width: '100%' }}><Check size={16} /> {t('plan.current')}</button>
              ) : (
                <>
                  <button className="btn btn-primary" style={{ width: '100%' }} disabled={planButtonDisabled} onClick={() => choosePlan('pro')}>
                    {busyPlan === p.id
                      ? <Spinner label={t('plan.redirecting')} />
                      : checkoutUsable
                        ? <><CreditCard size={16} /> {t('plan.cta')}</>
                        : b.demoAllowed
                          ? <><FlaskConical size={16} /> {t('plan.ctaDemo')}</>
                          : <>{t('plan.unavailable')}</>}
                  </button>
                  {checkoutUsable && <p className="hint" style={{ textAlign: 'center', marginTop: 8 }}>{t('plan.redirectHint')}</p>}
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* ---------- Historique des paiements ---------- */}
      <section className="card" style={{ marginBottom: 20 }}>
        <h2 style={{ fontSize: 22, margin: '0 0 4px', display: 'flex', gap: 8, alignItems: 'center' }}><Receipt size={19} color="var(--forest)" /> {t('payments.title')}</h2>
        <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 12px' }}>{t('payments.subtitle')}</p>
        {data.payments.length === 0 ? (
          <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>{t('payments.empty')}</p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>{t('payments.date')}</th><th>{t('payments.description')}</th><th>{t('payments.amount')}</th><th>{t('payments.status')}</th><th>{t('payments.invoice')}</th></tr></thead>
              <tbody>
                {data.payments.map((pay) => (
                  <tr key={pay.id}>
                    <td>{formatDateFR(pay.paid_at || pay.created_at)}</td>
                    <td>{pay.description || t('payments.defaultDesc')}</td>
                    <td style={{ fontWeight: 700 }}>
                      {(pay.currency || 'usd').toLowerCase() === 'usd'
                        ? formatUsd((pay.amount_cents || 0) / 100)
                        : `${((pay.amount_cents || 0) / 100).toFixed(2)} ${(pay.currency || 'usd').toUpperCase()}`}
                    </td>
                    <td><span className={pay.status === 'paid' ? 'badge' : 'badge badge-gold'}>{pay.status === 'paid' ? t('payments.paid') : pay.status}</span></td>
                    <td>{pay.hosted_invoice_url ? <a href={pay.hosted_invoice_url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--forest)', fontWeight: 700 }}>{t('payments.view')} <ExternalLink size={12} style={{ display: 'inline', verticalAlign: '-1px' }} /></a> : '—'}</td>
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
            <h3 style={{ fontSize: 18, margin: '0 0 8px', display: 'flex', gap: 7, alignItems: 'center' }}><Sparkles size={17} /> {t('what.title')}</h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0, lineHeight: 1.6 }}>{t('what.text')}</p>
          </div>
          <div>
            <h3 style={{ fontSize: 18, margin: '0 0 8px', display: 'flex', gap: 7, alignItems: 'center' }}><ShieldCheck size={17} /> {t('rights.title')}</h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0, lineHeight: 1.6 }}>
              {t.rich('rights.text', {
                settings: (chunks) => <Link href="/settings" style={{ color: 'var(--forest)', fontWeight: 700, textDecoration: 'underline' }}>{chunks}</Link>,
                terms: (chunks) => <Link href="/legal/terms" style={{ color: 'var(--forest)', fontWeight: 700, textDecoration: 'underline' }}>{chunks}</Link>,
              })}
            </p>
          </div>
        </div>
        {!b.webhookConfigured && (
          <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '14px 0 0', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
            <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} /> {t.rich('webhookReminder', { code: (chunks) => <code>{chunks}</code> })}
          </p>
        )}
        {!checkoutUsable && (
          <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '10px 0 0', display: 'flex', gap: 6, alignItems: 'center' }}>
            <AlertTriangle size={14} /> {t('serverState', {
              key: b.configured ? (b.testMode ? t('server.keyPresent') : t('server.keyNonTest')) : t('server.keyAbsent'),
              webhook: b.webhookConfigured ? t('server.configured') : t('server.absent'),
              price: b.pricesConfigured ? t('server.configured') : t('server.absent'),
              demo: b.demoAllowed ? t('server.allowed') : t('server.disabled'),
            })}
          </p>
        )}
      </section>
    </div>
  );
}
