import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { HttpError } from '@/lib/auth';
import { requireProUser } from '@/lib/plan';
import { query, queryOne } from '@/lib/db';
import { foodScanSchema } from '@/lib/validation';
import { checkQuota, recordUsage } from '@/lib/usage';
import { getProfileOrDefault, toCosmeticProfile } from '@/lib/profile';
import { analyzeFood } from '@/lib/engine/food';
import { lookupFoodBarcode } from '@/lib/openfoodfacts';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const user = await requireProUser();
    const limit = Math.min(50, Number(req.nextUrl.searchParams.get('limit') || 20));
    const scans = await query(
      `SELECT id, barcode, product_snapshot, score, analysis, created_at FROM food_scans WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [user.id, limit],
    );
    return json({ scans });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireProUser();
    const ip = clientIp(req);
    enforceRateLimit(`food:${user.id}`, 30, 5 * 60 * 1000);
    const body = foodScanSchema.parse(await readJson(req));
    await checkQuota(user.id, 'food_scan');
    const found = await lookupFoodBarcode(body.barcode);
    if (!found) throw new HttpError(404, 'Produit introuvable dans Open Food Facts. Vérifiez le code-barres ou réessayez plus tard.');
    const profile = await getProfileOrDefault(user.id);
    const analysis = analyzeFood(found.product, toCosmeticProfile(profile));
    const row = await queryOne(
      `INSERT INTO food_scans (user_id, barcode, product_snapshot, score, analysis)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, barcode, product_snapshot, score, analysis, created_at`,
      [user.id, found.product.barcode, JSON.stringify(found.product), analysis.score, JSON.stringify(analysis)],
    );
    await recordUsage(user.id, 'food_scan');
    await audit('scan.food', { actorId: user.id, entityType: 'food_scan', entityId: (row as { id: string }).id, metadata: { score: analysis.score, source: found.source }, ip });
    return json({ scan: row, notice: found.notice, source: found.source }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
