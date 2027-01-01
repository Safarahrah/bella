import { getRequestConfig } from 'next-intl/server';
import { cookies, headers } from 'next/headers';
import { isLocale, LOCALE_COOKIE, localeFromAcceptLanguage, type Locale } from './config';
import fr from '../../messages/fr.json';
import en from '../../messages/en.json';
import ar from '../../messages/ar.json';
import es from '../../messages/es.json';
import zhCN from '../../messages/zh-CN.json';

const MESSAGES: Record<Locale, Record<string, unknown>> = {
  fr: fr as Record<string, unknown>,
  en: en as Record<string, unknown>,
  ar: ar as Record<string, unknown>,
  es: es as Record<string, unknown>,
  'zh-CN': zhCN as Record<string, unknown>,
};

/**
 * Résolution de la langue côté serveur :
 * 1. cookie BELLA_LOCALE s'il est valide (choix explicite de l'utilisateur) ;
 * 2. sinon langue du navigateur (en-tête Accept-Language) ;
 * 3. sinon français.
 * Aucun segment d'URL n'est ajouté : /login, /dashboard, /api/* restent inchangés.
 */
export default getRequestConfig(async () => {
  const store = await cookies();
  const cookieLocale = store.get(LOCALE_COOKIE)?.value;
  let locale: Locale;
  if (isLocale(cookieLocale)) {
    locale = cookieLocale;
  } else {
    const h = await headers();
    locale = localeFromAcceptLanguage(h.get('accept-language'));
  }
  return {
    locale,
    messages: MESSAGES[locale],
    timeZone: 'Europe/Paris',
  };
});
