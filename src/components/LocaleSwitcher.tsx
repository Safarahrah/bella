'use client';

import { useEffect, useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Globe } from 'lucide-react';
import { LOCALES, LOCALE_HTML_LANG, LOCALE_NAMES, dirFor, type Locale } from '@/i18n/config';

/** Sélecteur de langue : mémorise le choix en cookie BELLA_LOCALE via /api/locale puis rafraîchit l'arbre serveur. */
export function LocaleSwitcher({ tone = 'dark' }: { tone?: 'dark' | 'light' }) {
  const locale = useLocale() as Locale;
  const t = useTranslations('login');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [value, setValue] = useState<Locale>(locale);

  // Le locale serveur peut changer après router.refresh() (cookie ou Accept-Language).
  useEffect(() => {
    setValue(locale);
  }, [locale]);

  async function change(next: Locale) {
    const previous = value;
    setValue(next);
    try {
      const res = await fetch('/api/locale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ locale: next }),
      });
      if (!res.ok) throw new Error('locale update failed');
      document.documentElement.lang = LOCALE_HTML_LANG[next];
      document.documentElement.dir = dirFor(next);
      startTransition(() => router.refresh());
    } catch {
      setValue(previous);
    }
  }

  const color = tone === 'light' ? 'rgba(238,246,241,.85)' : 'var(--ink)';
  const bg = tone === 'light' ? 'rgba(255,255,255,.1)' : 'rgba(28,42,36,.05)';
  const border = tone === 'light' ? 'rgba(255,255,255,.16)' : 'var(--line)';

  return (
    <label
      className="inline-flex items-center gap-1.5"
      style={{ color, background: bg, border: `1px solid ${border}`, borderRadius: 999, padding: '5px 9px', fontSize: 12.5, fontWeight: 700, lineHeight: 1.2 }}
    >
      <Globe size={14} aria-hidden="true" />
      <span className="sr-only">{t('language')}</span>
      <select
        aria-label={t('language')}
        data-testid="locale-switcher"
        value={value}
        disabled={pending}
        onChange={(e) => change(e.target.value as Locale)}
        style={{ background: 'transparent', color, border: 0, outline: 'none', fontFamily: 'inherit', fontWeight: 700, fontSize: 12.5, cursor: 'pointer' }}
      >
        {LOCALES.map((l) => (
          <option key={l} value={l} lang={LOCALE_HTML_LANG[l]} style={{ color: '#1c2a24', background: '#fff' }}>
            {LOCALE_NAMES[l]}
          </option>
        ))}
      </select>
    </label>
  );
}
