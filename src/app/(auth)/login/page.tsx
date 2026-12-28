'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, errMsg, DEMO_LOGIN } from '@/lib/client';
import { safeNextPath } from '@/lib/oauth-shared';
import { Alert, Spinner } from '@/components/ui';
import { GoogleAuthButton } from '@/components/GoogleAuthButton';

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  indisponible: 'La connexion Google n’est pas configurée sur cette installation. Utilisez votre e-mail et votre mot de passe.',
  refus: 'Connexion Google annulée. Vous pouvez réessayer ou utiliser votre e-mail.',
  state: 'La session de connexion Google a expiré ou n’est pas valide. Réessayez.',
  desactive: 'Ce compte est désactivé. Contactez le support.',
  email_non_verifie: 'Votre adresse e-mail Google n’est pas vérifiée. Utilisez une adresse vérifiée ou créez un compte par e-mail.',
  erreur: 'La connexion avec Google a échoué. Réessayez ou utilisez votre e-mail.',
};

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [next, setNext] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('oauth');
    if (code) setError(OAUTH_ERROR_MESSAGES[code] || OAUTH_ERROR_MESSAGES.erreur);
    const rawNext = params.get('next');
    if (rawNext) {
      const safe = safeNextPath(rawNext, '');
      if (safe) setNext(safe);
    }
  }, []);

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
      <div className="eyebrow" style={{ marginBottom: 10 }}>Bon retour</div>
      <h1 style={{ fontSize: 40, margin: '0 0 8px' }}>Se connecter</h1>
      <p style={{ color: 'var(--muted)', fontSize: 15, marginBottom: 24 }}>Retrouvez votre profil, votre routine et votre suivi.</p>
      {error && <div style={{ marginBottom: 16 }}><Alert kind="danger">{error}</Alert></div>}
      <GoogleAuthButton next={next || undefined} />
      <p className="hint" style={{ margin: '8px 0 0', fontSize: 12, textAlign: 'center' }}>
        En continuant avec Google, vous acceptez les <Link href="/legal/terms" style={{ color: 'var(--forest)', textDecoration: 'underline' }}>conditions d’utilisation</Link> et la <Link href="/legal/privacy" style={{ color: 'var(--forest)', textDecoration: 'underline' }}>politique de confidentialité</Link>.
      </p>
      <div className="row" style={{ gap: 10, margin: '18px 0 16px', color: 'var(--muted)', fontSize: 12.5, fontWeight: 700 }}>
        <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
        ou avec une adresse e-mail
        <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
      </div>
      <form onSubmit={submit} className="stack" style={{ gap: 16 }}>
        <div>
          <label className="label" htmlFor="email">Adresse e-mail</label>
          <input id="email" className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="vous@exemple.fr" />
        </div>
        <div>
          <label className="label" htmlFor="password">Mot de passe</label>
          <input id="password" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••" />
        </div>
        <button className="btn btn-primary btn-lg" type="submit" disabled={loading} style={{ width: '100%' }}>
          {loading ? <Spinner label="Connexion…" /> : 'Se connecter'}
        </button>
      </form>
      <div className="divider" />
      <button type="button" className="btn btn-secondary" style={{ width: '100%' }} onClick={() => { setEmail(DEMO_LOGIN.email); setPassword(DEMO_LOGIN.password); }}>
        Utiliser le compte de démonstration
      </button>
      <p className="hint" style={{ textAlign: 'center', marginTop: 8 }}>Compte de démo créé par le seed de développement : profil, routine et journal préremplis.</p>
      <p style={{ textAlign: 'center', fontSize: 14.5, marginTop: 22, color: 'var(--muted)' }}>
        Pas encore de compte ? <Link href="/register" style={{ color: 'var(--forest)', fontWeight: 800 }}>Créer un compte gratuitement</Link>
      </p>
    </div>
  );
}
