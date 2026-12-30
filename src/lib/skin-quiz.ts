// Bilan peau express : logique pure du questionnaire guidé (inspiré des parcours
// d'entretien cutané type Lovi et du bilan de peau Perfect Corp AI Skin Analysis).
// Les réponses alimentent le profil de peau existant (`skin_profiles`) sans nouveau
// schéma serveur, puis l'analyse cosmétique les utilise pour la sécurité et l'adéquation.
import {
  CONCERNS,
  GOALS,
  HABIT_OPTIONS,
  IMPERFECTIONS,
  PRODUCT_PREFERENCES,
  SENSITIVITY_LEVELS,
  SKIN_TYPES,
} from './constants';

export type QuizSkinType = 'dry' | 'oily' | 'combination' | 'normal';
export type QuizSensitivity = 'low' | 'moderate' | 'high';

export interface SkinQuizAnswers {
  skinType: QuizSkinType | null;
  sensitivity: QuizSensitivity | null;
  concerns: string[];
  goals: string[];
  imperfections: string[];
  habits: string[];
  preferences: string[];
  pregnancy: boolean;
  breastfeeding: boolean;
  knownAllergies: string;
  avoidIngredients: string;
}

/** Sous-ensemble du profil serveur (GET /api/profile) utile au quiz et au résumé. */
export interface SkinProfileLike {
  skinType: QuizSkinType;
  sensitivity: QuizSensitivity;
  concerns: string[];
  goals: string[];
  imperfections: string[];
  habits: string[];
  currentProducts: string;
  preferences: string[];
  knownAllergies: string;
  pregnancy: boolean;
  breastfeeding: boolean;
  avoidIngredients: string;
  notes: string;
  consentAIAt?: string | null;
  consentFaceAt?: string | null;
}

/** Corps envoyé à PUT /api/profile (profil complet : le serveur remplace les champs). */
export interface SkinProfilePayload {
  skinType: QuizSkinType;
  sensitivity: QuizSensitivity;
  concerns: string[];
  goals: string[];
  imperfections: string[];
  habits: string[];
  currentProducts: string;
  preferences: string[];
  knownAllergies: string;
  pregnancy: boolean;
  breastfeeding: boolean;
  avoidIngredients: string;
  notes: string;
  consentAI?: boolean;
  consentFace?: boolean;
}

export const MAX_CONCERNS = 4;
export const MAX_GOALS = 4;
export const MAX_IMPERFECTIONS = 5;

export const EMPTY_QUIZ_ANSWERS: SkinQuizAnswers = {
  skinType: null,
  sensitivity: null,
  concerns: [],
  goals: [],
  imperfections: [],
  habits: [],
  preferences: [],
  pregnancy: false,
  breastfeeding: false,
  knownAllergies: '',
  avoidIngredients: '',
};

export type QuizStepId =
  | 'skin-type'
  | 'sensitivity'
  | 'concerns'
  | 'goals'
  | 'habits'
  | 'precautions';

export interface QuizStep {
  id: QuizStepId;
  title: string;
  question: string;
  help: string;
  optional: boolean;
}

