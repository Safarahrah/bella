import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  applyOAuthStateCookie,
  exchangeGoogleCode,
  getGoogleOAuthConfig,
  GoogleOAuthError,
  OAUTH_STATE_COOKIE,
  oauthErrorRedirect,
  provisionGoogleUser,
  resolveAuthBaseUrl,
  verifyGoogleIdToken,
  verifyOAuthState,
} from '@/lib/google-oauth';
import { createSession } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { clientIp } from '@/lib/http';

export const dynamic = 'force-dynamic';

function sameValue(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/** Callback OAuth 2.0 Google : vérifie l'état signé, échange le code, valide l'ID token et ouvre une session BELLA. */
export async function GET(req: NextRequest) {
  const baseUrl = resolveAuthBaseUrl(req);
  const cfg = getGoogleOAuthConfig();
  if (!cfg) return oauthErrorRedirect(baseUrl, 'indisponible', false);

  const state = verifyOAuthState(req.cookies.get(OAUTH_STATE_COOKIE)?.value, cfg.authSecret);
  if (!state) return oauthErrorRedirect(baseUrl, 'state');

  const providerError = req.nextUrl.searchParams.get('error');
  if (providerError) {
    return oauthErrorRedirect(baseUrl, providerError === 'access_denied' ? 'refus' : 'erreur');
  }

  const returnedState = req.nextUrl.searchParams.get('state') || '';
  if (!sameValue(returnedState, state.state)) return oauthErrorRedirect(baseUrl, 'state');

  const code = req.nextUrl.searchParams.get('code') || '';
  if (!code || code.length > 2048) return oauthErrorRedirect(baseUrl, 'erreur');

  const ip = clientIp(req);
  try {
    const tokens = await exchangeGoogleCode(cfg, {
      code,
      codeVerifier: state.codeVerifier,
      redirectUri: state.redirectUri,
    });
    const identity = await verifyGoogleIdToken(cfg, tokens.id_token, state.nonce);
    const provisioned = await provisionGoogleUser(identity);
    await createSession(provisioned.userId, { ip, userAgent: req.headers.get('user-agent') || undefined });
    await audit(provisioned.isNew ? 'auth.register' : 'auth.login', {
      actorId: provisioned.userId,
      entityType: 'user',
      entityId: provisioned.userId,
      ip,
      metadata: { provider: 'google', newAccount: provisioned.isNew, linked: provisioned.linked },
    });
    const destination = provisioned.isNew ? '/profile?bienvenue=1' : state.next;
    const res = NextResponse.redirect(new URL(destination, baseUrl), 303);
    return applyOAuthStateCookie(res, baseUrl, '', 0);
  } catch (e) {
    if (e instanceof GoogleOAuthError) {
      if (e.code === 'disabled') {
        await audit('auth.login_failed', { ip, metadata: { provider: 'google', reason: 'disabled' } });
        return oauthErrorRedirect(baseUrl, 'desactive');
      }
      if (e.code === 'email_unverified') return oauthErrorRedirect(baseUrl, 'email_non_verifie');
      console.error('[google-oauth] échec callback:', e.code);
      return oauthErrorRedirect(baseUrl, 'erreur');
    }
    console.error('[google-oauth] erreur interne:', e instanceof Error ? e.message : 'inconnue');
    return oauthErrorRedirect(baseUrl, 'erreur');
  }
}
