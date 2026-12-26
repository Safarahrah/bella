import { queryOne } from './db';
import type { CosmeticProfile } from './engine/cosmetic';

export interface Profile {
  skinType: 'dry' | 'oily' | 'combination' | 'normal';
  sensitivity: 'low' | 'moderate' | 'high';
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
  consentAIAt: string | null;
  consentFaceAt: string | null;
  updatedAt?: string;
}

export const DEFAULT_PROFILE: Profile = {
  skinType: 'normal',
  sensitivity: 'moderate',
  concerns: [],
  goals: ['hydrate', 'protect'],
  imperfections: [],
  habits: [],
  currentProducts: '',
  preferences: [],
  knownAllergies: '',
  pregnancy: false,
  breastfeeding: false,
  avoidIngredients: '',
  notes: '',
  consentAIAt: null,
  consentFaceAt: null,
};

interface ProfileRow {
  skin_type: Profile['skinType'];
  sensitivity: Profile['sensitivity'];
  concerns: string[];
  goals: string[];
  imperfections: string[];
  habits: unknown;
  current_products: string;
  preferences: unknown;
  known_allergies: string[];
  pregnancy: boolean;
  breastfeeding: boolean;
  avoid_ingredients: string[];
  notes: string;
  consent_ai_at: string | null;
  consent_face_at: string | null;
  updated_at: string;
}

const asStringArray = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export async function getProfile(userId: string): Promise<Profile | null> {
  const row = await queryOne<ProfileRow>('SELECT * FROM skin_profiles WHERE user_id = $1', [userId]);
  if (!row) return null;
  return {
    skinType: row.skin_type,
    sensitivity: row.sensitivity,
    concerns: row.concerns || [],
    goals: row.goals || [],
    imperfections: row.imperfections || [],
    habits: asStringArray(row.habits),
    currentProducts: row.current_products || '',
    preferences: asStringArray(row.preferences),
    knownAllergies: (row.known_allergies || []).join(', '),
    pregnancy: row.pregnancy,
    breastfeeding: row.breastfeeding,
    avoidIngredients: (row.avoid_ingredients || []).join(', '),
    notes: row.notes || '',
    consentAIAt: row.consent_ai_at,
    consentFaceAt: row.consent_face_at,
    updatedAt: row.updated_at,
  };
}

export async function getProfileOrDefault(userId: string): Promise<Profile> {
  return (await getProfile(userId)) || DEFAULT_PROFILE;
}

export function toCosmeticProfile(p: Profile): CosmeticProfile {
  return {
    skinType: p.skinType,
    sensitivity: p.sensitivity,
    concerns: p.concerns,
    goals: p.goals,
    imperfections: p.imperfections,
    preferences: p.preferences,
    knownAllergies: p.knownAllergies,
    pregnancy: p.pregnancy,
    breastfeeding: p.breastfeeding,
    avoidIngredients: p.avoidIngredients,
  };
}

export function profileLabel(p: Profile): string {
  const skin = { dry: 'peau sèche', oily: 'peau grasse', combination: 'peau mixte', normal: 'peau normale' }[p.skinType];
  const sens = { low: 'sensibilité faible', moderate: 'sensibilité modérée', high: 'peau sensible' }[p.sensitivity];
  return `${skin}, ${sens}`;
}

/** Texte de profil compact destiné au prompt de l'assistant IA. */
export function profilePromptSummary(p: Profile): string {
  const parts = [
    `Type de peau : ${p.skinType}`,
    `Sensibilité : ${p.sensitivity}`,
    `Préoccupations : ${p.concerns.length ? p.concerns.join(', ') : 'aucune renseignée'}`,
    `Objectifs : ${p.goals.length ? p.goals.join(', ') : 'aucun renseigné'}`,
    `Imperfections : ${p.imperfections.length ? p.imperfections.join(', ') : 'aucune'}`,
    `Habitudes : ${p.habits.length ? p.habits.join(', ') : 'non renseignées'}`,
    `Préférences : ${p.preferences.length ? p.preferences.join(', ') : 'aucune'}`,
    `Grossesse : ${p.pregnancy ? 'oui' : 'non'} ; allaitement : ${p.breastfeeding ? 'oui' : 'non'}`,
    `Allergies connues : ${p.knownAllergies || 'aucune renseignée'}`,
    `Ingrédients à éviter : ${p.avoidIngredients || 'aucun'}`,
  ];
  if (p.currentProducts) parts.push(`Produits actuels : ${p.currentProducts.slice(0, 500)}`);
  if (p.notes) parts.push(`Notes : ${p.notes.slice(0, 500)}`);
  return parts.join('\n');
}
