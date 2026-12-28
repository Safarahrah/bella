'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, errMsg } from '@/lib/client';
import { Alert, Spinner } from '@/components/ui';
import { GoogleAuthButton } from '@/components/GoogleAuthButton';

export default function RegisterPage() {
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
      setError('Vous devez accepter les conditions d’utilisation et la politique de confidentialité.');
      return;
    }
    setLoading(true);
    try {
      await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, acceptTerms: true, acceptPrivacy: true }),
      });
      router.push('/profile?bienvenue=1');
      router.refresh();
    } catch (err) {
      setError(errMsg(err));
      setLoading(false);
    }
  }

  return (
    <div>
      <div className="eyebrow" style={{ marginBottom: 10 }}>Bienvenue</div>
      <h1 style={{ fontSize: 40, margin: '0 0 8px' }}>Créer votre espace</h1>
      <p style={{ color: 'var(--muted)', fontSize: 15, marginBottom: 22 }}>Gratuit, sans carte bancaire. Vous pourrez compléter votre profil de peau juste après.</p>
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}
      <GoogleAuthButton />
      <p className="hint" style={{ margin: '8px 0 0', fontSize: 12, textAlign: 'center' }}>
        En continuant avec Google, vous acceptez les <Link href="/legal/terms" target="_blank" style={{ color: 'var(--forest)', textDecoration: 'underline' }}>conditions d’utilisation</Link> et la <Link href="/legal/privacy" target="_blank" style={{ color: 'var(--forest)', textDecoration: 'underline' }}>politique de confidentialité</Link>, et vous comprenez que BELLA ne fournit pas de diagnostic médical.
      </p>
      <div className="row" style={{ gap: 10, margin: '18px 0 16px', color: 'var(--muted)', fontSize: 12.5, fontWeight: 700 }}>
        <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
        ou avec une adresse e-mail
        <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
      </div>
      <form onSubmit={submit} className="stack" style={{ gap: 15 }}>
        <div>
          <label className="label" htmlFor="name">Prénom ou pseudonyme</label>
          <input id="name" className="input" autoComplete="given-name" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Camille" />
        </div>
        <div>
          <label className="label" htmlFor="email">Adresse e-mail</label>
          <input id="email" className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="vous@exemple.fr" />
        </div>
        <div>
          <label className="label" htmlFor="password">Mot de passe</label>
          <input id="password" className="input" type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="10 caractères minimum" />
          <div className="hint">Au moins 10 caractères, avec au moins une lettre et un chiffre.</div>
        </div>
        <label className="row" style={{ alignItems: 'flex-start', gap: 9, fontSize: 13.5, cursor: 'pointer', flexWrap: 'nowrap' }}>
          <input type="checkbox" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} style={{ marginTop: 3, width: 16, height: 16, accentColor: 'var(--forest)' }} />
          <span>J’accepte les <Link href="/legal/terms" target="_blank" style={{ color: 'var(--forest)', textDecoration: 'underline' }}>conditions d’utilisation</Link> de BELLA.</span>
        </label>
        <label className="row" style={{ alignItems: 'flex-start', gap: 9, fontSize: 13.5, cursor: 'pointer', flexWrap: 'nowrap' }}>
          <input type="checkbox" checked={acceptPrivacy} onChange={(e) => setAcceptPrivacy(e.target.checked)} style={{ marginTop: 3, width: 16, height: 16, accentColor: 'var(--forest)' }} />
          <span>J’ai lu la <Link href="/legal/privacy" target="_blank" style={{ color: 'var(--forest)', textDecoration: 'underline' }}>politique de confidentialité</Link> et je comprends que BELLA ne fournit pas de diagnostic médical.</span>
        </label>
        <button className="btn btn-primary btn-lg" type="submit" disabled={loading} style={{ width: '100%' }}>
          {loading ? <Spinner label="Création du compte…" /> : 'Créer mon compte'}
        </button>
      </form>
      <p style={{ textAlign: 'center', fontSize: 14.5, marginTop: 20, color: 'var(--muted)' }}>
        Déjà inscrite ou inscrit ? <Link href="/login" style={{ color: 'var(--forest)', fontWeight: 800 }}>Se connecter</Link>
      </p>
    </div>
  );
}
