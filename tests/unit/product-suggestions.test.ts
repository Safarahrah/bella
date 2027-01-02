import { describe, expect, it } from 'vitest';
import {
  PRODUCT_SUGGESTION_ENGINE_VERSION,
  SUGGESTION_STEPS,
  buildProductSuggestions,
  compatibilityBand,
  concernsFromFaceIndicators,
  type ProductSuggestionsResult,
} from '@/lib/engine/product-suggestions';
import { analyzeCosmetic, type AnalysisProfile } from '@/lib/engine/cosmetic';
import type { Product, ProductCategory } from '@/lib/products';
import type { OffersFeedResult, ResolvedOffer } from '@/lib/offers';

function prod(id: string, name: string, category: ProductCategory, inci_text: string, extra: Partial<Product> = {}): Product {
  return {
    id,
    barcode: null,
    name,
    brand: 'Maison Test',
    category,
    routine_step: '',
    product_type: '',
    inci_text,
    image_url: null,
    source: 'manual',
    source_url: null,
    data_status: 'complete',
    ...extra,
  };
}

function profile(over: Partial<AnalysisProfile> = {}): AnalysisProfile {
  return {
    skinType: 'combination',
    sensitivity: 'moderate',
    concerns: ['dryness', 'dullness'],
    goals: ['hydrate', 'brighten'],
    imperfections: [],
    preferences: [],
    knownAllergies: '',
    avoidIngredients: '',
    pregnancy: false,
    breastfeeding: false,
    ...over,
  };
}

const CATALOG: Product[] = [
  prod('cleanser-gentle', 'Gel doux', 'cleanser', 'Aqua, Glycerin, Coco-Glucoside, Panthenol, Sodium Benzoate', { barcode: '1111111111111' }),
  prod('cleanser-sa', 'Gel exfoliant SA', 'cleanser', 'Aqua, Glycerin, Coco-Glucoside, Salicylic Acid, Panthenol', { barcode: '2222222222222' }),
  prod('toner-hydra', 'Tonique hydratant', 'toner', 'Aqua, Glycerin, Sodium Hyaluronate, Panthenol, Allantoin, Citric Acid', { barcode: '3333333333333' }),
  prod('toner-acid', 'Tonique éclat AHA', 'toner', 'Aqua, Glycerin, Lactic Acid, Mandelic Acid, Sodium Hyaluronate', { barcode: '4444444444444' }),
  prod('serum-nia', 'Sérum niacinamide', 'treatment', 'Aqua, Niacinamide, Glycerin, Zinc PCA, Panthenol', { barcode: '5555555555555' }),
  prod('serum-retinol', 'Sérum rétinol', 'treatment', 'Aqua, Glycerin, Retinol, Panthenol, Squalane', { barcode: '6666666666666' }),
  prod('moist-cream', 'Crème hydratante', 'moisturizer', 'Aqua, Glycerin, Ceramide NP, Squalane, Panthenol', { barcode: '7777777777777' }),
  prod('spf-ok', 'Solaire SPF 50', 'sunscreen', 'Aqua, Glycerin, Titanium Dioxide, Zinc Oxide, Dimethicone', { barcode: '8888888888888' }),
  prod('spf-fake', 'Crème sans filtre', 'sunscreen', 'Aqua, Glycerin, Squalane, Panthenol', { barcode: '9999999999999' }),
  prod('eye-serum', 'Contour des yeux', 'eye', 'Aqua, Glycerin, Caffeine, Panthenol', { barcode: '1212121212121' }),
  prod('no-inci', 'Fiche sans INCI', 'cleanser', ''),
  prod('parfum-cream', 'Crème parfumée', 'moisturizer', 'Aqua, Glycerin, Parfum, Limonene, Ceramide NP', { barcode: '1313131313131' }),
  prod('alcohol-toner', 'Tonique alcoolisé', 'toner', 'Aqua, Alcohol Denat., Glycerin, Panthenol'),
];

function stepOf(result: ProductSuggestionsResult, key: string) {
  const s = result.steps.find((x) => x.key === key);
  if (!s) throw new Error(`étape introuvable : ${key}`);
  return s;
}

function ids(result: ProductSuggestionsResult, key: string): string[] {
  return stepOf(result, key).products.map((p) => p.productId);
}

