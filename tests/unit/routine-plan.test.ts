import { describe, expect, it } from 'vitest';
import {
  buildRoutinePlan,
  ROUTINE_DISCLAIMER,
  splitDeclaredTokens,
  type RoutineIndicator,
  type RoutineProfileInput,
} from '@/lib/face/routine-plan';

const LABELS: Record<string, string> = {
  evenness: 'Uniformité du teint',
  radiance: 'Éclat relatif',
  redness: 'Confort (rougeurs relatives)',
  under_eye: 'Éclat du contour des yeux',
  texture: 'Douceur de surface',
  pores: 'Micro-reliefs (pores apparents)',
  oiliness: 'Matité (reflets)',
  hydration: 'Confort hydratant estimé',
  symmetry: 'Symétrie perçue',
  barrier: 'Soutien de la barrière estimé',
};

function indicators(overrides: Partial<Record<string, number>> = {}): RoutineIndicator[] {
  const base: Record<string, number> = {
    evenness: 76, radiance: 74, redness: 78, under_eye: 72, texture: 75,
    pores: 72, oiliness: 74, hydration: 76, symmetry: 80, barrier: 78,
  };
  return Object.entries(LABELS).map(([key, label]) => ({ key, label, value: overrides[key] ?? base[key] }));
}

function profile(overrides: Partial<RoutineProfileInput> = {}): RoutineProfileInput {
  return {
    skinType: 'normal',
    sensitivity: 'low',
    concerns: [],
    goals: ['hydrate', 'protect'],
    imperfections: [],
    habits: [],
    preferences: [],
    knownAllergies: '',
    pregnancy: false,
    breastfeeding: false,
    avoidIngredients: '',
    ...overrides,
  };
}

const allText = (plan: ReturnType<typeof buildRoutinePlan>): string =>
  JSON.stringify(plan);