export const QUIZ_STEPS: readonly QuizStep[] = [
  {
    id: 'skin-type',
    title: 'Votre peau au quotidien',
    question: 'Après le nettoyage, votre peau est plutôt…',
    help: 'Répondez selon ce que vous ressentez le plus souvent, pas seulement aujourd’hui.',
    optional: false,
  },
  {
    id: 'sensitivity',
    title: 'Tolérance de votre peau',
    question: 'Votre peau réagit-elle facilement aux produits ?',
    help: 'Une peau réactive demande des formules plus simples et sans parfum.',
    optional: false,
  },
  {
    id: 'concerns',
    title: 'Vos préoccupations',
    question: 'Qu’est-ce qui vous gêne le plus en ce moment ?',
    help: `Choisissez 1 à ${MAX_CONCERNS} préoccupations principales (${MAX_CONCERNS} maximum).`,
    optional: false,
  },
  {
    id: 'goals',
    title: 'Vos objectifs',
    question: 'Quel résultat attendez-vous de votre routine ?',
    help: `Choisissez 1 à ${MAX_GOALS} objectifs (${MAX_GOALS} maximum).`,
    optional: false,
  },
  {
    id: 'habits',
    title: 'Habitudes et préférences',
    question: 'Comment vivez-vous votre routine aujourd’hui ?',
    help: 'Vos habitudes nuancent les conseils ; vos préférences filtrent textures et formules. Vous pouvez passer cette étape.',
    optional: true,
  },
  {
    id: 'precautions',
    title: 'Précautions et sécurité',
    question: 'Y a-t-il des points à prendre en compte pour votre sécurité ?',
    help: 'Ces informations servent uniquement à écarter les ingrédients inadaptés. Elles ne sont jamais utilisées à des fins publicitaires.',
    optional: true,
  },
];

export const QUIZ_QUESTION_COUNT = QUIZ_STEPS.length;

/** Réponses initiales : profil existant s'il y en a un, sinon valeurs vides. */
export function answersFromProfile(profile: SkinProfileLike | null | undefined): SkinQuizAnswers {
  if (!profile) return { ...EMPTY_QUIZ_ANSWERS };
  return {
    skinType: profile.skinType || null,
    sensitivity: profile.sensitivity || null,
    concerns: [...(profile.concerns || [])],
    goals: [...(profile.goals || [])],
    imperfections: [...(profile.imperfections || [])],
    habits: [...(profile.habits || [])],
    preferences: [...(profile.preferences || [])],
    pregnancy: !!profile.pregnancy,
    breastfeeding: !!profile.breastfeeding,
    knownAllergies: profile.knownAllergies || '',
    avoidIngredients: profile.avoidIngredients || '',
  };
}

/** Ajoute/retire une valeur dans une liste à choix multiples, dans la limite de `max`. */
export function toggleLimited(list: readonly string[], id: string, max: number): string[] {
  if (list.includes(id)) return list.filter((x) => x !== id);
  if (list.length >= max) return [...list];
  return [...list, id];
}

/** Étape valide ? (les étapes facultatives le sont toujours ; les champs requis ont un défaut sûr.) */
export function isQuizStepComplete(step: QuizStepId, a: SkinQuizAnswers): boolean {
  switch (step) {
    case 'skin-type':
      return a.skinType !== null;
    case 'sensitivity':
      return a.sensitivity !== null;
    case 'concerns':
      return a.concerns.length >= 1 && a.concerns.length <= MAX_CONCERNS;
    case 'goals':
      return a.goals.length >= 1 && a.goals.length <= MAX_GOALS;
    case 'habits':
    case 'precautions':
      return true;
  }
}

/** Message affiché quand l'utilisateur tente de continuer sans répondre à une étape requise. */
export function quizStepHint(step: QuizStepId, a: SkinQuizAnswers): string | null {
  if (isQuizStepComplete(step, a)) return null;
  switch (step) {
    case 'skin-type':
      return 'Choisissez le type de peau qui vous ressemble le plus.';
    case 'sensitivity':
      return 'Indiquez la sensibilité de votre peau.';
    case 'concerns':
      return 'Choisissez au moins une préoccupation.';
    case 'goals':
      return 'Choisissez au moins un objectif.';
    default:
      return null;
  }
}

/** Premier écran incomplet, ou -1 si le questionnaire peut être enregistré. */
export function firstIncompleteStep(a: SkinQuizAnswers): number {
  return QUIZ_STEPS.findIndex((s) => !isQuizStepComplete(s.id, a));
}

export function labelFor(list: readonly { id: string; label: string }[], id: string | null | undefined): string {
  if (!id) return '';
  return list.find((x) => x.id === id)?.label || id;
}

function shortLabelFor(list: readonly { id: string; label: string; short?: string }[], id: string): string {
  const item = list.find((x) => x.id === id);
  return item ? item.short || item.label : id;
}

