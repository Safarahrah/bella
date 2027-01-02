import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { HttpError } from '@/lib/auth';
import { requireProUser } from '@/lib/plan';
import { productLookupSchema } from '@/lib/validation';
import { importObfProduct, lookupCosmeticBarcodeOutcome, recordObfSyncRun } from '@/lib/products';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/products/lookup — recherche un code-barres (cache OBF puis API) et importe / met à jour
 * la fiche dans le catalogue local de façon contrôlée (anti-doublon, données manuelles protégées).
 * Une fiche Open Beauty Facts incomplète (sans INCI) est importée en statut « missing_inci » pour
 * pouvoir être consultée et signalée, mais reste non analysable.
 */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireProUser();
    enforceRateLimit(`product-lookup:${user.id}`, 30, 5 * 60 * 1000);
    const body = productLookupSchema.parse(await readJson(req));
    const code = (body.barcode || body.code) as string;

    const outcome = await lookupCosmeticBarcodeOutcome(code);

    if (outcome.status === 'found') {
      await audit('product.lookup', {
        actorId: user.id, entityType: 'product', entityId: outcome.product.id, ip: clientIp(req),
        metadata: { code, status: 'found', imported: outcome.imported, fromCache: outcome.fromCache },
      });
      return json({
        product: outcome.product,
        source: outcome.fromCache ? 'cache' : 'open_beauty_facts',
        imported: outcome.imported,
        incomplete: false,
        notice: outcome.notice,
      });
    }

    if (outcome.status === 'incomplete') {
      const saved = await importObfProduct(outcome.obf);
      await recordObfSyncRun({
        mode: 'import', query: code, status: 'partial',
        fetched: 1, imported: saved.action === 'imported' ? 1 : 0, updated: saved.action === 'updated' ? 1 : 0,
        skipped: saved.action === 'skipped' ? 1 : 0,
        details: { reason: 'missing_inci_fiche', match: saved.match ?? null },
      });
      await audit('product.lookup', {
        actorId: user.id, entityType: 'product', entityId: saved.product.id, ip: clientIp(req),
        metadata: { code, status: 'incomplete', action: saved.action },
      });
      return json({
        product: saved.product,
        source: 'open_beauty_facts',
        imported: saved.action === 'imported',
        incomplete: true,
        notice: `${outcome.notice} La fiche incomplète a été ajoutée au catalogue local pour consultation et signalement.`,
      });
    }

    if (outcome.status === 'identified') {
      // Produit identifié par UPCitemdb (nom + marque, sans INCI) : pas d'import automatique dans le
      // catalogue tant que l'utilisateur n'a pas fourni et vérifié la liste INCI.
      await audit('product.lookup', {
        actorId: user.id, entityType: 'product', ip: clientIp(req),
        metadata: { code, status: 'identified', source: outcome.source },
      });
      return json({
        product: null,
        identified: { barcode: outcome.barcode, name: outcome.name, brand: outcome.brand, source: outcome.source, sourceLabel: outcome.sourceLabel },
        source: outcome.source,
        imported: false,
        incomplete: true,
        notice: outcome.notice,
      });
    }

    if (outcome.status === 'not_found') {
      throw new HttpError(404, outcome.message);
    }

    await audit('product.lookup', {
      actorId: user.id, entityType: 'product', ip: clientIp(req),
      metadata: { code, status: 'error', kind: outcome.kind },
    });
    throw new HttpError(503, outcome.message);
  } catch (e) {
    return errorResponse(e);
  }
}
