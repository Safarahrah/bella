// Configuration i18n partagée client/serveur (aucun import serveur ici).
// La langue est portée par un cookie (pas de préfixe d'URL) pour ne casser ni les
// redirections de connexion, ni OAuth, ni les routes API existantes.

export const LOCALES = ['fr', 'en', 'ar', 'es', 'zh-CN'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'fr';
export const LOCALE_COOKIE = 'BELLA_LOCALE';
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Nom natif de chaque langue (affiché dans le sélecteur). */
export const LOCALE_NAMES: Record<Locale, string> = {
  fr: 'Français',
  en: 'English',
  ar: 'العربية',
  es: 'Español',
  'zh-CN': '简体中文',
};

/** Code BCP 47 utilisé dans <html lang="…"> et par Intl. */
export const LOCALE_HTML_LANG: Record<Locale, string> = {
  fr: 'fr',
  en: 'en',
  ar: 'ar',
  es: 'es',
  'zh-CN': 'zh-CN',
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** Normalise une valeur libre (cookie, en-tête Accept-Language, profil) vers une locale supportée. */
export function normalizeLocale(value: string | null | undefined): Locale {
  if (!value) return DEFAULT_LOCALE;
  const raw = value.trim();
  if (isLocale(raw)) return raw;
  const lower = raw.toLowerCase();
  if (lower === 'zh' || lower.startsWith('zh-') || lower.startsWith('zh_')) return 'zh-CN';
  if (lower.startsWith('fr')) return 'fr';
  if (lower.startsWith('en')) return 'en';
  if (lower.startsWith('ar')) return 'ar';
  if (lower.startsWith('es')) return 'es';
  return DEFAULT_LOCALE;
}

/** Extrait la meilleure langue d'un en-tête Accept-Language. */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale {
  if (!header) return DEFAULT_LOCALE;
  const parts = header
    .split(',')
    .map((chunk) => {
      const [tag, ...params] = chunk.trim().split(';');
      const qParam = params.find((p) => p.trim().startsWith('q='));
      const q = qParam ? Number(qParam.trim().slice(2)) : 1;
      return { tag: tag.trim(), q: Number.isFinite(q) ? q : 0 };
    })
    .filter((p) => p.tag)
    .sort((a, b) => b.q - a.q);
  for (const part of parts) {
    const raw = part.tag.toLowerCase();
    if (raw.startsWith('zh')) return 'zh-CN';
    if (raw.startsWith('fr')) return 'fr';
    if (raw.startsWith('en')) return 'en';
    if (raw.startsWith('ar')) return 'ar';
    if (raw.startsWith('es')) return 'es';
  }
  return DEFAULT_LOCALE;
}

export function dirFor(locale: Locale): 'rtl' | 'ltr' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}