describe('buildProductSuggestions — parcours par étape, matin et soir', () => {
  it('expose 9 étapes ordonnées (5 le matin, 4 le soir) et un moteur versionné', () => {
    const r = buildProductSuggestions(profile(), CATALOG);
    expect(r.engineVersion).toBe(PRODUCT_SUGGESTION_ENGINE_VERSION);
    expect(SUGGESTION_STEPS.map((s) => s.key)).toEqual([
      'cleanser-am', 'toner-am', 'serum-am', 'moisturizer-am', 'sunscreen-am',
      'cleanser-pm', 'toner-pm', 'serum-pm', 'moisturizer-pm',
    ]);
    expect(r.steps.map((s) => s.key)).toEqual(SUGGESTION_STEPS.map((s) => s.key));
    expect(r.steps.filter((s) => s.period === 'am')).toHaveLength(5);
    expect(r.steps.filter((s) => s.period === 'pm')).toHaveLength(4);
    expect(r.steps.find((s) => s.key === 'sunscreen-pm')).toBeUndefined();
    expect(r.steps.map((s) => `${s.period}-${s.order}`)).toEqual([
      'am-1', 'am-2', 'am-3', 'am-4', 'am-5', 'pm-1', 'pm-2', 'pm-3', 'pm-4',
    ]);
  });

  it('applique les règles horaires : pas d’actif fort (acide, rétinoïde) le matin, uniquement le soir', () => {
    const r = buildProductSuggestions(profile(), CATALOG);
    // Nettoyant exfoliant : jamais le matin, oui le soir.
    expect(ids(r, 'cleanser-am')).not.toContain('cleanser-sa');
    expect(ids(r, 'cleanser-am')).toContain('cleanser-gentle');
    expect(ids(r, 'cleanser-pm')).toContain('cleanser-sa');
    // Tonique aux acides : jamais le matin, oui le soir.
    expect(ids(r, 'toner-am')).toContain('toner-hydra');
    expect(ids(r, 'toner-am')).not.toContain('toner-acid');
    expect(ids(r, 'toner-pm')).toContain('toner-acid');
    // Sérum rétinoïde : uniquement le soir.
    expect(ids(r, 'serum-am')).toContain('serum-nia');
    expect(ids(r, 'serum-am')).not.toContain('serum-retinol');
    expect(ids(r, 'serum-pm')).toContain('serum-retinol');
    const retinol = stepOf(r, 'serum-pm').products.find((p) => p.productId === 'serum-retinol')!;
    expect(retinol.frequency).toMatch(/2 soirs par semaine/);
    const acidSerum = stepOf(r, 'serum-pm').products.find((p) => p.productId === 'serum-nia')!;
    expect(acidSerum.frequency).toBe('Chaque soir');
  });

  it('n’expose un solaire comme protection solaire que si l’INCI contient un filtre UV reconnu', () => {
    const r = buildProductSuggestions(profile(), CATALOG);
    expect(ids(r, 'sunscreen-am')).toEqual(['spf-ok']);
    expect(stepOf(r, 'sunscreen-am').eligibleCount).toBe(1);
    expect(stepOf(r, 'sunscreen-am').products[0].frequency).toMatch(/Chaque matin/);
  });

  it('exclut strictement allergènes déclarés, ingrédients à éviter et produits sans INCI', () => {
    const r = buildProductSuggestions(
      profile({ knownAllergies: 'Parfum', avoidIngredients: 'Alcohol Denat' }),
      CATALOG,
    );
    const allIds = r.steps.flatMap((s) => s.products.map((p) => p.productId));
    expect(allIds).not.toContain('parfum-cream');
    expect(allIds).not.toContain('alcohol-toner');
    expect(allIds).not.toContain('no-inci');
    const allergen = r.excluded.find((e) => e.productId === 'parfum-cream');
    expect(allergen?.kind).toBe('allergen');
    expect(allergen?.reasons.join(' ')).toMatch(/Allergène déclaré/);
    const avoid = r.excluded.find((e) => e.productId === 'alcohol-toner');
    expect(avoid?.kind).toBe('avoid');
    expect(avoid?.reasons.join(' ')).toMatch(/Ingrédient à éviter/);
    const missing = r.excluded.find((e) => e.productId === 'no-inci');
    expect(missing?.kind).toBe('other');
    expect(missing?.reasons.join(' ')).toMatch(/INCI manquante/);
    expect(r.excludedCounts.allergen).toBeGreaterThanOrEqual(1);
  });

  it('pendant la grossesse/allaitement, écarte les rétinoïdes et les produits à risque', () => {
    const pregnant = buildProductSuggestions(profile({ pregnancy: true }), CATALOG);
    const allIds = pregnant.steps.flatMap((s) => s.products.map((p) => p.productId));
    expect(allIds).not.toContain('serum-retinol');
    const ex = pregnant.excluded.find((e) => e.productId === 'serum-retinol');
    expect(ex?.kind).toBe('pregnancy');
    expect(pregnant.excludedCounts.pregnancy).toBeGreaterThanOrEqual(1);

    const nursing = buildProductSuggestions(profile({ breastfeeding: true }), CATALOG);
    expect(nursing.steps.flatMap((s) => s.products.map((p) => p.productId))).not.toContain('serum-retinol');
  });

  it('calcule une compatibilité % = score du moteur cosmétique, avec facteurs et raisons explicables', () => {
    const p = profile();
    const r = buildProductSuggestions(p, CATALOG);
    const card = stepOf(r, 'serum-am').products.find((x) => x.productId === 'serum-nia')!;
    const expected = analyzeCosmetic('Aqua, Niacinamide, Glycerin, Zinc PCA, Panthenol', p, {
      category: 'treatment', productName: 'Sérum niacinamide', brand: 'Maison Test',
    });
    expect(card.compatibility).toBe(expected.score);
    expect(card.compatibility).toBeGreaterThan(0);
    expect(card.compatibility).toBeLessThanOrEqual(100);
    expect(card.compatibilityBand).toBe(compatibilityBand(card.compatibility));
    expect(card.subscores).toEqual(expected.subscores);
    expect(card.grade).toBe(expected.grade);
    // Raisons structurées : étape + actif + score (+ fiche complète).
    expect(card.reasonCodes.some((c) => c.code === 'step' && c.key === 'serum-am')).toBe(true);
    expect(card.reasonCodes.some((c) => c.code === 'score' && c.compatibility === card.compatibility)).toBe(true);
    expect(card.reasons.length).toBeGreaterThanOrEqual(2);
    expect(card.reasons[0]).toMatch(/Sérum facultatif du matin/);
    // Facteurs triés par impact décroissant.
    const abs = card.factors.map((f) => Math.abs(f.delta));
    expect([...abs].sort((a, b) => b - a)).toEqual(abs);
    expect(card.matchedActives.length).toBeGreaterThan(0);
  });

  it('marque les produits déjà dans la routine (ajout manuel ou routine générée)', () => {
    const r = buildProductSuggestions(profile(), CATALOG, {
      routineProducts: [{ productId: 'moist-cream', period: 'both' }],
      routine: { amSteps: [{ productId: 'spf-ok', category: 'sunscreen', period: 'am' }], pmSteps: [] },
    });
    const moist = stepOf(r, 'moisturizer-am').products.find((p) => p.productId === 'moist-cream')!;
    const spf = stepOf(r, 'sunscreen-am').products.find((p) => p.productId === 'spf-ok')!;
    const serum = stepOf(r, 'serum-am').products.find((p) => p.productId === 'serum-nia')!;
    expect(moist.inRoutine).toBe(true);
    expect(spf.inRoutine).toBe(true);
    expect(serum.inRoutine).toBe(false);
    expect(r.routine.productIds).toEqual(['moist-cream']);
    expect(r.routine.stepProductIds).toEqual(['spf-ok']);
  });

  it('limite le nombre de cartes par étape et compte les produits utilisables', () => {
    const many: Product[] = [
      ...['a', 'b', 'c', 'd'].map((k) => prod(`m-${k}`, `Crème ${k}`, 'moisturizer', 'Aqua, Glycerin, Ceramide NP, Squalane')),
      prod('cleanser-1', 'Gel doux', 'cleanser', 'Aqua, Glycerin, Coco-Glucoside'),
    ];
    const r = buildProductSuggestions(profile(), many, { maxPerStep: 2 });
    expect(stepOf(r, 'moisturizer-am').products).toHaveLength(2);
    expect(stepOf(r, 'moisturizer-am').eligibleCount).toBe(4);
    expect(stepOf(r, 'moisturizer-pm').products).toHaveLength(2);
    expect(stepOf(r, 'moisturizer-pm').products[0].compatibility).toBeGreaterThanOrEqual(stepOf(r, 'moisturizer-pm').products[1].compatibility);
    expect(r.summary.catalogCount).toBe(5);
    expect(r.summary.usableCount).toBe(5);
    expect(r.summary.usableInStepsCount).toBe(5);
    expect(r.summary.usableOutsideStepsCount).toBe(0);
    // 1 nettoyant + les 2 meilleurs hydratants (même classement matin/soir, limite de 2 cartes).
    expect(r.summary.suggestedCount).toBe(3);
  });

  it('classe un produit hors parcours (contour des yeux) comme utilisable mais hors étapes', () => {
    const r = buildProductSuggestions(profile(), [CATALOG[0], CATALOG.find((p) => p.id === 'eye-serum')!]);
    const allIds = r.steps.flatMap((s) => s.products.map((p) => p.productId));
    expect(allIds).not.toContain('eye-serum');
    expect(r.summary.usableCount).toBe(2);
    expect(r.summary.usableInStepsCount).toBe(1);
    expect(r.summary.usableOutsideStepsCount).toBe(1);
  });
});

