import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import {
  Sparkles, Camera, ScanBarcode, Apple, MessageCircle, ShieldCheck, LockKeyhole,
  ArrowRight, Check, Leaf, Droplets, Sun, HeartPulse, FileSearch, UserRound, Database, ShieldAlert,
} from 'lucide-react';
import { PublicHeader, PublicFooter } from '@/components/PublicChrome';
import { ScanPortrait, type ScanPortraitLabels } from '@/components/ScanPortrait';
import { PLANS } from '@/lib/constants';
import { normalizeLocale } from '@/i18n/config';
import { LogoMark } from '@/components/Logo';

type Icon = typeof UserRound;
type Item = { title: string; text: string };
type QA = { q: string; a: string };
type PlanCopy = { name: string; tagline: string; highlights: string[] };
type PrivacyRow = { label: string; value: string };

const FEATURE_ICONS: Icon[] = [UserRound, Sparkles, Camera, Database, ScanBarcode, Apple, MessageCircle];
const FEATURE_TONES = ['var(--mint)', 'var(--gold-soft)', 'var(--clay-soft)', 'var(--mint)', 'var(--gold-soft)', 'var(--clay-soft)', 'var(--mint)'];
const STAT_ICONS: Icon[] = [Camera, FileSearch, ShieldCheck, LockKeyhole];
const CATALOGUE_ICONS: Icon[] = [Database, ShieldAlert, Sparkles];
const TRUST_CARD_ICONS: Icon[] = [Droplets, HeartPulse, Sun, ShieldCheck];
const PRIVACY_ROW_TONES = ['badge', 'badge', 'badge badge-gold', 'badge', 'badge badge-clay'];

