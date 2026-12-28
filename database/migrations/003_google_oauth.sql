-- 003_google_oauth.sql
-- Connexion Google OAuth 2.0 : liaison entre un compte BELLA et un compte Google.
-- Migration strictement additive et idempotente : aucune donnée existante n'est supprimée.
-- Aucun jeton d'accès ou de rafraîchissement Google n'est stocké : seul l'identifiant
-- de compte Google (sub), l'e-mail vérifié et le nom/avatar public sont conservés.

CREATE TABLE IF NOT EXISTS oauth_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('google')),
  provider_account_id text NOT NULL,
  email text NOT NULL DEFAULT '',
  email_verified boolean NOT NULL DEFAULT false,
  name text NOT NULL DEFAULT '',
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_account_id),
  UNIQUE (user_id, provider)
);
CREATE INDEX IF NOT EXISTS oauth_accounts_user_idx ON oauth_accounts (user_id);
