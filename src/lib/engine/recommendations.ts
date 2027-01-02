// Moteur de recommandations personnalisées BELLA (règles déterministes, explicables).
// Garanties :
//  - exclusion ABSOLUE de tout produit contenant un allergène déclaré ou un ingrédient à éviter ;
//  - exclusion des produits à risque pendant la grossesse/allaitement et des formules interdites UE ;
//  - aucune recommandation en double pour une étape déjà couverte par la routine ;
//  - chaque proposition est expliquée (raisons + points de vigilance + limites) ;
//  - aucune promesse médicale, aucune mention « sans risque / hypoallergénique », aucune incitation à l'achat.

import { findIngredient, normalizeInci } from '@/data/ingredients';
import { normalizeInciName, parseInciList, stripPercentage } from '../inci';
import { analyzeCosmetic, gradeForScore, type AnalysisProfile, type CosmeticAnalysis } from './cosmetic';
import type { Product, ProductCategory } from '../products';
import { missingProductFields } from '../obf';
import { CATEGORY_LABELS, sourceLabel } from '../product-mapping';

export const RECOMMENDATION_ENGINE_VERSION = 'reco-rules-v1';

export const RECOMMENDATION_DISCLAIMER =
  'Ces propositions sont indicatives, fondées sur la liste INCI disponible et votre profil. Elles ne constituent pas un avis médical, ne garantissent ni l’absence de réaction ni la tolérance individuelle, et aucun produit n’est médicalement nécessaire.';

export const RECOMMENDATION_AI_NOTE =
  'Les recommandations marquées « Recommandation vérifiée » sont calculées par les règles BELLA (INCI réelles, exclusions allergènes appliquées). Les « Suggestion IA » éventuelles de l’assistant sont distinguées et à vérifier : l’IA ne remplace pas ces contrôles.';

export interface DeclaredConflict {
  ingredient: string;
  declared: string;
  kind: 'allergy' | 'avoid';
}

const FRAGRANCE_TOKENS = new Set(['parfum', 'parfums', 'fragrance', 'fragrances', 'aroma', 'arome', 'parfumant', 'parfumante']);
export const SUN_FILTER_RE = /avobenzone|zinc oxide|titanium dioxide|tinosorb|uvinul|ethylhexyl triazone|homosalate|octocrylene|octisalate|benzophenone|bemotrizinol|bis-ethylhexyloxyphenol methoxyphenyl triazine|drometrizole trisiloxane|methylene bis-benzotriazolyl tetramethylbutylphenol/i;

function declaredTokens(raw?: string): string[] {
  return (raw || '')
    .split(/[,;\n]+/)
    .map((s) => normalizeInciName(s))
    .filter((s) => s.length > 2);
}

/**
 * Détecte dans une liste INCI les ingrédients correspondant aux allergies déclarées ou
 * aux ingrédients à éviter du profil (noms INCI, alias connus, variantes de parfum).
 */
export function findDeclaredConflicts(
  inciText: string,
  profile: Pick<AnalysisProfile, 'knownAllergies' | 'avoidIngredients'>,
): DeclaredConflict[] {
  const allergy = declaredTokens(profile.knownAllergies);
  const avoid = declaredTokens(profile.avoidIngredients);
  if (!allergy.length && !avoid.length) return [];
  const out: DeclaredConflict[] = [];
  const seen = new Set<string>();
  for (const item of parseInciList(inciText)) {
    // « Salicylic Acid 2% » : on retire le pourcentage pour retrouver la fiche ingrédient.
    const info = findIngredient(item) || findIngredient(stripPercentage(item));
    const rawNorm = normalizeInciName(item);
    // On compare aussi au nom d'affichage (ex. « acide salicylique », « alcool ») pour que
    // les libellés courants saisis dans le profil protègent réellement l'utilisateur.
    const names = info
      ? [...new Set([
          normalizeInci(info.inci),
          ...info.aliases.map(normalizeInci),
          ...(info.displayName ? [normalizeInciName(info.displayName)] : []),
          rawNorm,
        ])]
      : [rawNorm];
    const label = info?.displayName || info?.inci || item;
    const check = (list: string[], kind: 'allergy' | 'avoid') => {
      for (const t of list) {
        let hit = names.some((n) => n.length >= 3 && (n === t || n.includes(t)));
        if (!hit && info?.flags.fragrance && FRAGRANCE_TOKENS.has(t)) hit = true;
        if (hit) {
          const key = `${kind}:${label.toLowerCase()}`;
          if (!seen.has(key)) {
            seen.add(key);
            out.push({ ingredient: label, declared: t, kind });
          }
          break;
        }
      }
    };
    check(allergy, 'allergy');
    check(avoid, 'avoid');
  }
  return out;
}

