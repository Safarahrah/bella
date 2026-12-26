import { NextRequest } from 'next/server';
import { errorResponse, json } from '@/lib/http';
import { requireUser } from '@/lib/auth';
import { getProfileOrDefault, toCosmeticProfile } from '@/lib/profile';
import { analyzeProduct, listProducts } from '@/lib/products';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const q = (req.nextUrl.searchParams.get('q') || '').trim().toLowerCase();
    const category = req.nextUrl.searchParams.get('category') || '';
    const profile = await getProfileOrDefault(user.id);
    const cp = toCosmeticProfile(profile);
    let products = await listProducts();
    if (category) products = products.filter((p) => p.category === category);
    if (q) products = products.filter((p) => `${p.name} ${p.brand} ${p.product_type}`.toLowerCase().includes(q));
    const withAnalysis = products
      .filter((p) => p.inci_text)
      .map((p) => ({
        id: p.id,
        barcode: p.barcode,
        name: p.name,
        brand: p.brand,
        category: p.category,
        routineStep: p.routine_step,
        productType: p.product_type,
        imageUrl: p.image_url,
        source: p.source,
        sourceUrl: p.source_url,
        score: analyzeProduct(p, cp).score,
        grade: analyzeProduct(p, cp).grade,
        subscores: analyzeProduct(p, cp).subscores,
      }))
      .sort((a, b) => b.score - a.score);
    return json({ products: withAnalysis, total: withAnalysis.length });
  } catch (e) {
    return errorResponse(e);
  }
}