export default async function LandingPage() {
  const t = await getTranslations('home');
  const locale = normalizeLocale(await getLocale());

  const stats = (t.raw('stats.items') as Item[]).map((s, i) => ({ ...s, icon: STAT_ICONS[i] }));
  const steps = (t.raw('method.steps') as Item[]).map((s, i) => ({ ...s, n: String(i + 1).padStart(2, '0') }));
  const features = (t.raw('features.items') as Item[]).map((f, i) => ({ ...f, icon: FEATURE_ICONS[i], tone: FEATURE_TONES[i] }));
  const catalogueBullets = (t.raw('catalogue.bullets') as string[]).map((text, i) => ({ text, icon: CATALOGUE_ICONS[i] }));
  const trustBullets = t.raw('trust.bullets') as string[];
  const trustCards = (t.raw('trust.cards') as Item[]).map((c, i) => ({ ...c, icon: TRUST_CARD_ICONS[i] }));
  const privacyBullets = t.raw('privacy.bullets') as string[];
  const privacyRows = (t.raw('privacy.rows') as PrivacyRow[]).map((r, i) => ({ ...r, tone: PRIVACY_ROW_TONES[i] }));
  const faqs = t.raw('faq.items') as QA[];
  const planCopy = t.raw('pricing.plans') as Record<string, PlanCopy>;
  const scanLabels = t.raw('scan') as ScanPortraitLabels;

  const formatPlanPrice = (amount: number | null): string => {
    if (amount === null) return t('pricing.soonPrice');
    if (amount === 0) return t('pricing.freePrice');
    const price = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
    return t('pricing.perMonth', { price });
  };

  return (
    <div>
      <div className="hero-wrap">
        <div className="hero-glow" />
        <PublicHeader />
        <section className="shell" style={{ position: 'relative', paddingTop: 42, paddingBottom: 64 }}>
          <div className="grid lg:grid-cols-[1.05fr_.95fr] gap-14 items-center">
            <div>
              <div className="badge badge-wrap" style={{ marginBottom: 20 }}>
                <Leaf size={14} /> {t('hero.badge')}
              </div>
              <h1 className="hero-title" style={{ fontSize: 'clamp(42px, 6.3vw, 76px)', margin: '0 0 22px' }}>
                {t('hero.titleLine1')}
                <br />
                <em style={{ color: 'var(--forest)', fontWeight: 500 }}>{t('hero.titleLine2')}</em>
              </h1>
              <p style={{ fontSize: 'clamp(16px, 1.7vw, 19px)', color: '#40514a', maxWidth: 580, marginBottom: 28 }}>
                {t('hero.text')}
              </p>
              <div className="row" style={{ gap: 12, marginBottom: 26 }}>
                <Link href="/register" className="btn btn-primary btn-lg">
                  {t('hero.ctaPrimary')} <ArrowRight size={18} className="flip-rtl" />
                </Link>
                <Link href="#fonctionnalites" className="btn btn-secondary btn-lg">{t('hero.ctaSecondary')}</Link>
              </div>
              <div className="marquee">
                <span className="tick"><Check size={15} color="var(--forest)" /> {t('hero.tick1')}</span>
                <span className="tick"><Check size={15} color="var(--forest)" /> {t('hero.tick2')}</span>
                <span className="tick"><Check size={15} color="var(--forest)" /> {t('hero.tick3')}</span>
              </div>
            </div>
            <ScanPortrait labels={scanLabels} />
          </div>
        </section>
      </div>

      <section style={{ background: 'var(--surface)', borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)' }}>
        <div className="shell grid sm:grid-cols-2 lg:grid-cols-4 gap-6" style={{ padding: '30px 0' }}>
          {stats.map((s, i) => (
            <div key={i} className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
              <div style={{ padding: 10, borderRadius: 14, background: 'var(--mint)', color: 'var(--forest)', flexShrink: 0 }}><s.icon size={19} /></div>
              <div>
                <div style={{ fontWeight: 800, fontSize: 14.5 }}>{s.title}</div>
                <div style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.5 }}>{s.text}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section id="methode" className="shell" style={{ padding: '86px 0 40px' }}>
        <div style={{ maxWidth: 700, marginBottom: 40 }}>
          <div className="eyebrow" style={{ marginBottom: 10 }}>{t('method.eyebrow')}</div>
          <h2 style={{ fontSize: 'clamp(32px, 4.6vw, 52px)', margin: '0 0 14px' }}>{t('method.title')}</h2>
          <p style={{ color: 'var(--muted)', fontSize: 16.5 }}>
            {t('method.text')}
          </p>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-5">
          {steps.map((s, i) => (
            <div key={i} className="card card-hover" style={{ padding: 24 }}>
              <div className="font-display" style={{ fontSize: 40, color: 'var(--clay)', lineHeight: 1 }}>{s.n}</div>
              <h3 style={{ fontSize: 21, margin: '14px 0 8px' }}>{s.title}</h3>
              <p style={{ color: 'var(--muted)', fontSize: 14.5, margin: 0 }}>{s.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="fonctionnalites" className="shell" style={{ padding: '56px 0 80px' }}>
        <div className="row-between" style={{ alignItems: 'flex-end', marginBottom: 34 }}>
          <div style={{ maxWidth: 680 }}>
            <div className="eyebrow" style={{ marginBottom: 10 }}>{t('features.eyebrow')}</div>
            <h2 style={{ fontSize: 'clamp(32px, 4.6vw, 52px)', margin: '0 0 12px' }}>{t('features.title')}</h2>
          </div>
          <Link href="/register" className="btn btn-clay">{t('features.cta')} <ArrowRight size={16} className="flip-rtl" /></Link>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {features.map((f, i) => (
            <article key={i} className="card card-hover" style={{ padding: 26 }}>
              <div style={{ width: 46, height: 46, borderRadius: 15, background: f.tone, display: 'grid', placeItems: 'center', color: 'var(--forest-dark)', marginBottom: 16 }}>
                <f.icon size={22} />
              </div>
              <h3 style={{ fontSize: 23, margin: '0 0 8px' }}>{f.title}</h3>
              <p style={{ color: 'var(--muted)', fontSize: 14.5, margin: 0 }}>{f.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="catalogue" className="shell" style={{ padding: '8px 0 80px' }}>
        <div className="card" style={{ padding: 'clamp(24px, 4vw, 44px)', background: 'linear-gradient(150deg, #fffdf9 0%, #eef5f1 100%)', borderColor: '#d8e6dd' }}>
          <div className="grid lg:grid-cols-[1.15fr_.85fr] gap-10 items-center">
            <div>
              <div className="eyebrow" style={{ marginBottom: 10 }}>{t('catalogue.eyebrow')}</div>
              <h2 style={{ fontSize: 'clamp(30px, 4.2vw, 46px)', margin: '0 0 14px' }}>{t('catalogue.title')}</h2>
              <p style={{ color: 'var(--muted)', fontSize: 15.5, marginBottom: 18 }}>
                {t('catalogue.text')}
              </p>
              <div className="stack" style={{ gap: 10 }}>
                {catalogueBullets.map((b, i) => (
                  <div key={i} className="row" style={{ alignItems: 'flex-start', gap: 10, flexWrap: 'nowrap' }}>
                    <span style={{ padding: 8, borderRadius: 12, background: 'var(--mint)', color: 'var(--forest)', flexShrink: 0 }}><b.icon size={16} /></span>
                    <span style={{ fontSize: 14.5, color: '#33423b' }}>{b.text}</span>
                  </div>
                ))}
              </div>
              <div className="row" style={{ marginTop: 22, gap: 10 }}>
                <Link href="/register" className="btn btn-primary">{t('catalogue.ctaPrimary')} <ArrowRight size={16} className="flip-rtl" /></Link>
                <Link href="/legal/sources" className="btn btn-secondary">{t('catalogue.ctaSecondary')}</Link>
              </div>
            </div>
            <ScanPortrait variant="inline" labels={scanLabels} />
          </div>
        </div>
      </section>

      <section style={{ background: '#173f34', color: '#eef6f1', padding: '84px 0' }}>
        <div className="shell grid lg:grid-cols-[1fr_1fr] gap-14 items-center">
          <div>
            <div className="eyebrow" style={{ color: '#e8c37b', marginBottom: 12 }}>{t('trust.eyebrow')}</div>
            <h2 style={{ fontSize: 'clamp(32px, 4.6vw, 52px)', margin: '0 0 18px', color: '#fff' }}>{t('trust.title')}</h2>
            <p style={{ color: 'rgba(238,246,241,.78)', fontSize: 16, marginBottom: 26 }}>
              {t('trust.text')}
            </p>
            <div className="stack" style={{ gap: 12 }}>
              {trustBullets.map((text, i) => (
                <div key={i} className="row" style={{ alignItems: 'flex-start', gap: 10, flexWrap: 'nowrap' }}>
                  <span style={{ width: 22, height: 22, borderRadius: 99, background: 'rgba(232,195,123,.2)', color: '#e8c37b', display: 'grid', placeItems: 'center', flexShrink: 0, marginTop: 1 }}><Check size={13} /></span>
                  <span style={{ fontSize: 14.5, color: 'rgba(238,246,241,.9)' }}>{text}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            {trustCards.map((c, i) => (
              <div key={i} style={{ background: 'rgba(255,255,255,.07)', border: '1px solid rgba(255,255,255,.12)', borderRadius: 22, padding: 22 }}>
                <c.icon size={22} color="#e8c37b" />
                <h3 style={{ fontSize: 20, margin: '12px 0 6px', color: '#fff' }}>{c.title}</h3>
                <p style={{ fontSize: 13.5, color: 'rgba(238,246,241,.74)', margin: 0 }}>{c.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="confidentialite" className="shell grid lg:grid-cols-2 gap-12 items-center" style={{ padding: '84px 0 40px' }}>
        <div>
          <div className="eyebrow" style={{ marginBottom: 10 }}>{t('privacy.eyebrow')}</div>
          <h2 style={{ fontSize: 'clamp(32px, 4.3vw, 48px)', margin: '0 0 16px' }}>{t('privacy.title')}</h2>
          <p style={{ color: 'var(--muted)', fontSize: 16, marginBottom: 20 }}>
            {t('privacy.text')}
          </p>
          <ul className="stack" style={{ gap: 10, listStyle: 'none', padding: 0, margin: '0 0 24px' }}>
            {privacyBullets.map((text, i) => (
              <li key={i} className="row" style={{ gap: 9, flexWrap: 'nowrap' }}><Check size={17} color="var(--forest)" style={{ flexShrink: 0 }} /><span style={{ fontSize: 14.5 }}>{text}</span></li>
            ))}
          </ul>
          <Link href="/legal/privacy" className="btn btn-secondary">{t('privacy.cta')}</Link>
        </div>
        <div className="card" style={{ padding: 28, background: 'linear-gradient(145deg, #fffdf9, #f1ece2)' }}>
          <div className="row" style={{ gap: 10, marginBottom: 18 }}>
            <LogoMark size={38} />
            <div>
              <div style={{ fontWeight: 800 }}>{t('privacy.panelTitle')}</div>
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{t('privacy.panelSubtitle')}</div>
            </div>
          </div>
          {privacyRows.map((r, i) => (
            <div key={i} className="row-between" style={{ padding: '11px 0', borderBottom: '1px solid var(--line)' }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>{r.label}</span>
              <span className={r.tone}>{r.value}</span>
            </div>
          ))}
          <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '14px 0 0' }}>
            {t('privacy.note')}
          </p>
        </div>
      </section>

      <section id="tarifs" className="shell" style={{ padding: '56px 0 40px' }}>
        <div style={{ textAlign: 'center', maxWidth: 650, margin: '0 auto 38px' }}>
          <div className="eyebrow" style={{ marginBottom: 10 }}>{t('pricing.eyebrow')}</div>
          <h2 style={{ fontSize: 'clamp(32px, 4.6vw, 52px)', margin: '0 0 12px' }}>{t('pricing.title')}</h2>
          <p style={{ color: 'var(--muted)', fontSize: 16 }}>{t('pricing.text')}</p>
        </div>
        <div className="grid md:grid-cols-3 gap-5 items-stretch">
          {PLANS.map((p) => {
            const copy = planCopy[p.id];
            return (
              <div key={p.id} className="card card-hover" style={{ padding: 28, position: 'relative', borderColor: p.featured ? 'var(--forest)' : 'var(--line)', borderWidth: p.featured ? 2 : 1, display: 'flex', flexDirection: 'column' }}>
                {p.featured && <span className="badge" style={{ position: 'absolute', top: -13, insetInlineStart: 28 }}>{t('pricing.featuredBadge')}</span>}
                <div className="eyebrow" style={{ color: p.featured ? 'var(--clay)' : 'var(--forest)' }}>{copy.name}</div>
                <div className="font-display" style={{ fontSize: 42, margin: '10px 0 4px' }}>{formatPlanPrice(p.priceMonthly)}</div>
                <p style={{ color: 'var(--muted)', fontSize: 14, minHeight: 44 }}>{copy.tagline}</p>
                <div className="divider" />
                <ul className="stack" style={{ gap: 9, listStyle: 'none', padding: 0, margin: '0 0 24px', flex: 1 }}>
                  {copy.highlights.map((h, i) => (
                    <li key={i} className="row" style={{ gap: 8, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                      <Check size={16} color="var(--forest)" style={{ flexShrink: 0, marginTop: 3 }} />
                      <span style={{ fontSize: 14 }}>{h}</span>
                    </li>
                  ))}
                </ul>
                <Link href="/register" className={p.featured ? 'btn btn-primary' : 'btn btn-secondary'} style={{ width: '100%' }}>
                  {p.id === 'free' ? t('pricing.ctaFree') : t('pricing.ctaChoose', { plan: copy.name })}
                </Link>
              </div>
            );
          })}
        </div>
        <p style={{ textAlign: 'center', fontSize: 12.5, color: 'var(--muted)', marginTop: 18 }}>
          {t('pricing.note')}
        </p>
      </section>

      <section id="faq" className="shell-narrow" style={{ padding: '64px 0 80px' }}>
        <div style={{ textAlign: 'center', marginBottom: 30 }}>
          <div className="eyebrow" style={{ marginBottom: 10 }}>{t('faq.eyebrow')}</div>
          <h2 style={{ fontSize: 'clamp(32px, 4.6vw, 48px)', margin: 0 }}>{t('faq.title')}</h2>
        </div>
        <div className="stack" style={{ gap: 12 }}>
          {faqs.map((f, i) => (
            <details key={i} className="card" style={{ padding: '18px 22px' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 800, fontSize: 16, listStyle: 'none', display: 'flex', justifyContent: 'space-between', gap: 14 }}>
                <span>{f.q}</span>
                <span style={{ color: 'var(--clay)', fontSize: 22, lineHeight: 1 }} aria-hidden="true">+</span>
              </summary>
              <p style={{ color: 'var(--muted)', fontSize: 14.5, margin: '12px 0 0' }}>{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="shell" style={{ paddingBottom: 84 }}>
        <div style={{ borderRadius: 34, padding: 'clamp(30px, 5vw, 60px)', background: 'linear-gradient(135deg, #e9785b 0%, #d96548 55%, #c5523a 100%)', color: '#fff', position: 'relative', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', width: 380, height: 380, borderRadius: '50%', border: '56px solid rgba(255,255,255,.1)', insetInlineEnd: -110, top: -140 }} />
          <div style={{ position: 'relative', maxWidth: 640 }}>
            <div className="eyebrow" style={{ marginBottom: 12, color: 'rgba(255,255,255,.8)' }}>{t('cta.eyebrow')}</div>
            <h2 style={{ fontSize: 'clamp(32px, 4.8vw, 54px)', color: '#fff', margin: '0 0 16px' }}>{t('cta.title')}</h2>
            <p style={{ fontSize: 16, color: 'rgba(255,255,255,.88)', marginBottom: 26 }}>
              {t('cta.text')}
            </p>
            <div className="row">
              <Link href="/register" className="btn btn-secondary btn-lg" style={{ color: 'var(--ink)' }}>{t('cta.primary')} <ArrowRight size={18} className="flip-rtl" /></Link>
              <Link href="/login" className="btn btn-lg" style={{ color: '#fff', border: '1.5px solid rgba(255,255,255,.5)' }}>{t('cta.secondary')}</Link>
            </div>
          </div>
        </div>
        <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 22, lineHeight: 1.6 }}>{t('footer.disclaimerMedical')}</p>
      </section>

      <PublicFooter />
    </div>
  );
}