export interface RoutineLikeStep {
  productId?: string;
  category?: string;
  period?: 'am' | 'pm';
  key?: string;
  title?: string;
  productName?: string;
  brand?: string;
  frequency?: string;
}

export interface RoutineInput {
  amSteps?: RoutineLikeStep[];
  pmSteps?: RoutineLikeStep[];
}

export interface RoutineProductInput {
  productId: string;
  period: 'am' | 'pm' | 'both';
}

export interface RecommendationsOptions {
  routine?: RoutineInput | null;
  routineProducts?: RoutineProductInput[];
  currentProducts?: string;
  /** Nombre maximum de suggestions facultatives (soin ciblé / contour des yeux). */
  maxOptional?: number;
}

export interface RoutineGap {
  period: 'am' | 'pm';
  category: ProductCategory;
  stepKey: string;
  title: string;
  priority: 'essential' | 'optional';
}

export interface Recommendation {
  productId: string;
  name: string;
  brand: string;
  category: ProductCategory;
  routineStep: string;
  productType: string;
  imageUrl: string | null;
  barcode: string | null;
  source: string;
  sourceLabel: string;
  sourceUrl: string | null;
  dataStatus: string;
  score: number;
  grade: string;
  subscores: { safety: number; effectiveness: number; suitability: number };
  coverage: number;
  /** Toujours « verified » : règle déterministe. Une suggestion IA est signalée séparément par l'assistant. */
  kind: 'verified';
  badge: string;
  generatedBy: string;
  period: 'am' | 'pm';
  stepKey: string;
  stepTitle: string;
  priority: 'essential' | 'optional';
  frequency: string;
  rationale: string;
  reasons: string[];
  cautions: string[];
  matchedActives: string[];
  missingInfo: string[];
  alreadyInRoutine: boolean;
}

export interface ExcludedProduct {
  productId: string;
  name: string;
  brand: string;
  category: string;
  kind: 'allergen' | 'avoid' | 'pregnancy' | 'sensitivity' | 'budget' | 'other';
  reasons: string[];
}

export interface RecommendationsResult {
  generatedAt: string;
  engineVersion: string;
  recommendations: Recommendation[];
  gaps: RoutineGap[];
  excluded: ExcludedProduct[];
  routineComplete: boolean;
  routineHasSteps: boolean;
  coverage: { am: string[]; pm: string[] };
  summary: string;
  disclaimer: string;
  aiNote: string;
  checkedCount: number;
  alreadyInRoutineIds: string[];
}

interface CoreStep {
  period: 'am' | 'pm';
  category: ProductCategory;
  stepKey: string;
  title: string;
  priority: 'essential' | 'optional';
}

const CORE_STEPS: CoreStep[] = [
  { period: 'am', category: 'cleanser', stepKey: 'cleanser-am', title: 'Nettoyant du matin', priority: 'essential' },
  { period: 'am', category: 'moisturizer', stepKey: 'moisturizer-am', title: 'Hydratant du matin', priority: 'essential' },
  { period: 'am', category: 'sunscreen', stepKey: 'sunscreen-am', title: 'Protection solaire', priority: 'essential' },
  { period: 'pm', category: 'cleanser', stepKey: 'cleanser-pm', title: 'Nettoyant du soir', priority: 'essential' },
  { period: 'pm', category: 'moisturizer', stepKey: 'moisturizer-pm', title: 'Hydratant du soir', priority: 'essential' },
];

