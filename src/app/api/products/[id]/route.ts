import { NextRequest } from 'next/server';
import { errorResponse, json } from '@/lib/http';
import { HttpError } from '@/lib/auth';
import { requireProUser } from '@/lib/plan';
import { getProfileOrDefault, toCosmeticProfile, getProfile } from '@/lib/profile';
import { analyzeProduct, getProductById } from '@/lib/products';
import { missingProductFields, OBF_LICENSE_NOTE } from '@/lib/obf';
import { getRoutineProductForUser } from '@/lib/routine-products';
import { CATEGORY_LABELS, sourceLabel } from '@/lib/product-mapping';
import { DISCLAIMER_INGREDIENTS } from '@/lib/constants';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Fiche produit détaillée : INCI, analyse de compatibilité indicative avec le profil, provenance, données manquantes. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireProUser();
    const { id } = await ctx.params;
    if (!UUID_RE.test(id)) throw new HttpError(400, 'Identifiant de produit invalide.');
    const product = await getProductById(id);
    if (!product) throw new HttpError(404, 'Produit introuvable.');

    const storedProfile = await getProfile(user.id);
    const profile = await getProfileOrDefault(user.id);
    const cp = toCosmeticProfile(profile);
    const hasInci = !!(product.inci_text && product.inci_text.trim().length >= 8);
    const analysis = hasInci ? analyzeProduct(product, cp) : null;
    const inRoutine = await getRoutineProductForUser(user.id, product.id);
    const missing = missingProductFields(product);

    return json({
      product: {
        id: product.id,
        barcode: product.barcode,
        name: product.name,
        brand: product.brand,
        category: product.category,
        categoryLabel: CATEGORY_LABELS[product.category] || product.category,
        routineStep: product.routine_step,
        productType: product.product_type,
        inciText: product.inci_text || '',
        imageUrl: product.image_url,
        photoUrls: Array.isArray(product.photo_urls) ? product.photo_urls : [],
        source: product.source,
        sourceLabel: sourceLabel(product.source),
        sourceUrl: product.source_url,
        sourceId: product.source_id ?? null,
        dataStatus: product.data_status || 'unknown',
        completeness: product.completeness ?? 0,
        labels: Array.isArray(product.labels) ? product.labels : [],
        countries: Array.isArray(product.countries) ? product.countries : [],
        quantity: product.quantity || '',
        obfCategories: product.obf_categories || '',
        lastSyncedAt: product.last_synced_at ?? null,
        lastFetchedAt: product.last_fetched_at ?? null,
        obfLastModified: product.obf_last_modified ?? null,
        createdAt: product.created_at ?? null,
        hasInci,
        missingFields: missing,
      },
      analysis,
      inRoutine: inRoutine ? { id: inRoutine.id, period: inRoutine.period, createdAt: inRoutine.createdAt } : null,
      routineEligible: hasInci,
      routineEligibleReason: hasInci ? undefined : 'Liste INCI manquante : ce produit ne peut pas être analysé ni ajouté à la routine.',
      licenseNote: product.source === 'open_beauty_facts' ? OBF_LICENSE_NOTE : 'Fiche saisie localement dans BELLA.',
      disclaimer: DISCLAIMER_INGREDIENTS,
      hasProfile: !!storedProfile,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
