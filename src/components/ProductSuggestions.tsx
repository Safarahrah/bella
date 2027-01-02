'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertTriangle, ArrowRight, Check, ChevronDown, Clock, ExternalLink, FlaskConical, Info, Moon, Plus, ScanFace, ShieldCheck, Sparkles, Sun, Tag, Wallet,
} from 'lucide-react';
import { api, errMsg, ApiError } from '@/lib/client';
import { Alert, LoadingBlock } from '@/components/ui';

type Period = 'am' | 'pm';

type OfferView =
  | { available: true; retailer: string; priceCad: number; currency: 'CAD'; url: string; affiliate: boolean; updatedAt: string }
  | { available: false; reason: 'not_configured' | 'unavailable' | 'no_offer' };

interface ReasonCode {
  code: 'step' | 'active' | 'score' | 'data_complete' | 'formula';
  key?: string;
  name?: string;
  functions?: string;
  compatibility?: number;
  safety?: number;
  effectiveness?: number;
  suitability?: number;
}

interface SuggestionCard {
  productId: string;
  name: string;
  brand: string;
  category: string;
  imageUrl: string | null;
  barcode: string | null;
  sourceLabel: string;
  sourceUrl: string | null;
  compatibility: number;
  compatibilityBand: 'high' | 'good' | 'medium' | 'low';
  grade: string;
  subscores: { safety: number; effectiveness: number; suitability: number };
  reasons: string[];
  reasonCodes: ReasonCode[];
  cautions: string[];
  matchedActives: string[];
  frequency: string;
  inRoutine: boolean;
  offer: OfferView;
}

interface SuggestionStep {
  key: string;
  step: 'cleanser' | 'toner' | 'serum' | 'moisturizer' | 'sunscreen';
  period: Period;
  order: number;
  priority: 'essential' | 'optional';
  eligibleCount: number;
  products: SuggestionCard[];
}

interface ExcludedItem {
  productId: string;
  name: string;
  brand: string;
  kind: 'allergen' | 'avoid' | 'pregnancy' | 'sensitivity' | 'budget' | 'other';
  reasons: string[];
}

interface SuggestionsResponse {
  hasProfile: boolean;
  generatedAt: string;
  engineVersion: string;
  steps: SuggestionStep[];
  summary: {
    catalogCount: number;
    usableCount: number;
    usableInStepsCount: number;
    usableOutsideStepsCount: number;
    suggestedCount: number;
  };
  excluded: ExcludedItem[];
  excludedCounts: Record<string, number>;
  faceAnalysis: { used: boolean; capturedAt: string | null; derivedConcerns: string[] };
  budget: { requestedMaxCad: number | null; applied: boolean; reason: 'not_requested' | 'offers_unavailable' | 'applied' };
  offers: { status: 'not_configured' | 'ok' | 'error'; currency: 'CAD'; anyAvailable: boolean };
  disclaimer: string;
  aiNote: string;
}

const BUDGET_OPTIONS = [20, 30, 50, 80, 120];
const BUDGET_STORAGE_KEY = 'bella_budget_cad';
const EXCLUDED_KINDS = ['allergen', 'avoid', 'pregnancy', 'sensitivity', 'budget', 'other'] as const;

/**
 * Cartes de suggestions de produits par étape (matin / soir), mobile d'abord et en 5 langues.
 * Les prix et liens d'achat ne s'affichent que si le flux officiel configuré fournit une offre CAD datée.
 */
