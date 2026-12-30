import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { HttpError, requireUser } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import { cosmeticScanSchema } from '@/lib/validation';
import { checkQuota, recordUsage } from '@/lib/usage';
import { getProfileOrDefault, toCosmeticProfile } from '@/lib/profile';
import { analyzeCosmetic, type CosmeticAnalysis } from '@/lib/engine/cosmetic';
import { analyzeProduct, lookupCosmeticBarcodeOutcome, saveProduct, type ProductCategory } from '@/lib/products';
import { normalizeBarcode } from '@/lib/obf';
import { classifyDatabaseTarget } from '@/lib/db-target';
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

    if (body.barcode && !body.inciText) {
      inputType = 'barcode';
      const scannedCode = normalizeBarcode(body.barcode);
      const dbTarget = classifyDatabaseTarget(process.env.DATABASE_URL);
      const dbLabel = dbTarget ? (dbTarget.local ? 'locale' : 'distante') : 'inconnue';
      console.info(`[scan/cosmetic] code-barres="${scannedCode}" recherche: base PostgreSQL ${dbLabel} (produits locaux + cache OBF) puis API Open Beauty Facts`);
      const found = await lookupCosmeticBarcodeOutcome(body.barcode);
      if (found.status === 'not_found') {
        console.warn(`[scan/cosmetic] code-barres="${scannedCode}" réponse=404 type=produit_introuvable source=${found.obfSource || 'open_beauty_facts'} cache=${found.fromCache ? 'oui' : 'non'} message="${found.message}"`);
        throw new HttpError(404, found.message);
      }
      if (found.status === 'error') {
        // Panne ou limite de débit d'Open Beauty Facts sans fiche locale de repli : erreur explicite, quota non consommé.
        console.error(`[scan/cosmetic] code-barres="${scannedCode}" réponse=503 type=erreur_source kind=${found.kind} httpStatus=${found.httpStatus ?? 'aucun'} source=${found.obfSource || 'inconnue'} message="${found.message}"`);
        throw new HttpError(503, found.message);
      }
      if (found.status === 'incomplete') {
        console.warn(`[scan/cosmetic] code-barres="${scannedCode}" réponse=404 type=fiche_obf_sans_inci source=${found.obfSource} cache=${found.fromCache ? 'oui' : 'non'} produit="${found.obf.name}" message="${found.notice}"`);
        throw new HttpError(404, found.notice);
      }
      if (!found.product.inci_text) {
        console.warn(`[scan/cosmetic] code-barres="${scannedCode}" réponse=404 type=produit_sans_inci produit="${found.product.name}" message="${found.notice || 'absent'}"`);
        throw new HttpError(404, found.notice || 'Produit introuvable dans Open Beauty Facts. Vous pouvez saisir la liste INCI manuellement.');
      }
      const p = found.product;
      console.info(`[scan/cosmetic] code-barres="${scannedCode}" réponse=201 type=trouve produit="${p.name}" marque="${p.brand}" source=${found.analysisSource} cacheOBF=${found.fromCache ? 'oui' : 'non'} notice="${found.notice}"`);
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
      // Produit absent d'Open Beauty Facts : après photo/OCR et vérification par l'utilisateur,
      // la liste INCI est enregistrée dans le catalogue local sous le code-barres scanné.
      const verifiedBarcode = body.barcode ? normalizeBarcode(body.barcode) : null;
      analysis = analyzeCosmetic(inciText, cp, { category, productName: name, brand });
      snapshot = { barcode: verifiedBarcode, name, brand, category, inciText, source: 'manual' };
      source = 'manual';
      barcode = verifiedBarcode;
      const saved = await saveProduct({ barcode: verifiedBarcode, name, brand, category, inciText, source: 'manual' });
      productId = saved.id;
      notice = verifiedBarcode
        ? `Liste INCI vérifiée et enregistrée dans votre catalogue sous le code-barres ${verifiedBarcode} (fiche manuelle prioritaire sur Open Beauty Facts).`
        : 'Analyse réalisée à partir de la liste INCI que vous avez fournie.';
      console.info(`[scan/cosmetic] saisie manuelle INCI réponse=201 produit="${name}" codeBarres="${verifiedBarcode ?? ''}" longueurINCI=${inciText.length}`);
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
