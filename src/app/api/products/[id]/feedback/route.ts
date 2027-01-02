import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { HttpError } from '@/lib/auth';
import { requireProUser } from '@/lib/plan';
import { query, queryOne } from '@/lib/db';
import { productFeedbackSchema } from '@/lib/validation';
import { getProductById } from '@/lib/products';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** GET : signalements de l'utilisateur courant pour ce produit (jamais ceux des autres). */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireProUser();
    const { id } = await ctx.params;
    if (!UUID_RE.test(id)) throw new HttpError(400, 'Identifiant de produit invalide.');
    const rows = await query(
      `SELECT id, product_id, barcode, issue_type, message, status, created_at
         FROM product_feedback WHERE user_id = $1 AND product_id = $2 ORDER BY created_at DESC LIMIT 50`,
      [user.id, id],
    );
    return json({ feedback: rows });
  } catch (e) {
    return errorResponse(e);
  }
}

/** POST : signale une information manquante ou erronée sur une fiche produit. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const user = await requireProUser();
    const { id } = await ctx.params;
    if (!UUID_RE.test(id)) throw new HttpError(400, 'Identifiant de produit invalide.');
    enforceRateLimit(`product-feedback:${user.id}`, 20, 60 * 60 * 1000);
    const body = productFeedbackSchema.parse(await readJson(req));
    const product = await getProductById(id);
    if (!product) throw new HttpError(404, 'Produit introuvable.');

    const row = await queryOne<{ id: string; product_id: string; barcode: string | null; issue_type: string; message: string; status: string; created_at: string }>(
      `INSERT INTO product_feedback (user_id, product_id, barcode, issue_type, message)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, product_id, barcode, issue_type, message, status, created_at`,
      [user.id, product.id, product.barcode, body.issueType, body.message || ''],
    );
    await audit('product.feedback', {
      actorId: user.id, entityType: 'product', entityId: product.id, ip: clientIp(req),
      metadata: { issueType: body.issueType, feedbackId: row?.id },
    });
    return json({ feedback: row, notice: 'Merci : votre signalement a bien été enregistré pour vérification.' }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