export function ProductSuggestions({ onAdded, refreshKey }: { onAdded?: () => void; refreshKey?: number }) {
  const t = useTranslations('suggestions');
  const locale = useLocale();
  const [data, setData] = useState<SuggestionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [noProfile, setNoProfile] = useState(false);
  const [period, setPeriod] = useState<Period>('am');
  const [budgetMax, setBudgetMax] = useState<number | null>(null);
  const [budgetReady, setBudgetReady] = useState(false);
  const [adding, setAdding] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'warning' | 'danger'; text: string } | null>(null);

  // Budget mémorisé localement (CAD), sans profil ni base de données.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(BUDGET_STORAGE_KEY);
      const n = raw ? Number(raw) : NaN;
      if (Number.isFinite(n) && n > 0) setBudgetMax(n);
    } catch { /* stockage local indisponible : budget optionnel ignoré */ }
    setBudgetReady(true);
  }, []);

  const changeBudget = (value: string) => {
    const n = value ? Number(value) : NaN;
    const next = Number.isFinite(n) && n > 0 ? n : null;
    setBudgetMax(next);
    try {
      if (next) window.localStorage.setItem(BUDGET_STORAGE_KEY, String(next));
      else window.localStorage.removeItem(BUDGET_STORAGE_KEY);
    } catch { /* ignore */ }
  };

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const qs = budgetMax ? `?budgetMax=${budgetMax}` : '';
      const d = await api<SuggestionsResponse>(`/api/routine/suggestions${qs}`);
      setData(d);
      setNoProfile(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 400) setNoProfile(true);
      else setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [budgetMax]);

  useEffect(() => {
    if (!budgetReady) return;
    load();
  }, [load, budgetReady, refreshKey]);

  const dateFmt = useMemo(() => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }), [locale]);
  const priceFmt = useMemo(() => new Intl.NumberFormat(locale, { style: 'currency', currency: 'CAD', currencyDisplay: 'narrowSymbol' }), [locale]);
  const formatDate = (iso: string | null | undefined) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : dateFmt.format(d);
  };
  const formatPrice = (n: number) => priceFmt.format(n);

  async function addToRoutine(card: SuggestionCard, forPeriod: Period) {
    if (adding) return;
    setAdding(card.productId); setNotice(null);
    try {
      const res = await api<{ warnings?: string[]; notice?: string }>('/api/routine/products', {
        method: 'POST',
        body: JSON.stringify({ productId: card.productId, period: forPeriod }),
      });
      setData((prev) => prev ? {
        ...prev,
        steps: prev.steps.map((s) => ({
          ...s,
          products: s.products.map((c) => (c.productId === card.productId ? { ...c, inRoutine: true } : c)),
        })),
      } : prev);
      const warnings = res.warnings || [];
      setNotice(warnings.length
        ? { kind: 'warning', text: t('addedWarning', { warnings: warnings.slice(0, 2).join(' ') }) }
        : { kind: 'success', text: t('added') });
      onAdded?.();
    } catch (e) {
      setNotice({ kind: 'danger', text: errMsg(e) });
    } finally {
      setAdding('');
    }
  }

  const reasonText = (c: ReasonCode): string | null => {
    if (c.code === 'step' && c.key) return t(`whyStep.${c.key}`);
    if (c.code === 'active') return t('whyActive', { name: c.name || '' });
    if (c.code === 'score') {
      return t('whyScore', {
        compatibility: c.compatibility ?? 0, safety: c.safety ?? 0, effectiveness: c.effectiveness ?? 0, suitability: c.suitability ?? 0,
      });
    }
    if (c.code === 'data_complete') return t('whyDataComplete');
    if (c.code === 'formula') return t('whyFormula', { functions: c.functions || '' });
    return null;
  };

  if (loading && !data) {
    return <section className="card"><LoadingBlock label={t('loading')} /></section>;
  }
  if (noProfile) {
    return (
      <section className="card">
        <div className="eyebrow" style={{ marginBottom: 4 }}>{t('eyebrow')}</div>
        <h2 style={{ fontSize: 24, margin: '0 0 6px' }}>{t('title')}</h2>
        <p style={{ color: 'var(--muted)', fontSize: 14, margin: '0 0 12px' }}>{t('noProfile')}</p>
        <Link href="/profile" className="btn btn-primary btn-sm">{t('noProfileCta')} <ArrowRight size={15} /></Link>
      </section>
    );
  }
  if (error && !data) {
    return <section className="card"><Alert kind="danger">{error}</Alert></section>;
  }
  if (!data) return null;

  const stepsForPeriod = data.steps.filter((s) => s.period === period);
  const amCount = data.steps.filter((s) => s.period === 'am').length;
  const pmCount = data.steps.filter((s) => s.period === 'pm').length;
  const excludedCount = data.excluded.length;
  const requested = data.budget.requestedMaxCad;

  const renderCard = (c: SuggestionCard) => {
    const reasons = c.reasonCodes.map(reasonText).filter((x): x is string => !!x);
    const whyList = reasons.length ? reasons : c.reasons;
    return (
      <article key={c.productId} className="sug-card">
        <div className="sug-card-top">
          {c.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={c.imageUrl} alt={t('photoAlt', { name: c.name })} width={76} height={76} loading="lazy" referrerPolicy="no-referrer"
              className="sug-photo"
            />
          ) : (
            <div className="sug-photo sug-photo-empty" aria-hidden="true"><FlaskConical size={26} color="var(--forest)" /></div>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="sug-brand">{c.brand || t('brandUnknown')}</div>
            <h4 className="sug-name">
              <Link href={`/catalog/${c.productId}`}>{c.name}</Link>
            </h4>
            <div className="sug-compat-row">
              <span className="sug-compat-value">{t('compatibility', { percent: c.compatibility })}</span>
              <span className={`badge sug-band-${c.compatibilityBand}`}>{t(`compatLabel.${c.compatibilityBand}`)}</span>
            </div>
            <div
              className="sug-meter" role="img"
              aria-label={t('compatAria', { name: c.name, percent: c.compatibility })}
            >
              <span style={{ width: `${c.compatibility}%` }} />
            </div>
            <div className="sug-subscores">
              {t('subscoresLine', { safety: c.subscores.safety, effectiveness: c.subscores.effectiveness, suitability: c.subscores.suitability })}
            </div>
          </div>
        </div>

        <div className="sug-meta-row">
          <span className="badge badge-gold"><Clock size={12} /> {c.frequency}</span>
          {c.inRoutine && <span className="badge"><Check size={12} /> {t('inRoutine')}</span>}
        </div>

        {c.matchedActives.length > 0 && (
          <div className="sug-actives" aria-label={t('actives')}>
            <span className="sug-actives-label">{t('actives')}</span>
            <div className="row" style={{ gap: 5, flexWrap: 'wrap' }}>
              {c.matchedActives.slice(0, 4).map((a) => <span key={a} className="badge badge-muted badge-wrap">{a}</span>)}
            </div>
          </div>
        )}

        <div className="sug-why">
          <div className="sug-why-title"><Sparkles size={13} color="var(--forest)" /> {t('whyTitle')}</div>
          <ul>
            {whyList.map((line, i) => <li key={i}>{line}</li>)}
          </ul>
        </div>

        {c.cautions.length > 0 && (
          <div className="sug-cautions">
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <div>
              <div className="sug-cautions-title">{t('cautions')}</div>
              <ul>
                {c.cautions.slice(0, 3).map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            </div>
          </div>
        )}

        <div className="sug-actions">
          {c.inRoutine ? (
            <span className="badge"><Check size={13} /> {t('inRoutine')}</span>
          ) : (
            <button
              type="button" className="btn btn-primary btn-sm" onClick={() => addToRoutine(c, period)}
              disabled={adding === c.productId} aria-label={t('addAria', { name: c.name })}
            >
              {adding === c.productId ? t('adding') : <><Plus size={15} /> {t('addToRoutine')}</>}
            </button>
          )}
          <Link href={`/catalog/${c.productId}`} className="btn btn-secondary btn-sm">{t('viewSheet')}</Link>
        </div>

        <div className="sug-offer">
          {c.offer.available ? (
            <>
              <div className="sug-price-row">
                <strong className="sug-price">{formatPrice(c.offer.priceCad)}</strong>
                <span className="sug-retailer">{t('offer.at', { retailer: c.offer.retailer })}</span>
              </div>
              <div className="sug-offer-meta">
                {t('offer.updated', { date: formatDate(c.offer.updatedAt) })}
                {' · '}
                {c.offer.affiliate ? t('offer.affiliate') : t('offer.merchant')}
              </div>
              <a
                href={c.offer.url} target="_blank" rel="sponsored nofollow noopener noreferrer" className="btn btn-primary btn-sm sug-buy"
              >
                {t('offer.buy')} <ExternalLink size={14} aria-hidden="true" />
              </a>
            </>
          ) : (
            <p className="sug-no-offer"><Tag size={14} aria-hidden="true" /> {t(`offer.reason.${c.offer.reason}`)}</p>
          )}
          <div className="sug-source">
            {t('source', { source: c.sourceLabel })}
            {c.sourceUrl && (
              <>
                {' · '}
                <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer">{t('sourceLink')}</a>
              </>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <section className="sug-panel" id="suggestions" aria-labelledby="sug-title">
      <div className="sug-head">
        <div className="eyebrow" style={{ marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
          <Sparkles size={14} /> {t('eyebrow')}
        </div>
        <h2 id="sug-title" style={{ fontSize: 26, margin: '0 0 6px' }}>{t('title')}</h2>
        <p className="sug-subtitle">{t('subtitle')}</p>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span className="badge"><ShieldCheck size={13} /> {t('summary', { usable: data.summary.usableCount, total: data.summary.catalogCount })}</span>
          <span className={data.faceAnalysis.used ? 'badge' : 'badge badge-muted'}>
            <ScanFace size={13} /> {data.faceAnalysis.used ? t('faceUsed', { date: formatDate(data.faceAnalysis.capturedAt) }) : t('faceNone')}
          </span>
          {data.budget.applied && requested !== null && (
            <span className="badge badge-gold"><Wallet size={13} /> {t('budget.applied', { max: requested })}</span>
          )}
        </div>
      </div>

      {notice && (
        <div style={{ marginBottom: 12 }}>
          <Alert kind={notice.kind}>{notice.text}</Alert>
        </div>
      )}
      {error && (
        <div style={{ marginBottom: 12 }}>
          <Alert kind="warning">{error}</Alert>
        </div>
      )}

      <div className="sug-toolbar">
        <div className="seg sug-tabs" role="group" aria-label={t('periodLabel')}>
          <button type="button" className={period === 'am' ? 'on' : ''} aria-pressed={period === 'am'} onClick={() => setPeriod('am')}>
            <Sun size={15} aria-hidden="true" /> {t('period.am')} <span className="sug-tab-count">{amCount}</span>
          </button>
          <button type="button" className={period === 'pm' ? 'on' : ''} aria-pressed={period === 'pm'} onClick={() => setPeriod('pm')}>
            <Moon size={15} aria-hidden="true" /> {t('period.pm')} <span className="sug-tab-count">{pmCount}</span>
          </button>
        </div>
        <label className="sug-budget">
          <Wallet size={15} aria-hidden="true" />
          <span className="sug-budget-label">{t('budget.label')}</span>
          <select
            className="select" value={budgetMax ?? ''} onChange={(e) => changeBudget(e.target.value)}
            aria-label={t('budget.label')}
          >
            <option value="">{t('budget.any')}</option>
            {BUDGET_OPTIONS.map((v) => <option key={v} value={v}>{t('budget.option', { max: v })}</option>)}
          </select>
        </label>
      </div>
      {budgetMax !== null && data.budget.requestedMaxCad !== null && !data.budget.applied && (
        <p className="sug-budget-note"><Info size={14} aria-hidden="true" /> {t('budget.unavailable')}</p>
      )}
      {budgetMax !== null && data.budget.applied && requested !== null && (
        <p className="sug-budget-note sug-budget-ok"><Check size={14} aria-hidden="true" /> {t('budget.applied', { max: requested })}</p>
      )}

      <div className="sug-steps" role="tabpanel" aria-label={period === 'am' ? t('period.am') : t('period.pm')}>
        {stepsForPeriod.map((s) => (
          <section key={s.key} className="sug-step" aria-labelledby={`sug-${s.key}`}>
            <header className="sug-step-head">
              <span className="sug-step-num" aria-hidden="true">{s.order}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                  <h3 id={`sug-${s.key}`} style={{ fontSize: 20, margin: 0 }}>{t(`stepTitle.${s.key}`)}</h3>
                  <span className={s.priority === 'essential' ? 'badge' : 'badge badge-muted'}>{t(`priority.${s.priority}`)}</span>
                  <span className="badge badge-muted">{t('eligibleCount', { count: s.eligibleCount })}</span>
                </div>
                <p className="sug-step-desc">{t(`whyStep.${s.key}`)}</p>
              </div>
            </header>
            {s.products.length === 0
              ? <p className="sug-empty"><Info size={15} aria-hidden="true" /> {t('emptyStep')}</p>
              : <div className="sug-cards">{s.products.map(renderCard)}</div>}
          </section>
        ))}
      </div>

      {excludedCount > 0 && (
        <details className="sug-excluded">
          <summary>
            <ChevronDown size={15} aria-hidden="true" /> {t('excludedToggle', { count: excludedCount })}
            <span className="row" style={{ gap: 4, display: 'inline-flex', marginInlineStart: 6, flexWrap: 'wrap' }}>
              {EXCLUDED_KINDS.filter((k) => (data.excludedCounts[k] || 0) > 0).map((k) => (
                <span key={k} className="badge badge-muted">{t(`excludedKind.${k}`)} · {data.excludedCounts[k]}</span>
              ))}
            </span>
          </summary>
          <div className="sug-excluded-list">
            {data.excluded.map((e) => (
              <div key={`${e.productId}-${e.kind}`} className="sug-excluded-item">
                <strong>{e.brand ? `${e.brand} — ` : ''}{e.name}</strong>{' '}
                <span className="badge badge-clay">{t(`excludedKind.${e.kind}`)}</span>
                <div className="sug-excluded-reason">{e.reasons.slice(0, 2).join(' ')}</div>
              </div>
            ))}
            <p className="sug-foot-note">{t('excludedNote')}</p>
          </div>
        </details>
      )}

      <div className="sug-footer">
        <p><Info size={13} aria-hidden="true" /> {t('offersNote')}</p>
        {data.offers.anyAvailable && <p><Info size={13} aria-hidden="true" /> {t('affiliateNote')}</p>}
        <p>{t('disclaimer')}</p>
        <p>{data.aiNote}</p>
      </div>
    </section>
  );
}
