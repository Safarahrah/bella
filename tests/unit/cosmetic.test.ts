import { describe, expect, it } from 'vitest';
import { analyzeCosmetic, gradeForScore, type CosmeticProfile } from '@/lib/engine/cosmetic';

const dryProfile: CosmeticProfile = {
  skinType: 'dry',
  sensitivity: 'low',
  concerns: ['dryness', 'barrier'],
  goals: ['hydrate', 'calm'],
};

const oilyProfile: CosmeticProfile = {
  skinType: 'oily',
  sensitivity: 'low',
  concerns: ['acne', 'pores'],
  goals: ['clarify'],
};

describe('analyzeCosmetic — déterminisme et explicabilité', () => {
  const inci = 'Aqua, Glycerin, Niacinamide, Cetearyl Alcohol, Ceramide NP, Panthenol, Phenoxyethanol';

  it('est déterministe : deux exécutions donnent exactement le même résultat', () => {
    const a = analyzeCosmetic(inci, dryProfile, { category: 'moisturizer' });
    const b = analyzeCosmetic(inci, dryProfile, { category: 'moisturizer' });
    expect(a).toEqual(b);
  });

  it('calcule le score global comme 40 % sécurité + 35 % efficacité + 25 % adéquation', () => {
    const r = analyzeCosmetic(inci, dryProfile, { category: 'moisturizer' });
    const expected = Math.round(r.subscores.safety * 0.4 + r.subscores.effectiveness * 0.35 + r.subscores.suitability * 0.25);
    expect(r.score).toBe(expected);
    expect(r.grade).toBe(gradeForScore(r.score));
    expect(r.engineVersion).toBe('cosmetic-rules-v1');
  });

  it('chaque point de score est justifié par une ligne de breakdown (somme = sous-score − base)', () => {
    const r = analyzeCosmetic(inci, dryProfile, { category: 'moisturizer' });
    const sum = (axis: 'safety' | 'effectiveness' | 'suitability') =>
      r.breakdown.filter((b) => b.axis === axis).reduce((acc, b) => acc + b.delta, 0);
    expect(r.subscores.safety).toBe(Math.max(0, Math.min(100, 100 + sum('safety'))));
    expect(r.subscores.effectiveness).toBe(Math.max(0, Math.min(100, 22 + sum('effectiveness'))));
    expect(r.subscores.suitability).toBe(Math.max(0, Math.min(100, 76 + sum('suitability'))));
    for (const b of r.breakdown) expect(b.reason.length).toBeGreaterThan(5);
  });

  it('compte les ingrédients inconnus et calcule le taux de reconnaissance', () => {
    const r = analyzeCosmetic('Aqua, Glycerin, Unobtainium Complex, Mystere Extract, Another Unknown', dryProfile);
    expect(r.unknown).toEqual(['Unobtainium Complex', 'Mystere Extract', 'Another Unknown']);
    expect(r.coverage).toBeCloseTo(0.4, 5);
    expect(r.flags.some((f) => f.includes('partiellement reconnue'))).toBe(true);
  });

  it('liste vide ou illisible : aucun score élevé trompeur, analyse déclarée impossible', () => {
    const empty = analyzeCosmetic('', dryProfile);
    expect(empty.matched).toEqual([]);
    expect(empty.flags).toContain('Aucun ingrédient détecté.');
    expect(empty.score).toBeLessThan(30);
    expect(empty.subscores.safety).toBe(0);
    expect(empty.subscores.suitability).toBe(0);
    expect(empty.headline).toContain('Analyse impossible');

    const garbage = analyzeCosmetic('Zorglub, Xyzzy Plugh', dryProfile);
    expect(garbage.matched).toEqual([]);
    expect(garbage.score).toBeLessThan(30);
    expect(garbage.headline).toContain('Analyse impossible');
    // La somme du breakdown reste cohérente avec les sous-scores affichés.
    const sumSafety = garbage.breakdown.filter((b) => b.axis === 'safety').reduce((a, b) => a + b.delta, 0);
    expect(100 + sumSafety).toBe(garbage.subscores.safety);
  });
});

