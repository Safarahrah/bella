// Suggestions de produits réels par étape de routine (matin / soir), construites sur reco-rules-v1.
// Réutilise le moteur existant : evaluateProducts (exclusions allergènes / ingrédients à éviter /
// grossesse-allaitement / interdits UE / sensibilité), analyzeCosmetic (score, sous-scores, raisons,
// points de vigilance) et buildCautions. Ajoute :
//  - le découpage par étape : nettoyant, tonique, sérum, hydratant, protection solaire (SPF) ;
//  - la prise en compte de l'analyse du visage (derniers indices du scan) en complément du profil ;
//  - une « compatibilité % » = score d'adéquation 0–100 du moteur cosmétique, expliqué par ses facteurs ;
//  - des règles horaires (matin : pas d'actif fort photosensibilisant ; soir : rétinoïdes / exfoliants
//    avec fréquence encadrée) ;
//  - le budget en CAD, appliqué uniquement lorsque des offres officielles sont disponibles ;
//  - les offres d'achat officielles (prix CAD daté + lien affilié/marchand) ou leur absence explicite.
// Aucun produit, prix ou lien n'est inventé : seuls les produits du catalogue local et les offres
// du flux officiel configuré sont utilisés.

import { findIngredient } from '@/data/ingredients';
import type { Product, ProductCategory } from '../products';
import type { AnalysisProfile, CosmeticAnalysis } from './cosmetic';
import {
  RECOMMENDATION_AI_NOTE,
  RECOMMENDATION_DISCLAIMER,
  SUN_FILTER_RE,
  buildCautions,
  evaluateProducts,
  type EvaluatedCandidate,
  type ExcludedProduct,
  type RoutineLikeStep,
} from './recommendations';
import { sourceLabel } from '../product-mapping';
import { missingProductFields } from '../obf';
import { offerViewFor, normalizeOfferBarcode, type OfferView, type OffersFeedResult, type ResolvedOffer } from '../offers';

export const PRODUCT_SUGGESTION_ENGINE_VERSION = 'suggestions-rules-v1';

export type SuggestionStep = 'cleanser' | 'toner' | 'serum' | 'moisturizer' | 'sunscreen';
export type SuggestionPeriod = 'am' | 'pm';

export interface SuggestionStepDef {
  key: string;
  step: SuggestionStep;
  period: SuggestionPeriod;
  order: number;
  /** Catégorie du catalogue associée à l'étape. */
  category: ProductCategory;
  priority: 'essential' | 'optional';
}

/** Parcours ordonné : matin (nettoyant → tonique → sérum → hydratant → SPF) puis soir (sans SPF). */
const RAW_STEPS: Array<Omit<SuggestionStepDef, 'key'>> = [
  { step: 'cleanser', category: 'cleanser', period: 'am', order: 1, priority: 'essential' },
  { step: 'toner', category: 'toner', period: 'am', order: 2, priority: 'optional' },
  { step: 'serum', category: 'treatment', period: 'am', order: 3, priority: 'optional' },
  { step: 'moisturizer', category: 'moisturizer', period: 'am', order: 4, priority: 'essential' },
  { step: 'sunscreen', category: 'sunscreen', period: 'am', order: 5, priority: 'essential' },
  { step: 'cleanser', category: 'cleanser', period: 'pm', order: 1, priority: 'essential' },
  { step: 'toner', category: 'toner', period: 'pm', order: 2, priority: 'optional' },
  { step: 'serum', category: 'treatment', period: 'pm', order: 3, priority: 'optional' },
  { step: 'moisturizer', category: 'moisturizer', period: 'pm', order: 4, priority: 'essential' },
];

export const SUGGESTION_STEPS: SuggestionStepDef[] = RAW_STEPS.map((s) => ({ ...s, key: `${s.step}-${s.period}` }));

const STEP_CATEGORIES: ReadonlySet<ProductCategory> = new Set(['cleanser', 'toner', 'treatment', 'moisturizer', 'sunscreen']);

