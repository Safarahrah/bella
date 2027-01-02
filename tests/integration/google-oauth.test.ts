import crypto from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  TestClient,
  TEST_PASSWORD,
  nextTestIp,
  registerTestUser,
  uniqueTestEmail,
} from '../helpers/client';
import { dbQuery } from '../helpers/db';
import { resolveTestBaseUrl } from '../helpers/server';
import { readMockGoogleRuntime, type MockGoogleRuntime } from '../helpers/mock-google';
import { signOAuthState } from '@/lib/oauth-state';

const BASE = resolveTestBaseUrl();
const runtime = readMockGoogleRuntime();
const RT: MockGoogleRuntime = runtime ?? { url: 'http://127.0.0.1:9', clientId: '', clientSecret: '' };
const AUTH_SECRET = process.env.AUTH_SECRET || '';
const googleDescribe = runtime ? describe : describe.skip;

afterAll(async () => {
  // Nettoyage ciblé : seuls les comptes de test créés ici (e-mails en @integration.bella.test) sont supprimés.
  await dbQuery(`DELETE FROM users WHERE email ILIKE '%@integration.bella.test'`);
});

function freshClient(): TestClient {
  return new TestClient(BASE, nextTestIp());
}

function identity(label: string) {
  return {
    sub: `itest-google-sub-${label}-${crypto.randomBytes(6).toString('hex')}`,
    email: uniqueTestEmail(`google-${label}`),
    name: `Google ${label}`,
  };
}

function findSetCookie(headers: Headers, name: string): string | undefined {
  return headers.getSetCookie().find((c) => c.startsWith(`${name}=`));
}

