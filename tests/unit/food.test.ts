import { describe, expect, it } from 'vitest';
import { analyzeFood, type FoodProduct } from '@/lib/engine/food';
import type { AnalysisProfile } from '@/lib/engine/cosmetic';

const neutralProfile: AnalysisProfile = { skinType: 'normal', sensitivity: 'low', concerns: [], goals: [] };

function product(overrides: Partial<FoodProduct> = {}): FoodProduct {
  return {
    barcode: '3017620422003',
    name: 'Produit test',
    brand: 'Marque test',
    nutriscoreGrade: null,
    novaGroup: null,
    ingredientsText: '',
    additives: [],
    nutriments: {},
    allergens: [],
    categories: '',
    sourceUrl: 'https://world.openfoodfacts.org/product/3017620422003',
    ...overrides,
  };
}

describe('analyzeFood — calcul explicable', () => {
  it('produit type pâte à tartiner (Nutri-Score E, NOVA 4, sucres élevés) : score bas et décomposition exacte', () => {
    const p = product({
      nutriscoreGrade: 'e',
      novaGroup: 4,
      additives: [{ name: 'E322' }],
      nutriments: { 'energy-kcal_100g': 539, sugars_100g: 56.3, 'saturated-fat_100g': 10.6, salt_100g: 0.107, fiber_100g: 0, proteins_100g: 6.3 },
    });
    const r = analyzeFood(p, neutralProfile);
    // 68 − 22 (Nutri-Score E) − 18 (NOVA 4) − 2 (1 additif) − 14 (sucres) − 8 (graisses saturées) + 2 (sel faible) = 6
    expect(r.score).toBe(6);
    expect(r.grade).toBe('Défavorable');
    expect(r.processing).toBe('NOVA 4');
    expect(r.breakdown.map((b) => b.factor)).toEqual(['Nutri-Score', 'NOVA', 'Additifs', 'Sucres', 'Graisses saturées', 'Sel']);
    const sum = r.breakdown.reduce((acc, b) => acc + b.impact, 0);
    expect(68 + sum).toBe(r.score);
    expect(r.cautions.some((c) => c.includes('ultra-transformé'))).toBe(true);
    expect(r.engineVersion).toBe('food-rules-v1');
  });

  it('aliment peu transformé et équilibré : score plafonné à 100, mentions favorables', () => {
    const p = product({
      nutriscoreGrade: 'a',
      novaGroup: 1,
      nutriments: { sugars_100g: 3, 'saturated-fat_100g': 0.5, salt_100g: 0.1, fiber_100g: 6, proteins_100g: 10 },
    });
    const r = analyzeFood(p, neutralProfile);
    // 68 + 22 + 10 + 4 + 3 + 2 + 5 + 4 = 118 → plafonné à 100
    expect(68 + r.breakdown.reduce((acc, b) => acc + b.impact, 0)).toBe(118);
    expect(r.score).toBe(100);
    expect(r.grade).toBe('Très favorable');
    expect(r.highlights).toEqual(expect.arrayContaining(['Aliment peu transformé (NOVA 1).', 'Faible teneur en sucres.', 'Source de fibres.', 'Riche en protéines.']));
    expect(r.cautions.some((c) => c.includes('Aucun additif'))).toBe(false);
    expect(r.highlights).toContain('Aucun additif déclaré dans les données Open Food Facts.');
  });

  it('données absentes : pas de pénalité arbitraire, prudence signalée', () => {
    const r = analyzeFood(product(), neutralProfile);
    expect(r.score).toBe(68);
    expect(r.breakdown).toEqual([]);
    expect(r.cautions).toEqual(expect.arrayContaining(['Nutri-Score non disponible pour ce produit dans Open Food Facts.', 'Groupe NOVA non disponible.']));
    expect(r.processing).toBe('Transformation inconnue');
  });

  it('est déterministe', () => {
    const p = product({ nutriscoreGrade: 'c', novaGroup: 3, nutriments: { sugars_100g: 12, salt_100g: 2 } });
    expect(analyzeFood(p, neutralProfile)).toEqual(analyzeFood(p, neutralProfile));
  });
});

