'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, errMsg, DEMO_LOGIN } from '@/lib/client';
import { Alert, Spinner } from '@/components/ui';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      router.push('/dashboard');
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
