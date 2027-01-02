import { NextRequest } from 'next/server';
import { errorResponse, json } from '@/lib/http';
import { requireProUser } from '@/lib/plan';
import { getProfileOrDefault, toCosmeticProfile } from '@/lib/profile';
import type { AnalysisProfile } from '@/lib/engine/cosmetic';
import { analyzeProduct, recordObfSyncRun, searchLocalProducts, type Product } from '@/lib/products';
import { getObfClient, missingProductFields } from '@/lib/obf';
import { CATEGORY_LABELS, sourceLabel } from '@/lib/product-mapping';

export const dynamic = 'force-dynamic';

function mapLocalProduct(p: Product, cp: AnalysisProfile) {
  const base = {
    id: p.id,
    barcode: p.barcode,
    name: p.name,
    brand: p.brand,
    category: p.category,
    categoryLabel: CATEGORY_LABELS[p.category] || p.category,
    routineStep: p.routine_step,
    productType: p.product_type,
    routine_step: p.routine_step,
    imageUrl: p.image_url,
    source: p.source,
    sourceLabel: sourceLabel(p.source),
    sourceUrl: p.source_url,
    dataStatus: p.data_status || 'unknown',
    completeness: p.completeness ?? 0,
    lastSyncedAt: p.last_synced_at ?? null,
    missingFields: missingProductFields(p).map((m) => m.field),
    hasInci: !!(p.inci_text && p.inci_text.trim().length >= 10),
  };
  if (!p.inci_text) {
    return { ...base, score: null as number | null, grade: null as string | null, subscores: null as { safety: number; effectiveness: number; suitability: number } | null };
  }
  const analysis = analyzeProduct(p, cp);
  return { ...base, score: analysis.score, grade: analysis.grade, subscores: analysis.subscores };
}

/**
 * GET /api/products
 * - Défaut (`scope=local`) : catalogue local, recherche nom / marque / code-barres / type / catégorie OBF.
 *   `page` + `pageSize` activent la pagination ; sans eux, tous les résultats sont renvoyés (compatibilité).
 * - `scope=obf` : recherche en direct dans Open Beauty Facts (cache anti-appels inutiles, priorisation
 *   peau/visage/corps/hygiène). Les fiches ne sont PAS importées automatiquement : l'import passe par
 *   POST /api/products/lookup (après choix explicite ou scan).
 */
export async function GET(req: NextRequest) {
  try {
    const user = await requireProUser();
    const sp = req.nextUrl.searchParams;
    const scope = (sp.get('scope') || 'local').toLowerCase();
    const q = (sp.get('q') || '').trim();
    const category = (sp.get('category') || '').trim().toLowerCase();
    const brand = (sp.get('brand') || '').trim();
    const profile = await getProfileOrDefault(user.id);
    const cp = toCosmeticProfile(profile);

    if (scope === 'obf' || scope === 'remote') {
      const page = Math.max(1, Math.min(20, Math.trunc(Number(sp.get('page')) || 1)));
      const pageSize = Math.max(1, Math.min(24, Math.trunc(Number(sp.get('pageSize')) || 12)));
      const client = getObfClient();
      const startedAt = new Date();
      const res = await client.searchProducts({ q, category, brand, page, pageSize });
      if (res.source === 'open_beauty_facts' && (q || brand || category)) {
        await recordObfSyncRun({
          mode: 'search',
          query: [q, brand, category].filter(Boolean).join(' | '),
          status: res.status === 'ok' ? (res.products.length ? 'success' : 'partial') : 'error',
          fetched: res.status === 'ok' ? res.products.length : 0,
          failed: res.status === 'error' ? 1 : 0,
          details: {
            page,
            pageSize,
            total: res.status === 'ok' ? res.total : 0,
            source: res.source,
            errorKind: res.status === 'error' ? res.errorKind : undefined,
            httpStatus: res.status === 'error' ? res.httpStatus : undefined,
          },
          startedAt,
        });
      }
      if (res.status === 'error') {
        return json({
          scope: 'obf',
          products: [],
          total: 0,
          page,
          pageSize,
          source: res.source,
          error: res.message,
          notice: res.message,
        });
      }
      return json({
        scope: 'obf',
        products: res.products.map((p) => ({
          code: p.code,
          name: p.name,
          brand: p.brand,
          category: p.category,
          categoryLabel: CATEGORY_LABELS[p.category] || p.category,
          routineStep: p.routineStep,
          productType: p.productType,
          inciPreview: p.inciText ? p.inciText.slice(0, 280) : '',
          hasInci: p.inciText.length >= 10,
          imageUrl: p.imageUrl,
          source: 'open_beauty_facts',
          sourceLabel: 'Open Beauty Facts',
          sourceUrl: p.sourceUrl,
          completeness: p.completeness,
          dataStatus: p.dataStatus,
          priority: p.priority,
          categoriesText: p.obfCategories,
          labels: p.labels,
          countries: p.countries,
          quantity: p.quantity,
        })),
        total: res.total,
        page: res.page,
        pageSize: res.pageSize,
        source: res.source,
        fetchedAt: res.fetchedAt,
        expiresAt: res.expiresAt,
        notice: res.notice,
      });
    }

    const paginated = sp.has('page') || sp.has('pageSize');
    const page = Math.max(1, Math.trunc(Number(sp.get('page')) || 1));
    const pageSize = Math.max(1, Math.min(48, Math.trunc(Number(sp.get('pageSize')) || 12)));
    const found = await searchLocalProducts({
      q,
      category,
      brand,
      ...(paginated ? { page, pageSize } : {}),
    });
    const products = found.products
      .map((p) => mapLocalProduct(p, cp))
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name));
    return json({
      scope: 'local',
      products,
      total: found.total,
      page: found.page,
      pageSize: found.paginated ? found.pageSize : products.length,
      paginated: found.paginated,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
