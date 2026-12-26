import Link from 'next/link';
import { Logo } from '@/components/Logo';
import { ShieldCheck, Sparkles, LineChart } from 'lucide-react';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen grid lg:grid-cols-[1fr_1.05fr]" style={{ background: 'var(--bg)' }}>
      <aside className="hidden lg:flex flex-col justify-between" style={{ background: '#173f34', color: '#eef6f1', padding: '38px 42px', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', width: 420, height: 420, borderRadius: '50%', background: 'rgba(232,195,123,.14)', top: -140, right: -160 }} />
        <div style={{ position: 'absolute', width: 300, height: 300, borderRadius: '50%', background: 'rgba(233,120,91,.16)', bottom: -110, left: -90 }} />
        <div style={{ position: 'relative' }}>
          <Logo light />
        </div>
        <div style={{ position: 'relative', maxWidth: 470 }}>
          <div style={{ color: '#e8c37b', fontSize: 12, fontWeight: 800, letterSpacing: '.14em', textTransform: 'uppercase', marginBottom: 14 }}>Votre espace peau</div>
          <h2 style={{ fontSize: 'clamp(34px, 3.6vw, 54px)', color: '#fff', margin: '0 0 18px' }}>Comprendre sa peau, c’est déjà en prendre soin.</h2>
          <p style={{ color: 'rgba(238,246,241,.78)', fontSize: 15.5, marginBottom: 28 }}>
            Profil, routine, scans explicables, assistant IA et suivi : tout est réuni dans un espace personnel, chiffré et lisible.
          </p>
          <div className="stack" style={{ gap: 12 }}>
            {[
              { icon: Sparkles, text: 'Routine matin et soir adaptée à votre profil' },
              { icon: LineChart, text: 'Suivi de vos habitudes et de vos indicateurs' },
              { icon: ShieldCheck, text: 'Photos chiffrées, export et suppression inclus' },
            ].map((i) => (
              <div key={i.text} className="row" style={{ gap: 11, flexWrap: 'nowrap' }}>
                <span style={{ width: 34, height: 34, borderRadius: 11, background: 'rgba(255,255,255,.1)', display: 'grid', placeItems: 'center', color: '#e8c37b', flexShrink: 0 }}><i.icon size={17} /></span>
                <span style={{ fontSize: 14.5, color: 'rgba(238,246,241,.9)' }}>{i.text}</span>
              </div>
            ))}
          </div>
        </div>
        <div style={{ position: 'relative', fontSize: 12, color: 'rgba(238,246,241,.5)' }}>BELLA — bien-être cutané, sans diagnostic médical.</div>
      </aside>
      <main className="flex flex-col" style={{ padding: '26px clamp(20px, 5vw, 60px)' }}>
        <div className="row-between">
          <div className="lg:hidden"><Logo /></div>
          <Link href="/" className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }}>← Retour à l’accueil</Link>
        </div>
        <div className="flex-1 flex items-center justify-center" style={{ padding: '30px 0' }}>
          <div style={{ width: '100%', maxWidth: 440 }}>{children}</div>
        </div>
      </main>
    </div>
  );
}
