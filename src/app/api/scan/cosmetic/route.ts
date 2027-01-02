import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { HttpError } from '@/lib/auth';
import { requireProUser } from '@/lib/plan';
import { query, queryOne } from '@/lib/db';
import { cosmeticScanSchema } from '@/lib/validation';
import { checkQuota, recordUsage } from '@/lib/usage';
import { getProfileOrDefault, toCosmeticProfile } from '@/lib/profile';
import { analyzeCosmetic, type CosmeticAnalysis } from '@/lib/engine/cosmetic';
import { analyzeProduct, lookupCosmeticBarcodeOutcome, saveProduct, type ProductCategory } from '@/lib/products';
import { sourceLabel } from '@/lib/product-mapping';
import { normalizeBarcode } from '@/lib/obf';
import { classifyDatabaseTarget } from '@/lib/db-target';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const user = await requireProUser();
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
    const user = await requireProUser();
    const ip = clientIp(req);
    enforceRateLimit(`cosmetic:${user.id}`, 30, 5 * 60 * 1000);
    const body = cosmeticScanSchema.parse(await readJson(req));
    await checkQuota(user.id, 'cosmetic_scan');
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
      console.info(`[scan/cosmetic] code-barres="${scannedCode}" recherche: base PostgreSQL ${dbLabel} (produits locaux + cache OBF) → API Open Beauty Facts → UPCitemdb (dernier recours)`);
      const found = await lookupCosmeticBarcodeOutcome(body.barcode);
      if (found.status === 'not_found') {
        console.warn(`[scan/cosmetic] code-barres="${scannedCode}" réponse=404 type=produit_introuvable sourceOBF=${found.obfSource || 'open_beauty_facts'} sourceUPC=${found.upcSource || 'upcitemdb'} cache=${found.fromCache ? 'oui' : 'non'} message="${found.message}"`);
        throw new HttpError(404, found.message);
      }
      if (found.status === 'error') {
        // Panne ou limite de débit (Open Beauty Facts et/ou UPCitemdb) sans fiche locale de repli :
        // erreur explicite, jamais « produit introuvable » ; quota non consommé.
        console.error(`[scan/cosmetic] code-barres="${scannedCode}" réponse=503 type=erreur_source kind=${found.kind} httpStatus=${found.httpStatus ?? 'aucun'} sourceOBF=${found.obfSource || 'inconnue'} sourceUPC=${found.upcSource || 'inconnue'} message="${found.message}"`);
        throw new HttpError(503, found.message);
      }
      if (found.status === 'incomplete') {
        // Produit identifié via Open Beauty Facts mais sans liste INCI : on demande la photo de la liste INCI.
        const p = found.pending;
        const identified = {
          barcode: p.barcode || scannedCode,
          name: p.name,
          brand: p.brand,
          source: 'open_beauty_facts',
          sourceLabel: sourceLabel('open_beauty_facts'),
          notice: found.notice,
        };
        console.info(`[scan/cosmetic] code-barres="${scannedCode}" réponse=200 type=produit_identifie source=open_beauty_facts sans_inci=oui cacheOBF=${found.fromCache ? 'oui' : 'non'} produit="${p.name}"`);
        return json({ identified, notice: found.notice });
      }
      if (found.status === 'identified') {
        // Dernier recours UPCitemdb : nom et marque uniquement, aucune analyse sans liste INCI vérifiée.
        const identified = {
          barcode: found.barcode,
          name: found.name,
          brand: found.brand,
          source: found.source,
          sourceLabel: found.sourceLabel,
          notice: found.notice,
        };
        console.info(`[scan/cosmetic] code-barres="${scannedCode}" réponse=200 type=produit_identifie source=upcitemdb cacheUPC=${found.fromCache ? 'oui' : 'non'} marque="${found.brand}"`);
        return json({ identified, notice: found.notice });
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
      // Produit absent des bases ou identifié sans INCI (Open Beauty Facts / UPCitemdb) : après photo/OCR
      // et vérification par l'utilisateur, nom, marque, code-barres et INCI sont enregistrés dans products
      // (pas la photo). La provenance UPCitemdb est conservée quand le produit a été identifié par ce service.
      const verifiedBarcode = body.barcode ? normalizeBarcode(body.barcode) : null;
      const productSource = verifiedBarcode && body.identitySource === 'upcitemdb' ? 'upcitemdb' : 'manual';
      analysis = analyzeCosmetic(inciText, cp, { category, productName: name, brand });
      snapshot = { barcode: verifiedBarcode, name, brand, category, inciText, source: productSource };
      source = productSource;
      barcode = verifiedBarcode;
      const saved = await saveProduct({ barcode: verifiedBarcode, name, brand, category, inciText, source: productSource });
      productId = saved.id;
      notice = verifiedBarcode
        ? productSource === 'upcitemdb'
          ? `Liste INCI vérifiée et enregistrée dans votre catalogue sous le code-barres ${verifiedBarcode} (produit identifié via UPCitemdb ; INCI vérifiée manuellement).`
          : `Liste INCI vérifiée et enregistrée dans votre catalogue sous le code-barres ${verifiedBarcode} (fiche manuelle prioritaire sur Open Beauty Facts).`
        : 'Analyse réalisée à partir de la liste INCI que vous avez fournie.';
      console.info(`[scan/cosmetic] saisie manuelle INCI réponse=201 produit="${name}" codeBarres="${verifiedBarcode ?? ''}" source=${productSource} longueurINCI=${inciText.length}`);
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