describe('buildProductSuggestions — analyse du visage', () => {
  it('traduit les indices bas en préoccupations complémentaires sans modifier le profil source', () => {
    expect(concernsFromFaceIndicators([
      { key: 'hydration', value: 42 },
      { key: 'radiance', value: 50 },
      { key: 'redness', value: 80 },
      { key: 'evenness', value: 90 },
    ])).toEqual(['dullness', 'dryness']);

    const p = profile({ concerns: ['acne'] });
    const r = buildProductSuggestions(p, CATALOG, {
      faceScan: {
        indicators: [
          { key: 'hydration', value: 40 },
          { key: 'oiliness', value: 45 },
          { key: 'redness', value: 80 },
        ],
        capturedAt: '2027-01-10T09:00:00.000Z',
        overallIndex: 68,
      },
    });
    expect(r.faceAnalysis.used).toBe(true);
    expect(r.faceAnalysis.capturedAt).toBe('2027-01-10T09:00:00.000Z');
    expect(r.faceAnalysis.derivedConcerns).toEqual(['oiliness', 'dryness']);
    expect(r.faceAnalysis.profileConcerns).toEqual(['acne']);
    // Le profil d'origine n'est pas muté.
    expect(p.concerns).toEqual(['acne']);
  });

  it('sans scan visage, les suggestions reposent uniquement sur le profil', () => {
    const r = buildProductSuggestions(profile(), CATALOG);
    expect(r.faceAnalysis.used).toBe(false);
    expect(r.faceAnalysis.derivedConcerns).toEqual([]);
    expect(r.faceAnalysis.capturedAt).toBeNull();
  });

  it('une peau déshydratée sur le scan favorise les formules humectantes', () => {
    const hydrating = prod('hydra', 'Crème humectante', 'moisturizer', 'Aqua, Glycerin, Sodium Hyaluronate, Panthenol, Ceramide NP');
    const rich = prod('rich', 'Baume occlusif', 'moisturizer', 'Aqua, Glycerin, Petrolatum, Lanolin');
    const base = profile({ skinType: 'normal', concerns: [], goals: [] });
    const without = buildProductSuggestions(base, [hydrating, rich]);
    const withScan = buildProductSuggestions(base, [hydrating, rich], {
      faceScan: { indicators: [{ key: 'hydration', value: 40 }, { key: 'barrier', value: 45 }] },
    });
    const card = (r: ProductSuggestionsResult, id: string) => r.steps.find((s) => s.key === 'moisturizer-am')!.products.find((p) => p.productId === id)!;
    expect(card(withScan, 'hydra').compatibility).toBeGreaterThan(card(without, 'hydra').compatibility);
    expect(card(withScan, 'hydra').compatibility).toBeGreaterThan(card(withScan, 'rich').compatibility);
  });
});