const STEP_RATIONALE: Record<string, string> = {
  'cleanser-am': 'Étape essentielle du matin : retire le sébum nocturne sans décaper la barrière cutanée.',
  'moisturizer-am': 'Étape essentielle du matin : préserve l’hydratation et la barrière cutanée avant la journée.',
  'sunscreen-am': 'Étape essentielle du matin : aide à protéger des UV et du photo-vieillissement.',
  'cleanser-pm': 'Étape essentielle du soir : retire pollution, sébum et résidus de maquillage.',
  'moisturizer-pm': 'Étape essentielle du soir : soutient la réparation nocturne et la tolérance aux actifs.',
  'treatment-pm': 'Soin ciblé facultatif, aligné sur une préoccupation ou un objectif déclaré.',
  'eye-pm': 'Soin facultatif du contour des yeux, zone plus fine et plus sèche que le reste du visage.',
};

function firstSentence(text: string, max = 190): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const m = /^(.{20,}?[.!?])(\s|$)/.exec(clean);
  const s = m ? m[1] : clean;
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

function normalizedCategory(cat?: string): ProductCategory | null {
  const c = (cat || '') as ProductCategory;
  return ['cleanser', 'moisturizer', 'sunscreen', 'treatment', 'eye', 'toner', 'mask', 'other'].includes(c) ? c : null;
}

function hasAny(list: string[] | undefined, values: string[]): boolean {
  return !!list?.some((v) => values.includes(v));
}

export function rankScore(a: CosmeticAnalysis): number {
  return a.score * 0.5 + a.subscores.suitability * 0.3 + a.subscores.effectiveness * 0.2;
}

export interface EvaluatedCandidate {
  product: Product;
  analysis: CosmeticAnalysis;
  rank: number;
}

export interface ProductEvaluation {
  candidates: EvaluatedCandidate[];
  excluded: ExcludedProduct[];
}

/**
 * Évalue chaque produit du catalogue vis-à-vis du profil selon les règles reco-rules-v1 :
 *  - exclusion absolue des allergènes déclarés et ingrédients à éviter (`findDeclaredConflicts`) ;
 *  - exclusion des formules interdites UE, à risque pendant la grossesse/allaitement ;
 *  - exclusion des INCI manquantes ou non reconnues ;
 *  - exclusion des formules peu adaptées aux peaux sensibles (adéquation < 55) ;
 *  - les produits retenus sont analysés (score, sous-scores, raisons).
 * Partagé par les recommandations de routine et les suggestions de produits par étape.
 */
