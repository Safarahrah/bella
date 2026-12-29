import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';

// Valeur fournie par l'environnement AVANT la lecture des fichiers .env* : elle reste prioritaire
// (dotenv n'écrase jamais une variable déjà définie). Sert de contrôle au garde-fou de ciblage.
const externalDatabaseUrl = (process.env.DATABASE_URL || '').trim() || null;
dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ path: '.env', quiet: true });

import { getPool } from '../src/lib/db';
import { evaluateMigrationTarget } from '../src/lib/db-target';

async function main() {
  // Garde-fou : n'affiche jamais l'URL ni d'identifiants ; refuse une cible distante sans
  // ALLOW_REMOTE_MIGRATE=1 et refuse ALLOW_REMOTE_MIGRATE=1 si la cible effective est locale.
  const decision = evaluateMigrationTarget({
    effectiveUrl: process.env.DATABASE_URL,
    externalUrl: externalDatabaseUrl,
    allowRemote: process.env.ALLOW_REMOTE_MIGRATE === '1',
  });
  if (!decision.ok) {
    console.error(`[migrate] ${decision.message}`);
    process.exitCode = 1;
    return;
  }
  console.log(`[migrate] ${decision.message}`);

  const pool = getPool();
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const dir = path.resolve('database/migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const exists = await pool.query('SELECT 1 FROM schema_migrations WHERE name = $1', [file]);
    if (exists.rowCount) {
      console.log(`= ${file} déjà appliquée`);
      continue;
    }
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      console.log(`+ ${file} appliquée`);
    } catch (e) {
      await client.query('ROLLBACK');
      console.error(`! Échec de ${file}:`, e instanceof Error ? e.message : e);
      process.exitCode = 1;
      return;
    } finally {
      client.release();
    }
  }
  await pool.end();
  console.log('Migrations terminées.');
}

main().catch((e) => {
  // message seul : évite d'imprimer la configuration complète d'un éventuel objet d'erreur pg
  console.error('[migrate] échec:', e instanceof Error ? e.message : e);
  process.exit(1);
});