const STEP_RATIONALE: Record<string, string> = {
  'cleanser-am': 'Étape essentielle du matin : retire le sébum nocturne sans décaper la barrière cutanée.',
  'cleanser-pm': 'Étape essentielle du soir : retire pollution, sébum et résidus de maquillage.',
  'toner-am': 'Tonique facultatif du matin : rafraîchit la peau et apporte un premier voile d’hydratation ou d’apaisement.',
  'toner-pm': 'Tonique facultatif du soir : rafraîchit et prépare la peau aux soins suivants.',
  'serum-am': 'Sérum facultatif du matin : actif ciblé aligné sur vos préoccupations, sans actif fort photosensibilisant.',
  'serum-pm': 'Sérum facultatif du soir : actif ciblé (rétinoïde, exfoliant doux ou hydratant) à introduire progressivement.',
  'moisturizer-am': 'Étape essentielle du matin : préserve l’hydratation et la barrière cutanée avant la journée.',
  'moisturizer-pm': 'Étape essentielle du soir : soutient la réparation nocturne et la tolérance aux actifs.',
  'sunscreen-am': 'Étape essentielle du matin : aide à protéger des UV et du photo-vieillissement.',
};

const RETINOID_RE = /retinol|retinal|retinyl|retinoate|adapalene|tretinoin|tazarotene/i;
const EXFOLIANT_RE = /salicylic acid|glycolic acid|lactic acid|mandelic acid|benzoyl peroxide/i;
const STRONG_ACTIVE_RE = new RegExp(`${RETINOID_RE.source}|${EXFOLIANT_RE.source}`, 'i');

function hasMatchingActive(analysis: CosmeticAnalysis, re: RegExp): boolean {
  return analysis.matched.some((m) => re.test(m.canonical) || re.test(m.displayName));
}

function hasStrongActives(analysis: CosmeticAnalysis): boolean {
  return hasMatchingActive(analysis, STRONG_ACTIVE_RE);
}

/** Règle horaire : le matin, on écarte des étapes douces (nettoyant, tonique, sérum) les actifs forts. */
function allowedAtPeriod(def: SuggestionStepDef, analysis: CosmeticAnalysis): boolean {
  if (def.period === 'am' && (def.step === 'cleanser' || def.step === 'toner' || def.step === 'serum')) {
    return !hasStrongActives(analysis);
  }
  return true;
}

function matchesStep(def: SuggestionStepDef, candidate: EvaluatedCandidate): boolean {
  const { product, analysis } = candidate;
  if (product.category !== def.category) return false;
  // Un solaire sans filtre UV identifié dans l'INCI n'est jamais proposé comme protection solaire.
  if (def.step === 'sunscreen' && !SUN_FILTER_RE.test(product.inci_text)) return false;
  return allowedAtPeriod(def, analysis);
}

function frequencyFor(def: SuggestionStepDef, analysis: CosmeticAnalysis): string {
  const retinoid = hasMatchingActive(analysis, RETINOID_RE);
  const exfoliant = hasMatchingActive(analysis, EXFOLIANT_RE);
  const acidFrequency = '2 à 3 soirs par semaine, jamais le même soir qu’un rétinoïde';
  const retinoidFrequency = '2 soirs par semaine pendant 2 semaines, puis 3 à 4 soirs par semaine selon la tolérance';
  if (def.step === 'sunscreen') return 'Chaque matin, à renouveler toutes les 2 heures en extérieur';
  if (def.step === 'moisturizer') return def.period === 'am' ? 'Chaque matin' : 'Chaque soir';
  if (def.step === 'cleanser') {
    if (exfoliant) return acidFrequency;
    return def.period === 'am' ? 'Chaque matin' : 'Chaque soir';
  }
  if (def.period === 'am') return 'Chaque matin';
  if (retinoid) return retinoidFrequency;
  if (exfoliant) return acidFrequency;
  return 'Chaque soir';
}

