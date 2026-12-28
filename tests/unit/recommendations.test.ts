import { describe, expect, it } from 'vitest';
import {
  RECOMMENDATION_AI_NOTE,
  RECOMMENDATION_DISCLAIMER,
  RECOMMENDATION_ENGINE_VERSION,
  buildRecommendations,
  findDeclaredConflicts,
  recommendationContextLines,
} from '@/lib/engine/recommendations';
import { analyzeCosmetic, type AnalysisProfile } from '@/lib/engine/cosmetic';
import type { Product, ProductCategory } from '@/lib/products';

function prod(
  id: string,
  name: string,
  category: ProductCategory,
  inci_text: string,
  extra: Partial<Product> = {},
): Product {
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

const P = {
  cleanserGentle: prod('cleanser-gentle', 'Nettoyant doux', 'cleanser', 'Aqua, Glycerin, Cocamidopropyl Betaine, Coco-Glucoside, Panthenol, Niacinamide', { routine_step: 'Nettoyant' }),
  cleanserParfum: prod('cleanser-parfum', 'Nettoyant parfumé', 'cleanser', 'Aqua, Glycerin, Cocamidopropyl Betaine, Parfum, Limonene', { brand: 'Autre Marque' }),
  cleanserSLS: prod('cleanser-sls', 'Nettoyant agressif', 'cleanser', 'Aqua, Sodium Lauryl Sulfate, Alcohol Denat., Parfum, Phenoxyethanol', { brand: 'Autre Marque' }),
  moisturizer: prod('moisturizer-1', 'Crème barrière', 'moisturizer', 'Aqua, Glycerin, Cetearyl Alcohol, Ceramide NP, Panthenol, Sodium Hyaluronate, Squalane', { routine_step: 'Hydratant' }),
  sunscreen: prod('sunscreen-uv', 'Solaire minéral', 'sunscreen', 'Aqua, Zinc Oxide, Titanium Dioxide, Glycerin, Dimethicone, Tocopherol', { routine_step: 'Protection solaire' }),
  fauxSunscreen: prod('sunscreen-faux', 'Crème teintée sans filtre', 'sunscreen', 'Aqua, Glycerin, Cetearyl Alcohol, Panthenol, Niacinamide, Ceramide NP', { brand: 'Autre Marque' }),
  retinol: prod('treatment-retinol', 'Sérum rétinol', 'treatment', 'Aqua, Glycerin, Niacinamide, Retinol, Panthenol, Squalane'),
  bha: prod('treatment-bha', 'Sérum BHA', 'treatment', 'Aqua, Glycerin, Niacinamide, Salicylic Acid, Zinc PCA, Panthenol'),
  bakuchiol: prod('treatment-bakuchiol', 'Sérum bakuchiol', 'treatment', 'Aqua, Glycerin, Bakuchiol, Niacinamide, Squalane, Panthenol'),
};

const FULL_ROUTINE = {
  amSteps: [
    { productId: 'cleanser-gentle', category: 'cleanser', period: 'am' as const },
    { productId: 'moisturizer-1', category: 'moisturizer', period: 'am' as const },
    { productId: 'sunscreen-uv', category: 'sunscreen', period: 'am' as const },
  ],
  pmSteps: [
    { productId: 'cleanser-gentle', category: 'cleanser', period: 'pm' as const },
    { productId: 'moisturizer-1', category: 'moisturizer', period: 'pm' as const },
  ],
};

describe('findDeclaredConflicts — allergènes et ingrédients à éviter déclarés', () => {
  it('ne détecte rien sans déclaration', () => {
    expect(findDeclaredConflicts('Aqua, Glycerin, Parfum, Limonene', profile())).toEqual([]);
    expect(findDeclaredConflicts('', profile({ knownAllergies: 'Parfum' }))).toEqual([]);
  });

  it('détecte un allergène déclaré via son alias (Linalool → famille Limonene) et tout parfum', () => {
    const c = findDeclaredConflicts('Aqua, Glycerin, Parfum, Limonene', profile({ knownAllergies: 'Linalool' }));
    expect(c.some((x) => x.declared === 'linalool' && x.kind === 'allergy')).toBe(true);
    // Les deux entrées parfumantes sont retrouvées par correspondance de tokens
    expect(c.length).toBeGreaterThanOrEqual(1);
    expect(c.some((x) => /parfum|allerg/i.test(x.ingredient))).toBe(true);

    const parfum = findDeclaredConflicts('Aqua, Glycerin, Parfum, Limonene', profile({ knownAllergies: 'Parfum' }));
    expect(parfum.filter((x) => x.kind === 'allergy').length).toBeGreaterThanOrEqual(1);
    // Une formule sans parfum n'est pas signalée
    expect(findDeclaredConflicts(P.cleanserGentle.inci_text, profile({ knownAllergies: 'Parfum' }))).toEqual([]);
  });

  it('détecte l’ingrédient à éviter (casse, accents et pourcentage tolérés) et un allergène via son nom INCI', () => {
    // Un libellé courant (« acide salicylique », « alcool »…) protège autant qu'un nom INCI
    const avoid = findDeclaredConflicts('Aqua, Glycerin, Salicylic Acid 2%', profile({ avoidIngredients: 'acide salicylique' }));
    expect(avoid).toHaveLength(1);
    expect(avoid[0].kind).toBe('avoid');
    expect(avoid[0].ingredient).toMatch(/salicylique/i);
    const inci = findDeclaredConflicts('Aqua, Glycerin, Salicylic Acid 2%', profile({ avoidIngredients: 'salicylic acid' }));
    expect(inci).toHaveLength(1);
    expect(inci[0].kind).toBe('avoid');
    expect(inci[0].ingredient).toMatch(/salicylique/i);

    const allergy = findDeclaredConflicts('Aqua, Zinc Oxide, Titanium Dioxide', profile({ knownAllergies: 'Zinc Oxide' }));
    expect(allergy[0].kind).toBe('allergy');
    expect(allergy[0].ingredient).toMatch(/zinc/i);
  });

  it('distingue allergie et ingrédient à éviter quand les deux sont déclarés', () => {
    const c = findDeclaredConflicts('Aqua, Limonene, Salicylic Acid', profile({ knownAllergies: 'Limonene', avoidIngredients: 'Salicylic Acid' }));
    expect(c.find((x) => x.declared === 'limonene')?.kind).toBe('allergy');
    expect(c.find((x) => x.ingredient === 'Allergènes de parfum réglementés')?.kind).toBe('allergy');
    expect(c.find((x) => x.kind === 'avoid')?.ingredient).toMatch(/salicylique/i);
  });
});

describe('buildRecommendations — personnalisation, sécurité et explications', () => {
  const catalog = Object.values(P);

  it('propose les étapes essentielles manquantes, un produit par étape, avec solaire à filtre UV uniquement', () => {
    const r = buildRecommendations(profile(), catalog);
    expect(r.engineVersion).toBe(RECOMMENDATION_ENGINE_VERSION);
    expect(r.routineComplete).toBe(false);
    expect(r.routineHasSteps).toBe(false);
    const keys = r.recommendations.map((x) => x.stepKey);
    expect(keys).toEqual(expect.arrayContaining(['cleanser-am', 'moisturizer-am', 'sunscreen-am', 'cleanser-pm', 'moisturizer-pm']));
    // Un seul produit par étape, jamais deux fois la même étape, et un produit peut couvrir
    // la même catégorie le matin et le soir (pas d'achat redondant imposé).
    expect(new Set(keys).size).toBe(keys.length);
    const pairs = r.recommendations.map((x) => `${x.period}:${x.category}`);
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(r.recommendations.filter((x) => x.productId === 'moisturizer-1').map((x) => x.stepKey).sort()).toEqual(['moisturizer-am', 'moisturizer-pm']);
    expect(r.recommendations.find((x) => x.stepKey === 'sunscreen-am')?.productId).toBe('sunscreen-uv');
    expect(r.recommendations.some((x) => x.productId === 'sunscreen-faux')).toBe(false);
    // Chaque proposition est vérifiée, expliquée et prudente
    for (const rec of r.recommendations) {
      expect(rec.kind).toBe('verified');
      expect(rec.badge).toMatch(/Recommandation vérifiée/);
      expect(rec.reasons.length).toBeGreaterThanOrEqual(2);
      expect(rec.reasons.join(' ')).toMatch(/Score d’adéquation/);
      expect(Array.isArray(rec.cautions)).toBe(true);
      expect(rec.generatedBy).toMatch(/reco-rules-v1/);
      expect(rec.sourceLabel).toBeTruthy();
    }
    expect(r.routineComplete).toBe(false);
    expect(r.gaps.map((g) => g.stepKey)).toEqual(expect.arrayContaining(['cleanser-am', 'moisturizer-am', 'sunscreen-am', 'cleanser-pm', 'moisturizer-pm']));
    expect(r.summary).toMatch(/manque/i);
  });

  it('n’exclut pas les produits parfumés quand aucune allergie ni préférence n’est déclarée (mais classe les meilleurs)', () => {
    const r = buildRecommendations(profile({ knownAllergies: '' }), catalog);
    expect(r.excluded.some((e) => e.kind === 'allergen')).toBe(false);
    expect(r.checkedCount).toBe(catalog.length);
  });

  it('exclut ABSOLUMENT un produit contenant un allergène déclaré (jamais recommandé ni proposé)', () => {
    const r = buildRecommendations(profile({ knownAllergies: 'Linalool' }), catalog);
    expect(r.recommendations.some((x) => x.productId === 'cleanser-parfum')).toBe(false);
    const ex = r.excluded.find((e) => e.productId === 'cleanser-parfum');
    expect(ex?.kind).toBe('allergen');
    expect(ex?.reasons.join(' ')).toMatch(/Allergène déclaré/i);
    // Le nettoyant SLS ne déclare que « Parfum » : sans certitude sur sa composition, il n'est pas
    // assimilé à une allergie au linalool, mais il reste mal classé pour cette peau.
    expect(r.excluded.some((e) => e.productId === 'cleanser-sls' && e.kind === 'allergen')).toBe(false);
    expect(r.recommendations.some((x) => x.productId === 'cleanser-sls')).toBe(false);
    // Le nettoyant sans parfum reste éligible
    expect(r.recommendations.find((x) => x.stepKey === 'cleanser-am')?.productId).toBe('cleanser-gentle');
    expect(r.summary).toMatch(/allergène déclaré/);

    // Allergie « Parfum » : tout produit parfumé (Parfum ou Limonene) est écarté
    const r2 = buildRecommendations(profile({ knownAllergies: 'Parfum' }), catalog);
    expect(r2.excluded.some((e) => e.productId === 'cleanser-parfum' && e.kind === 'allergen')).toBe(true);
    expect(r2.excluded.some((e) => e.productId === 'cleanser-sls' && e.kind === 'allergen')).toBe(true);
    expect(r2.recommendations.some((x) => x.productId === 'cleanser-parfum' || x.productId === 'cleanser-sls')).toBe(false);
  });

  it('exclut un produit contenant un ingrédient à éviter déclaré et ne le propose jamais', () => {
    const r = buildRecommendations(profile({ concerns: ['acne'], goals: ['clarify'], avoidIngredients: 'Salicylic Acid' }), catalog);
    const ex = r.excluded.find((e) => e.productId === 'treatment-bha');
    expect(ex?.kind).toBe('avoid');
    expect(ex?.reasons.join(' ')).toMatch(/Ingrédient à éviter/i);
    expect(r.recommendations.some((x) => x.productId === 'treatment-bha')).toBe(false);
    // Un soin ciblé alternatif (sans l'ingrédient à éviter) est proposé à la place
    const alt = r.recommendations.find((x) => x.stepKey === 'treatment-pm');
    expect(alt?.productId).toBeTruthy();
    expect(alt?.productId).not.toBe('treatment-bha');
  });

  it('pendant la grossesse ou l’allaitement, exclut rétinoïdes (avoid) et actifs à prudence (caution)', () => {
    const opts = { maxOptional: 2 };
    for (const state of [{ pregnancy: true }, { breastfeeding: true }]) {
      const r = buildRecommendations(profile({ concerns: ['acne', 'fine_lines'], goals: ['clarify', 'anti_age'], ...state }), catalog, opts);
      for (const id of ['treatment-retinol', 'treatment-bha', 'treatment-bakuchiol']) {
        const ex = r.excluded.find((e) => e.productId === id);
        expect(ex?.kind).toBe('pregnancy');
        expect(ex?.reasons.join(' ')).toMatch(/Grossesse \/ allaitement/);
        expect(r.recommendations.some((x) => x.productId === id)).toBe(false);
      }
      expect(r.recommendations.some((x) => x.priority === 'optional')).toBe(false);
    }
  });

  it('sur peau sensible déclarée, les formules à adéquation insuffisante sont écartées', () => {
    const sensitive = profile({ skinType: 'dry', sensitivity: 'high' });
    const slsAnalysis = analyzeCosmetic(P.cleanserSLS.inci_text, sensitive, { category: 'cleanser' });
    // Sanity check : le nettoyant agressif est bien mal noté sur l'adéquation pour cette peau
    expect(slsAnalysis.subscores.suitability).toBeLessThan(55);
    const r = buildRecommendations(sensitive, catalog);
    expect(r.excluded.some((e) => e.kind === 'sensitivity')).toBe(true);
    expect(r.recommendations.every((x) => x.subscores.suitability >= 55 || x.priority === 'optional')).toBe(true);
  });

  it('aucune recommandation en double pour une étape déjà couverte par la routine générée', () => {
    const r = buildRecommendations(profile({ concerns: [], goals: ['hydrate'] }), catalog, { routine: FULL_ROUTINE });
    expect(r.routineComplete).toBe(true);
    expect(r.recommendations).toEqual([]);
    expect(r.gaps).toEqual([]);
    expect(r.summary).toMatch(/couvre déjà les étapes essentielles/i);
    expect(r.alreadyInRoutineIds).toEqual(expect.arrayContaining(['cleanser-gentle', 'moisturizer-1', 'sunscreen-uv']));
    expect(r.coverage.am).toEqual(expect.arrayContaining(['cleanser', 'moisturizer', 'sunscreen']));
    expect(r.coverage.pm).toEqual(expect.arrayContaining(['cleanser', 'moisturizer']));
  });

  it('les produits ajoutés manuellement à la routine couvrent aussi leurs étapes (aucun doublon)', () => {
    const r = buildRecommendations(profile({ concerns: [], goals: ['hydrate'] }), catalog, {
      routineProducts: [
        { productId: 'cleanser-gentle', period: 'both' },
        { productId: 'moisturizer-1', period: 'both' },
        { productId: 'sunscreen-uv', period: 'am' },
      ],
    });
    expect(r.routineHasSteps).toBe(true);
    expect(r.routineComplete).toBe(true);
    expect(r.recommendations).toEqual([]);
    expect(r.alreadyInRoutineIds).toEqual(expect.arrayContaining(['cleanser-gentle', 'moisturizer-1', 'sunscreen-uv']));
  });

  it('routine complète : propose au plus les soins facultatifs liés à une préoccupation, sans obligation et dans la limite demandée', () => {
    const p = profile({ concerns: ['acne'], goals: ['clarify'] });
    const withOne = buildRecommendations(p, catalog, { routine: FULL_ROUTINE, maxOptional: 1 });
    expect(withOne.routineComplete).toBe(true);
    expect(withOne.recommendations).toHaveLength(1);
    const rec = withOne.recommendations[0];
    expect(rec.priority).toBe('optional');
    expect(rec.stepKey).toBe('treatment-pm');
    expect(rec.badge).toBe('Recommandation vérifiée · facultatif');
    expect(rec.productId).not.toContain('cleanser');
    expect(['treatment-retinol', 'treatment-bha', 'treatment-bakuchiol']).toContain(rec.productId);
    expect(withOne.summary).toMatch(/facultatif/);
    expect(withOne.summary).toMatch(/sans obligation d’achat/);

    const withZero = buildRecommendations(p, catalog, { routine: FULL_ROUTINE, maxOptional: 0 });
    expect(withZero.recommendations).toEqual([]);
    expect(withZero.routineComplete).toBe(true);

    const shortRoutine = buildRecommendations(
      profile({ concerns: ['acne', 'fine_lines', 'dark_circles'], goals: ['clarify'], preferences: ['short_routine'], skinType: 'dry' }),
      catalog,
      { routine: FULL_ROUTINE, maxOptional: 2 },
    );
    expect(shortRoutine.routineComplete).toBe(true);
    expect(shortRoutine.recommendations).toEqual([]);
  });

  it('un « solaire » sans filtre UV reconnu ne comble pas l’étape protection solaire', () => {
    const withoutRealSunscreen = catalog.filter((p) => p.id !== 'sunscreen-uv');
    const r = buildRecommendations(profile(), withoutRealSunscreen);
    expect(r.recommendations.some((x) => x.category === 'sunscreen')).toBe(false);
    expect(r.routineComplete).toBe(false);
    expect(r.gaps.map((g) => g.stepKey)).toContain('sunscreen-am');
  });

  it('signale les fiches incomplètes et les INCI non reconnues sans les recommander', () => {
    const noInci = prod('no-inci', 'Fiche sans INCI', 'moisturizer', '');
    const unknownInci = prod('unknown-inci', 'Fiche inconnue', 'moisturizer', 'Zzzzz Qqqqq Wwwww, Xxxx Yyyy');
    const r = buildRecommendations(profile(), [...catalog, noInci, unknownInci]);
    expect(r.excluded.find((e) => e.productId === 'no-inci')?.reasons.join(' ')).toMatch(/INCI manquante/);
    expect(r.excluded.find((e) => e.productId === 'unknown-inci')?.kind).toBe('other');
    expect(r.recommendations.some((x) => x.productId === 'no-inci' || x.productId === 'unknown-inci')).toBe(false);
  });

  it('les informations manquantes d’un produit sont listées dans les vigilances de la reco', () => {
    const partial = prod('moisturizer-partial', 'Crème partielle', 'moisturizer', 'Aqua, Glycerin, Cetearyl Alcohol, Ceramide NP, Panthenol, Squalane', {
      brand: '', image_url: null, data_status: 'partial',
    });
    const r = buildRecommendations(profile(), [...catalog.filter((p) => p.category !== 'moisturizer'), partial]);
    const rec = r.recommendations.find((x) => x.productId === 'moisturizer-partial');
    expect(rec).toBeTruthy();
    expect(rec!.cautions.join(' ')).toMatch(/Informations manquantes/);
    expect(rec!.missingInfo).toEqual(expect.arrayContaining(['Marque', 'Photo du produit']));
  });

  it('explique les raisons avec les actifs liés aux préoccupations et objectifs du profil', () => {
    const r = buildRecommendations(profile({ skinType: 'dry', concerns: ['dryness', 'barrier'], goals: ['hydrate'] }), catalog);
    const moisturizer = r.recommendations.find((x) => x.stepKey === 'moisturizer-am');
    expect(moisturizer?.productId).toBe('moisturizer-1');
    expect(moisturizer!.reasons.join(' ')).toMatch(/Contient .*(Céramides|Hyaluronate|Panthénol|Squalane|Glycérine|Alcools gras)/i);
    expect(moisturizer!.matchedActives.length).toBeGreaterThan(0);
    expect(moisturizer!.rationale).toMatch(/Étape essentielle/);
  });

  it('disclaimer et note IA : pas de promesse médicale, pas de « sans risque » ni « hypoallergénique »', () => {
    const r = buildRecommendations(profile(), catalog);
    expect(r.disclaimer).toBe(RECOMMENDATION_DISCLAIMER);
    expect(r.aiNote).toBe(RECOMMENDATION_AI_NOTE);
    expect(r.disclaimer).toMatch(/indicatives/i);
    expect(r.disclaimer).toMatch(/ne constituent pas un avis médical/i);
    expect(r.disclaimer).toMatch(/ne garantissent ni l’absence de réaction/i);
    expect(r.disclaimer).toMatch(/aucun produit n’est médicalement nécessaire/i);
    expect(r.disclaimer).not.toMatch(/sans risque|hypoallergénique|garanti[e]? sans/i);
    expect(r.aiNote).toMatch(/Suggestion IA/);
    expect(r.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // Aucun texte de recommandation ne prétend qu’un produit est médicalement nécessaire ou sans risque
    for (const rec of r.recommendations) {
      const text = [...rec.reasons, ...rec.cautions, rec.rationale].join(' ');
      expect(text).not.toMatch(/sans risque|hypoallergénique|médicalement nécessaire/i);
    }
  });
});

describe('recommendationContextLines — contexte compact pour l’assistant IA', () => {
  it('résume les recommandations vérifiées avec leurs vigilances', () => {
    const r = buildRecommendations(profile(), Object.values(P), { maxOptional: 0 });
    const lines = recommendationContextLines(r, 3);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/Recommandation vérifiée/);
    expect(lines.join('\n')).toMatch(/Score|Score d’adéquation|Étape essentielle/);
  });
});
