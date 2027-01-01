import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Logo } from './Logo';
import { LocaleSwitcher } from './LocaleSwitcher';

export async function PublicHeader() {
  const t = await getTranslations('home.header');
  return (
    <header style={{ position: 'relative', zIndex: 10 }}>
      <div className="shell site-header-inner">
        <Logo homeLabel={t('logoAria')} />
        <nav className="hidden md:flex items-center gap-7 text-sm font-semibold" aria-label={t('navAria')} style={{ color: '#3a4a43' }}>
          <Link href="/#fonctionnalites" className="hover:text-[#1f5c4a]">{t('navFeatures')}</Link>
          <Link href="/#methode" className="hover:text-[#1f5c4a]">{t('navMethod')}</Link>
          <Link href="/#confidentialite" className="hover:text-[#1f5c4a]">{t('navPrivacy')}</Link>
          <Link href="/#tarifs" className="hover:text-[#1f5c4a]">{t('navPricing')}</Link>
          <Link href="/#faq" className="hover:text-[#1f5c4a]">{t('navFaq')}</Link>
        </nav>
        <div className="site-header-actions">
          <LocaleSwitcher />
          <Link href="/login" className="btn btn-ghost btn-sm">{t('login')}</Link>
          <Link href="/register" className="btn btn-primary btn-sm">{t('register')}</Link>
        </div>
      </div>
    </header>
  );
}

export async function PublicFooter() {
  const t = await getTranslations('home.footer');
  return (
    <footer style={{ background: '#173f34', color: '#e7f0ea', marginTop: 0 }}>
      <div className="shell" style={{ padding: '52px 0 28px' }}>
        <div className="grid md:grid-cols-4 gap-10">
          <div className="md:col-span-2" style={{ maxWidth: 420 }}>
            <Logo light homeLabel={t('logoAria')} />
            <p style={{ color: 'rgba(231,240,234,.72)', fontSize: 14, marginTop: 14 }}>
              {t('tagline')}
            </p>
            <p style={{ color: 'rgba(231,240,234,.52)', fontSize: 12, marginTop: 18, lineHeight: 1.6 }}>{t('disclaimerMedical')}</p>
          </div>
          <div>
            <div className="eyebrow" style={{ color: '#e8c37b', marginBottom: 12 }}>{t('explore')}</div>
            <ul className="stack" style={{ gap: 8, listStyle: 'none', padding: 0, margin: 0, fontSize: 14 }}>
              <li><Link href="/#fonctionnalites" style={{ color: 'rgba(231,240,234,.82)' }}>{t('features')}</Link></li>
              <li><Link href="/#methode" style={{ color: 'rgba(231,240,234,.82)' }}>{t('method')}</Link></li>
              <li><Link href="/#tarifs" style={{ color: 'rgba(231,240,234,.82)' }}>{t('pricing')}</Link></li>
              <li><Link href="/#faq" style={{ color: 'rgba(231,240,234,.82)' }}>{t('faq')}</Link></li>
              <li><Link href="/login" style={{ color: 'rgba(231,240,234,.82)' }}>{t('login')}</Link></li>
            </ul>
          </div>
          <div>
            <div className="eyebrow" style={{ color: '#e8c37b', marginBottom: 12 }}>{t('info')}</div>
            <ul className="stack" style={{ gap: 8, listStyle: 'none', padding: 0, margin: 0, fontSize: 14 }}>
              <li><Link href="/legal/terms" style={{ color: 'rgba(231,240,234,.82)' }}>{t('terms')}</Link></li>
              <li><Link href="/legal/privacy" style={{ color: 'rgba(231,240,234,.82)' }}>{t('privacy')}</Link></li>
              <li><Link href="/legal/medical" style={{ color: 'rgba(231,240,234,.82)' }}>{t('medical')}</Link></li>
              <li><Link href="/legal/sources" style={{ color: 'rgba(231,240,234,.82)' }}>{t('sources')}</Link></li>
            </ul>
          </div>
        </div>
        <div className="row-between" style={{ borderTop: '1px solid rgba(255,255,255,.12)', marginTop: 34, paddingTop: 18, fontSize: 12.5, color: 'rgba(231,240,234,.58)' }}>
          <span>{t('copyright', { year: new Date().getFullYear() })}</span>
          <span>{t('signature')}</span>
        </div>
      </div>
    </footer>
  );
}

export function LegalShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div style={{ background: 'var(--bg)', minHeight: '100vh' }}>
      <PublicHeader />
      <main className="shell-narrow" style={{ padding: '26px 0 80px' }}>
        <div className="eyebrow" style={{ marginBottom: 8 }}>Informations légales & transparence</div>
        <h1 style={{ fontSize: 'clamp(34px, 5vw, 52px)', margin: '0 0 10px' }}>{title}</h1>
        <p style={{ color: 'var(--muted)', fontSize: 16, marginBottom: 26 }}>{subtitle}</p>
        <article className="card prose-bella" style={{ padding: '32px clamp(20px, 4vw, 44px)' }}>{children}</article>
      </main>
      <PublicFooter />
    </div>
  );
}