describe('analyzeFood — prise en compte du profil', () => {
  const sweet = product({
    nutriscoreGrade: 'd',
    novaGroup: 4,
    additives: [{ name: 'E330' }, { name: 'E150D' }, { name: 'E338' }, { name: 'E202' }, { name: 'E471' }],
    nutriments: { sugars_100g: 30, 'saturated-fat_100g': 2, salt_100g: 0.05 },
  });

  it('profil acnéique + sucres > 15 g : ajustement et prudence sans causalité affirmée', () => {
    const acneProfile: AnalysisProfile = { skinType: 'oily', sensitivity: 'low', concerns: ['acne'], goals: [] };
    const neutral = analyzeFood(sweet, neutralProfile);
    const acne = analyzeFood(sweet, acneProfile);
    expect(acne.score).toBe(neutral.score - 8);
    expect(acne.breakdown.some((b) => b.factor === 'Profil — imperfections' && b.impact === -8)).toBe(true);
    expect(acne.cautions.some((c) => c.includes('sans en faire une cause unique'))).toBe(true);
    expect(acne.breakdown.find((b) => b.factor === 'Profil — imperfections')?.detail).toContain('Il s’agit d’une association, pas d’une cause systématique');
  });

  it('profil sans imperfections : pas d’ajustement lié à l’acné', () => {
    const r = analyzeFood(sweet, neutralProfile);
    expect(r.breakdown.some((b) => b.factor === 'Profil — imperfections')).toBe(false);
  });

  it('allergène déclaré dans le profil et présent dans le produit : alerte et forte pénalité', () => {
    const p = product({
      nutriscoreGrade: 'b',
      novaGroup: 2,
      ingredientsText: 'Farine de blé, sucre, huile de colza, sel',
      allergens: ['gluten', 'soja'],
      nutriments: { sugars_100g: 8 },
    });
    const r = analyzeFood(p, { ...neutralProfile, knownAllergies: 'gluten, arachide' });
    expect(r.alerts.some((a) => a.includes('« gluten »'))).toBe(true);
    expect(r.breakdown.some((b) => b.factor === 'Allergène déclaré' && b.impact === -35)).toBe(true);
    expect(r.cautions.some((c) => c.startsWith('Allergènes déclarés'))).toBe(true);
    expect(r.headline).toContain('vigilance');
  });

  it('grossesse + alcool : alerte rouge et pénalité de −50', () => {
    const p = product({ nutriscoreGrade: 'e', novaGroup: 3, nutriments: { alcohol_100g: 12, sugars_100g: 4 } });
    const r = analyzeFood(p, { ...neutralProfile, pregnancy: true });
    expect(r.alerts.some((a) => a.includes('alcool'))).toBe(true);
    expect(r.breakdown.some((b) => b.factor === 'Grossesse — alcool' && b.impact === -50)).toBe(true);
    const notPregnant = analyzeFood(p, neutralProfile);
    expect(notPregnant.alerts.some((a) => a.includes('alcool'))).toBe(false);
  });

  it('le score reste borné entre 0 et 100', () => {
    const worst = product({
      nutriscoreGrade: 'e',
      novaGroup: 4,
      additives: Array.from({ length: 10 }, (_, i) => ({ name: `E${100 + i}` })),
      ingredientsText: 'blé gluten',
      allergens: ['gluten'],
      nutriments: { sugars_100g: 60, 'saturated-fat_100g': 20, salt_100g: 3, alcohol_100g: 10 },
    });
    const r = analyzeFood(worst, { skinType: 'oily', sensitivity: 'low', concerns: ['acne'], goals: [], knownAllergies: 'gluten', pregnancy: true });
    expect(r.score).toBe(0);
    expect(r.grade).toBe('Défavorable');
  });
});
