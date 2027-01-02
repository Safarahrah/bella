'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { api, errMsg } from '@/lib/client';
import { Alert, Spinner } from '@/components/ui';
import { GoogleAuthButton } from '@/components/GoogleAuthButton';

export default function RegisterPage() {
  const t = useTranslations('register');
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!acceptTerms || !acceptPrivacy) {
      setError(t('errorAccept'));
      return;
    }
    setLoading(true);
    try {
      await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, acceptTerms: true, acceptPrivacy: true }),
      });
      router.push('/billing?welcome=1');
      router.refresh();
    } catch (err) {
      setError(errMsg(err));
      setLoading(false);
    }
  }

  const linkStyle = { color: 'var(--forest)', textDecoration: 'underline' };

  return (
    <div>
      <div className="eyebrow" style={{ marginBottom: 10 }}>{t('eyebrow')}</div>
      <h1 style={{ fontSize: 40, margin: '0 0 8px' }}>{t('title')}</h1>
      <p style={{ color: 'var(--muted)', fontSize: 15, marginBottom: 22 }}>{t('subtitle')}</p>
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}
      <GoogleAuthButton />
      <p className="hint" style={{ margin: '8px 0 0', fontSize: 12, textAlign: 'center' }}>
        {t.rich('googleConsent', {
          terms: (chunks) => <Link href="/legal/terms" target="_blank" style={linkStyle}>{chunks}</Link>,
          privacy: (chunks) => <Link href="/legal/privacy" target="_blank" style={linkStyle}>{chunks}</Link>,
        })}
      </p>
      <div className="row" style={{ gap: 10, margin: '18px 0 16px', color: 'var(--muted)', fontSize: 12.5, fontWeight: 700 }}>
        <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
        {t('orEmail')}
        <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
      </div>
      <form onSubmit={submit} className="stack" style={{ gap: 15 }}>
        <div>
          <label className="label" htmlFor="name">{t('nameLabel')}</label>
          <input id="name" className="input" autoComplete="given-name" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('namePlaceholder')} />
        </div>
        <div>
          <label className="label" htmlFor="email">{t('emailLabel')}</label>
          <input id="email" className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('emailPlaceholder')} />
        </div>
        <div>
          <label className="label" htmlFor="password">{t('passwordLabel')}</label>
          <input id="password" className="input" type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t('passwordPlaceholder')} />
          <div className="hint">{t('passwordHint')}</div>
        </div>
        <label className="row" style={{ alignItems: 'flex-start', gap: 9, fontSize: 13.5, cursor: 'pointer', flexWrap: 'nowrap' }}>
          <input type="checkbox" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} style={{ marginTop: 3, width: 16, height: 16, accentColor: 'var(--forest)' }} />
          <span>
            {t.rich('acceptTerms', {
              terms: (chunks) => <Link href="/legal/terms" target="_blank" style={linkStyle}>{chunks}</Link>,
            })}
          </span>
        </label>
        <label className="row" style={{ alignItems: 'flex-start', gap: 9, fontSize: 13.5, cursor: 'pointer', flexWrap: 'nowrap' }}>
          <input type="checkbox" checked={acceptPrivacy} onChange={(e) => setAcceptPrivacy(e.target.checked)} style={{ marginTop: 3, width: 16, height: 16, accentColor: 'var(--forest)' }} />
          <span>
            {t.rich('acceptPrivacy', {
              privacy: (chunks) => <Link href="/legal/privacy" target="_blank" style={linkStyle}>{chunks}</Link>,
            })}
          </span>
        </label>
        <button className="btn btn-primary btn-lg" type="submit" disabled={loading} style={{ width: '100%' }}>
          {loading ? <Spinner label={t('submitting')} /> : t('submit')}
        </button>
      </form>
      <p style={{ textAlign: 'center', fontSize: 14.5, marginTop: 20, color: 'var(--muted)' }}>
        {t('alreadyAccount')} <Link href="/login" style={{ color: 'var(--forest)', fontWeight: 800 }}>{t('login')}</Link>
      </p>
    </div>
  );
}
