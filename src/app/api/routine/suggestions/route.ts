import { NextRequest } from 'next/server';
import { errorResponse, json } from '@/lib/http';
import { HttpError } from '@/lib/auth';
import { requireProUser } from '@/lib/plan';
import { queryOne } from '@/lib/db';
import { getProfile, toCosmeticProfile } from '@/lib/profile';
import { listProducts } from '@/lib/products';
import { listRoutineProducts } from '@/lib/routine-products';
import { buildProductSuggestions } from '@/lib/engine/product-suggestions';
import type { RoutineLikeStep } from '@/lib/engine/recommendations';
import { loadOfficialOffers, offersByBarcode } from '@/lib/offers';

export const dynamic = 'force-dynamic';

interface FaceScanRow {
  captured_at: string;
  indicators: Array<{ key: string; value: number }>;
  overall_index: number | null;
}

/**
 * GET /api/routine/suggestions — suggestions de produits réels par étape (matin / soir).
 * - profil de peau + dernier scan visage (indices) + routine active + catalogue local ;
 * - exclusions absolues : allergènes déclarés, ingrédients à éviter, grossesse/allaitement,
 *   formules interdites UE, INCI non évaluables, sensibilité élevée ;
 * - « compatibilité % » = score d'adéquation du moteur cosmétique (règles explicables) ;
 * - prix / liens d'achat : uniquement via le flux officiel configuré (CAD, date de mise à jour,
 *   mention affilié) ; sans configuration, aucun prix ni lien n'est renvoyé.
 * Paramètres : maxPerStep (1–6, défaut 3), budgetMax (CAD, optionnel).
 */
export async function GET(req: NextRequest) {
  try {
    const user = await requireProUser();
    const profile = await getProfile(user.id);
    if (!profile) throw new HttpError(400, 'Complétez d’abord votre profil de peau pour recevoir des suggestions.');

    const maxPerStepRaw = Number(req.nextUrl.searchParams.get('maxPerStep'));
    const maxPerStep = Number.isFinite(maxPerStepRaw) && maxPerStepRaw > 0 ? Math.max(1, Math.min(6, Math.trunc(maxPerStepRaw))) : 3;
    const budgetRaw = Number(req.nextUrl.searchParams.get('budgetMax'));
    const budgetMaxCad = Number.isFinite(budgetRaw) && budgetRaw > 0 ? Math.min(10000, budgetRaw) : null;

    const [routine, routineProducts, products, faceScan, offersFeed] = await Promise.all([
      queryOne<{ am_steps: RoutineLikeStep[]; pm_steps: RoutineLikeStep[] }>(
        'SELECT am_steps, pm_steps FROM routines WHERE user_id = $1 AND active = true ORDER BY created_at DESC LIMIT 1',
        [user.id],
      ),
      listRoutineProducts(user.id),
      listProducts(),
      queryOne<FaceScanRow>(
        'SELECT captured_at, indicators, overall_index FROM face_scans WHERE user_id = $1 ORDER BY captured_at DESC LIMIT 1',
        [user.id],
      ),
      loadOfficialOffers(),
    ]);

    const result = buildProductSuggestions(toCosmeticProfile(profile), products, {
      routine: routine ? { amSteps: routine.am_steps, pmSteps: routine.pm_steps } : null,
      routineProducts: routineProducts.map((rp) => ({ productId: rp.productId, period: rp.period })),
      faceScan: faceScan
        ? { indicators: Array.isArray(faceScan.indicators) ? faceScan.indicators : [], capturedAt: faceScan.captured_at, overallIndex: faceScan.overall_index }
        : null,
      offersFeed,
      offersMap: offersByBarcode(offersFeed),
      maxPerStep,
      budgetMaxCad,
    });

    return json({ hasProfile: true, profileLabel: `${profile.skinType} / ${profile.sensitivity}`, ...result });
  } catch (e) {
    return errorResponse(e);
  }
}
