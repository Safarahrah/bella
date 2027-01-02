// Adds specific Open Beauty Facts barcodes to database/seed/products.json (real data, ODbL).
import fs from 'node:fs';
import path from 'node:path';
const OUT = path.resolve('database/seed/products.json');
const UA = 'BELLAReconstruction/1.0 (local development; contact: dev@bella.local)';
const EXTRA = [
  { barcode: '3337875917407', category: 'sunscreen', routineStep: 'Protection solaire', productType: 'Fluide solaire SPF 50+' },
  { barcode: '4005900140906', category: 'sunscreen', routineStep: 'Protection solaire', productType: 'Gel-crème solaire SPF 50+' },
  { barcode: '00432401', category: 'treatment', routineStep: 'Sérum', productType: 'Sérum niacinamide' },
  { barcode: '5060879820685', category: 'treatment', routineStep: 'Rétinoïde', productType: 'Sérum rétinol' },
  { barcode: '3701154701160', category: 'treatment', routineStep: 'Sérum', productType: 'Sérum acide salicylique + niacinamide' },
  { barcode: '8809738316146', category: 'eye', routineStep: 'Contour des yeux', productType: 'Sérum contour des yeux' },
  { barcode: '3606000537316', category: 'treatment', routineStep: 'Rétinoïde', productType: 'Sérum rétinol' },
  { barcode: '3337875698696', category: 'sunscreen', routineStep: 'Protection solaire', productType: 'Lait solaire SPF 50+' },
  // Toniques (étape « tonique » du parcours de suggestions) — données Open Beauty Facts (ODbL).
  { barcode: '0041507051706', category: 'toner', routineStep: 'Tonique', productType: 'Tonique hydratant' },
  { barcode: '0849154081790', category: 'toner', routineStep: 'Tonique', productType: 'Tonique hydratant' },
  { barcode: '5061078390085', category: 'toner', routineStep: 'Tonique', productType: 'Tonique hydratant' },
];
const existing = JSON.parse(fs.readFileSync(OUT, 'utf8'));
const seen = new Set(existing.map((p) => p.barcode));
for (const e of EXTRA) {
  if (seen.has(e.barcode)) continue;
  const res = await fetch(
    `https://world.openbeautyfacts.org/api/v2/product/${e.barcode}.json?fields=code,product_name,brands,categories,ingredients_text,image_front_url,image_url,countries_tags,labels_tags`,
    { headers: { 'User-Agent': UA } }
  );
  const data = await res.json();
  const p = data.product;
  if (!p || !p.ingredients_text || p.ingredients_text.length < 60) {
    console.error('SKIP', e.barcode, 'status', data.status, 'name', p?.product_name);
    continue;
  }
  const rec = {
    barcode: p.code,
    name: p.product_name.trim(),
    brand: (p.brands || '').split(',')[0].trim(),
    category: e.category,
    routineStep: e.routineStep,
    productType: e.productType,
    inciText: p.ingredients_text.replace(/\s+/g, ' ').trim(),
    imageUrl: p.image_front_url || p.image_url || null,
    source: 'open_beauty_facts',
    sourceUrl: `https://world.openbeautyfacts.org/product/${p.code}`,
    countries: p.countries_tags || null,
    labels: p.labels_tags || null,
  };
  existing.push(rec);
  seen.add(e.barcode);
  console.log('ADDED', rec.brand, '|', rec.name, '|', rec.barcode, '| INCI', rec.inciText.length);
  await new Promise((r) => setTimeout(r, 250));
}
fs.writeFileSync(OUT, JSON.stringify(existing, null, 2));
console.log('Total', existing.length);
