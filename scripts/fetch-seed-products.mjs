// Fetches a small curated catalogue from Open Beauty Facts (open database, ODbL).
// Run: node scripts/fetch-seed-products.mjs
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('database/seed/products.json');
const UA = 'BELLAReconstruction/1.0 (local development; contact: dev@bella.local)';

// Each entry: query used for search, expected brand fragment, category and routine step.
const QUERIES = [
  { q: 'CeraVe Foaming Facial Cleanser', brand: 'cerave', category: 'cleanser', step: 'Nettoyant', type: 'Nettoyant moussant' },
  { q: 'Cetaphil Gentle Skin Cleanser', brand: 'cetaphil', category: 'cleanser', step: 'Nettoyant', type: 'Nettoyant doux' },
  { q: "La Roche-Posay Toleriane Hydrating Gentle Cleanser", brand: 'roche', category: 'cleanser', step: 'Nettoyant', type: 'Nettoyant hydratant' },
  { q: 'CeraVe Moisturising Cream', brand: 'cerave', category: 'moisturizer', step: 'Hydratant', type: 'Crème hydratante' },
  { q: "La Roche-Posay Toleriane Double Repair Face Moisturizer", brand: 'roche', category: 'moisturizer', step: 'Hydratant', type: 'Soin hydratant barrière' },
  { q: 'Neutrogena Hydro Boost Water Gel', brand: 'neutrogena', category: 'moisturizer', step: 'Hydratant', type: 'Gel hydratant' },
  { q: "Paula's Choice Water-Infusing Electrolyte Moisturizer", brand: 'paula', category: 'moisturizer', step: 'Hydratant', type: 'Crème hydratante' },
  { q: 'La Roche-Posay Anthelios Melt-in Milk Sunscreen SPF 60', brand: 'roche', category: 'sunscreen', step: 'Protection solaire', type: 'Solaire SPF 60' },
  { q: 'Beauty of Joseon Relief Sun Rice Probiotics SPF50', brand: 'joseon', category: 'sunscreen', step: 'Protection solaire', type: 'Solaire SPF 50+' },
  { q: 'Eucerin Oil Control Sun Gel-Cream SPF 50', brand: 'eucerin', category: 'sunscreen', step: 'Protection solaire', type: 'Solaire SPF 50+' },
  { q: "The Ordinary Niacinamide 10% + Zinc 1%", brand: 'ordinary', category: 'treatment', step: 'Sérum', type: 'Sérum niacinamide' },
  { q: "Paula's Choice Skin Perfecting 2% BHA Liquid Exfoliant", brand: 'paula', category: 'treatment', step: 'Exfoliant', type: 'Exfoliant BHA' },
  { q: 'The Ordinary Retinol 0.5% in Squalane', brand: 'ordinary', category: 'treatment', step: 'Rétinoïde', type: 'Sérum rétinol' },
  { q: 'The Ordinary AHA 30% + BHA 2% Peeling Solution', brand: 'ordinary', category: 'treatment', step: 'Exfoliant', type: 'Peeling AHA/BHA' },
  { q: 'The Ordinary Caffeine Solution 5% + EGCG', brand: 'ordinary', category: 'eye', step: 'Contour des yeux', type: 'Soin contour des yeux' },
  { q: "La Roche-Posay Effaclar Duo+", brand: 'roche', category: 'treatment', step: 'Soin ciblé', type: 'Soin imperfections' },
  { q: 'Cerave SA Smoothing Cleanser', brand: 'cerave', category: 'cleanser', step: 'Nettoyant', type: 'Nettoyant exfoliant' },
  { q: 'La Roche-Posay Cicaplast Baume B5', brand: 'roche', category: 'moisturizer', step: 'Soin réparateur', type: 'Baume réparateur' },
];

function clean(s) {
  return (s || '').replace(/\s+/g, ' ').trim();
}

async function search(term) {
  const url = `https://world.openbeautyfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(term)}&search_simple=1&action=process&json=1&page_size=20&fields=code,product_name,brands,categories,ingredients_text,image_front_url,image_url,countries_tags,labels_tags`;
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data.products || [];
}

function score(p, brand) {
  let s = 0;
  const ing = clean(p.ingredients_text);
  if (ing.length > 120) s += 5;
  if (ing.includes(',')) s += 3;
  if (p.image_front_url || p.image_url) s += 1;
  if ((p.brands || '').toLowerCase().includes(brand)) s += 3;
  if (p.code) s += 1;
  if (/^[0-9]+$/.test(p.code || '')) s += 1;
  return s;
}

const out = [];
const seen = new Set();
for (const item of QUERIES) {
  try {
    const products = await search(item.q);
    const candidates = products
      .filter((p) => p.code && clean(p.ingredients_text).length > 80)
      .sort((a, b) => score(b, item.brand) - score(a, item.brand));
    const p = candidates[0];
    if (!p) {
      console.error(`NO MATCH: ${item.q}`);
      continue;
    }
    const key = p.code + '|' + clean(p.product_name).toLowerCase();
    if (seen.has(p.code)) {
      console.error(`DUPLICATE barcode skipped: ${item.q} -> ${p.code}`);
      continue;
    }
    seen.add(p.code);
    const record = {
      barcode: p.code,
      name: clean(p.product_name),
      brand: clean(p.brands).split(',')[0] || item.brand,
      category: item.category,
      routineStep: item.step,
      productType: item.type,
      inciText: clean(p.ingredients_text),
      imageUrl: p.image_front_url || p.image_url || null,
      source: 'open_beauty_facts',
      sourceUrl: `https://world.openbeautyfacts.org/product/${p.code}`,
      countries: p.countries_tags || null,
      labels: p.labels_tags || null,
    };
    out.push(record);
    console.log(`OK  ${item.q.slice(0, 42).padEnd(42)} -> ${record.brand} | ${record.name} | ${record.barcode} | INCI ${record.inciText.length}`);
  } catch (e) {
    console.error(`ERROR ${item.q}: ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, 250));
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
fs.writeFileSync(OUT.replace('.json', '.full.json'), JSON.stringify({ fetchedAt: new Date().toISOString(), license: 'Open Beauty Facts - ODbL', products: out }, null, 2));
console.log(`\nWrote ${out.length} products to ${OUT}`);