/** Résumé lisible du profil (barre « Profil pris en compte » et écran de revue du bilan). */
export function profileSummaryLines(profile: Pick<SkinProfileLike, 'skinType' | 'sensitivity' | 'concerns' | 'goals' | 'preferences' | 'pregnancy' | 'breastfeeding'>): string[] {
  const lines: string[] = [];
  lines.push(`Peau ${labelFor(SKIN_TYPES, profile.skinType).toLowerCase()} · sensibilité ${labelFor(SENSITIVITY_LEVELS, profile.sensitivity).toLowerCase()}`);
  if (profile.concerns?.length) lines.push(`Préoccupations : ${profile.concerns.map((c) => shortLabelFor(CONCERNS, c)).join(', ')}`);
  if (profile.goals?.length) lines.push(`Objectifs : ${profile.goals.map((g) => labelFor(GOALS, g)).join(', ')}`);
  if (profile.preferences?.length) lines.push(`Préférences : ${profile.preferences.map((p) => labelFor(PRODUCT_PREFERENCES, p)).join(', ')}`);
  if (profile.pregnancy || profile.breastfeeding) {
    lines.push(profile.pregnancy && profile.breastfeeding ? 'Grossesse et allaitement signalés' : profile.pregnancy ? 'Grossesse signalée' : 'Allaitement signalé');
  }
  return lines;
}

/** Résumé compact sur une ligne (badge / barre de profil). */
export function profileSummaryShort(profile: Pick<SkinProfileLike, 'skinType' | 'sensitivity' | 'concerns'> | null | undefined): string {
  if (!profile) return '';
  const parts = [
    `Peau ${labelFor(SKIN_TYPES, profile.skinType).toLowerCase()}`,
    `sensibilité ${labelFor(SENSITIVITY_LEVELS, profile.sensitivity).toLowerCase()}`,
  ];
  if (profile.concerns?.length) parts.push(profile.concerns.slice(0, 3).map((c) => shortLabelFor(CONCERNS, c)).join(', '));
  return parts.join(' · ');
}

/**
 * Construit le profil complet à enregistrer : les réponses du bilan écrasent les champs
 * correspondants, le reste du profil existant (produits actuels, notes, consentements
 * déjà accordés) est préservé. Sans profil existant, les champs requis ont une valeur par défaut.
 */
export function mergeQuizIntoProfile(existing: SkinProfileLike | null | undefined, answers: SkinQuizAnswers): SkinProfilePayload {
  const payload: SkinProfilePayload = {
    skinType: answers.skinType || existing?.skinType || 'normal',
    sensitivity: answers.sensitivity || existing?.sensitivity || 'moderate',
    concerns: [...answers.concerns],
    goals: answers.goals.length ? [...answers.goals] : [...(existing?.goals || [])],
    imperfections: [...answers.imperfections],
    habits: [...answers.habits],
    currentProducts: existing?.currentProducts || '',
    preferences: [...answers.preferences],
    knownAllergies: answers.knownAllergies.trim(),
    pregnancy: !!answers.pregnancy,
    breastfeeding: !!answers.breastfeeding,
    avoidIngredients: answers.avoidIngredients.trim(),
    notes: existing?.notes || '',
  };
  if (existing) {
    // Les consentements sont conservés tels quels (le serveur ne les révoque pas si on les renvoie à l'identique).
    payload.consentAI = !!existing.consentAIAt;
    payload.consentFace = !!existing.consentFaceAt;
  }
  return payload;
}

/** Options d'affichage des listes du questionnaire (réexport pour le composant). */
export const QUIZ_OPTION_LISTS = {
  skinTypes: SKIN_TYPES,
  sensitivity: SENSITIVITY_LEVELS,
  concerns: CONCERNS,
  goals: GOALS,
  imperfections: IMPERFECTIONS,
  habits: HABIT_OPTIONS,
  preferences: PRODUCT_PREFERENCES,
} as const;