export function evaluateProducts(profile: AnalysisProfile, products: Product[]): ProductEvaluation {
  const pregnant = !!(profile.pregnancy || profile.breastfeeding);
  const sensitive = profile.sensitivity === 'high';
  const candidates: EvaluatedCandidate[] = [];
  const excluded: ExcludedProduct[] = [];
  const exclude = (p: Product, kind: ExcludedProduct['kind'], reasons: string[]) => {
    excluded.push({ productId: p.id, name: p.name, brand: p.brand, category: p.category, kind, reasons });
  };

  for (const product of products) {
    if (!product.inci_text || product.inci_text.trim().length < 8) {
      exclude(product, 'other', ['Liste INCI manquante : impossible d’évaluer ce produit.']);
      continue;
    }
    const conflicts = findDeclaredConflicts(product.inci_text, profile);
    if (conflicts.length) {
      const allergy = conflicts.filter((c) => c.kind === 'allergy');
      const avoid = conflicts.filter((c) => c.kind === 'avoid');
      const reasons = [
        ...allergy.map((c) => `Allergène déclaré : ${c.ingredient} (correspond à « ${c.declared} »).`),
        ...avoid.map((c) => `Ingrédient à éviter selon votre profil : ${c.ingredient} (correspond à « ${c.declared} »).`),
      ];
      exclude(product, allergy.length ? 'allergen' : 'avoid', reasons);
      continue;
    }
    const analysis = analyzeCosmetic(product.inci_text, profile, { category: product.category, productName: product.name, brand: product.brand });

    if (analysis.flags.some((f) => f.startsWith('Ingrédient interdit'))) {
      exclude(product, 'other', analysis.flags.filter((f) => f.startsWith('Ingrédient interdit')));
      continue;
    }
    if (pregnant) {
      const risky = analysis.matched.filter((m) => m.flags.pregnancy === 'avoid' || m.flags.pregnancy === 'caution');
      if (risky.length) {
        exclude(
          product,
          'pregnancy',
          risky.map((m) =>
            m.flags.pregnancy === 'avoid'
              ? `Grossesse / allaitement : ingrédient à éviter (${m.displayName}).`
              : `Grossesse / allaitement : prudence avec ${m.displayName} — non proposé par prudence.`,
          ),
        );
        continue;
      }
    }
    if (analysis.matched.length === 0 || analysis.coverage === 0) {
      exclude(product, 'other', ['Liste INCI non reconnue : aucun ingrédient identifiable, produit non évaluable.']);
      continue;
    }
    if (sensitive && analysis.subscores.suitability < 55) {
      exclude(product, 'sensitivity', [`Adéquation insuffisante pour une peau sensible (${analysis.subscores.suitability}/100).`]);
      continue;
    }
    candidates.push({ product, analysis, rank: rankScore(analysis) });
  }
  return { candidates, excluded };
}

function frequencyFor(step: CoreStep, a: CosmeticAnalysis): string {
  const names = a.matched.map((m) => m.canonical.toLowerCase()).join(' ');
  if (step.category === 'sunscreen') return 'Chaque matin, à renouveler toutes les 2 heures en extérieur';
  if (step.category === 'cleanser') return step.period === 'am' ? 'Chaque matin' : 'Chaque soir';
  if (step.category === 'moisturizer') return step.period === 'am' ? 'Chaque matin' : 'Chaque soir';
  if (step.category === 'eye') return 'Chaque soir (facultatif)';
  if (/retinol|retinal|retinyl|retinoate/.test(names)) return '2 soirs par semaine pendant 2 semaines, puis 3 à 4 soirs par semaine selon la tolérance';
  if (/salicylic acid|glycolic acid|lactic acid|mandelic acid/.test(names)) return '2 à 3 soirs par semaine, jamais le même soir qu’un rétinoïde';
  return 'Chaque soir';
}

function buildReasons(step: CoreStep, product: Product, analysis: CosmeticAnalysis, profile: AnalysisProfile): string[] {
  const reasons: string[] = [];
  const concernSet = new Set(profile.concerns || []);
  const goalSet = new Set(profile.goals || []);
  const base = STEP_RATIONALE[step.stepKey];
  if (base) reasons.push(base);

  // Actifs reconnus en lien direct avec les préoccupations / objectifs du profil.
  let linked = 0;
  for (const m of analysis.matched) {
    if (m.role !== 'benefit') continue;
    const info = findIngredient(m.canonical);
    if (!info) continue;
    const byConcern = (info.concerns || []).filter((c) => concernSet.has(c)).length;
    const byGoal = (info.goals || []).filter((g) => goalSet.has(g)).length;
    if (byConcern + byGoal === 0) continue;
    const benefit = info.benefits?.[0] || firstSentence(info.description);
    const fn = (info.functions || []).slice(0, 2).join(', ');
    reasons.push(`Contient ${info.displayName || info.inci}${fn ? ` (${fn})` : ''} : ${benefit}`);
    linked += 1;
    if (linked >= 3) break;
  }
  if (linked === 0) {
    const fn = analysis.matched.find((m) => m.functions.length)?.functions.slice(0, 2).join(', ');
    if (fn) reasons.push(`Formule compatible avec cette étape (${fn.toLowerCase()}).`);
  }
  reasons.push(
    `Score d’adéquation ${analysis.score}/100 (${analysis.grade}) : sécurité ${analysis.subscores.safety}, efficacité ${analysis.subscores.effectiveness}, adéquation ${analysis.subscores.suitability}.`,
  );
  if (product.data_status === 'complete') reasons.push('Fiche produit jugée complète (nom, marque, INCI, photo et catégorie renseignés).');
  return reasons;
}

