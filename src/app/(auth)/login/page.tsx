'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { api, errMsg, DEMO_LOGIN } from '@/lib/client';
import { safeNextPath } from '@/lib/oauth-shared';
import { Alert, Spinner } from '@/components/ui';
import { GoogleAuthButton } from '@/components/GoogleAuthButton';

const OAUTH_ERROR_KEYS: Record<string, string> = {
  indisponible: 'oauth.indisponible',
  refus: 'oauth.refus',
  state: 'oauth.state',
  desactive: 'oauth.desactive',
  email_non_verifie: 'oauth.email_non_verifie',
  erreur: 'oauth.erreur',
};

export default function LoginPage() {
  const t = useTranslations('login');
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [next, setNext] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('oauth');
    if (code) setError(t(OAUTH_ERROR_KEYS[code] || 'oauth.erreur'));
    const rawNext = params.get('next');
    if (rawNext) {
      const safe = safeNextPath(rawNext, '');
      if (safe) setNext(safe);
    }
  }, [t]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      router.push(next || '/dashboard');
      router.refresh();
    } catch (err) {
      setError(errMsg(err));
      setLoading(false);
    }
  }

  return (
    <div>
      <div className="eyebrow" style={{ marginBottom: 10 }}>{t('eyebrow')}</div>
      <h1 style={{ fontSize: 40, margin: '0 0 8px' }}>{t('title')}</h1>
      <p style={{ color: 'var(--muted)', fontSize: 15, marginBottom: 24 }}>{t('subtitle')}</p>
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}
      <GoogleAuthButton next={next || undefined} />
      <p className="hint" style={{ margin: '8px 0 0', fontSize: 12, textAlign: 'center' }}>
        {t.rich('googleConsent', {
          terms: (chunks) => <Link href="/legal/terms" style={{ color: 'var(--forest)', textDecoration: 'underline' }}>{chunks}</Link>,
          privacy: (chunks) => <Link href="/legal/privacy" style={{ color: 'var(--forest)', textDecoration: 'underline' }}>{chunks}</Link>,
        })}
      </p>
      <div className="row" style={{ gap: 10, margin: '18px 0 16px', color: 'var(--muted)', fontSize: 12.5, fontWeight: 700 }}>
        <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
        {t('orEmail')}
        <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
      </div>
      <form onSubmit={submit} className="stack" style={{ gap: 16 }}>
        <div>
          <label className="label" htmlFor="email">{t('emailLabel')}</label>
          <input id="email" className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('emailPlaceholder')} />
        </div>
        <div>
          <label className="label" htmlFor="password">{t('passwordLabel')}</label>
          <input id="password" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t('passwordPlaceholder')} />
        </div>
        <button className="btn btn-primary btn-lg" type="submit" disabled={loading} style={{ width: '100%' }}>
          {loading ? <Spinner label={t('submitting')} /> : t('submit')}
        </button>
      </form>
      <div className="divider" />
      <button type="button" className="btn btn-secondary" style={{ width: '100%' }} onClick={() => { setEmail(DEMO_LOGIN.email); setPassword(DEMO_LOGIN.password); }}>
        {t('demoButton')}
      </button>
      <p className="hint" style={{ textAlign: 'center', marginTop: 8 }}>{t('demoHint')}</p>
      <p style={{ textAlign: 'center', fontSize: 14.5, marginTop: 22, color: 'var(--muted)' }}>
        {t('noAccount')} <Link href="/register" style={{ color: 'var(--forest)', fontWeight: 800 }}>{t('createAccount')}</Link>
      </p>
    </div>
  );
}
