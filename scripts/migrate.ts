import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ path: '.env', quiet: true });

import { getPool } from '../src/lib/db';

async function main() {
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
      console.error(`! Échec de ${file}:`, e);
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
  console.error(e);
  process.exit(1);
});
