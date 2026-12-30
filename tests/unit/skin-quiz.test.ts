import { describe, expect, it } from 'vitest';
import {
  EMPTY_QUIZ_ANSWERS, MAX_CONCERNS, MAX_GOALS, QUIZ_QUESTION_COUNT, QUIZ_STEPS,
  answersFromProfile, firstIncompleteStep, isQuizStepComplete, mergeQuizIntoProfile, profileSummaryLines,
  profileSummaryShort, quizStepHint, toggleLimited, type SkinProfileLike, type SkinQuizAnswers,
} from '@/lib/skin-quiz';

const existingProfile: SkinProfileLike = {
  skinType: 'dry',
  sensitivity: 'moderate',
  concerns: ['dryness'],
  goals: ['hydrate'],
  imperfections: ['tightness'],
  habits: ['sun_daily'],
  currentProducts: 'Nettoyant doux, SPF 50',
  preferences: ['fragrance_free'],
  knownAllergies: 'parfum',
  pregnancy: false,
  breastfeeding: false,
  avoidIngredients: 'huile de coco',
  notes: 'Notes existantes',
  consentAIAt: '2026-12-01T10:00:00.000Z',
  consentFaceAt: null,
};

const completeAnswers: SkinQuizAnswers = {
  skinType: 'oily',
  sensitivity: 'high',
  concerns: ['acne', 'pores'],
  goals: ['clarify', 'minimize_pores'],
  imperfections: ['blackheads'],
  habits: ['actives'],
  preferences: ['fragrance_free', 'light_texture'],
  pregnancy: false,
  breastfeeding: true,
  knownAllergies: ' nickel, parfum ',
  avoidIngredients: ' alcool denat. ',
};

describe('bilan peau express - étapes et validation', () => {
  it('comporte 6 questions, une par écran, avec les étapes requises et facultatives attendues', () => {
    expect(QUIZ_QUESTION_COUNT).toBe(6);
    expect(QUIZ_STEPS.map((s) => s.id)).toEqual(['skin-type', 'sensitivity', 'concerns', 'goals', 'habits', 'precautions']);
    expect(QUIZ_STEPS.filter((s) => !s.optional).map((s) => s.id)).toEqual(['skin-type', 'sensitivity', 'concerns', 'goals']);
  });

  it('exige un type de peau, une sensibilité, au moins une préoccupation et un objectif', () => {
    expect(isQuizStepComplete('skin-type', EMPTY_QUIZ_ANSWERS)).toBe(false);
    expect(isQuizStepComplete('sensitivity', EMPTY_QUIZ_ANSWERS)).toBe(false);
    expect(isQuizStepComplete('concerns', EMPTY_QUIZ_ANSWERS)).toBe(false);
    expect(isQuizStepComplete('goals', EMPTY_QUIZ_ANSWERS)).toBe(false);
    expect(isQuizStepComplete('habits', EMPTY_QUIZ_ANSWERS)).toBe(true);
    expect(isQuizStepComplete('precautions', EMPTY_QUIZ_ANSWERS)).toBe(true);
    expect(firstIncompleteStep(EMPTY_QUIZ_ANSWERS)).toBe(0);
    expect(firstIncompleteStep(completeAnswers)).toBe(-1);
    expect(quizStepHint('skin-type', EMPTY_QUIZ_ANSWERS)).toMatch(/type de peau/i);
    expect(quizStepHint('concerns', EMPTY_QUIZ_ANSWERS)).toMatch(/au moins une préoccupation/i);
    expect(quizStepHint('habits', EMPTY_QUIZ_ANSWERS)).toBeNull();
  });

  it('limite les préoccupations et objectifs à 4 et permet de désélectionner', () => {
    expect(MAX_CONCERNS).toBe(4);
    expect(MAX_GOALS).toBe(4);
    let list: string[] = [];
    for (const id of ['acne', 'pores', 'dryness', 'redness', 'dullness']) list = toggleLimited(list, id, MAX_CONCERNS);
    expect(list).toEqual(['acne', 'pores', 'dryness', 'redness']);
    expect(toggleLimited(list, 'dullness', MAX_CONCERNS)).toEqual(list);
    expect(toggleLimited(list, 'pores', MAX_CONCERNS)).toEqual(['acne', 'dryness', 'redness']);
    expect(isQuizStepComplete('concerns', { ...EMPTY_QUIZ_ANSWERS, concerns: list })).toBe(true);
  });

  it('préremplit le bilan depuis le profil existant, ou avec des valeurs vides', () => {
    expect(answersFromProfile(null)).toEqual(EMPTY_QUIZ_ANSWERS);
    const a = answersFromProfile(existingProfile);
    expect(a.skinType).toBe('dry');
    expect(a.sensitivity).toBe('moderate');
    expect(a.concerns).toEqual(['dryness']);
    expect(a.knownAllergies).toBe('parfum');
    expect(a).not.toBe(EMPTY_QUIZ_ANSWERS);
    // copie défensive des tableaux
    a.concerns.push('acne');
    expect(existingProfile.concerns).toEqual(['dryness']);
  });
});

describe('bilan peau express - enregistrement dans le profil', () => {
  it('applique les réponses du bilan et préserve produits actuels, notes et consentements existants', () => {
    const payload = mergeQuizIntoProfile(existingProfile, completeAnswers);
    expect(payload.skinType).toBe('oily');
    expect(payload.sensitivity).toBe('high');
    expect(payload.concerns).toEqual(['acne', 'pores']);
    expect(payload.goals).toEqual(['clarify', 'minimize_pores']);
    expect(payload.imperfections).toEqual(['blackheads']);
    expect(payload.habits).toEqual(['actives']);
    expect(payload.preferences).toEqual(['fragrance_free', 'light_texture']);
    expect(payload.pregnancy).toBe(false);
    expect(payload.breastfeeding).toBe(true);
    expect(payload.knownAllergies).toBe('nickel, parfum');
    expect(payload.avoidIngredients).toBe('alcool denat.');
    expect(payload.currentProducts).toBe('Nettoyant doux, SPF 50');
    expect(payload.notes).toBe('Notes existantes');
    expect(payload.consentAI).toBe(true);
    expect(payload.consentFace).toBe(false);
  });

  it('sans profil existant, ne renvoie pas de consentement et applique des valeurs par défaut sûres', () => {
    const payload = mergeQuizIntoProfile(null, { ...completeAnswers, goals: [] });
    expect(payload.skinType).toBe('oily');
    expect(payload.sensitivity).toBe('high');
    expect(payload.goals).toEqual([]);
    expect(payload.currentProducts).toBe('');
    expect(payload.notes).toBe('');
    expect('consentAI' in payload).toBe(false);
    expect('consentFace' in payload).toBe(false);
    const fallback = mergeQuizIntoProfile(null, EMPTY_QUIZ_ANSWERS);
    expect(fallback.skinType).toBe('normal');
    expect(fallback.sensitivity).toBe('moderate');
  });

  it('produit un résumé lisible du profil (badge et écran de revue)', () => {
    expect(profileSummaryShort(existingProfile)).toBe('Peau sèche · sensibilité modérée · Hydratation');
    expect(profileSummaryShort(null)).toBe('');
    const lines = profileSummaryLines(existingProfile);
    expect(lines[0]).toContain('Peau sèche');
    expect(lines.join(' — ')).toContain('Préoccupations : Hydratation');
    expect(lines.join(' — ')).toContain('Préférences : Sans parfum');
    const linesPregnant = profileSummaryLines({ ...existingProfile, pregnancy: true, breastfeeding: true });
    expect(linesPregnant).toContain('Grossesse et allaitement signalés');
  });
});
