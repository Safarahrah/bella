import { query, queryOne } from './db';
import type { Product } from './products';

export type RoutinePeriod = 'am' | 'pm' | 'both';

export interface RoutineProductEntry {
  id: string;
  productId: string;
  period: RoutinePeriod;
  source: string;
  createdAt: string;
  product: Product;
}

interface JoinRow {
  id: string;
  product_id: string;
  period: RoutinePeriod;
  source: string;
  created_at: string;
  product: Product;
}

const SELECT_BASE = `
  SELECT rp.id, rp.product_id, rp.period, rp.source, rp.created_at, to_jsonb(p.*) AS product
    FROM routine_products rp
    JOIN products p ON p.id = rp.product_id
`;

function mapRow(row: JoinRow): RoutineProductEntry {
  return {
    id: row.id,
    productId: row.product_id,
    period: row.period,
    source: row.source,
    createdAt: row.created_at,
    product: row.product,
  };
}

export async function listRoutineProducts(userId: string): Promise<RoutineProductEntry[]> {
  const rows = await query<JoinRow>(`${SELECT_BASE} WHERE rp.user_id = $1 ORDER BY rp.created_at DESC`, [userId]);
  return rows.map(mapRow);
}

export async function getRoutineProductForUser(
  userId: string,
  productId: string,
): Promise<{ id: string; productId: string; period: RoutinePeriod; createdAt: string } | null> {
  const row = await queryOne<{ id: string; product_id: string; period: RoutinePeriod; created_at: string }>(
    'SELECT id, product_id, period, created_at FROM routine_products WHERE user_id = $1 AND product_id = $2',
    [userId, productId],
  );
  if (!row) return null;
  return { id: row.id, productId: row.product_id, period: row.period, createdAt: row.created_at };
}

/** Ajoute un produit à la routine actuelle de l'utilisateur (idempotent : met à jour la période si déjà présent). */
export async function addRoutineProduct(userId: string, productId: string, period: RoutinePeriod = 'both'): Promise<RoutineProductEntry> {
  await query(
    `INSERT INTO routine_products (user_id, product_id, period, source)
     VALUES ($1,$2,$3,'manual')
     ON CONFLICT (user_id, product_id) DO UPDATE SET period = EXCLUDED.period`,
    [userId, productId, period],
  );
  const row = await queryOne<JoinRow>(`${SELECT_BASE} WHERE rp.user_id = $1 AND rp.product_id = $2`, [userId, productId]);
  return mapRow(row!);
}

export async function removeRoutineProduct(userId: string, productId: string): Promise<boolean> {
  const row = await queryOne<{ id: string }>(
    'DELETE FROM routine_products WHERE user_id = $1 AND product_id = $2 RETURNING id',
    [userId, productId],
  );
  return !!row;
}