/** Score de compatibilité 0–100 : score d'adéquation du moteur cosmétique (sécurité 40 %, efficacité 35 %, adéquation 25 %). */
export function computeCompatibility(analysis: Pick<CosmeticAnalysis, 'score'>): number {
  return Math.max(0, Math.min(100, Math.round(analysis.score)));
}

/** Libellé de compatibilité (traduit côté interface via la clé `suggestions.compatLabel.<clé>`). */
export function compatibilityBand(percent: number): 'high' | 'good' | 'medium' | 'low' {
  if (percent >= 85) return 'high';
  if (percent >= 70) return 'good';
  if (percent >= 55) return 'medium';
  return 'low';
}

/**
 * Traduit les indices du dernier scan visage (0–100, plus bas = moins bon) en préoccupations
 * compatibles avec la base d'ingrédients, selon les mêmes seuils que le plan de routine visage.
 */
export function concernsFromFaceIndicators(indicators: ReadonlyArray<{ key: string; value: number }> | null | undefined): string[] {
  if (!indicators || !indicators.length) return [];
  const values = new Map<string, number>();
  for (const i of indicators) {
    if (i && typeof i.key === 'string' && typeof i.value === 'number' && Number.isFinite(i.value)) values.set(i.key, i.value);
  }
  const rules: Array<[string, number, string]> = [
    ['evenness', 58, 'pigmentation'],
    ['radiance', 58, 'dullness'],
    ['redness', 60, 'redness'],
    ['under_eye', 55, 'dark_circles'],
    ['texture', 58, 'texture'],
    ['pores', 58, 'pores'],
    ['oiliness', 58, 'oiliness'],
    ['hydration', 55, 'dryness'],
    ['barrier', 55, 'barrier'],
  ];
  const out: string[] = [];
  for (const [key, threshold, concern] of rules) {
    const v = values.get(key);
    if (v !== undefined && v < threshold && !out.includes(concern)) out.push(concern);
  }
  return out;
}

export interface FaceScanSummaryInput {
  indicators: ReadonlyArray<{ key: string; value: number }>;
  capturedAt?: string | null;
  overallIndex?: number | null;
}

export interface SuggestionReasonCode {
  code: 'step' | 'active' | 'score' | 'data_complete' | 'formula';
  key?: string;
  name?: string;
  functions?: string;
  compatibility?: number;
  safety?: number;
  effectiveness?: number;
  suitability?: number;
}

export interface ProductSuggestionCard {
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
  /** « Compatibilité % » calculée par les règles (0–100). */
  compatibility: number;
  compatibilityBand: 'high' | 'good' | 'medium' | 'low';
  grade: string;
  subscores: { safety: number; effectiveness: number; suitability: number };
  coverage: number;
  /** Facteurs explicatifs du score (deltas du moteur cosmétique), triés par impact décroissant. */
  factors: Array<{ axis: 'safety' | 'effectiveness' | 'suitability'; delta: number; label: string }>;
  /** « Pourquoi ce produit » en français (texte du moteur). */
  reasons: string[];
  /** Mêmes raisons sous forme de codes traduisibles côté interface. */
  reasonCodes: SuggestionReasonCode[];
  cautions: string[];
  matchedActives: string[];
  missingInfo: string[];
  frequency: string;
  inRoutine: boolean;
  offer: OfferView;
}

export interface SuggestedStep {
  key: string;
  step: SuggestionStep;
  period: SuggestionPeriod;
  order: number;
  category: ProductCategory;
  priority: 'essential' | 'optional';
  /** Nombre de produits du catalogue éligibles pour cette étape (avant limite maxPerStep). */
  eligibleCount: number;
  products: ProductSuggestionCard[];
}

export interface ExcludedCounts {
  allergen: number;
  avoid: number;
  pregnancy: number;
  sensitivity: number;
  budget: number;
  other: number;
}

