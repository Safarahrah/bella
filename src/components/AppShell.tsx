'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard, UserRound, Sparkles, Camera, ScanBarcode, Apple, MessageCircle, LineChart,
  CreditCard, Settings, ShieldCheck, LogOut, Menu, X, LibraryBig, Leaf, Lock,
} from 'lucide-react';
import { LogoMark } from './Logo';
import { api, cx } from '@/lib/client';

interface ShellUser {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
  plan: string;
  planLabel: string;
}

const groups: Array<{ label: string; items: Array<{ href: string; label: string; icon: React.ComponentType<{ size?: number }>; admin?: boolean; paid?: boolean }> }> = [
  {
    label: 'Quotidien',
    items: [
      { href: '/dashboard', label: 'Vue d’ensemble', icon: LayoutDashboard, paid: true },
      { href: '/routine', label: 'Ma routine', icon: Sparkles, paid: true },
      { href: '/tracking', label: 'Suivi & journal', icon: LineChart, paid: true },
      { href: '/assistant', label: 'Assistant IA', icon: MessageCircle, paid: true },
    ],
  },
  {
    label: 'Analyses',
    items: [
      { href: '/scan/face', label: 'Scan visage', icon: Camera, paid: true },
      { href: '/scan/cosmetic', label: 'Cosmétique', icon: ScanBarcode, paid: true },
      { href: '/scan/food', label: 'Alimentaire', icon: Apple, paid: true },
      { href: '/catalog', label: 'Catalogue', icon: LibraryBig, paid: true },
    ],
  },
  {
    label: 'Mon compte',
    items: [
      { href: '/profile', label: 'Profil de peau', icon: UserRound },
      { href: '/billing', label: 'Abonnement', icon: CreditCard },
      { href: '/settings', label: 'Paramètres & données', icon: Settings },
      { href: '/admin', label: 'Administration', icon: ShieldCheck, admin: true },
    ],
  },
];

export function AppShell({ user, unread, children }: { user: ShellUser; unread: number; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // on redirige quand même vers la page de connexion
    }
    router.push('/login');
    router.refresh();
  }

  const sidebar = (
    <>
      <div className="row-between" style={{ padding: '0 6px' }}>
        <Link href="/dashboard" className="inline-flex items-center gap-2.5 no-underline" style={{ color: '#fff' }} onClick={() => setOpen(false)}>
          <LogoMark light size={34} />
          <span className="font-display" style={{ fontSize: 25, fontWeight: 600, letterSpacing: '-0.02em' }}>BELLA<span style={{ color: '#e8c37b' }}>.</span></span>
        </Link>
        <button className="btn btn-ghost btn-icon md:hidden" onClick={() => setOpen(false)} aria-label="Fermer le menu" style={{ color: '#fff' }}><X size={18} /></button>
      </div>
      <div style={{ background: 'rgba(255,255,255,.08)', borderRadius: 16, padding: '12px 13px', marginTop: 2 }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.name || 'Membre BELLA'}</div>
        <div style={{ fontSize: 12, color: 'rgba(238,246,241,.6)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.email}</div>
        <div className="row" style={{ marginTop: 8, gap: 6 }}>
          <span className="badge" style={{ background: 'rgba(232,195,123,.2)', color: '#f4dca8', fontSize: 11 }}>{user.plan === 'pro' ? `Plan ${user.planLabel}` : user.planLabel}</span>
          {unread > 0 && <span className="badge" style={{ background: '#e9785b', color: '#fff', fontSize: 11 }}>{unread} nouvelle{unread > 1 ? 's' : ''}</span>}
        </div>
      </div>
      <nav style={{ flex: 1 }} aria-label="Navigation de l’application">
        {groups.map((g) => {
          const items = g.items.filter((i) => !i.admin || user.role === 'admin');
          if (!items.length) return null;
          return (
            <div key={g.label}>
              <div className="side-section">{g.label}</div>
              {items.map((item) => {
                const locked = !!item.paid && user.plan !== 'pro';
                const href = locked ? '/billing' : item.href;
                const active = !locked && (pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href + '/')));
                return (
                  <Link key={item.href} href={href} className={cx('side-link', active && 'active')} onClick={() => setOpen(false)} aria-current={active ? 'page' : undefined} title={locked ? 'Abonnement BELLA Pro requis' : undefined}>
                    <item.icon size={18} />
                    <span style={{ flex: 1 }}>{item.label}</span>
                    {locked && <Lock size={14} style={{ opacity: .75 }} aria-label="Abonnement BELLA Pro requis" />}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>
      <div style={{ borderTop: '1px solid rgba(255,255,255,.12)', paddingTop: 14 }}>
        <div className="row" style={{ gap: 7, padding: '0 10px 10px', color: 'rgba(238,246,241,.55)', fontSize: 11.5 }}>
          <Leaf size={13} /> Bien-être cutané, pas un diagnostic.
        </div>
        <button type="button" onClick={logout} disabled={loggingOut} className="side-link" style={{ width: '100%', background: 'none', border: 0, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit' }}>
          <LogOut size={18} /> {loggingOut ? 'Déconnexion…' : 'Se déconnecter'}
        </button>
      </div>
    </>
  );

  return (
    <div className="app-grid">
      <aside className="sidebar" aria-label="Barre latérale">{sidebar}</aside>
      {open && (
        <>
          <div className="sidebar-backdrop" onClick={() => setOpen(false)} />
          <aside className="sidebar open" aria-label="Menu mobile">{sidebar}</aside>
        </>
      )}
      <div style={{ minWidth: 0 }}>
        <div className="topbar-mobile">
          <button className="btn btn-secondary btn-icon" onClick={() => setOpen(true)} aria-label="Ouvrir le menu"><Menu size={19} /></button>
          <Link href="/dashboard" className="inline-flex items-center gap-2 no-underline"><LogoMark size={28} /><span className="font-display" style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em' }}>BELLA<span style={{ color: 'var(--clay)' }}>.</span></span></Link>
          <span className="badge" style={{ fontSize: 11 }}>{user.plan === 'pro' ? `Plan ${user.planLabel}` : user.planLabel}</span>
        </div>
        <main className="main-pad">{children}</main>
      </div>
    </div>
  );
}
