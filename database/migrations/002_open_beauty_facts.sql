-- 002_open_beauty_facts.sql
-- Enrichissement contrôlé du catalogue (Open Beauty Facts), suivi des synchronisations,
-- produits ajoutés à la routine et signalements d'informations manquantes.
-- Migration strictement additive et idempotente : aucune donnée existante n'est supprimée.

-- ---------------------------------------------------------------------------
-- 1. Métadonnées d'enrichissement et de provenance sur les produits
-- ---------------------------------------------------------------------------
ALTER TABLE products ADD COLUMN IF NOT EXISTS source_id text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS obf_categories text NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS photo_urls jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE products ADD COLUMN IF NOT EXISTS labels jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE products ADD COLUMN IF NOT EXISTS countries jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE products ADD COLUMN IF NOT EXISTS quantity text NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS completeness integer NOT NULL DEFAULT 0 CHECK (completeness BETWEEN 0 AND 100);
ALTER TABLE products ADD COLUMN IF NOT EXISTS data_status text NOT NULL DEFAULT 'unknown'
  CHECK (data_status IN ('unknown', 'complete', 'partial', 'missing_inci', 'manual'));
ALTER TABLE products ADD COLUMN IF NOT EXISTS manual_fields text[] NOT NULL DEFAULT '{}';
ALTER TABLE products ADD COLUMN IF NOT EXISTS last_synced_at timestamptz;
ALTER TABLE products ADD COLUMN IF NOT EXISTS obf_last_modified timestamptz;
ALTER TABLE products ADD COLUMN IF NOT EXISTS raw_source jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS products_source_sync_idx ON products (source, last_synced_at DESC);
CREATE INDEX IF NOT EXISTS products_brand_idx ON products (brand);

-- Initialise uniquement les nouvelles colonnes des lignes existantes (aucune donnée métier modifiée).
UPDATE products
SET data_status = CASE
    WHEN inci_text IS NULL OR length(btrim(inci_text)) < 10 THEN 'missing_inci'
    WHEN source = 'manual' THEN 'manual'
    ELSE 'partial'
  END
WHERE data_status = 'unknown';

-- ---------------------------------------------------------------------------
-- 2. Cache des réponses Open Beauty Facts (anti-appels inutiles, y compris absences et erreurs)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS obf_cache (
  cache_key text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('product', 'search')),
  query text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('hit', 'miss', 'error')),
  http_status integer,
  payload jsonb,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_error text
);

CREATE INDEX IF NOT EXISTS obf_cache_expires_idx ON obf_cache (expires_at);
CREATE INDEX IF NOT EXISTS obf_cache_kind_idx ON obf_cache (kind, fetched_at DESC);

-- ---------------------------------------------------------------------------
-- 3. Journal des synchronisations / imports contrôlés
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS obf_sync_runs (
  id bigserial PRIMARY KEY,
  mode text NOT NULL CHECK (mode IN ('barcode', 'search', 'import')),
  query text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('success', 'partial', 'error')),
  fetched integer NOT NULL DEFAULT 0,
  imported integer NOT NULL DEFAULT 0,
  updated integer NOT NULL DEFAULT 0,
  skipped integer NOT NULL DEFAULT 0,
  failed integer NOT NULL DEFAULT 0,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS obf_sync_runs_started_idx ON obf_sync_runs (started_at DESC);

-- ---------------------------------------------------------------------------
-- 4. Produits que l'utilisateur a ajoutés à sa routine actuelle
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS routine_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  period text NOT NULL DEFAULT 'both' CHECK (period IN ('am', 'pm', 'both')),
  source text NOT NULL DEFAULT 'manual',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, product_id)
);

CREATE INDEX IF NOT EXISTS routine_products_user_idx ON routine_products (user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 5. Signalements d'informations manquantes ou erronées sur une fiche produit
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS product_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  barcode text,
  issue_type text NOT NULL CHECK (issue_type IN ('missing_inci', 'incorrect_name', 'incorrect_brand', 'incorrect_inci', 'missing_photo', 'other')),
  message text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS product_feedback_status_idx ON product_feedback (status, created_at DESC);
CREATE INDEX IF NOT EXISTS product_feedback_product_idx ON product_feedback (product_id, created_at DESC);