describe('analyzeCosmetic — sécurité', () => {
  it('pénalise fortement un ingrédient interdit dans l’UE et l’annonce clairement', () => {
    const clean = analyzeCosmetic('Aqua, Glycerin, Niacinamide', dryProfile);
    const bad = analyzeCosmetic('Aqua, Glycerin, Butylphenyl Methylpropional', dryProfile);
    expect(bad.flags.some((f) => f.startsWith('Ingrédient interdit dans l’UE'))).toBe(true);
    expect(bad.headline).toContain('Formule à éviter');
    expect(bad.subscores.safety).toBeLessThan(clean.subscores.safety - 50);
    expect(bad.breakdown.some((b) => b.delta === -70 && b.reason.includes('interdit'))).toBe(true);
  });

  it('rétinol + grossesse : alerte grossesse, baisse de sécurité et de score', () => {
    const formula = 'Aqua, Glycerin, Retinol, Tocopherol';
    const normal = analyzeCosmetic(formula, { ...oilyProfile, pregnancy: false });
    const pregnant = analyzeCosmetic(formula, { ...oilyProfile, pregnancy: true });
    expect(pregnant.flags.some((f) => f.startsWith('Grossesse / allaitement : éviter'))).toBe(true);
    expect(pregnant.headline).toContain('déconseillée pendant la grossesse');
    expect(pregnant.subscores.safety).toBeLessThan(normal.subscores.safety);
    expect(pregnant.score).toBeLessThan(normal.score);
    expect(pregnant.recommendations.some((r) => r.includes('Grossesse ou allaitement'))).toBe(true);
  });

  it('acide salicylique + grossesse : prudence (et non exclusion)', () => {
    const r = analyzeCosmetic('Aqua, Salicylic Acid, Glycerin', { ...oilyProfile, pregnancy: true });
    expect(r.flags.some((f) => f.startsWith('Grossesse / allaitement : prudence'))).toBe(true);
    expect(r.flags.some((f) => f.includes(': éviter'))).toBe(false);
  });

  it('parfum : pénalité renforcée si peau sensible ou préférence sans parfum', () => {
    const formula = 'Aqua, Glycerin, Parfum';
    const normal = analyzeCosmetic(formula, dryProfile);
    const sensitive = analyzeCosmetic(formula, { ...dryProfile, sensitivity: 'high' });
    const fragranceFree = analyzeCosmetic(formula, { ...dryProfile, preferences: ['fragrance_free'] });
    expect(normal.flags.some((f) => f.startsWith('Parfum / allergène'))).toBe(true);
    expect(sensitive.subscores.safety).toBeLessThan(normal.subscores.safety);
    expect(fragranceFree.subscores.safety).toBeLessThan(normal.subscores.safety);
    expect(fragranceFree.subscores.suitability).toBeLessThan(normal.subscores.suitability);
  });

  it('allergie déclarée et ingrédient à éviter sont détectés (alias compris)', () => {
    const allergy = analyzeCosmetic('Aqua, Limonene', { ...dryProfile, knownAllergies: 'limonene' });
    expect(allergy.flags.some((f) => f.startsWith('Allergie déclarée'))).toBe(true);
    expect(allergy.breakdown.some((b) => b.delta === -35)).toBe(true);

    // "vitamin b3" est un alias de Niacinamide dans la base interne.
    const avoid = analyzeCosmetic('Aqua, Niacinamide', { ...dryProfile, avoidIngredients: 'vitamin b3' });
    expect(avoid.flags.some((f) => f.startsWith('Ingrédient à éviter selon votre profil'))).toBe(true);
    expect(avoid.subscores.safety).toBeLessThanOrEqual(60);
  });

  it('comédogénicité : pénalisée sur peau grasse/acnéique, pas sur peau sèche', () => {
    const formula = 'Aqua, Isopropyl Myristate, Glycerin';
    const oily = analyzeCosmetic(formula, oilyProfile);
    const dry = analyzeCosmetic(formula, dryProfile);
    expect(oily.subscores.safety).toBeLessThan(dry.subscores.safety);
    expect(oily.subscores.suitability).toBeLessThan(dry.subscores.suitability);
    expect(oily.matched.find((m) => m.canonical === 'Isopropyl Myristate')?.role).toBe('caution');
  });

  it('tensioactif décapant : pénalisé sur peau sèche et signalé comme tensioactif agressif pour un nettoyant', () => {
    const harsh = analyzeCosmetic('Aqua, Sodium Lauryl Sulfate, Glycerin', dryProfile, { category: 'cleanser' });
    const mild = analyzeCosmetic('Aqua, Cocamidopropyl Betaine, Glycerin, Panthenol', dryProfile, { category: 'cleanser' });
    expect(mild.score).toBeGreaterThan(harsh.score + 30);
    expect(harsh.breakdown.some((b) => b.axis === 'effectiveness' && b.delta === -12)).toBe(true);
    expect(mild.breakdown.some((b) => b.axis === 'effectiveness' && b.delta === 28)).toBe(true);
  });
});

