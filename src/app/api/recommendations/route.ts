import { NextRequest } from 'next/server';
import { errorResponse, json } from '@/lib/http';
import { HttpError } from '@/lib/auth';
import { requireProUser } from '@/lib/plan';
import { queryOne } from '@/lib/db';
import { getProfile, toCosmeticProfile } from '@/lib/profile';
import { listProducts } from '@/lib/products';
import { listRoutineProducts } from '@/lib/routine-products';
import { buildRecommendations, type RoutineLikeStep } from '@/lib/engine/recommendations';

export const dynamic = 'force-dynamic';

/**
 * GET /api/recommendations — recommandations personnalisées vérifiées par règles.
 * Analyse le profil, la routine active (étapes générées + produits ajoutés), le catalogue local et les INCI.
 * Les allergènes déclarés et ingrédients à éviter sont exclus de façon absolue.
 * Une étape déjà couverte par la routine ne fait l'objet d'aucun doublon de recommandation.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await requireProUser();
    const profile = await getProfile(user.id);
    if (!profile) throw new HttpError(400, 'Complétez d’abord votre profil de peau pour recevoir des recommandations.');
    const maxOptionalRaw = Number(req.nextUrl.searchParams.get('maxOptional'));
    const maxOptional = Number.isFinite(maxOptionalRaw) ? Math.max(0, Math.min(2, Math.trunc(maxOptionalRaw))) : 1;

    const [routine, routineProducts, products] = await Promise.all([
      queryOne<{ am_steps: RoutineLikeStep[]; pm_steps: RoutineLikeStep[] }>(
        'SELECT am_steps, pm_steps FROM routines WHERE user_id = $1 AND active = true ORDER BY created_at DESC LIMIT 1',
        [user.id],
      ),
      listRoutineProducts(user.id),
      listProducts(),
    ]);

    const result = buildRecommendations(toCosmeticProfile(profile), products, {
      routine: routine ? { amSteps: routine.am_steps, pmSteps: routine.pm_steps } : null,
      routineProducts: routineProducts.map((rp) => ({ productId: rp.productId, period: rp.period })),
      currentProducts: profile.currentProducts,
      maxOptional,
    });

    return json({
      hasProfile: true,
      profileLabel: `${profile.skinType} / ${profile.sensitivity}`,
      ...result,
      routineHasSteps: routineProducts.length > 0 || !!routine,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