describe('buildProductSuggestions — offres officielles et budget CAD', () => {
  const offer = (barcode: string, priceCad: number, extra: Partial<ResolvedOffer> = {}): ResolvedOffer => ({
    barcode,
    retailer: 'Pharmacie Officielle',
    priceCad,
    currency: 'CAD',
    url: `https://pharmacie.example/produit/${barcode}`,
    affiliate: true,
    updatedAt: '2027-01-15T08:00:00.000Z',
    ...extra,
  });
  const feedOk = (offers: ResolvedOffer[]): OffersFeedResult => ({ status: 'ok', offers, fetchedAt: '2027-01-16T10:00:00.000Z' });

  it('sans flux officiel configuré : aucun prix, aucun lien, budget non appliqué', () => {
    const r = buildProductSuggestions(profile(), CATALOG, { budgetMaxCad: 30 });
    expect(r.offers.status).toBe('not_configured');
    expect(r.offers.currency).toBe('CAD');
    expect(r.offers.anyAvailable).toBe(false);
    expect(r.budget).toEqual({ requestedMaxCad: 30, applied: false, reason: 'offers_unavailable' });
    const allCards = r.steps.flatMap((s) => s.products);
    expect(allCards.length).toBeGreaterThan(0);
    for (const c of allCards) {
      expect(c.offer.available).toBe(false);
      if (!c.offer.available) expect(c.offer.reason).toBe('not_configured');
      expect(c.offer).not.toHaveProperty('url');
      expect(c.offer).not.toHaveProperty('priceCad');
    }
  });

  it('flux en erreur : offres indisponibles, aucun prix affiché', () => {
    const r = buildProductSuggestions(profile(), CATALOG, { offersFeed: { status: 'error', offers: [], fetchedAt: null } });
    const card = stepOf(r, 'serum-am').products[0];
    expect(card.offer).toEqual({ available: false, reason: 'unavailable' });
    expect(r.offers.status).toBe('error');
  });

  it('avec flux officiel : attache prix CAD, date de mise à jour et mention affiliée', () => {
    const r = buildProductSuggestions(profile(), CATALOG, {
      offersFeed: feedOk([offer('5555555555555', 24.5)]),
    });
    const serum = stepOf(r, 'serum-am').products.find((p) => p.productId === 'serum-nia')!;
    expect(serum.offer).toEqual({
      available: true,
      retailer: 'Pharmacie Officielle',
      priceCad: 24.5,
      currency: 'CAD',
      url: 'https://pharmacie.example/produit/5555555555555',
      affiliate: true,
      updatedAt: '2027-01-15T08:00:00.000Z',
    });
    // Un produit sans offre officielle n'obtient ni prix ni lien.
    const cleanser = stepOf(r, 'cleanser-am').products[0];
    expect(cleanser.offer).toEqual({ available: false, reason: 'no_offer' });
    expect(r.offers.anyAvailable).toBe(true);
    expect(r.budget).toEqual({ requestedMaxCad: null, applied: false, reason: 'not_requested' });
  });

  it('applique le budget CAD aux offres officielles et écarte les produits trop chers', () => {
    const r = buildProductSuggestions(profile(), CATALOG, {
      offersFeed: feedOk([
        offer('5555555555555', 24.5), // sérum niacinamide : dans le budget
        offer('6666666666666', 78), // sérum rétinol : au-dessus du budget
        offer('7777777777777', 45), // crème : au-dessus du budget (un autre hydratant sans offre reste proposé)
      ]),
      budgetMaxCad: 30,
    });
    expect(r.budget).toEqual({ requestedMaxCad: 30, applied: true, reason: 'applied' });
    const serumIds = ids(r, 'serum-pm');
    expect(serumIds).toContain('serum-nia');
    expect(serumIds).not.toContain('serum-retinol');
    const budgetExcluded = r.excluded.filter((e) => e.kind === 'budget').map((e) => e.productId).sort();
    expect(budgetExcluded).toEqual(['moist-cream', 'serum-retinol']);
    expect(r.excludedCounts.budget).toBe(2);
    expect(r.excluded.find((e) => e.productId === 'serum-retinol')?.reasons[0]).toMatch(/budget/i);
    // Sans offre officielle pour un produit, il reste proposé sans prix.
    expect(ids(r, 'moisturizer-am')).not.toContain('moist-cream');
    expect(r.steps.flatMap((s) => s.products.map((p) => p.productId))).not.toContain('serum-retinol');
  });

  it('sans aucun prix officiel correspondant, le budget n’est pas appliqué (et signalé)', () => {
    const r = buildProductSuggestions(profile(), CATALOG, {
      offersFeed: feedOk([offer('0000000000000', 5)]), // code-barres absent du catalogue
      budgetMaxCad: 30,
    });
    // Aucune offre ne correspond à un produit éligible → budget non appliqué.
    expect(r.budget.applied).toBe(false);
    expect(r.budget.reason).toBe('offers_unavailable');
    expect(r.excludedCounts.budget).toBe(0);
  });
});
