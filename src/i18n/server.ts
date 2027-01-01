import { getLocale, getTranslations } from 'next-intl/server';
import { normalizeLocale, type Locale } from './config';

export interface RequestI18n {
  locale: Locale;
  t: (key: string, params?: Record<string, string | number>) => string;
  has: (key: string) => boolean;
}

/**
 * Traducteur de requête (cookie BELLA_LOCALE) pour les routes API et composants serveur.
 * Les clés absentes retombent sur le français par next-intl.
 */
export async function getRequestLocale(): Promise<RequestI18n> {
  const locale = normalizeLocale(await getLocale());
  const translator = await getTranslations({ locale });
  return {
    locale,
    t: (key, params) => translator(key, params as never),
    has: (key) => translator.has(key as never),
  };
}
