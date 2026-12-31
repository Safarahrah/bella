-- 005_upcitemdb_cache.sql
-- Cache des recherches UPCitemdb (dernier recours du scan cosmétique).
-- Migration strictement additive et idempotente : aucune donnée existante n'est modifiée.
-- Seuls les résultats exploitables (hit) et les absences valides (miss) sont stockés :
-- aucune erreur ni limite de débit (status n'accepte que hit/miss).

CREATE TABLE IF NOT EXISTS upcitemdb_cache (
  cache_key text PRIMARY KEY,
  query text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('hit', 'miss')),
  http_status integer,
  payload jsonb,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS upcitemdb_cache_expires_idx ON upcitemdb_cache (expires_at);
