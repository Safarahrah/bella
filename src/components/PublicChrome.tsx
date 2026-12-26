import Link from 'next/link';
import { Logo } from './Logo';
import { DISCLAIMER_MEDICAL } from '@/lib/constants';

export function PublicHeader() {
  return (
    <header style={{ position: 'relative', zIndex: 10 }}>
      <div className="shell row-between" style={{ padding: '20px 0' }}>
        <Logo />
        <nav className="hidden md:flex items-center gap-7 text-sm font-semibold" aria-label="Navigation principale" style={{ color: '#3a4a43' }}>
          <Link href="/#fonctionnalites" className="hover:text-[#1f5c4a]">Fonctionnalités</Link>
          <Link href="/#methode" className="hover:text-[#1f5c4a]">Notre méthode</Link>
          <Link href="/#confidentialite" className="hover:text-[#1f5c4a]">Confidentialité</Link>
          <Link href="/#tarifs" className="hover:text-[#1f5c4a]">Tarifs</Link>
          <Link href="/#faq" className="hover:text-[#1f5c4a]">FAQ</Link>
        </nav>
        <div className="row" style={{ gap: 8 }}>
          <Link href="/login" className="btn btn-ghost btn-sm">Se connecter</Link>
          <Link href="/register" className="btn btn-primary btn-sm">Commencer gratuitement</Link>
        </div>
      </div>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer style={{ background: '#173f34', color: '#e7f0ea', marginTop: 0 }}>
      <div className="shell" style={{ padding: '52px 0 28px' }}>
        <div className="grid md:grid-cols-4 gap-10">
          <div className="md:col-span-2" style={{ maxWidth: 420 }}>
            <Logo light />
            <p style={{ color: 'rgba(231,240,234,.72)', fontSize: 14, marginTop: 14 }}>
              Une plateforme indépendante pour comprendre votre peau, lire les étiquettes et construire une routine réaliste — sans promesses magiques.
            </p>
            <p style={{ color: 'rgba(231,240,234,.52)', fontSize: 12, marginTop: 18, lineHeight: 1.6 }}>{DISCLAIMER_MEDICAL}</p>
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '.12em', textTransform: 'uppercase', color: '#e8c37b', marginBottom: 12 }}>Explorer</div>
            <ul className="stack" style={{ gap: 8, listStyle: 'none', padding: 0, margin: 0, fontSize: 14 }}>
              <li><Link href="/#fonctionnalites" style={{ color: 'rgba(231,240,234,.82)' }}>Fonctionnalités</Link></li>
              <li><Link href="/#methode" style={{ color: 'rgba(231,240,234,.82)' }}>Notre méthode</Link></li>
              <li><Link href="/#tarifs" style={{ color: 'rgba(231,240,234,.82)' }}>Tarifs</Link></li>
              <li><Link href="/#faq" style={{ color: 'rgba(231,240,234,.82)' }}>Questions fréquentes</Link></li>
              <li><Link href="/login" style={{ color: 'rgba(231,240,234,.82)' }}>Se connecter</Link></li>
            </ul>
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '.12em', textTransform: 'uppercase', color: '#e8c37b', marginBottom: 12 }}>Informations</div>
            <ul className="stack" style={{ gap: 8, listStyle: 'none', padding: 0, margin: 0, fontSize: 14 }}>
              <li><Link href="/legal/terms" style={{ color: 'rgba(231,240,234,.82)' }}>Conditions d’utilisation</Link></li>
              <li><Link href="/legal/privacy" style={{ color: 'rgba(231,240,234,.82)' }}>Confidentialité & données de santé</Link></li>
              <li><Link href="/legal/medical" style={{ color: 'rgba(231,240,234,.82)' }}>Limites médicales & IA</Link></li>
              <li><Link href="/legal/sources" style={{ color: 'rgba(231,240,234,.82)' }}>Sources & licences</Link></li>
            </ul>
          </div>
        </div>
        <div className="row-between" style={{ borderTop: '1px solid rgba(255,255,255,.12)', marginTop: 34, paddingTop: 18, fontSize: 12.5, color: 'rgba(231,240,234,.58)' }}>
          <span>© {new Date().getFullYear()} BELLA. Plateforme indépendante de bien-être cutané.</span>
          <span>Conçue pour être lisible, prudente et explicable.</span>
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
