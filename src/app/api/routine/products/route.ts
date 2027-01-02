import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { HttpError } from '@/lib/auth';
import { requireProUser } from '@/lib/plan';
import { routineProductSchema } from '@/lib/validation';
import { analyzeProduct, getProductById, type Product } from '@/lib/products';
import { addRoutineProduct, listRoutineProducts, removeRoutineProduct, type RoutineProductEntry } from '@/lib/routine-products';
import { getProfileOrDefault, toCosmeticProfile } from '@/lib/profile';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERIOD_LABEL: Record<string, string> = { am: 'le matin', pm: 'le soir', both: 'matin et soir' };

function warningsFor(product: Product, profile: ReturnType<typeof toCosmeticProfile>): string[] {
  if (!product.inci_text || product.inci_text.trim().length < 8) return [];
  const analysis = analyzeProduct(product, profile);
  const warnings = [...analysis.flags];
  if (analysis.subscores.suitability < 55) {
    warnings.push(`Adéquation indicative limitée avec votre profil (${analysis.subscores.suitability}/100).`);
  }
  return [...new Set(warnings)];
}

/** GET : produits ajoutés manuellement à la routine de l'utilisateur. */
export async function GET() {
  try {
    const user = await requireProUser();
    const profile = await getProfileOrDefault(user.id);
    const cp = toCosmeticProfile(profile);
    const entries = await listRoutineProducts(user.id);
    return json({
      products: entries.map((e) => ({ ...e, warnings: warningsFor(e.product, cp) })),
    });
  } catch (e) {
    return errorResponse(e);
  }
}

async function addOrUpdate(req: NextRequest, status: number) {
  assertSameOrigin(req);
  const user = await requireProUser();
  enforceRateLimit(`routine-products:${user.id}`, 60, 60 * 60 * 1000);
  const body = routineProductSchema.parse(await readJson(req));
  const product = await getProductById(body.productId);
  if (!product) throw new HttpError(404, 'Produit introuvable dans le catalogue.');
  if (!product.inci_text || product.inci_text.trim().length < 8) {
    throw new HttpError(422, 'Liste INCI manquante : ce produit ne peut pas être analysé ni ajouté à votre routine.');
  }
  const profile = await getProfileOrDefault(user.id);
  const cp = toCosmeticProfile(profile);
  const entry = await addRoutineProduct(user.id, product.id, body.period);
  const warnings = warningsFor(product, cp);
  await audit('routine.product.add', {
    actorId: user.id, entityType: 'product', entityId: product.id, ip: clientIp(req),
    metadata: { period: body.period, warnings: warnings.length },
  });
  const notice = warnings.length
    ? `Produit ajouté à votre routine (${PERIOD_LABEL[body.period]}). Points de vigilance à lire avant utilisation.`
    : `Produit ajouté à votre routine (${PERIOD_LABEL[body.period]}).`;
  return json({ item: entry as RoutineProductEntry, warnings, notice }, { status });
}

/** POST : ajoute un produit du catalogue à la routine actuelle (idempotent, met à jour la période). */
export async function POST(req: NextRequest) {
  try {
    return await addOrUpdate(req, 201);
  } catch (e) {
    return errorResponse(e);
  }
}

/** PATCH : change la période (matin / soir / les deux) d'un produit déjà ajouté. */
export async function PATCH(req: NextRequest) {
  try {
    return await addOrUpdate(req, 200);
  } catch (e) {
    return errorResponse(e);
  }
}

/** DELETE : retire un produit de la routine (?productId=… ou corps JSON { productId }). */
export async function DELETE(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireProUser();
    enforceRateLimit(`routine-products:${user.id}`, 60, 60 * 60 * 1000);
    let productId = req.nextUrl.searchParams.get('productId') || '';
    if (!productId) {
      const body = (await readJson(req)) as { productId?: unknown };
      if (typeof body.productId === 'string') productId = body.productId;
    }
    if (!UUID_RE.test(productId)) throw new HttpError(400, 'Identifiant de produit invalide.');
    const removed = await removeRoutineProduct(user.id, productId);
    if (!removed) throw new HttpError(404, 'Ce produit n’est pas dans votre routine.');
    await audit('routine.product.remove', { actorId: user.id, entityType: 'product', entityId: productId, ip: clientIp(req) });
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