describe('plan de routine personnalisé', () => {
  it('produit les sections matin, soir, hebdomadaire, ingrédients et suivi 4–8 semaines', () => {
    const plan = buildRoutinePlan({ indicators: indicators(), overallIndex: 75, profile: profile() });
    expect(plan.profileUsed).toBe(true);
    expect(plan.morning.map((s) => s.key)).toEqual(['am-cleanse', 'am-serum', 'am-moisturize', 'am-spf']);
    expect(plan.evening.map((s) => s.key)).toEqual(['pm-cleanse', 'pm-active', 'pm-repair']);
    expect(plan.weekly.length).toBe(3);
    expect(plan.followUp.title).toMatch(/4–8 semaines/);
    expect(plan.followUp.points.join(' ')).toMatch(/6 à 8 semaines/);
    expect(plan.morning.find((s) => s.key === 'am-spf')?.detail).toMatch(/SPF 30/);
    expect(plan.favor.some((f) => /Acide hyaluronique/.test(f.ingredient))).toBe(true);
    expect(plan.favor.some((f) => /SPF/.test(f.ingredient))).toBe(true);
    expect(plan.dermatologist.recommended).toBe(false);
    expect(plan.dermatologist.message).toMatch(/ne pose pas de diagnostic/i);
    expect(plan.disclaimer).toBe(ROUTINE_DISCLAIMER);
    expect(plan.disclaimer).toMatch(/aucun diagnostic/i);
    expect(plan.sources.length).toBeGreaterThanOrEqual(4);
    expect(plan.headline).toMatch(/équilibrée/i);
  });

  it('est déterministe et gère l’absence de bilan peau', () => {
    const a = buildRoutinePlan({ indicators: indicators(), overallIndex: 70, profile: null });
    const b = buildRoutinePlan({ indicators: indicators(), overallIndex: 70, profile: null });
    expect(a).toEqual(b);
    expect(a.profileUsed).toBe(false);
    expect(a.profileSummary).toMatch(/Peau normale/);
    expect(a.precautions.join(' ')).toMatch(/Aucun bilan peau/);
    expect(a.precautions.join(' ')).toMatch(/profil par défaut/);
  });

  it('cible l’excès de sébum et les imperfections sans cumuler les actifs forts', () => {
    const plan = buildRoutinePlan({
      indicators: indicators({ oiliness: 40, pores: 45, texture: 52, radiance: 66 }),
      overallIndex: 58,
      profile: profile({ skinType: 'oily', concerns: ['acne', 'pores'], goals: ['clarify', 'minimize_pores'] }),
    });
    expect(plan.focusAreas.map((f) => f.key)).toEqual(['oiliness', 'pores', 'texture']);
    expect(plan.morning.find((s) => s.key === 'am-serum')?.detail).toMatch(/Niacinamide/);
    expect(plan.evening.find((s) => s.key === 'pm-active')?.detail).toMatch(/salicylique/i);
    expect(plan.weekly.find((s) => s.key === 'weekly-exfoliation')?.detail).toMatch(/jamais le même soir qu’un rétinoïde/i);
    expect(plan.favor.map((f) => f.ingredient).join(' ')).toMatch(/Niacinamide/);
    expect(plan.favor.map((f) => f.ingredient).join(' ')).toMatch(/Zinc PCA/);
    expect(plan.avoid.map((a) => a.ingredient).join(' ')).toMatch(/occlusives/i);
  });

  it('écarte rétinoïdes, BHA et actifs forts pendant la grossesse ou l’allaitement', () => {
    for (const flags of [{ pregnancy: true, breastfeeding: false }, { pregnancy: false, breastfeeding: true }]) {
      const plan = buildRoutinePlan({
        indicators: indicators({ texture: 50, pores: 48, under_eye: 50 }),
        overallIndex: 60,
        profile: profile({
          sensitivity: 'low',
          concerns: ['acne', 'fine_lines', 'pigmentation'],
          goals: ['anti_age', 'brighten'],
          ...flags,
        }),
      });
      const avoid = plan.avoid.map((a) => a.ingredient).join(' | ');
      const favor = plan.favor.map((f) => f.ingredient).join(' | ');
      const evening = plan.evening.map((s) => s.detail).join(' ');
      expect(avoid).toMatch(/Rétinoïdes/);
      expect(avoid).toMatch(/Exfoliants concentrés/);
      expect(plan.precautions.join(' ')).toMatch(flags.pregnancy ? /Grossesse signalée/ : /Allaitement signalé/);
      expect(evening).toMatch(/Pas de rétinoïdes/);
      expect(favor).not.toMatch(/Rétinol|salicylique/i);
      expect(plan.morning.find((s) => s.key === 'am-spf')?.detail).toMatch(/grossesse\/allaitement/i);
      expect(plan.weekly.find((s) => s.key === 'weekly-exfoliation')?.detail).toMatch(/Évitez les exfoliants forts/);
    }
  });

  it('tient compte des allergies déclarées et des ingrédients à éviter', () => {
    const plan = buildRoutinePlan({
      indicators: indicators({ radiance: 52, evenness: 55 }),
      overallIndex: 65,
      profile: profile({
        skinType: 'combination',
        concerns: ['dullness', 'pigmentation'],
        goals: ['brighten'],
        knownAllergies: 'Parfum, Acide hyaluronique',
        avoidIngredients: 'Huile de coco ; Nickel',
      }),
    });
    const avoid = plan.avoid.map((a) => a.ingredient);
    expect(avoid).toEqual(expect.arrayContaining(['Parfum', 'Acide hyaluronique', 'Huile de coco', 'Nickel']));
    expect(plan.avoid.find((a) => a.ingredient === 'Parfum')?.reason).toMatch(/Allergie déclarée/);
    expect(plan.avoid.find((a) => a.ingredient === 'Huile de coco')?.reason).toMatch(/ingrédient à éviter/);
    // Un ingrédient déclaré allergique n'est jamais conseillé dans « à privilégier ».
    expect(plan.favor.map((f) => f.ingredient).join(' ')).not.toMatch(/Acide hyaluronique/);
    // « Parfum » déclaré en allergie force aussi une formule sans parfum.
    expect(avoid.join(' ')).toMatch(/Parfum et huiles essentielles/);
    expect(plan.precautions.join(' ')).toMatch(/Allergies déclarées \(Parfum, Acide hyaluronique\)/);
    expect(plan.precautions.join(' ')).toMatch(/Ingrédients à éviter pris en compte : Huile de coco, Nickel/);
  });

  it('adapte la routine à une sensibilité élevée ou une barrière basse', () => {
    const plan = buildRoutinePlan({
      indicators: indicators({ redness: 44, barrier: 42, texture: 50 }),
      overallIndex: 52,
      profile: profile({ sensitivity: 'high', preferences: ['fragrance_free'], concerns: ['redness', 'fine_lines'], goals: ['anti_age'] }),
    });
    const avoid = plan.avoid.map((a) => a.ingredient).join(' | ');
    const favor = plan.favor.map((f) => f.ingredient).join(' | ');
    expect(avoid).toMatch(/Parfum et huiles essentielles/);
    expect(avoid).toMatch(/Alcool dénaturé/);
    expect(avoid).toMatch(/Gommages/);
    expect(avoid).toMatch(/Superposition d’actifs forts/);
    expect(favor).toMatch(/Peptides/);
    expect(favor).not.toMatch(/Rétinol|salicylique/i);
    expect(plan.evening.find((s) => s.key === 'pm-active')?.detail).toMatch(/un seul actif doux/);
    expect(plan.weekly.find((s) => s.key === 'weekly-exfoliation')?.detail).toMatch(/Pas de gommage/);
    expect(plan.precautions.join(' ')).toMatch(/Sensibilité élevée/);
    expect(plan.precautions.join(' ')).toMatch(/barrière sont bas/);
    expect(plan.morning.find((s) => s.key === 'am-moisturize')?.detail).toMatch(/sans parfum/i);
  });

  it('recommande un avis dermatologique si les indices sont marqués ou si des papules sont signalées', () => {
    const low = buildRoutinePlan({
      indicators: indicators({ redness: 34, barrier: 36, texture: 37, hydration: 38 }),
      overallIndex: 42,
      profile: profile(),
    });
    expect(low.dermatologist.recommended).toBe(true);
    expect(low.dermatologist.reasons.length).toBeGreaterThanOrEqual(5);
    expect(low.dermatologist.message).toMatch(/avis dermatologique est recommandé/i);
    expect(low.dermatologist.redFlags.join(' ')).toMatch(/douloureux/);
    expect(low.dermatologist.redFlags.join(' ')).toMatch(/soudaine/);
    expect(low.dermatologist.redFlags.join(' ')).toMatch(/4 à 8 semaines/);
    expect(low.headline).toMatch(/avis dermatologique recommandé/);

    const papules = buildRoutinePlan({
      indicators: indicators(),
      overallIndex: 74,
      profile: profile({ concerns: ['acne'], imperfections: ['papules'] }),
    });
    expect(papules.dermatologist.recommended).toBe(true);
    expect(papules.dermatologist.reasons.join(' ')).toMatch(/Boutons rouges/);
  });

  it('découpe les listes libres d’allergies et d’ingrédients à éviter', () => {
    expect(splitDeclaredTokens(' Parfum, parfum ; Limonène\nNickel / a ')).toEqual(['Parfum', 'Limonène', 'Nickel']);
    expect(splitDeclaredTokens('')).toEqual([]);
    expect(splitDeclaredTokens(null)).toEqual([]);
  });
});
