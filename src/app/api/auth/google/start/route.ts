import { NextRequest, NextResponse } from 'next/server';
import {
  applyOAuthStateCookie,
  buildGoogleAuthorizationUrl,
  getGoogleOAuthConfig,
  OAUTH_STATE_TTL_SECONDS,
  oauthErrorRedirect,
  resolveAuthBaseUrl,
  safeNextPath,
} from '@/lib/google-oauth';
import { clientIp, rateLimit } from '@/lib/http';

export const dynamic = 'force-dynamic';

/** Démarre le flux OAuth 2.0 Google (Authorization Code + PKCE + state/nonce signés). */
export async function GET(req: NextRequest) {
  const baseUrl = resolveAuthBaseUrl(req);
  const cfg = getGoogleOAuthConfig();
  if (!cfg) return oauthErrorRedirect(baseUrl, 'indisponible', false);

  // Limiteur simple en mémoire : freine le déclenchement massif de redirections depuis une même IP.
  if (!rateLimit(`oauth-start:${clientIp(req)}`, 30, 15 * 60 * 1000).ok) {
    return oauthErrorRedirect(baseUrl, 'erreur', false);
  }

  const redirectUri = `${baseUrl}/api/auth/google/callback`;
  const next = safeNextPath(req.nextUrl.searchParams.get('next'));
  const { url, stateCookieValue } = buildGoogleAuthorizationUrl(cfg, { redirectUri, next });

  const res = NextResponse.redirect(url, 302);
  return applyOAuthStateCookie(res, baseUrl, stateCookieValue, OAUTH_STATE_TTL_SECONDS);
}
