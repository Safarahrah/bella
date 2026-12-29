import { Pool, type PoolClient, type PoolConfig, type QueryResultRow } from 'pg';
import { classifyDatabaseTarget } from './db-target';

// Les colonnes DATE restent des chaînes 'YYYY-MM-DD' (pas de décalage de fuseau).
import { types } from 'pg';
types.setTypeParser(1082, (v) => v);

const globalForDb = globalThis as unknown as { __bellaPool?: Pool };

/**
 * Configuration du pool. Pour un hôte distant (ex. Neon sur Vercel), si l'URL ne précise
 * ni `sslmode` ni `ssl`, TLS est activé avec vérification du certificat. Une URL locale
 * (127.0.0.1/localhost) ou une URL qui précise déjà `sslmode`/`ssl` reste inchangée.
 */
export function buildPoolConfig(connectionString: string, max: number): PoolConfig {
  const config: PoolConfig = {
    connectionString,
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
  };
  const target = classifyDatabaseTarget(connectionString);
  if (target && !target.local && !target.hasExplicitSslSetting) {
    config.ssl = { rejectUnauthorized: true };
  }
  return config;
}

export function getPool(): Pool {
  if (!globalForDb.__bellaPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL manquant');
    globalForDb.__bellaPool = new Pool(buildPoolConfig(connectionString, Number(process.env.PG_POOL_MAX || 10)));
    globalForDb.__bellaPool.on('error', (err) => {
      console.error('[db] erreur de connexion inattendue', err.message);
    });
  }
  return globalForDb.__bellaPool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await getPool().query<T>(text, params as never[]);
  return res.rows;
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