export interface ProductSuggestionsResult {
  generatedAt: string;
  engineVersion: string;
  steps: SuggestedStep[];
  summary: {
    catalogCount: number;
    /** Produits du catalogue utilisables pour ce profil (toutes catégories confondues). */
    usableCount: number;
    /** Produits utilisables rattachés à l'une des 5 étapes (nettoyant, tonique, sérum, hydratant, SPF). */
    usableInStepsCount: number;
    /** Produits utilisables hors parcours en 5 étapes (contour des yeux, masques, autres). */
    usableOutsideStepsCount: number;
    /** Nombre de produits distincts affichés dans les cartes. */
    suggestedCount: number;
  };
  excluded: ExcludedProduct[];
  excludedCounts: ExcludedCounts;
  faceAnalysis: {
    used: boolean;
    capturedAt: string | null;
    derivedConcerns: string[];
    profileConcerns: string[];
  };
  routine: { productIds: string[]; stepProductIds: string[] };
  budget: {
    requestedMaxCad: number | null;
    applied: boolean;
    reason: 'not_requested' | 'offers_unavailable' | 'applied';
  };
  offers: {
    status: OffersFeedResult['status'];
    currency: 'CAD';
    anyAvailable: boolean;
    fetchedAt: string | null;
  };
  disclaimer: string;
  aiNote: string;
}

export interface ProductSuggestionsOptions {
  routine?: { amSteps?: RoutineLikeStep[]; pmSteps?: RoutineLikeStep[] } | null;
  routineProducts?: Array<{ productId: string; period: 'am' | 'pm' | 'both' }>;
  faceScan?: FaceScanSummaryInput | null;
  offersFeed?: OffersFeedResult | null;
  offersMap?: Map<string, ResolvedOffer>;
  /** Nombre maximum de cartes par étape (1 à 6, défaut 3). */
  maxPerStep?: number;
  /** Budget maximal par produit en CAD (appliqué seulement si des offres officielles existent). */
  budgetMaxCad?: number | null;
}

function firstSentence(text: string, max = 190): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const m = /^(.{20,}?[.!?])(\s|$)/.exec(clean);
  const s = m ? m[1] : clean;
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

function buildReasons(
  def: SuggestionStepDef,
  product: Product,
  analysis: CosmeticAnalysis,
  profile: AnalysisProfile,
): { reasons: string[]; codes: SuggestionReasonCode[] } {
  const reasons: string[] = [];
  const codes: SuggestionReasonCode[] = [];
  const concernSet = new Set(profile.concerns || []);
  const goalSet = new Set(profile.goals || []);
  const base = STEP_RATIONALE[def.key];
  if (base) {
    reasons.push(base);
    codes.push({ code: 'step', key: def.key });
  }

  // Actifs reconnus en lien direct avec les préoccupations / objectifs du profil.
  let linked = 0;
  for (const m of analysis.matched) {
    if (m.role !== 'benefit') continue;
    const info = findIngredient(m.canonical);
    if (!info) continue;
    const byConcern = (info.concerns || []).filter((c) => concernSet.has(c)).length;
    const byGoal = (info.goals || []).filter((g) => goalSet.has(g)).length;
    if (byConcern + byGoal === 0) continue;
    const name = info.displayName || info.inci;
    const benefit = info.benefits?.[0] || firstSentence(info.description);
    const fn = (info.functions || []).slice(0, 2).join(', ');
    reasons.push(`Contient ${name}${fn ? ` (${fn})` : ''} : ${benefit}`);
    codes.push({ code: 'active', name });
    linked += 1;
    if (linked >= 3) break;
  }
  if (linked === 0) {
    const fn = analysis.matched.find((m) => m.functions.length)?.functions.slice(0, 2).join(', ');
    if (fn) {
      reasons.push(`Formule compatible avec cette étape (${fn.toLowerCase()}).`);
      codes.push({ code: 'formula', functions: fn.toLowerCase() });
    }
  }
  reasons.push(
    `Score d’adéquation ${analysis.score}/100 (${analysis.grade}) : sécurité ${analysis.subscores.safety}, efficacité ${analysis.subscores.effectiveness}, adéquation ${analysis.subscores.suitability}.`,
  );
  codes.push({
    code: 'score',
    compatibility: analysis.score,
    safety: analysis.subscores.safety,
    effectiveness: analysis.subscores.effectiveness,
    suitability: analysis.subscores.suitability,
  });
  if (product.data_status === 'complete') {
    reasons.push('Fiche produit jugée complète (nom, marque, INCI, photo et catégorie renseignés).');
    codes.push({ code: 'data_complete' });
  }
  return { reasons, codes };
}