export function buildCautions(product: Product, analysis: CosmeticAnalysis): string[] {
  const out: string[] = [];
  for (const f of analysis.flags) out.push(f);
  const negatives = analysis.breakdown
    .filter((b) => (b.axis === 'suitability' || b.axis === 'safety') && b.delta <= -5)
    .sort((a, b) => a.delta - b.delta)
    .slice(0, 2)
    .map((b) => b.reason);
  for (const n of negatives) if (!out.includes(n)) out.push(n);
  if (analysis.coverage < 0.6) {
    out.push(`Liste INCI partiellement reconnue (${Math.round(analysis.coverage * 100)} %) : l’évaluation peut être incomplète.`);
  }
  const missing = missingProductFields(product).map((m) => m.label);
  if (missing.length) out.push(`Informations manquantes sur la fiche : ${missing.join(', ')}.`);
  return out;
}

/**
 * Construit les recommandations personnalisées à partir du profil, de la routine active
 * (étapes générées + produits ajoutés manuellement) et du catalogue local.
 */
export function buildRecommendations(
  profile: AnalysisProfile,
  products: Product[],
  opts: RecommendationsOptions = {},
): RecommendationsResult {
  const generatedAt = new Date().toISOString();
  const shortRoutine = !!profile.preferences?.includes('short_routine');
  const maxOptional = Math.max(0, Math.min(2, opts.maxOptional ?? 1));

  const productById = new Map(products.map((p) => [p.id, p]));
  const routineSteps: Array<RoutineLikeStep & { period: 'am' | 'pm' }> = [
    ...(opts.routine?.amSteps || []).map((s) => ({ ...s, period: 'am' as const })),
    ...(opts.routine?.pmSteps || []).map((s) => ({ ...s, period: 'pm' as const })),
  ];
  const routineProductList = opts.routineProducts || [];
  const alreadyInRoutineIds = new Set<string>();
  const covered = { am: new Map<ProductCategory, string>(), pm: new Map<ProductCategory, string>() };

  for (const step of routineSteps) {
    const cat = normalizedCategory(step.category);
    if (step.productId) alreadyInRoutineIds.add(step.productId);
    if (cat) covered[step.period].set(cat, step.productId || step.key || cat);
  }
  for (const rp of routineProductList) {
    const p = productById.get(rp.productId);
    if (!p) continue;
    alreadyInRoutineIds.add(rp.productId);
    const cat = normalizedCategory(p.category);
    if (!cat) continue;
    if (rp.period === 'am' || rp.period === 'both') covered.am.set(cat, p.id);
    if (rp.period === 'pm' || rp.period === 'both') covered.pm.set(cat, p.id);
  }
  const routineHasSteps = routineSteps.length > 0 || routineProductList.length > 0;

  // --- Éligibilité de chaque produit + exclusions expliquées (règles partagées reco-rules-v1) ---
  const { candidates, excluded } = evaluateProducts(profile, products);

  // --- Étapes manquantes (essentielles puis facultatives pertinentes) ---
  const essentialGaps: CoreStep[] = CORE_STEPS.filter((s) => !covered[s.period].has(s.category));
  const optionalGaps: CoreStep[] = [];
  const concerns = new Set(profile.concerns || []);
  const goals = new Set(profile.goals || []);
  const wantsTargeted = hasAny(profile.concerns, ['acne', 'pigmentation', 'fine_lines', 'texture', 'pores', 'dullness', 'redness', 'blemishes', 'oiliness']) ||
    hasAny(profile.goals, ['brighten', 'anti_age', 'clarify', 'smooth', 'calm', 'minimize_pores']);
  const addedCategories = new Set<string>();
  for (const id of alreadyInRoutineIds) {
    const p = productById.get(id);
    if (p) addedCategories.add(p.category);
  }
  const treatmentCovered = covered.am.has('treatment') || covered.pm.has('treatment') || addedCategories.has('treatment');
  if (!shortRoutine && wantsTargeted && !treatmentCovered) {
    optionalGaps.push({ period: 'pm', category: 'treatment', stepKey: 'treatment-pm', title: 'Soin ciblé du soir', priority: 'optional' });
  }
  const wantsEye = concerns.has('dark_circles') || concerns.has('fine_lines') || profile.skinType === 'dry';
  const eyeCovered = covered.am.has('eye') || covered.pm.has('eye') || addedCategories.has('eye');
  if (!shortRoutine && wantsEye && !eyeCovered) {
    optionalGaps.push({ period: 'pm', category: 'eye', stepKey: 'eye-pm', title: 'Contour des yeux (facultatif)', priority: 'optional' });
  }

  const chosen: Array<{ step: CoreStep; candidate: EvaluatedCandidate }> = [];

  const pickFor = (step: CoreStep): EvaluatedCandidate | null => {
    // Un produit déjà présent dans la routine n'est jamais reproposé. En revanche, un même
    // produit peut couvrir la même catégorie le matin ET le soir (ex. un seul hydratant),
    // ce qui évite de pousser à l'achat d'un second produit inutile.
    const pool = candidates.filter((c) => c.product.category === step.category && !alreadyInRoutineIds.has(c.product.id));
    if (step.category === 'sunscreen') {
      // Un solaire sans filtre UV identifié dans la liste INCI n'est pas proposé comme protection solaire.
      return pool
        .filter((c) => SUN_FILTER_RE.test(c.product.inci_text))
        .sort((a, b) => b.rank - a.rank || a.product.name.localeCompare(b.product.name))[0] || null;
    }
    return pool.sort((a, b) => b.rank - a.rank || a.product.name.localeCompare(b.product.name))[0] || null;
  };

  for (const step of essentialGaps) {
    const best = pickFor(step);
    if (best) chosen.push({ step, candidate: best });
  }
  let optionalAdded = 0;
  for (const step of optionalGaps) {
    if (optionalAdded >= maxOptional) break;
    const best = pickFor(step);
    if (best) {
      chosen.push({ step, candidate: best });
      optionalAdded += 1;
    }
  }

  const recommendations: Recommendation[] = chosen.map(({ step, candidate }) => {
    const { product, analysis } = candidate;
    return {
      productId: product.id,
      name: product.name,
      brand: product.brand,
      category: product.category,
      routineStep: product.routine_step,
      productType: product.product_type,
      imageUrl: product.image_url,
      barcode: product.barcode,
      source: product.source,
      sourceLabel: sourceLabel(product.source),
      sourceUrl: product.source_url,
      dataStatus: product.data_status || 'unknown',
      score: analysis.score,
      grade: analysis.grade || gradeForScore(analysis.score),
      subscores: analysis.subscores,
      coverage: analysis.coverage,
      kind: 'verified',
      badge: step.priority === 'optional' ? 'Recommandation vérifiée · facultatif' : 'Recommandation vérifiée',
      generatedBy: 'BELLA — règles déterministes (reco-rules-v1)',
      period: step.period,
      stepKey: step.stepKey,
      stepTitle: step.title,
      priority: step.priority,
      frequency: frequencyFor(step, analysis),
      rationale: STEP_RATIONALE[step.stepKey] || '',
      reasons: buildReasons(step, product, analysis, profile),
      cautions: buildCautions(product, analysis),
      matchedActives: analysis.matched
        .filter((m) => m.role === 'benefit')
        .slice(0, 5)
        .map((m) => m.displayName),
      missingInfo: missingProductFields(product).map((m) => m.label),
      alreadyInRoutine: false,
    };
  });

  const gaps: RoutineGap[] = [...essentialGaps, ...optionalGaps.slice(0, optionalAdded)].map((s) => ({
    period: s.period,
    category: s.category,
    stepKey: s.stepKey,
    title: s.title,
    priority: s.priority,
  }));
  const routineComplete = essentialGaps.length === 0;
  const allergenExcluded = excluded.filter((e) => e.kind === 'allergen').length;
  const avoidExcluded = excluded.filter((e) => e.kind === 'avoid').length;

  let summary: string;
  if (routineComplete && recommendations.length === 0) {
    summary = 'Votre routine couvre déjà les étapes essentielles du matin et du soir : aucun produit supplémentaire n’est nécessaire.';
  } else if (routineComplete) {
    summary = `Votre routine couvre déjà les étapes essentielles du matin et du soir. ${recommendations.length} soin${recommendations.length > 1 ? 's' : ''} facultatif${recommendations.length > 1 ? 's' : ''} seulement ${recommendations.length > 1 ? 'sont proposés' : 'est proposé'} pour une préoccupation déclarée, sans obligation d’achat.`;
  } else {
    summary = `Il manque ${essentialGaps.length} étape${essentialGaps.length > 1 ? 's' : ''} essentielle${essentialGaps.length > 1 ? 's' : ''} à votre routine (${essentialGaps.map((g) => `${g.title.toLowerCase()}`).join(', ')}). Les propositions ci-dessous sont vérifiées par règles à partir du catalogue local et de votre profil.`;
  }
  if (allergenExcluded || avoidExcluded) {
    const parts: string[] = [];
    if (allergenExcluded) parts.push(`${allergenExcluded} produit${allergenExcluded > 1 ? 's' : ''} contenant un allergène déclaré`);
    if (avoidExcluded) parts.push(`${avoidExcluded} produit${avoidExcluded > 1 ? 's' : ''} contenant un ingrédient à éviter`);
    summary += ` ${parts.join(' et ')} ${allergenExcluded + avoidExcluded > 1 ? 'ont' : 'a'} été écarté${allergenExcluded + avoidExcluded > 1 ? 's' : ''}.`;
  }

  const coverage = {
    am: [...covered.am.keys()],
    pm: [...covered.pm.keys()],
  };

  return {
    generatedAt,
    engineVersion: RECOMMENDATION_ENGINE_VERSION,
    recommendations,
    gaps,
    excluded,
    routineComplete,
    routineHasSteps,
    coverage,
    summary,
    disclaimer: RECOMMENDATION_DISCLAIMER,
    aiNote: RECOMMENDATION_AI_NOTE,
    checkedCount: products.length,
    alreadyInRoutineIds: [...alreadyInRoutineIds],
  };
}

/** Résumé compact des recommandations pour l'UI ou le prompt IA. */
export function recommendationContextLines(result: RecommendationsResult, max = 5): string[] {
  const lines: string[] = [];
  for (const r of result.recommendations.slice(0, max)) {
    lines.push(
      `- ${r.brand ? `${r.brand} — ` : ''}${r.name} (${CATEGORY_LABELS[r.category] || r.category}, ${r.period === 'am' ? 'matin' : 'soir'}, score ${r.score}/100, ${r.badge}) : ${r.reasons.slice(0, 2).join(' ')}${r.cautions.length ? ` Points de vigilance : ${r.cautions.slice(0, 2).join(' ')}` : ''}`,
    );
  }
  return lines;
}