async function mockControl<T = unknown>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${RT.url}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Contrôle du faux Google en échec (${res.status})`);
  return (await res.json()) as T;
}

async function beginFlow(client: TestClient, next?: string) {
  const path = next ? `/api/auth/google/start?next=${encodeURIComponent(next)}` : '/api/auth/google/start';
  const res = await client.get(path);
  const location = res.headers.get('location') || '';
  const url = new URL(location);
  const stateSetCookie = findSetCookie(res.headers, 'bella_oauth_state') || '';
  const cookiePair = stateSetCookie.split(';')[0] || '';
  const rawValue = cookiePair.slice('bella_oauth_state='.length);
  const payloadPart = rawValue.split('.')[0] || '';
  let payload: Record<string, any> = {};
  try {
    payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
  } catch {
    payload = {};
  }
  return {
    res,
    location,
    url,
    stateSetCookie,
    cookiePair,
    payload,
    state: url.searchParams.get('state') || '',
    nonce: url.searchParams.get('nonce') || '',
    codeChallenge: url.searchParams.get('code_challenge') || '',
    redirectUri: url.searchParams.get('redirect_uri') || '',
  };
}

async function issueGrant(input: { nonce: string; codeChallenge: string; redirectUri?: string; claims: Record<string, unknown>; failToken?: boolean }) {
  const out = await mockControl<{ code: string }>('/__control/grant', input);
  return out.code;
}

interface GoogleSignInOptions {
  next?: string;
  claims?: Record<string, unknown>;
  failToken?: boolean;
  overrideState?: string | null;
  cookieOverride?: string | null;
  callbackQuery?: Record<string, string>;
}

async function signInWithGoogle(
  client: TestClient,
  id: { sub: string; email: string; name?: string; email_verified?: boolean; picture?: string },
  opts: GoogleSignInOptions = {},
) {
  const flow = await beginFlow(client, opts.next);
  const claims: Record<string, unknown> = {
    sub: id.sub,
    email: id.email,
    email_verified: id.email_verified ?? true,
    ...(id.name !== undefined ? { name: id.name } : {}),
    ...(id.picture !== undefined ? { picture: id.picture } : {}),
    ...(opts.claims || {}),
  };
  const code = await issueGrant({ nonce: flow.nonce, codeChallenge: flow.codeChallenge, redirectUri: flow.redirectUri, claims, failToken: opts.failToken });
  const params = new URLSearchParams();
  params.set('code', code);
  const state = opts.overrideState === undefined ? flow.state : (opts.overrideState ?? '');
  if (state) params.set('state', state);
  if (opts.callbackQuery) for (const [k, v] of Object.entries(opts.callbackQuery)) params.set(k, v);
  const cookieHeader = opts.cookieOverride === null ? undefined : (opts.cookieOverride ?? flow.cookiePair);
  const res = await client.get(`/api/auth/google/callback?${params.toString()}`, cookieHeader ? { headers: { cookie: cookieHeader } } : undefined);
  return { flow, code, res };
}

function expectOAuthError(res: { status: number; headers: Headers }, code: string) {
  expect(res.status).toBe(303);
  const loc = new URL(res.headers.get('location') || '', BASE);
  expect(loc.pathname).toBe('/login');
  expect(loc.searchParams.get('oauth')).toBe(code);
  const setCookies = res.headers.getSetCookie();
  expect(setCookies.some((c) => c.startsWith('bella_session='))).toBe(false);
  expect(setCookies.some((c) => /^bella_oauth_state=;/.test(c) || /^bella_oauth_state=;.*Max-Age=0/i.test(c))).toBe(true);
}

function expectSuccessRedirect(res: { status: number; headers: Headers }, path: string) {
  expect(res.status).toBe(303);
  expect(res.headers.get('location')).toBe(`${BASE}${path}`);
  const setCookies = res.headers.getSetCookie();
  const session = setCookies.find((c) => c.startsWith('bella_session='));
  expect(session).toBeTruthy();
  expect(session).toMatch(/HttpOnly/i);
  expect(session).toMatch(/SameSite=Lax/i);
  expect(session).toMatch(/Path=\//i);
  expect(setCookies.some((c) => /^bella_oauth_state=;/.test(c))).toBe(true);
  expect(res.headers.get('cache-control') || '').toContain('no-store');
}

googleDescribe('Google OAuth 2.0 — démarrage du flux', () => {
  it('GET /api/auth/google/start redirige vers Google avec state, nonce et PKCE S256', async () => {
    const client = freshClient();
    const flow = await beginFlow(client);
    expect(flow.res.status).toBe(302);
    expect(flow.location.startsWith(`${RT.url}/authorize?`)).toBe(true);
    expect(flow.url.searchParams.get('client_id')).toBe(RT.clientId);
    expect(flow.url.searchParams.get('redirect_uri')).toBe(`${BASE}/api/auth/google/callback`);
    expect(flow.url.searchParams.get('response_type')).toBe('code');
    expect(flow.url.searchParams.get('scope')).toBe('openid email profile');
    expect(flow.url.searchParams.get('prompt')).toBe('select_account');
    expect(flow.state.length).toBeGreaterThanOrEqual(32);
    expect(flow.nonce.length).toBeGreaterThanOrEqual(32);
    expect(flow.codeChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(flow.url.searchParams.get('code_challenge_method')).toBe('S256');
    // Le secret client n'apparaît jamais dans l'URL d'autorisation.
    expect(flow.location).not.toContain(RT.clientSecret);
    // Cookie d'état : HttpOnly, SameSite=Lax, Path=/, 10 minutes, sans attribut Secure en HTTP local.
    expect(flow.stateSetCookie).toMatch(/HttpOnly/i);
    expect(flow.stateSetCookie).toMatch(/SameSite=Lax/i);
    expect(flow.stateSetCookie).toMatch(/Path=\//i);
    expect(flow.stateSetCookie).toMatch(/Max-Age=600/i);
    // Le contenu signé correspond aux paramètres envoyés à Google et au challenge PKCE.
    expect(flow.payload.state).toBe(flow.state);
    expect(flow.payload.nonce).toBe(flow.nonce);
    expect(flow.payload.redirectUri).toBe(`${BASE}/api/auth/google/callback`);
    expect(flow.payload.next).toBe('/dashboard');
    const expectedChallenge = crypto.createHash('sha256').update(String(flow.payload.codeVerifier)).digest('base64url');
    expect(expectedChallenge).toBe(flow.codeChallenge);
    expect(flow.res.headers.get('cache-control') || '').toContain('no-store');
    expect(findSetCookie(flow.res.headers, 'bella_session')).toBeUndefined();
  });

  it('conserve une destination interne et neutralise les redirections ouvertes dans next', async () => {
    const ok = await beginFlow(freshClient(), '/routine?jour=1');
    expect(ok.res.status).toBe(302);
    expect(ok.payload.next).toBe('/routine?jour=1');

    for (const evil of ['https://evil.example/phish', '//evil.example', '/\\evil.example', 'javascript:alert(1)']) {
      const flow = await beginFlow(freshClient(), evil);
      expect(flow.res.status).toBe(302);
      expect(flow.payload.next).toBe('/dashboard');
    }
  });
});

googleDescribe('Google OAuth 2.0 — création de compte, session et déconnexion', () => {
  it('crée un compte Google-only, ouvre une session et protège correctement les pages privées', async () => {
    const id = identity('creation');
    const client = freshClient();
    const { res } = await signInWithGoogle(client, { ...id, picture: 'https://lh3.googleusercontent.com/a/test-avatar' });
    expectSuccessRedirect(res, '/profile?bienvenue=1');
    expect(client.cookie).toMatch(/^bella_session=[A-Za-z0-9_-]{20,}$/);

    // Base : utilisateur sans mot de passe utilisable, e-mail vérifié, aucun abonnement Pro créé, liaison Google.
    const users = await dbQuery<{ id: string; password_hash: string; email_verified: boolean; terms_accepted_at: string | null; last_login_at: string | null; name: string }>(
      'SELECT id, password_hash, email_verified, terms_accepted_at, last_login_at, name FROM users WHERE lower(email) = lower($1)',
      [id.email],
    );
    expect(users).toHaveLength(1);
    const user = users[0];
    expect(user.password_hash).toBe('!google-oauth');
    expect(user.email_verified).toBe(true);
    expect(user.terms_accepted_at).toBeTruthy();
    expect(user.last_login_at).toBeTruthy();
    expect(user.name).toBe(id.name);

    const links = await dbQuery<{ provider: string; provider_account_id: string; email: string; email_verified: boolean; avatar_url: string | null }>(
      'SELECT provider, provider_account_id, email, email_verified, avatar_url FROM oauth_accounts WHERE user_id = $1',
      [user.id],
    );
    expect(links).toEqual([
      { provider: 'google', provider_account_id: id.sub, email: id.email, email_verified: true, avatar_url: 'https://lh3.googleusercontent.com/a/test-avatar' },
    ]);
    const subs = await dbQuery<{ plan: string; status: string }>('SELECT plan, status FROM subscriptions WHERE user_id = $1', [user.id]);
    expect(subs).toEqual([]);

    // Journal d'audit : inscription tracée avec le fournisseur, sans jeton ni secret.
    const audits = await dbQuery<{ action: string; metadata: Record<string, unknown> }>('SELECT action, metadata FROM audit_logs WHERE actor_user_id = $1 ORDER BY id', [user.id]);
    const registerAudit = audits.find((a) => a.action === 'auth.register');
    expect(registerAudit?.metadata).toMatchObject({ provider: 'google', newAccount: true });
    expect(JSON.stringify(audits)).not.toContain('mock-access-token');

    // Session : jeton stocké haché uniquement.
    const token = client.cookie.split('=')[1];
    const sessions = await dbQuery<{ token_hash: string }>('SELECT token_hash FROM sessions WHERE user_id = $1', [user.id]);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].token_hash).toBe(crypto.createHash('sha256').update(token).digest('hex'));
    expect(sessions[0].token_hash).not.toBe(token);

    // /api/auth/me : aucun hash de mot de passe exposé, méthode de connexion Google.
    const me = await client.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.data.user.email).toBe(id.email);
    expect(me.data.user.hasPassword).toBe(false);
    expect(me.data.user.oauthProviders).toEqual(['google']);
    expect(me.data.user.planLabel).toBe('Sans abonnement');
    expect(JSON.stringify(me.data)).not.toContain('password_hash');

    // Compte sans abonnement Pro : les pages payantes redirigent vers la facturation ; réglages et profil restent accessibles.
    const dash = await client.get('/dashboard');
    expect(dash.status).toBeGreaterThanOrEqual(300);
    expect(dash.status).toBeLessThan(400);
    expect(dash.headers.get('location') || '').toContain('/billing?required=1');
    const settings = await client.get('/settings');
    expect(settings.status).toBe(200);
    const profilePage = await client.get('/profile');
    expect(profilePage.status).toBe(200);
    const billingPage = await client.get('/billing');
    expect(billingPage.status).toBe(200);
    const anon = freshClient();
    expect((await anon.get('/login')).status).toBe(200);
    expect((await anon.get('/register')).status).toBe(200);
    const anonDash = await anon.get('/dashboard');
    expect(anonDash.status).toBeGreaterThanOrEqual(300);
    expect(anonDash.status).toBeLessThan(400);
    expect(anonDash.headers.get('location') || '').toContain('/login');

    // Export RGPD : la liaison Google figure dans l'export, sans jeton d'accès ni secret.
    const exportRes = await client.get('/api/account');
    expect(exportRes.status).toBe(200);
    expect(exportRes.data.format).toBe('bella-export-v1');
    expect(exportRes.data.oauthAccounts).toHaveLength(1);
    expect(exportRes.data.oauthAccounts[0]).toMatchObject({ provider: 'google', email: id.email, email_verified: true });
    expect(exportRes.text).not.toContain('mock-access-token');
    expect(exportRes.text).not.toContain(RT.clientSecret);
    expect(exportRes.text).not.toContain('!google-oauth');

    // Déconnexion : session supprimée en base, cookie effacé, pages privées à nouveau protégées.
    const out = await client.post('/api/auth/logout', {});
    expect(out.status).toBe(200);
    expect(findSetCookie(out.headers, 'bella_session')).toBeTruthy();
    expect(client.cookie).toBe('');
    expect(await dbQuery('SELECT 1 FROM sessions WHERE user_id = $1', [user.id])).toHaveLength(0);
    const meAfter = await client.get('/api/auth/me');
    expect(meAfter.data.user).toBeNull();
    const dashAfter = await client.get('/dashboard');
    expect(dashAfter.status).toBeGreaterThanOrEqual(300);
    expect(dashAfter.status).toBeLessThan(400);
    expect(dashAfter.headers.get('location') || '').toContain('/login');
  });

  it('relie un compte e-mail existant par e-mail Google vérifié sans écraser son mot de passe', async () => {
    const existing = await registerTestUser('google-link', 'Compte Existant');
    const existingId = existing.user.id;
    const registeredEmail = existing.email;
    await existing.client.post('/api/auth/logout', {});
    expect(existing.client.cookie).toBe('');
    // Le compte e-mail n'est pas encore vérifié et n'a pas de liaison Google.
    expect(await dbQuery('SELECT 1 FROM oauth_accounts WHERE user_id = $1', [existingId])).toHaveLength(0);

    const googleClient = freshClient();
    // Google renvoie l'e-mail avec une casse différente : la liaison reste insensible à la casse.
    const { res } = await signInWithGoogle(googleClient, { sub: `itest-sub-link-${crypto.randomBytes(6).toString('hex')}`, email: registeredEmail.toUpperCase(), name: 'Nom Google' });
    expectSuccessRedirect(res, '/dashboard');

    const users = await dbQuery<{ id: string; name: string; password_hash: string; email: string }>('SELECT id, name, password_hash, email FROM users WHERE lower(email) = lower($1)', [registeredEmail]);
    expect(users).toHaveLength(1);
    expect(users[0].id).toBe(existingId);
    // Le nom et le mot de passe existants sont conservés.
    expect(users[0].name).toBe('Compte Existant');
    expect(users[0].password_hash).toMatch(/^scrypt\$/);

    const links = await dbQuery<{ provider: string; name: string; email: string }>('SELECT provider, name, email FROM oauth_accounts WHERE user_id = $1', [existingId]);
    expect(links).toHaveLength(1);
    expect(links[0].provider).toBe('google');
    expect(links[0].email).toBe(registeredEmail.toLowerCase());
    expect(links[0].name).toBe('Compte Existant');

    // La connexion Google ouvre bien la session du compte existant.
    const me = await googleClient.get('/api/auth/me');
    expect(me.data.user.id).toBe(existingId);
    expect(me.data.user.hasPassword).toBe(true);
    expect(me.data.user.oauthProviders).toEqual(['google']);

    // L'audit trace une connexion (et non une nouvelle inscription).
    const audits = await dbQuery<{ action: string; metadata: Record<string, unknown> }>('SELECT action, metadata FROM audit_logs WHERE actor_user_id = $1 ORDER BY id', [existingId]);
    expect(audits.some((a) => a.action === 'auth.login' && a.metadata.provider === 'google')).toBe(true);
    expect(audits.some((a) => a.action === 'auth.register' && a.metadata.provider === 'google')).toBe(false);

    // Non-régression : la connexion par mot de passe fonctionne toujours.
    const pwdClient = freshClient();
    const login = await pwdClient.post('/api/auth/login', { email: registeredEmail, password: TEST_PASSWORD });
    expect(login.status).toBe(200);
    expect(login.data.user.id).toBe(existingId);
    expect((await pwdClient.get('/api/auth/me')).data.user.id).toBe(existingId);
    // Un mauvais mot de passe reste refusé.
    const bad = await freshClient().post('/api/auth/login', { email: registeredEmail, password: 'MauvaisMotDePasse!2026' });
    expect(bad.status).toBe(401);
  });

  it('reconnecte un compte déjà relié par son identifiant Google (sub) et applique next', async () => {
    const id = identity('relogin');
    const first = freshClient();
    const firstRun = await signInWithGoogle(first, id, { next: '/routine?jour=1' });
    // Nouveau compte : destination d'accueil prioritaire.
    expectSuccessRedirect(firstRun.res, '/profile?bienvenue=1');
    const userId = (await dbQuery<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [id.email]))[0].id;
    await first.post('/api/auth/logout', {});

    // Deuxième connexion : même sub, e-mail Google modifié, next personnalisé respecté.
    const second = freshClient();
    const newGoogleEmail = uniqueTestEmail('google-relogin-new');
    const secondRun = await signInWithGoogle(second, { ...id, email: newGoogleEmail, name: 'Nom Mis À Jour' }, { next: '/routine?jour=1' });
    expectSuccessRedirect(secondRun.res, '/routine?jour=1');

    const me = await second.get('/api/auth/me');
    expect(me.data.user.id).toBe(userId);
    // L'e-mail du compte BELLA n'est pas modifié par un changement d'e-mail côté Google.
    expect(me.data.user.email).toBe(id.email);
    const links = await dbQuery<{ provider_account_id: string; email: string; name: string }>('SELECT provider_account_id, email, name FROM oauth_accounts WHERE user_id = $1', [userId]);
    expect(links).toEqual([{ provider_account_id: id.sub, email: newGoogleEmail, name: 'Nom Mis À Jour' }]);
    const users = await dbQuery<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [userId]);
    expect(users[0].password_hash).toBe('!google-oauth');
  });
});

googleDescribe('Google OAuth 2.0 — validations de sécurité du callback', () => {
  beforeEach(async () => {
    await mockControl('/__control/reset', {});
  });

  it('refuse un e-mail Google non vérifié sans créer de compte ni de session', async () => {
    const id = identity('unverified');
    const client = freshClient();
    const { res } = await signInWithGoogle(client, { ...id, email_verified: false });
    expectOAuthError(res, 'email_non_verifie');
    expect(client.cookie).toBe('');
    expect(await dbQuery('SELECT 1 FROM users WHERE lower(email) = lower($1)', [id.email])).toHaveLength(0);
    expect(await dbQuery('SELECT 1 FROM oauth_accounts WHERE provider_account_id = $1', [id.sub])).toHaveLength(0);
  });

  it('rejette un paramètre state altéré ou absent', async () => {
    const id = identity('badstate');
    const client = freshClient();
    const { res } = await signInWithGoogle(client, id, { overrideState: 'state-attaquant-0123456789' });
    expectOAuthError(res, 'state');
    expect(client.cookie).toBe('');

    const second = freshClient();
    const { res: res2 } = await signInWithGoogle(second, id, { overrideState: null });
    expectOAuthError(res2, 'state');
    expect(await dbQuery('SELECT 1 FROM users WHERE lower(email) = lower($1)', [id.email])).toHaveLength(0);
    // Aucun échange de code n'a été tenté auprès de Google.
    const { requests } = await mockControl<{ requests: unknown[] }>('/__control/token-requests');
    expect(requests).toHaveLength(0);
  });

  it('rejette un cookie d’état absent, falsifié ou signé avec un autre secret', async () => {
    const id = identity('badcookie');
    // Cookie absent.
    const a = freshClient();
    const runA = await signInWithGoogle(a, id, { cookieOverride: null });
    expectOAuthError(runA.res, 'state');

    // Cookie falsifié (signature modifiée).
    const b = freshClient();
    const flow = await beginFlow(b);
    const code = await issueGrant({ nonce: flow.nonce, codeChallenge: flow.codeChallenge, claims: { sub: id.sub, email: id.email, email_verified: true } });
    const [value] = flow.cookiePair.split('=').slice(1);
    const tampered = `${value.slice(0, -3)}${value.endsWith('AAA') ? 'BBB' : 'AAA'}`;
    const resB = await b.get(`/api/auth/google/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(flow.state)}`, {
      headers: { cookie: `bella_oauth_state=${tampered}` },
    });
    expectOAuthError(resB, 'state');

    // Cookie signé avec un autre secret.
    const c = freshClient();
    const flowC = await beginFlow(c);
    const codeC = await issueGrant({ nonce: flowC.nonce, codeChallenge: flowC.codeChallenge, claims: { sub: id.sub, email: id.email, email_verified: true } });
    const forged = signOAuthState({ ...(flowC.payload as any), exp: Math.floor(Date.now() / 1000) + 600 }, `${AUTH_SECRET}-autre-secret`);
    const resC = await c.get(`/api/auth/google/callback?code=${encodeURIComponent(codeC)}&state=${encodeURIComponent(flowC.state)}`, {
      headers: { cookie: `bella_oauth_state=${forged}` },
    });
    expectOAuthError(resC, 'state');
    expect(await dbQuery('SELECT 1 FROM users WHERE lower(email) = lower($1)', [id.email])).toHaveLength(0);
  });

  it('rejette un cookie d’état expiré', async () => {
    const id = identity('expired');
    const client = freshClient();
    const flow = await beginFlow(client);
    const expired = signOAuthState(
      {
        state: flow.state,
        nonce: flow.nonce,
        codeVerifier: String(flow.payload.codeVerifier),
        redirectUri: flow.redirectUri,
        next: '/dashboard',
        exp: Math.floor(Date.now() / 1000) - 5,
      },
      AUTH_SECRET,
    );
    const code = await issueGrant({ nonce: flow.nonce, codeChallenge: flow.codeChallenge, claims: { sub: id.sub, email: id.email, email_verified: true } });
    const res = await client.get(`/api/auth/google/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(flow.state)}`, {
      headers: { cookie: `bella_oauth_state=${expired}` },
    });
    expectOAuthError(res, 'state');
    expect(client.cookie).toBe('');
    expect(await dbQuery('SELECT 1 FROM users WHERE lower(email) = lower($1)', [id.email])).toHaveLength(0);
  });

  it('gère le refus de consentement et les erreurs du fournisseur', async () => {
    const client = freshClient();
    const flow = await beginFlow(client);
    const denied = await client.get(`/api/auth/google/callback?error=access_denied&state=${encodeURIComponent(flow.state)}`, {
      headers: { cookie: flow.cookiePair },
    });
    expectOAuthError(denied, 'refus');

    const client2 = freshClient();
    const flow2 = await beginFlow(client2);
    const failed = await client2.get(`/api/auth/google/callback?error=server_error&state=${encodeURIComponent(flow2.state)}`, {
      headers: { cookie: flow2.cookiePair },
    });
    expectOAuthError(failed, 'erreur');
    expect(client2.cookie).toBe('');
  });

  it('refuse un code inconnu, un échec d’échange et un code rejoué', async () => {
    const id = identity('tokenfail');
    // Code inconnu du fournisseur.
    const a = freshClient();
    const flowA = await beginFlow(a);
    const resA = await a.get(`/api/auth/google/callback?code=code-inconnu&state=${encodeURIComponent(flowA.state)}`, { headers: { cookie: flowA.cookiePair } });
    expectOAuthError(resA, 'erreur');

    // Échec HTTP 400 du endpoint token.
    const b = freshClient();
    const runB = await signInWithGoogle(b, id, { failToken: true });
    expectOAuthError(runB.res, 'erreur');
    expect(await dbQuery('SELECT 1 FROM users WHERE lower(email) = lower($1)', [id.email])).toHaveLength(0);

    // Code valide utilisé une première fois, puis rejoué avec le même cookie d'état.
    const c = freshClient();
    const okRun = await signInWithGoogle(c, id);
    expectSuccessRedirect(okRun.res, '/profile?bienvenue=1');
    const replay = freshClient();
    const resReplay = await replay.get(`/api/auth/google/callback?code=${encodeURIComponent(okRun.code)}&state=${encodeURIComponent(okRun.flow.state)}`, {
      headers: { cookie: okRun.flow.cookiePair },
    });
    expectOAuthError(resReplay, 'erreur');
    expect(replay.cookie).toBe('');
    expect(await dbQuery('SELECT 1 FROM users WHERE lower(email) = lower($1)', [id.email])).toHaveLength(1);
  });

  it('refuse un ID token dont la nonce, l’audience ou l’émetteur ne correspondent pas', async () => {
    const cases: Array<{ label: string; claims: Record<string, unknown> }> = [
      { label: 'nonce', claims: { nonce: 'nonce-attaquant-0123456789' } },
      { label: 'aud', claims: { aud: 'autre-client-id.apps.googleusercontent.com' } },
      { label: 'iss', claims: { iss: 'https://evil.example' } },
      { label: 'exp', claims: { exp: Math.floor(Date.now() / 1000) - 60 } },
    ];
    for (const c of cases) {
      const id = identity(`claims-${c.label}`);
      const client = freshClient();
      const { res } = await signInWithGoogle(client, id, { claims: c.claims });
      expectOAuthError(res, 'erreur');
      expect(client.cookie).toBe('');
      expect(await dbQuery('SELECT 1 FROM users WHERE lower(email) = lower($1)', [id.email])).toHaveLength(0);
    }
  });

  it('refuse un compte désactivé et invalide ses sessions existantes', async () => {
    const id = identity('disabled');
    const first = freshClient();
    const created = await signInWithGoogle(first, id);
    expectSuccessRedirect(created.res, '/profile?bienvenue=1');
    const userId = (await dbQuery<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [id.email]))[0].id;
    await dbQuery('UPDATE users SET disabled_at = now() WHERE id = $1', [userId]);

    // La session existante ne donne plus accès à /api/auth/me ni aux pages privées.
    const me = await first.get('/api/auth/me');
    expect(me.data.user).toBeNull();
    const dash = await first.get('/dashboard');
    expect(dash.status).toBeGreaterThanOrEqual(300);
    expect(dash.headers.get('location') || '').toContain('/login');

    // Une nouvelle connexion Google est refusée avec un code d'erreur dédié.
    const second = freshClient();
    const again = await signInWithGoogle(second, id);
    expectOAuthError(again.res, 'desactive');
    expect(second.cookie).toBe('');
    const audits = await dbQuery<{ n: string }>(`SELECT count(*)::text AS n FROM audit_logs WHERE action = 'auth.login_failed' AND metadata->>'reason' = 'disabled'`);
    expect(Number(audits[0].n)).toBeGreaterThanOrEqual(1);
  });
});

googleDescribe('Google OAuth 2.0 — suppression de compte et non-régression', () => {
  it('un compte Google-only peut être supprimé avec la confirmation renforcée, sans mot de passe', async () => {
    const id = identity('delete');
    const client = freshClient();
    const created = await signInWithGoogle(client, id);
    expectSuccessRedirect(created.res, '/profile?bienvenue=1');
    const userId = (await dbQuery<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [id.email]))[0].id;

    // La protection CSRF par origine reste active.
    const evil = await client.del('/api/account', { confirm: 'SUPPRIMER' }, { origin: 'https://evil.example' });
    expect(evil.status).toBe(403);
    // La confirmation renforcée est obligatoire.
    const badConfirm = await client.del('/api/account', { confirm: 'oui' });
    expect(badConfirm.status).toBe(400);
    expect(await dbQuery('SELECT 1 FROM users WHERE id = $1', [userId])).toHaveLength(1);

    const ok = await client.del('/api/account', { confirm: 'SUPPRIMER' });
    expect(ok.status).toBe(200);
    expect(ok.data.ok).toBe(true);
    expect(findSetCookie(ok.headers, 'bella_session')).toBeTruthy();
    expect(client.cookie).toBe('');

    // Plus aucune donnée : utilisateur, liaison Google, sessions (cascade).
    expect(await dbQuery('SELECT 1 FROM users WHERE id = $1', [userId])).toHaveLength(0);
    expect(await dbQuery('SELECT 1 FROM oauth_accounts WHERE user_id = $1', [userId])).toHaveLength(0);
    expect(await dbQuery('SELECT 1 FROM sessions WHERE user_id = $1', [userId])).toHaveLength(0);
    expect((await client.get('/api/auth/me')).data.user).toBeNull();
  });

  it('un compte avec mot de passe reste protégé : mot de passe obligatoire pour supprimer', async () => {
    const u = await registerTestUser('delete-pwd');
    // Même relié à Google, un compte disposant d'un mot de passe doit fournir celui-ci.
    const userId = u.user.id;
    await dbQuery(
      `INSERT INTO oauth_accounts (user_id, provider, provider_account_id, email, email_verified, name) VALUES ($1, 'google', $2, $3, true, $4)`,
      [userId, `itest-sub-pwd-${crypto.randomBytes(6).toString('hex')}`, u.email, 'Test Pwd'],
    );
    const me = await u.client.get('/api/auth/me');
    expect(me.data.user.hasPassword).toBe(true);
    expect(me.data.user.oauthProviders).toEqual(['google']);

    const noPwd = await u.client.del('/api/account', { confirm: 'SUPPRIMER' });
    expect(noPwd.status).toBe(401);
    const wrongPwd = await u.client.del('/api/account', { confirm: 'SUPPRIMER', password: 'MauvaisMotDePasse!2026' });
    expect(wrongPwd.status).toBe(401);
    expect(await dbQuery('SELECT 1 FROM users WHERE id = $1', [userId])).toHaveLength(1);

    const ok = await u.client.del('/api/account', { confirm: 'SUPPRIMER', password: TEST_PASSWORD });
    expect(ok.status).toBe(200);
    expect(await dbQuery('SELECT 1 FROM users WHERE id = $1', [userId])).toHaveLength(0);
    expect(await dbQuery('SELECT 1 FROM oauth_accounts WHERE user_id = $1', [userId])).toHaveLength(0);
  });
});

if (runtime) {
  describe('Google OAuth 2.0 — configuration exposée', () => {
    it('GET /api/health signale Google OAuth configuré sans divulguer d’identifiant', async () => {
      const res = await freshClient().get('/api/health');
      expect(res.status).toBe(200);
      expect(res.data.checks.googleOAuthConfigured).toBe(true);
      expect(res.data.checks.authSecretConfigured).toBe(true);
      expect(res.text).not.toContain(RT.clientId);
      expect(res.text).not.toContain(RT.clientSecret);
    });
  });
}