describe('analyzeCosmetic — efficacité et adéquation', () => {
  it('solaire sans filtre UV : pénalisé et recommandation explicite', () => {
    const without = analyzeCosmetic('Aqua, Glycerin, Cetearyl Alcohol', dryProfile, { category: 'sunscreen' });
    const withUv = analyzeCosmetic('Aqua, Zinc Oxide, Titanium Dioxide, Glycerin', dryProfile, { category: 'sunscreen' });
    expect(without.recommendations.some((r) => r.includes('filtres UV'))).toBe(true);
    expect(withUv.subscores.effectiveness).toBeGreaterThan(without.subscores.effectiveness + 50);
  });

  it('un actif aligné avec les préoccupations augmente l’efficacité', () => {
    const aligned = analyzeCosmetic('Aqua, Niacinamide, Glycerin', oilyProfile, { category: 'treatment' });
    const unrelated = analyzeCosmetic('Aqua, Tocopherol, Glycerin', oilyProfile, { category: 'treatment' });
    expect(aligned.subscores.effectiveness).toBeGreaterThan(unrelated.subscores.effectiveness);
    expect(aligned.breakdown.some((b) => b.axis === 'effectiveness' && b.reason.includes('Niacinamide'))).toBe(true);
  });

  it('rétinoïde + exfoliant dans la même formule : avertissement et recommandations de prudence', () => {
    const r = analyzeCosmetic('Aqua, Retinol, Glycolic Acid, Glycerin', dryProfile);
    expect(r.flags.some((f) => f.includes('Plusieurs actifs forts'))).toBe(true);
    expect(r.recommendations.some((r2) => r2.includes('Alternez les soirs'))).toBe(true);
    expect(r.recommendations.some((r2) => r2.includes('rétinoïde le soir'))).toBe(true);
  });

  it('eau seule : score faible, pas de bonus d’hydratation indu', () => {
    const water = analyzeCosmetic('Aqua', dryProfile);
    const good = analyzeCosmetic('Aqua, Glycerin, Ceramide NP, Panthenol, Cetearyl Alcohol', dryProfile, { category: 'moisturizer' });
    expect(good.score).toBeGreaterThan(water.score + 25);
    expect(good.matched.some((m) => m.role === 'benefit')).toBe(true);
  });

  it('gradeForScore respecte les seuils', () => {
    expect(gradeForScore(95)).toBe('Excellent');
    expect(gradeForScore(90)).toBe('Excellent');
    expect(gradeForScore(89)).toBe('Très bon');
    expect(gradeForScore(75)).toBe('Très bon');
    expect(gradeForScore(74)).toBe('Correct');
    expect(gradeForScore(60)).toBe('Correct');
    expect(gradeForScore(59)).toBe('Moyen');
    expect(gradeForScore(45)).toBe('Moyen');
    expect(gradeForScore(44)).toBe('Peu adapté');
    expect(gradeForScore(0)).toBe('Peu adapté');
  });
});
