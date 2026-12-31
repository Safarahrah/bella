import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { Pool, type QueryResultRow } from 'pg';

// Les helpers peuvent être importés hors du contexte Vitest (globalSetup) : on charge l'environnement ici.
const root = process.cwd();
dotenv.config({ path: path.join(root, '.env.local'), quiet: true });
dotenv.config({ path: path.join(root, '.env'), quiet: true });

export const TEST_EMAIL_DOMAIN = 'integration.bella.test';
/** Préfixe réservé aux produits créés manuellement par les tests (nettoyés en fin de suite). */
export const TEST_PRODUCT_PREFIX = 'ITEST ';

let pool: Pool | null = null;
function getPool(): Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL manquant pour les tests d’intégration.');
    pool = new Pool({ connectionString, max: 4 });
  }
  return pool;
}

export async function dbQuery<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  const res = await getPool().query<T>(sql, params);
  return res.rows;
}

export async function closeDb(): Promise<void> {
  if (pool) {
    const p = pool;
    pool = null;
    await p.end();
  }
}

/**
 * Supprime uniquement les données créées par les tests d'intégration :
 * - utilisateurs dont l'e-mail est en @integration.bella.test (suppression en cascade de leurs données) ;
 * - produits manuels préfixés « ITEST » ;
 * - lignes d'audit orphelines créées par ces tests ne référençant plus d'utilisateur (actor null) sur les actions de test.
 * Les comptes seed (admin, démo) et le catalogue ne sont jamais touchés.
 */
export async function cleanupTestData(): Promise<void> {
  const uploadsRoot = path.resolve(process.env.UPLOAD_DIR || 'data/uploads');
  const users = await dbQuery<{ id: string; email: string }>(`SELECT id, email FROM users WHERE email ILIKE $1`, [`%@${TEST_EMAIL_DOMAIN}`]);
  for (const u of users) {
    const dir = path.join(uploadsRoot, u.id.replace(/[^a-zA-Z0-9-]/g, ''));
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
  // Signalements liés aux utilisateurs/produits de test (user_id est mis à NULL par la FK : on supprime avant).
  await dbQuery(`DELETE FROM product_feedback WHERE user_id IN (SELECT id FROM users WHERE email ILIKE $1)`, [`%@${TEST_EMAIL_DOMAIN}`]).catch(() => undefined);
  await dbQuery(
    `DELETE FROM product_feedback WHERE product_id IN (SELECT id FROM products WHERE name LIKE $1 OR barcode LIKE 'ITEST%') OR message LIKE 'ITEST%'`,
    [`${TEST_PRODUCT_PREFIX}%`],
  ).catch(() => undefined);
  // Liaisons OAuth des comptes de test (la FK users ON DELETE CASCADE l'assure aussi, on explicite).
  await dbQuery(`DELETE FROM oauth_accounts WHERE user_id IN (SELECT id FROM users WHERE email ILIKE $1)`, [`%@${TEST_EMAIL_DOMAIN}`]).catch(() => undefined);
  await dbQuery(`DELETE FROM users WHERE email ILIKE $1`, [`%@${TEST_EMAIL_DOMAIN}`]);
  // Produits de test : saisies manuelles (préfixe ITEST) et fiches importées pour tests (code ITEST…).
  await dbQuery(`DELETE FROM products WHERE name LIKE $1 OR barcode LIKE 'ITEST%' OR source_id LIKE 'ITEST%'`, [`${TEST_PRODUCT_PREFIX}%`]);
  // Cache et journal OBF des codes de test uniquement (les fiches réelles restent en cache).
  await dbQuery(`DELETE FROM obf_cache WHERE query LIKE 'ITEST%' OR query = '0000000000000'`).catch(() => undefined);
  await dbQuery(`DELETE FROM obf_sync_runs WHERE query LIKE 'ITEST%' OR query = '0000000000000'`).catch(() => undefined);
  // Cache UPCitemdb des codes de test uniquement (les codes réels restent en cache).
  await dbQuery(`DELETE FROM upcitemdb_cache WHERE query LIKE 'ITEST%'`).catch(() => undefined);
  await dbQuery(`DELETE FROM email_outbox WHERE recipient ILIKE $1`, [`%@${TEST_EMAIL_DOMAIN}`]).catch(() => undefined);
}

export function uploadsRoot(): string {
  return path.resolve(process.env.UPLOAD_DIR || 'data/uploads');
}
