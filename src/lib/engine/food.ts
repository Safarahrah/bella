import type { AnalysisProfile } from './cosmetic';

export interface FoodProduct {
  barcode: string;
  name: string;
  brand: string;
  imageUrl?: string | null;
  nutriscoreGrade?: string | null;
  novaGroup?: number | null;
  ingredientsText: string;
  additives: Array<{ name: string; risk?: string }>;
  nutriments: Record<string, number | string>;
  allergens: string[];
  categories: string;
  sourceUrl: string;
}

export interface FoodBreakdown {
  factor: string;
  impact: number;
  detail: string;
}

export interface FoodAnalysis {
  score: number;
  grade: string;
  headline: string;
  breakdown: FoodBreakdown[];
  highlights: string[];
  cautions: string[];
  alerts: string[];
  processing: string;
  engineVersion: string;
}

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function foodGrade(score: number): string {
  if (score >= 85) return 'Très favorable';
  if (score >= 70) return 'Plutôt favorable';
  if (score >= 50) return 'À consommer avec modération';
  if (score >= 30) return 'Peu favorable';
  return 'Défavorable';
}

/** Analyse un produit alimentaire à partir des données Open Food Facts. */
export function analyzeFood(p: FoodProduct, profile: AnalysisProfile): FoodAnalysis {
  const breakdown: FoodBreakdown[] = [];
  const highlights: string[] = [];
  const cautions: string[] = [];
  const alerts: string[] = [];
  let score = 68;
  const add = (factor: string, impact: number, detail: string) => {
    score += impact;
    breakdown.push({ factor, impact, detail });
  };
  const pregnant = !!(profile.pregnancy || profile.breastfeeding);
  const acneProne = profile.concerns?.includes('acne') || profile.skinType === 'oily';

  // Nutri-Score
  const ns = (p.nutriscoreGrade || '').toLowerCase();
  if (ns === 'a') add('Nutri-Score', 22, 'Nutri-Score A : profil nutritionnel globalement favorable.');
  else if (ns === 'b') add('Nutri-Score', 14, 'Nutri-Score B : plutôt favorable.');
  else if (ns === 'c') add('Nutri-Score', 4, 'Nutri-Score C : qualité nutritionnelle intermédiaire.');
  else if (ns === 'd') add('Nutri-Score', -10, 'Nutri-Score D : défavorable, à limiter.');
  else if (ns === 'e') add('Nutri-Score', -22, 'Nutri-Score E : défavorable, consommation occasionnelle conseillée.');
  else cautions.push('Nutri-Score non disponible pour ce produit dans Open Food Facts.');

  // NOVA
  if (p.novaGroup === 1) {
    add('NOVA', 10, 'Groupe 1 : aliment peu ou pas transformé.');
    highlights.push('Aliment peu transformé (NOVA 1).');
  } else if (p.novaGroup === 2) {
    add('NOVA', 4, 'Groupe 2 : ingrédient culinaire transformé.');
  } else if (p.novaGroup === 3) {
    add('NOVA', -6, 'Groupe 3 : aliment transformé.');
    cautions.push('Aliment transformé (NOVA 3).');
  } else if (p.novaGroup === 4) {
    add('NOVA', -18, 'Groupe 4 : aliment ultra-transformé.');
    cautions.push('Aliment ultra-transformé (NOVA 4) : privilégiez des aliments moins transformés au quotidien.');
  } else {
    cautions.push('Groupe NOVA non disponible.');
  }

  // Additifs
  const additives = p.additives || [];
  if (additives.length > 0) {
    const impact = -Math.min(12, additives.length * 2);
    add('Additifs', impact, `${additives.length} additif(s) déclaré(s) : ${additives.slice(0, 5).map((a) => a.name).join(', ')}.`);
    if (additives.length >= 5) cautions.push('Nombreux additifs : la liste d’ingrédients est longue.');
  } else {
    highlights.push('Aucun additif déclaré dans les données Open Food Facts.');
  }

  const n = p.nutriments || {};
  const sugars = num(n['sugars_100g'] ?? n['sugars']);
  const salt = num(n['salt_100g'] ?? n['salt']);
  const satFat = num(n['saturated-fat_100g'] ?? n['saturated-fat']);
  const fiber = num(n['fiber_100g'] ?? n['fiber']);
  const proteins = num(n['proteins_100g'] ?? n['proteins']);
  const alcohol = num(n['alcohol_100g'] ?? n['alcohol']);

  if (sugars !== null) {
    if (sugars > 22.5) add('Sucres', -14, `${sugars.toFixed(1)} g de sucres / 100 g : teneur élevée.`);
    else if (sugars > 10) add('Sucres', -6, `${sugars.toFixed(1)} g de sucres / 100 g : teneur modérée.`);
    else if (sugars <= 5) {
      add('Sucres', 4, `${sugars.toFixed(1)} g de sucres / 100 g : teneur faible.`);
      highlights.push('Faible teneur en sucres.');
    }
    if (acneProne && sugars > 15) {
      add('Profil — imperfections', -8, 'Charge glycémique probablement élevée : certaines peaux acnéiques rapportent une aggravation avec les produits sucrés. Il s’agit d’une association, pas d’une cause systématique.');
      cautions.push('Produit sucré : à limiter si vous avez des imperfections, sans en faire une cause unique.');
    }
  }
  if (satFat !== null) {
    if (satFat > 5) add('Graisses saturées', -8, `${satFat.toFixed(1)} g de graisses saturées / 100 g : teneur élevée.`);
    else if (satFat <= 1.5) {
      add('Graisses saturées', 3, `${satFat.toFixed(1)} g / 100 g : teneur faible.`);
      highlights.push('Faible teneur en graisses saturées.');
    }
  }
  if (salt !== null) {
    if (salt > 1.5) add('Sel', -8, `${salt.toFixed(1)} g de sel / 100 g : teneur élevée.`);
    else if (salt <= 0.3) {
      add('Sel', 2, `${salt.toFixed(2)} g / 100 g : teneur faible.`);
    }
  }
  if (fiber !== null && fiber >= 3) {
    add('Fibres', 5, `${fiber.toFixed(1)} g de fibres / 100 g : contribution intéressante.`);
    highlights.push('Source de fibres.');
  }
  if (proteins !== null && proteins >= 8) {
    add('Protéines', 4, `${proteins.toFixed(1)} g de protéines / 100 g.`);
    highlights.push('Riche en protéines.');
  }

  // Allergies déclarées
  const allergyList = (profile.knownAllergies || '')
    .split(/[,;\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 2);
  const haystack = `${p.ingredientsText} ${p.allergens.join(' ')}`.toLowerCase();
  for (const allergy of allergyList) {
    if (haystack.includes(allergy)) {
      add('Allergène déclaré', -35, `Le produit pourrait contenir « ${allergy} », mentionné dans votre profil d’allergies.`);
      alerts.push(`Allergie déclarée : « ${allergy} » semble présent. Vérifiez l’étiquette et demandez conseil à un professionnel de santé.`);
    }
  }
  const declaredAllergens = p.allergens.filter(Boolean);
  if (declaredAllergens.length) cautions.push(`Allergènes déclarés : ${declaredAllergens.slice(0, 6).join(', ')}.`);

  if (pregnant && alcohol !== null && alcohol > 0) {
    add('Grossesse — alcool', -50, 'Présence d’alcool : à éviter totalement pendant la grossesse et l’allaitement.');
    alerts.push('Grossesse / allaitement : l’alcool est à éviter. Consultez un professionnel de santé pour toute question.');
  }

  score = clamp(score);
  const grade = foodGrade(score);
  let headline = 'Repère de bien-être alimentaire.';
  if (alerts.length) headline = 'Point de vigilance important lié à votre profil.';
  else if (score >= 80) headline = 'Plutôt favorable dans le cadre d’une alimentation équilibrée.';
  else if (score >= 55) headline = 'Consommation raisonnable, à intégrer dans une alimentation variée.';
  else headline = 'Moins favorable : à réserver aux occasions ou en petite portion.';

  return {
    score,
    grade,
    headline,
    breakdown,
    highlights: [...new Set(highlights)],
    cautions: [...new Set(cautions)],
    alerts: [...new Set(alerts)],
    processing: p.novaGroup ? `NOVA ${p.novaGroup}` : 'Transformation inconnue',
    engineVersion: 'food-rules-v1',
  };
}