function topFactors(analysis: CosmeticAnalysis): ProductSuggestionCard['factors'] {
  return analysis.breakdown
    .filter((b) => b.delta !== 0)
    .slice()
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 4)
    .map((b) => ({ axis: b.axis, delta: b.delta, label: b.reason }));
}

/**
 * Construit les suggestions de produits par étape (matin puis soir) pour un profil donné.
 * Fonction pure et déterministe (hors horodatage) : réutilise evaluateProducts (reco-rules-v1).
 */
export function buildProductSuggestions(
  profile: AnalysisProfile,
  products: Product[],
  opts: ProductSuggestionsOptions = {},
): ProductSuggestionsResult {
  const generatedAt = new Date().toISOString();
  const maxPerStep = Math.max(1, Math.min(6, Math.trunc(opts.maxPerStep ?? 3)));

  // --- Analyse du visage : complète les préoccupations du profil ---
  const faceIndicators = opts.faceScan?.indicators || [];
  const derivedConcerns = concernsFromFaceIndicators(faceIndicators);
  const faceUsed = derivedConcerns.length > 0 || (!!opts.faceScan && faceIndicators.length > 0);
  const mergedProfile: AnalysisProfile = {
    ...profile,
    concerns: [...new Set([...(profile.concerns || []), ...derivedConcerns])],
  };

  // --- Éligibilité globale (allergènes, à éviter, grossesse/allaitement, interdits UE, sensibilité) ---
  const { candidates, excluded } = evaluateProducts(mergedProfile, products);

  // --- Routine actuelle : produits déjà ajoutés ou choisis par la routine générée ---
  const routineProductIds = new Set<string>((opts.routineProducts || []).map((rp) => rp.productId));
  const stepProductIds = new Set<string>();
  for (const s of [...(opts.routine?.amSteps || []), ...(opts.routine?.pmSteps || [])]) {
    if (s.productId) stepProductIds.add(s.productId);
  }
  const inRoutineIds = new Set<string>([...routineProductIds, ...stepProductIds]);

  // --- Offres officielles + budget ---
  const feed: OffersFeedResult = opts.offersFeed ?? { status: 'not_configured', offers: [], fetchedAt: null };
  const offersLookup = opts.offersMap ?? new Map(feed.offers.map((o) => [o.barcode, o]));
  const offerFor = (p: Product): OfferView => offerViewFor(p.barcode, feed, offersLookup);

  const requestedBudgetRaw = opts.budgetMaxCad;
  const requestedBudget =
    typeof requestedBudgetRaw === 'number' && Number.isFinite(requestedBudgetRaw) && requestedBudgetRaw > 0
      ? Math.min(10000, Math.round(requestedBudgetRaw * 100) / 100)
      : null;

  const budgetCandidateOfferReady =
    requestedBudget !== null && feed.status === 'ok' && candidates.some((c) => offerViewFor(c.product.barcode, feed, offersLookup).available);

  const budgetExcluded: ExcludedProduct[] = [];
  const budgetExcludeIds = new Set<string>();
  if (budgetCandidateOfferReady && requestedBudget !== null) {
    for (const c of candidates) {
      const view = offerFor(c.product);
      if (view.available && view.priceCad > requestedBudget) {
        budgetExcludeIds.add(c.product.id);
        budgetExcluded.push({
          productId: c.product.id,
          name: c.product.name,
          brand: c.product.brand,
          category: c.product.category,
          kind: 'budget',
          reasons: [`Prix officiel ${view.priceCad.toFixed(2)} $ CA supérieur au budget de ${requestedBudget.toFixed(2)} $ CA.`],
        });
      }
    }
  }
  const allExcluded: ExcludedProduct[] = [...excluded, ...budgetExcluded];
  const affordable = candidates.filter((c) => !budgetExcludeIds.has(c.product.id));

  // --- Construction des étapes ---
  const steps: SuggestedStep[] = SUGGESTION_STEPS.map((def) => {
    const pool = affordable
      .filter((c) => matchesStep(def, c))
      .sort((a, b) => b.rank - a.rank || a.product.name.localeCompare(b.product.name));
    const chosen = pool.slice(0, maxPerStep);
    const cards: ProductSuggestionCard[] = chosen.map(({ product, analysis }) => {
      const compatibility = computeCompatibility(analysis);
      const { reasons, codes } = buildReasons(def, product, analysis, mergedProfile);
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
        compatibility,
        compatibilityBand: compatibilityBand(compatibility),
        grade: analysis.grade,
        subscores: analysis.subscores,
        coverage: Math.round(analysis.coverage * 100) / 100,
        factors: topFactors(analysis),
        reasons,
        reasonCodes: codes,
        cautions: buildCautions(product, analysis),
        matchedActives: analysis.matched.filter((m) => m.role === 'benefit').slice(0, 5).map((m) => m.displayName),
        missingInfo: missingProductFields(product).map((m) => m.label),
        frequency: frequencyFor(def, analysis),
        inRoutine: inRoutineIds.has(product.id),
        offer: offerFor(product),
      };
    });
    return {
      key: def.key,
      step: def.step,
      period: def.period,
      order: def.order,
      category: def.category,
      priority: def.priority,
      eligibleCount: pool.length,
      products: cards,
    };
  });

  // --- Compteurs ---
  const excludedCounts: ExcludedCounts = { allergen: 0, avoid: 0, pregnancy: 0, sensitivity: 0, budget: 0, other: 0 };
  for (const e of allExcluded) excludedCounts[e.kind] += 1;

  const usableInSteps = candidates.filter((c) => STEP_CATEGORIES.has(c.product.category) && !budgetExcludeIds.has(c.product.id));
  const suggestedIds = new Set<string>();
  for (const s of steps) for (const p of s.products) suggestedIds.add(p.productId);
  const anyOffer = feed.status === 'ok' && steps.some((s) => s.products.some((p) => p.offer.available));

  const budget = {
    requestedMaxCad: requestedBudget,
    applied: budgetCandidateOfferReady,
    reason: (requestedBudget === null ? 'not_requested' : budgetCandidateOfferReady ? 'applied' : 'offers_unavailable') as
      | 'not_requested'
      | 'offers_unavailable'
      | 'applied',
  };

  return {
    generatedAt,
    engineVersion: PRODUCT_SUGGESTION_ENGINE_VERSION,
    steps,
    summary: {
      catalogCount: products.length,
      usableCount: candidates.length,
      usableInStepsCount: usableInSteps.length,
      usableOutsideStepsCount: Math.max(0, candidates.length - candidates.filter((c) => STEP_CATEGORIES.has(c.product.category)).length),
      suggestedCount: suggestedIds.size,
    },
    excluded: allExcluded,
    excludedCounts,
    faceAnalysis: {
      used: faceUsed,
      capturedAt: opts.faceScan?.capturedAt ?? null,
      derivedConcerns,
      profileConcerns: [...(profile.concerns || [])],
    },
    routine: { productIds: [...routineProductIds], stepProductIds: [...stepProductIds] },
    budget,
    offers: {
      status: feed.status,
      currency: 'CAD',
      anyAvailable: anyOffer,
      fetchedAt: feed.fetchedAt,
    },
    disclaimer: RECOMMENDATION_DISCLAIMER,
    aiNote: RECOMMENDATION_AI_NOTE,
  };
}

/** Normalise un code-barres produit pour la correspondance avec les offres (utile aux tests). */
export function productOfferKey(barcode: string | null | undefined): string {
  return normalizeOfferBarcode(barcode);
}
