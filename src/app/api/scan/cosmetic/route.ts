import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { HttpError, requireUser } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import { cosmeticScanSchema } from '@/lib/validation';
import { checkQuota, recordUsage } from '@/lib/usage';
import { getProfileOrDefault, toCosmeticProfile } from '@/lib/profile';
import { analyzeCosmetic, type CosmeticAnalysis } from '@/lib/engine/cosmetic';
import { analyzeProduct, lookupCosmeticBarcodeOutcome, saveProduct, type ProductCategory } from '@/lib/products';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const limit = Math.min(50, Number(req.nextUrl.searchParams.get('limit') || 20));
    const scans = await query(
      `SELECT id, product_id, barcode, input_type, product_snapshot, source, score, subscores, analysis, created_at
         FROM cosmetics_scans WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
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
    const user = await requireUser();
    const ip = clientIp(req);
    enforceRateLimit(`cosmetic:${user.id}`, 30, 5 * 60 * 1000);
    const body = cosmeticScanSchema.parse(await readJson(req));
    await checkQuota(user.id, user.plan, 'cosmetic_scan');
    const profile = await getProfileOrDefault(user.id);
    const cp = toCosmeticProfile(profile);

    let productId: string | null = null;
    let barcode: string | null = body.barcode || null;
    let inputType: 'barcode' | 'inci' = 'inci';
    let source = 'manual';
    let snapshot: Record<string, unknown> = {};
    let analysis: CosmeticAnalysis;
    let notice: string | undefined;
    let inciText = body.inciText || '';

    if (body.barcode) {
      inputType = 'barcode';
      const found = await lookupCosmeticBarcodeOutcome(body.barcode);
      if (found.status === 'not_found') {
        throw new HttpError(404, found.message);
      }
      if (found.status === 'error') {
        // Panne ou limite de débit d'Open Beauty Facts sans fiche locale de repli : erreur explicite, quota non consommé.
        throw new HttpError(503, found.message);
      }
      if (found.status === 'incomplete') {
        throw new HttpError(404, found.notice);
      }
      if (!found.product.inci_text) {
        throw new HttpError(404, found.notice || 'Produit introuvable dans Open Beauty Facts. Vous pouvez saisir la liste INCI manuellement.');
      }
      const p = found.product;
      productId = p.id !== 'pending' ? p.id : null;
      barcode = p.barcode;
      source = found.analysisSource;
      notice = found.notice;
      inciText = p.inci_text;
      snapshot = { barcode: p.barcode, name: p.name, brand: p.brand, category: p.category, routineStep: p.routine_step, productType: p.product_type, inciText: p.inci_text, imageUrl: p.image_url, source: p.source, sourceUrl: p.source_url };
      analysis = analyzeProduct(p, cp);
    } else {
      const category = (body.category || 'other') as ProductCategory;
      const name = body.productName || 'Produit saisi manuellement';
      const brand = body.brand || '';
      analysis = analyzeCosmetic(inciText, cp, { category, productName: name, brand });
      snapshot = { barcode: null, name, brand, category, inciText, source: 'manual' };
      source = 'manual';
      // Enregistre dans le catalogue local (sans code-barres) pour réutilisation.
      const saved = await saveProduct({ barcode: null, name, brand, category, inciText, source: 'manual' });
      productId = saved.id;
      notice = 'Analyse réalisée à partir de la liste INCI que vous avez fournie.';
    }

    const row = await queryOne(
      `INSERT INTO cosmetics_scans (user_id, product_id, barcode, input_type, product_snapshot, source, score, subscores, analysis)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id, product_id, barcode, input_type, product_snapshot, source, score, subscores, analysis, created_at`,
      [user.id, productId, barcode, inputType, JSON.stringify(snapshot), source, analysis.score, JSON.stringify(analysis.subscores), JSON.stringify(analysis)],
    );
    await recordUsage(user.id, 'cosmetic_scan');
    await audit('scan.cosmetic', { actorId: user.id, entityType: 'cosmetics_scan', entityId: (row as { id: string }).id, metadata: { inputType, score: analysis.score }, ip });
    return json({ scan: row, notice }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
