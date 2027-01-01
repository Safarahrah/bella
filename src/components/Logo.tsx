import Link from 'next/link';

/** Marque originale BELLA : un cercle solaire traversé d'une feuille-stigmate. */
export function LogoMark({ size = 34, light = false }: { size?: number; light?: boolean }) {
  const ink = light ? '#f6f2ea' : '#1f5c4a';
  const gold = '#e8c37b';
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={{ flexShrink: 0 }}>
      <rect width="64" height="64" rx="19" fill={light ? 'rgba(255,255,255,.12)' : ink} />
      <circle cx="32" cy="32" r="15" fill="none" stroke={light ? '#f6f2ea' : '#f6f2ea'} strokeWidth="3.5" />
      <path d="M32 13c8 8 8 30 0 38-8-8-8-30 0-38Z" fill={gold} opacity=".95" />
      <circle cx="32" cy="32" r="3.8" fill={light ? '#173f34' : ink} />
      <circle cx="46" cy="18" r="3" fill={gold} />
    </svg>
  );
}

export function Logo({ light = false, href = '/', homeLabel = 'BELLA — accueil' }: { light?: boolean; href?: string; homeLabel?: string }) {
  return (
    <Link href={href} dir="ltr" className="inline-flex items-center gap-2.5 no-underline" style={{ color: light ? '#fff' : 'var(--ink)' }} aria-label={homeLabel}>
      <LogoMark light={light} />
      <span className="font-display" style={{ fontSize: 26, fontWeight: 600, letterSpacing: '-0.03em' }}>
        BELLA<span style={{ color: light ? '#e8c37b' : 'var(--clay)' }}>.</span>
      </span>
    </Link>
  );
}
