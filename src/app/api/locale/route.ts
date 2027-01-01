import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { isLocale, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, normalizeLocale } from '@/i18n/config';

export const dynamic = 'force-dynamic';

/** Langue mémorisée dans le cookie (français par défaut). */
export async function GET() {
  const store = await cookies();
  return NextResponse.json({ locale: normalizeLocale(store.get(LOCALE_COOKIE)?.value) });
}

/**
 * Change la langue de l'interface : mémorisée dans le cookie BELLA_LOCALE (un an).
 * La résolution serveur (cookie puis Accept-Language puis français) se fait dans src/i18n/request.ts.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { locale?: unknown };
  if (!isLocale(body.locale)) return NextResponse.json({ error: 'invalid locale' }, { status: 400 });
  const locale = body.locale;
  const res = NextResponse.json({ ok: true, locale });
  res.cookies.set(LOCALE_COOKIE, locale, {
    path: '/',
    maxAge: LOCALE_COOKIE_MAX_AGE,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' || process.env.APP_URL?.startsWith('https://'),
    httpOnly: false,
  });
  return res;
}
