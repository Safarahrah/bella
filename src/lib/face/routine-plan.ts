// Plan de routine cosmétique personnalisé : combine les indices du scan visage et le bilan peau.
// Repères consultés avec REA (Edge headless / CDP) :
//  - AAD « 10 skin care secrets for healthier-looking skin » (SPF 30+ quotidien, nettoyage doux,
//    pas de gommage agressif, produits adaptés au type de peau, consulter un dermatologue) ;
//  - AAD « Face washing 101 » (nettoyant doux sans alcool, eau tiède, bout des doigts, 2 fois/jour) ;
//  - AAD « Acné : diagnostic et traitement » et NHS « Acné » (6 à 8 semaines avant de juger,
//    consulter si sévère, douloureux, soudain, infecté ou persistant) ;
//  - Lovi (routine matin/soir/semaine par type de peau et score d'adéquation) et Perfect Corp
//    AI Skin Analysis (bilan de peau avant recommandations).
// Ce module est cosmétique uniquement : aucun diagnostic, aucune prescription, aucune marque.
import type { CosmeticProfile } from '@/lib/engine/cosmetic';

export type RoutineSkinType = 'dry' | 'oily' | 'combination' | 'normal';
export type RoutineSensitivity = 'low' | 'moderate' | 'high';

/** Sous-ensemble du profil de peau (GET /api/profile) utile au plan de routine. */
export interface RoutineProfile {
  skinType: RoutineSkinType;
  sensitivity: RoutineSensitivity;
  concerns: string[];
  goals: string[];
  preferences: string[];
  knownAllergies: string;
  pregnancy: boolean;
  breastfeeding: boolean;
  avoidIngredients: string;
  imperfections?: string[];
  habits?: string[];
}

export type RoutineProfileInput = Partial<RoutineProfile> & Pick<RoutineProfile, 'skinType' | 'sensitivity'>;

export const DEFAULT_ROUTINE_PROFILE: RoutineProfile = {
  skinType: 'normal',
  sensitivity: 'moderate',
  concerns: [],
  goals: [],
  preferences: [],
  knownAllergies: '',
  pregnancy: false,
  breastfeeding: false,
  avoidIngredients: '',
  imperfections: [],
  habits: [],
};

export interface RoutineIndicator {
  key: string;
  label: string;
  value: number;
}

export interface RoutinePlanInput {
  indicators: readonly RoutineIndicator[];
  overallIndex?: number;
  /** Profil enregistré, ou null/absent si le compte n'a pas encore de bilan peau. */
  profile?: RoutineProfileInput | null;
}

export interface RoutineStep {
  key: string;
  title: string;
  detail: string;
}

export interface IngredientNote {
  ingredient: string;
  reason: string;
}

export interface FocusArea {
  key: string;
  label: string;
  value: number;
}

export interface RoutineFollowUp {
  title: string;
  points: string[];
}

export interface DermatologistAdvice {
  recommended: boolean;
  reasons: string[];
  message: string;
  redFlags: string[];
}

export interface RoutinePlan {
  profileUsed: boolean;
  profileSummary: string;
  headline: string;
  focusAreas: FocusArea[];
  morning: RoutineStep[];
  evening: RoutineStep[];
  weekly: RoutineStep[];
  favor: IngredientNote[];
  avoid: IngredientNote[];
  precautions: string[];
  followUp: RoutineFollowUp;
  dermatologist: DermatologistAdvice;
  disclaimer: string;
  sources: string[];
}

const SKIN_LABEL: Record<RoutineSkinType, string> = {
  dry: 'Peau sèche',
  oily: 'Peau grasse',
  combination: 'Peau mixte',
  normal: 'Peau normale',
};

const SENSITIVITY_LABEL: Record<RoutineSensitivity, string> = {
  low: 'sensibilité faible',
  moderate: 'sensibilité modérée',
  high: 'sensibilité élevée',
};

export const ROUTINE_DISCLAIMER =
  'Plan de routine cosmétique, indicatif et personnalisé à partir de votre photo et de votre bilan peau. Il ne pose aucun diagnostic, ne remplace ni un avis médical ni une prescription, et ne recommande aucune marque ni aucun achat.';

export const ROUTINE_SOURCES = [
  'AAD — 10 skin care secrets for healthier-looking skin (mise à jour 29/10/2024)',
  'AAD — Face washing 101',
  'AAD — Acné : diagnostic et traitement (6 à 8 semaines avant de juger)',
  'NHS — Acné : quand consulter un professionnel de santé',
  'Lovi — routine par type de peau et score d’adéquation au profil',
  'Perfect Corp — AI Skin Analysis (bilan de peau avant recommandations)',
];

function normalizeProfile(profile: RoutineProfileInput | null | undefined): RoutineProfile {
  if (!profile) return DEFAULT_ROUTINE_PROFILE;
  return {
    skinType: profile.skinType || 'normal',
    sensitivity: profile.sensitivity || 'moderate',
    concerns: Array.isArray(profile.concerns) ? profile.concerns : [],
    goals: Array.isArray(profile.goals) ? profile.goals : [],
    preferences: Array.isArray(profile.preferences) ? profile.preferences : [],
    knownAllergies: (profile.knownAllergies || '').trim(),
    pregnancy: !!profile.pregnancy,
    breastfeeding: !!profile.breastfeeding,
    avoidIngredients: (profile.avoidIngredients || '').trim(),
    imperfections: Array.isArray(profile.imperfections) ? profile.imperfections : [],
    habits: Array.isArray(profile.habits) ? profile.habits : [],
  };
}

/** Découpe un texte libre d'allergies / ingrédients à éviter en étiquettes courtes et uniques. */
export function splitDeclaredTokens(text: string | null | undefined): string[] {
  if (!text) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[,;\n/]+/)) {
    const token = raw.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (token.length < 2) continue;
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(token);
    if (out.length >= 12) break;
  }
  return out;
}

/** Construit le plan de routine. Fonction pure et déterministe. */
export function buildRoutinePlan(input: RoutinePlanInput): RoutinePlan {
  const profileUsed = !!input.profile;
  const p = normalizeProfile(input.profile);
  const indicators = input.indicators || [];
  const values = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const i of indicators) {
    values.set(i.key, i.value);
    labels.set(i.key, i.label);
  }
  const val = (key: string): number | null => (values.has(key) ? (values.get(key) as number) : null);
  const low = (key: string, threshold: number): boolean => {
    const v = val(key);
    return v !== null && v < threshold;
  };
  const has = (...ids: string[]): boolean => ids.some((id) => p.concerns.includes(id) || p.goals.includes(id) || (p.imperfections || []).includes(id));

  const allergyTokens = splitDeclaredTokens(p.knownAllergies);
  const avoidTokens = splitDeclaredTokens(p.avoidIngredients);
  const declaredAll = [...allergyTokens, ...avoidTokens];
  const pregnancy = p.pregnancy;
  const breastfeeding = p.breastfeeding;
  const pregnantOrNursing = pregnancy || breastfeeding;

  const sensitive = p.sensitivity === 'high' || has('redness', 'barrier') || low('redness', 55) || low('barrier', 55);
  const barrierLow = p.skinType === 'dry' || has('dryness', 'barrier') || low('barrier', 55) || low('hydration', 55);
  const oily = p.skinType === 'oily' || p.skinType === 'combination' || has('acne', 'pores', 'oiliness') || low('oiliness', 58) || low('pores', 58);
  const acneFocus = has('acne', 'pores', 'texture') || p.goals.includes('clarify') || p.goals.includes('minimize_pores') || low('pores', 60) || low('oiliness', 60);
  const brightFocus = has('pigmentation', 'dullness') || p.goals.includes('brighten') || low('radiance', 58) || low('evenness', 58);
  const ageFocus = has('fine_lines') || p.goals.includes('anti_age');
  const rednessFocus = has('redness') || low('redness', 60);
  const underEyeFocus = has('dark_circles') || low('under_eye', 55);
  const fragranceDeclared = declaredAll.some((t) => /parfum|fragrance|essentielle/i.test(t));
  const fragranceFree = p.preferences.includes('fragrance_free') || sensitive || fragranceDeclared;
  const shortRoutine = p.preferences.includes('short_routine');
  const richTexture = p.preferences.includes('rich_texture') || p.skinType === 'dry';
  const lightTexture = p.preferences.includes('light_texture') || p.skinType === 'oily';
  const verySensitive = p.sensitivity === 'high' || low('redness', 48) || low('barrier', 48);
  const usesActives = (p.habits || []).includes('actives');
  const smoker = (p.habits || []).includes('smoker');

  // ---------- Zones d'attention (indices les plus bas) ----------
  const focusAreas: FocusArea[] = indicators
    .filter((i) => i.value < 62)
    .slice()
    .sort((a, b) => a.value - b.value)
    .slice(0, 3)
    .map((i) => ({ key: i.key, label: i.label, value: i.value }));

  // ---------- Matin ----------
  const morning: RoutineStep[] = [];
  if (p.skinType === 'oily' || p.skinType === 'combination') {
    morning.push({
      key: 'am-cleanse',
      title: 'Nettoyage doux',
      detail: 'Gel nettoyant doux non desséchant, sans alcool, à l’eau tiède et du bout des doigts (sans gant ni brosse). Si la peau est inconfortable le matin, un simple rinçage à l’eau tiède suffit.',
    });
  } else if (p.skinType === 'dry' || sensitive) {
    morning.push({
      key: 'am-cleanse',
      title: 'Nettoyage tout en douceur',
      detail: 'Lait ou nettoyant crémeux non moussant, à l’eau tiède et du bout des doigts, puis séchage en tapotant. Pas de gommage ni d’eau chaude.',
    });
  } else {
    morning.push({
      key: 'am-cleanse',
      title: 'Nettoyage doux',
      detail: 'Nettoyant non abrasif sans alcool, à l’eau tiède et du bout des doigts, pour retirer la transpiration et les résidus de la nuit.',
    });
  }

  let amSerum: string;
  if (brightFocus && !sensitive) {
    amSerum = 'Sérum antioxydant (vitamine C stabilisée ou dérivé doux) sur peau propre, en évitant le contour des yeux, puis crème hydratante.';
  } else if (brightFocus && sensitive) {
    amSerum = 'Dérivé doux de vitamine C ou niacinamide 2–5 %, seul actif du matin, pour un éclat progressif sans froisser la peau.';
  } else if (acneFocus || oily) {
    amSerum = 'Niacinamide 2–5 % (ou zinc PCA) pour aider à réguler la brillance et soutenir la barrière.';
  } else if (rednessFocus || barrierLow) {
    amSerum = 'Sérum apaisant et hydratant (panthénol, centella, acide hyaluronique, glycérine) pour conforter la peau.';
  } else {
    amSerum = 'Sérum hydratant simple (acide hyaluronique ou glycérine) si la peau tiraille ; sinon, passez directement à la crème.';
  }
  if (shortRoutine) amSerum += ' Routine courte : ce sérum peut être fusionné avec la crème hydratante.';
  morning.push({ key: 'am-serum', title: 'Sérum ou soin ciblé', detail: amSerum });

  let amMoisture: string;
  if (richTexture) {
    amMoisture = 'Crème riche en céramides, glycérine, squalane ou panthénol, appliquée sur peau légèrement humide pour retenir l’eau.';
  } else if (lightTexture || oily) {
    amMoisture = 'Fluide ou gel-crème hydratant non comédogène (glycérine, acide hyaluronique, niacinamide), texture légère et non grasse.';
  } else {
    amMoisture = 'Crème hydratante adaptée à votre peau (céramides, glycérine, acide hyaluronique), sans parfum si la peau est réactive.';
  }
  if (fragranceFree) amMoisture += ' Choisissez une formule sans parfum.';
  morning.push({ key: 'am-moisturize', title: 'Hydratation', detail: amMoisture });

  morning.push({
    key: 'am-spf',
    title: 'Protection solaire quotidienne',
    detail: pregnantOrNursing
      ? 'Chaque matin, même par temps couvert : SPF 30 minimum à large spectre (idéalement formule sans parfum, filtres minéraux ou adaptés), et renouvelez toutes les 2 h en extérieur. Pendant la grossesse/allaitement, demandez conseil à votre médecin ou sage-femme pour le choix du filtre.'
      : fragranceFree
        ? 'Chaque matin, même par temps couvert : SPF 30 minimum à large spectre, sans parfum si la peau est réactive ; renouvelez toutes les 2 h en extérieur.'
        : 'Chaque matin, même par temps couvert : SPF 30 minimum à large spectre, résistant à l’eau si vous transpérez ; renouvelez toutes les 2 h en extérieur.',
  });

  // ---------- Soir ----------
  const evening: RoutineStep[] = [];
  evening.push({
    key: 'pm-cleanse',
    title: 'Nettoyage du soir',
    detail: 'Retirez le maquillage et la protection solaire (huile ou lait démaquillant doux puis nettoyant habituel, ou un seul nettoyant doux si vous ne portez rien), toujours à l’eau tiède et sans frotter. Après forte transpiration, nettoyez dès que possible.',
  });

  let nightActive: string;
  if (pregnantOrNursing) {
    if (acneFocus || rednessFocus || brightFocus) {
      nightActive = 'Actif unique à privilégier : acide azélaïque (10–15 %) ou niacinamide 2–5 %, souvent considérés comme compatibles pendant la grossesse et l’allaitement — validez toutefois avec votre médecin ou sage-femme. Pas de rétinoïdes, pas d’acides forts (AHA/BHA concentrés, peelings) ni d’huiles essentielles sans avis médical.';
    } else {
      nightActive = 'Pas d’actif fort nécessaire ce soir : sérum hydratant (acide hyaluronique, panthénol) ou niacinamide. Pendant la grossesse/l’allaitement, évitez les rétinoïdes et les exfoliants concentrés sans avis médical.';
    }
  } else if (verySensitive || barrierLow) {
    nightActive = 'Commencez par un seul actif doux (niacinamide 2–5 % ou acide azélaïque), 1 soir sur 3 pendant 2 semaines, toujours suivi d’une crème barrière. Pas de rétinoïde ni d’acide exfoliant tant que la peau n’est pas confortable, et jamais deux actifs forts le même soir.';
  } else if (ageFocus) {
    nightActive = 'Rétinol ou rétinaldehyde (0,1–0,3 % pour débuter), 2 soirs par semaine pendant 4 semaines, puis 3 soirs si la peau tolère. Appliquez une crème hydratante avant ou après pour tamponner l’irritation ; jamais le même soir qu’un exfoliant. SPF 30+ indispensable le matin.';
  } else if (acneFocus) {
    nightActive = 'Acide salicylique (BHA 0,5–2 %) ou acide azélaïque en soin local, 2 à 3 soirs par semaine maximum (1 soir sur 2 au début). Évitez le contour des yeux et les zones qui pèlent.';
  } else if (brightFocus) {
    nightActive = 'Niacinamide 2–5 % ou acide azélaïque le soir ; gardez la vitamine C pour le matin pour ne pas cumuler les actifs.';
  } else {
    nightActive = 'Pas d’actif fort nécessaire : sérum hydratant (acide hyaluronique) ou niacinamide pour maintenir le confort.';
  }
  if (usesActives) {
    nightActive += ' Vous utilisez déjà des actifs : n’en ajoutez qu’un seul à la fois et observez la tolérance au moins 2 semaines.';
  }
  evening.push({ key: 'pm-active', title: 'Soin actif selon l’objectif', detail: nightActive });

  let pmRepair: string;
  if (p.skinType === 'oily' || (lightTexture && !barrierLow)) {
    pmRepair = 'Gel-crème ou crème légère non comédogène (glycérine, céramides, niacinamide) pour réparer sans effet gras.';
  } else if (barrierLow || sensitive) {
    pmRepair = 'Crème de nuit révélatrice de confort (céramides, panthénol, squalane, glycérine) pour soutenir la barrière ; augmentez la quantité si tiraillements.';
  } else {
    pmRepair = 'Crème hydratante de nuit (céramides, glycérine, squalane) pour sceller l’hydratation.';
  }
  if (underEyeFocus) {
    pmRepair += ' Contour des yeux : hydratation douce (acide hyaluronique, peptides ou caféine), à tapoter sans tirer ; pas de rétinoïde proche des paupières.';
  }
  evening.push({ key: 'pm-repair', title: 'Hydratation et réparation', detail: pmRepair });

  // ---------- Chaque semaine ----------
  const weekly: RoutineStep[] = [];
  let exfoliation: string;
  if (pregnantOrNursing) {
    exfoliation = 'Évitez les exfoliants forts (AHA/BHA concentrés, peelings) et les gommages. Éventuellement un soin très doux à l’acide azélaïque 1 fois par semaine si la peau le tolère, après avis d’un professionnel de santé.';
  } else if (verySensitive || barrierLow) {
    exfoliation = 'Pas de gommage ni d’acide exfoliant tant que la barrière est inconfortable : remplacez-la par un masque hydratant apaisant 1 à 2 fois par semaine.';
  } else if (acneFocus || oily) {
    exfoliation = 'Exfoliation chimique douce (BHA 1–2 %) 1 à 2 fois par semaine maximum, sur peau propre et sèche ; jamais le même soir qu’un rétinoïde ni un autre acide.';
  } else if (brightFocus) {
    exfoliation = 'Exfoliation douce (AHA/PHA) 1 fois par semaine maximum, jamais le même soir qu’un rétinoïde ; arrêtez en cas de picotements.';
  } else {
    exfoliation = 'Facultatif : une exfoliation chimique douce 1 fois par semaine maximum si la peau la tolère ; sinon, gardez le nettoyage doux quotidien.';
  }
  weekly.push({ key: 'weekly-exfoliation', title: 'Exfoliation douce (si tolérée)', detail: exfoliation });
  weekly.push({
    key: 'weekly-mask',
    title: 'Masque de confort',
    detail: barrierLow || sensitive
      ? 'Masque hydratant apaisant (acide hyaluronique, panthénol, céramides) 1 à 2 fois par semaine, 10 minutes, sans parfum.'
      : 'Masque hydratant 1 fois par semaine si la peau tiraille ou paraît terne ; évitez les masques agressifs ou chauffants.',
  });
  weekly.push({
    key: 'weekly-check',
    title: 'Observation et test',
    detail: 'Testez tout nouveau produit 48 h sur une petite zone (avant-bras ou mâchoire) si la peau est réactive. N’introduisez qu’un produit à la fois et observez au moins 2 à 4 semaines avant de juger. Prenez une photo hebdomadaire dans les mêmes conditions (lumière, distance, sans maquillage).',
  });

  // ---------- Ingrédients à privilégier ----------
  const favor: IngredientNote[] = [];
  const addFavor = (ingredient: string, reason: string) => {
    const k = ingredient.toLowerCase();
    if (favor.some((f) => f.ingredient.toLowerCase() === k)) return;
    if (declaredAll.some((t) => t.length >= 3 && (k.includes(t.toLowerCase()) || t.toLowerCase().includes(k)))) return;
    favor.push({ ingredient, reason });
  };
  addFavor('Acide hyaluronique et glycérine', 'Attirent et retiennent l’eau à la surface de la peau : hydratation souple, bien tolérée.');
  if (acneFocus || brightFocus || sensitive || p.skinType === 'oily' || p.skinType === 'combination') {
    addFavor('Niacinamide (2–5 %)', 'Aide à réguler la brillance, à soutenir la barrière et à atténuer l’apparence des marques post-imperfections.');
  }
  if (barrierLow || sensitive || p.skinType === 'dry') {
    addFavor('Céramides, panthénol, squalane, centella', 'Renforcent le confort de la barrière cutanée et apaisent les sensations d’inconfort.');
  }
  if (oily || acneFocus) {
    addFavor('Zinc PCA', 'Contribue à limiter la sensation de brillance et l’aspect des pores dilatés.');
  }
  if (acneFocus || rednessFocus || brightFocus) {
    addFavor(
      'Acide azélaïque (10–15 %)',
      pregnantOrNursing
        ? 'Utile sur les imperfections et rougeurs, souvent considéré comme compatible pendant la grossesse/allaitement — à valider avec un professionnel de santé.'
        : 'Utile sur les imperfections, les rougeurs et l’uniformité du teint ; à introduire progressivement.',
    );
  }
  if (!pregnantOrNursing && acneFocus && !verySensitive) {
    addFavor('Acide salicylique (BHA 0,5–2 %)', 'Pénètre les pores et aide à réduire points noirs et irrégularités du grain de peau ; 1 à 2 applications par semaine, jamais le même soir qu’un rétinoïde.');
  }
  if (brightFocus) {
    addFavor(
      verySensitive ? 'Dérivé doux de vitamine C' : 'Vitamine C stabilisée (dérivé doux)',
      'Soutient l’éclat et la défense antioxydante le matin, à associer impérativement à une protection solaire.',
    );
  }
  if (ageFocus) {
    if (!pregnantOrNursing && !verySensitive) {
      addFavor('Rétinol ou rétinaldehyde (0,1–0,3 %)', 'Aide à lisser les ridules et à uniformiser le teint ; le soir, progression douce et SPF quotidien obligatoire.');
    } else {
      addFavor('Peptides', 'Alternative douce aux rétinoïdes pour soutenir fermeté et éclat, sans photosensibilisation marquée.');
    }
  }
  if (underEyeFocus) {
    addFavor('Caféine et peptides (contour des yeux)', 'Aident à décongestionner et à hydrater le contour des yeux, à appliquer sans tirer.');
  }
  addFavor('Filtres SPF large spectre (30+)', 'Protection quotidienne indispensable contre le vieillissement prématuré et les taches, même par temps couvert (AAD).');

  // ---------- Ingrédients à éviter ----------
  const avoid: IngredientNote[] = [];
  const addAvoid = (ingredient: string, reason: string) => {
    const k = ingredient.toLowerCase();
    if (avoid.some((a) => a.ingredient.toLowerCase() === k)) return;
    avoid.push({ ingredient, reason });
  };
  for (const token of allergyTokens) {
    addAvoid(token, 'Allergie déclarée dans votre profil : vérifiez la liste INCI de chaque produit avant utilisation.');
  }
  for (const token of avoidTokens) {
    addAvoid(token, 'Signalé dans votre profil comme ingrédient à éviter.');
  }
  if (fragranceFree) {
    addAvoid('Parfum et huiles essentielles', sensitive
      ? 'Peau réactive ou préférence sans parfum : les parfums et huiles essentielles sont une cause fréquente de picotements et de rougeurs.'
      : 'Préférence sans parfum : à écarter pour limiter les risques de réaction.');
  }
  if (sensitive) {
    addAvoid('Alcool dénaturé et menthol', 'Peuvent piquer, dessécher et fragiliser une peau réactive.');
    addAvoid('Gommages, brosses et nettoyants abrasifs', 'Le frottement irrite la peau et peut aggraver boutons ou rougeurs (AAD).');
  }
  if (verySensitive || barrierLow) {
    addAvoid('Superposition d’actifs forts (rétinoïde + acide le même soir)', 'Multiplie le risque d’irritation et de barrière abîmée.');
  }
  if (pregnantOrNursing) {
    addAvoid(
      'Rétinoïdes (rétinol, rétinal, adapalène, tretinoïne, tazarotène, isotrétinoïne)',
      pregnancy
        ? 'À éviter pendant la grossesse, y compris les soins anti-âge en vente libre à base de rétinol ; demandez conseil à votre médecin ou sage-femme.'
        : 'À éviter pendant l’allaitement ; demandez conseil à votre médecin ou sage-femme.',
    );
    addAvoid('Exfoliants concentrés et peelings (AHA/BHA forts)', 'Prudence pendant la grossesse et l’allaitement : privilégiez une routine simple et un avis professionnel avant tout peeling.');
    addAvoid('Actifs éclaircissants type hydroquinone sans avis médical', 'Ne pas utiliser sans prescription médicale, en particulier pendant la grossesse ou l’allaitement.');
  }
  if (oily || acneFocus) {
    addAvoid('Huiles comédogènes et textures très occlusives sur le visage', 'Peuvent boucher les pores et accentuer la brillance ; préférez les textures légères non comédogènes.');
  }
  if (smoker) {
    addAvoid('Tabac', 'Accélère le vieillissement de la peau et ralentit la cicatrisation (AAD).');
  }

  // ---------- Précautions ----------
  const precautions: string[] = [];
  if (pregnancy) {
    precautions.push('Grossesse signalée : rétinoïdes, exfoliants forts et actifs déconseillés ont été écartés. Validez toute nouveauté avec votre médecin ou votre sage-femme.');
  }
  if (breastfeeding) {
    precautions.push('Allaitement signalé : même prudence que pendant la grossesse, en particulier pour les rétinoïdes et les actifs forts ; demandez conseil à un professionnel de santé.');
  }
  if (allergyTokens.length > 0) {
    precautions.push(`Allergies déclarées (${allergyTokens.join(', ')}) : vérifiez chaque liste INCI et testez sur une petite zone. En cas de réaction, arrêtez le produit et demandez conseil.`);
  }
  if (avoidTokens.length > 0) {
    precautions.push(`Ingrédients à éviter pris en compte : ${avoidTokens.join(', ')}.`);
  }
  if (p.sensitivity === 'high') {
    precautions.push('Sensibilité élevée : formule simple et sans parfum, testez 48 h sur une petite zone avant utilisation, introduisez un seul produit à la fois et arrêtez en cas de picotement, rougeur ou tiraillement.');
  }
  if (rednessFocus || low('barrier', 55)) {
    precautions.push('Vos indices de confort ou de barrière sont bas sur cette photo : privilégiez l’apaisement et l’hydratation avant d’augmenter les actifs, et relativisez selon l’éclairage de la photo.');
  }
  if (usesActives) {
    precautions.push('Vous utilisez déjà des actifs : n’ajoutez pas un nouveau produit actif avant d’avoir observé la tolérance de la routine actuelle pendant au moins 2 semaines.');
  }
  if (!profileUsed) {
    precautions.push('Aucun bilan peau n’est enregistré : ce plan utilise un profil par défaut (peau normale, sensibilité modérée). Complétez votre bilan peau pour l’affiner.');
  }

  // ---------- Suivi 4–8 semaines ----------
  const followUp: RoutineFollowUp = {
    title: 'Suivi à 4–8 semaines',
    points: [
      'Semaines 1–2 : installez la routine de base (nettoyage doux, hydratation, SPF) et introduisez les actifs un par un, sans cumuler plusieurs nouveautés.',
      'Semaines 4–6 : première évaluation — confort, rougeurs, brillance, grain de peau. Comparez avec une photo prise dans les mêmes conditions et notez vos observations dans le journal.',
      'Semaines 6–8 : comptez en général au moins 6 à 8 semaines avant de juger un traitement ciblé (AAD). Si rien ne s’améliore ou si un produit semble mal toléré, arrêtez l’actif concerné et simplifiez.',
      'Refaites un scan visage dans 4 à 8 semaines (même lumière, même distance, sans maquillage) et mettez à jour votre bilan peau si vos préoccupations changent.',
    ],
  };

  // ---------- Avis dermatologue ----------
  const reasons: string[] = [];
  const redness = val('redness');
  const barrier = val('barrier');
  const texture = val('texture');
  const hydration = val('hydration');
  if (redness !== null && redness <= 38) reasons.push('Indice de confort (rougeurs relatives) bas sur cette photo.');
  if (barrier !== null && barrier <= 38) reasons.push('Soutien estimé de la barrière cutanée bas sur cette photo.');
  if (texture !== null && texture <= 38) reasons.push('Douceur de surface (grain de peau) basse sur cette photo.');
  if (hydration !== null && hydration <= 38) reasons.push('Confort hydratant estimé bas sur cette photo.');
  if (input.overallIndex !== undefined && input.overallIndex < 45) reasons.push('Indice global bas sur cette photo (à relativiser selon la qualité de l’image).');
  if ((p.imperfections || []).includes('papules') && p.concerns.includes('acne')) {
    reasons.push('Boutons rouges (imperfections inflammatoires) signalés dans votre profil.');
  }
  const recommended = reasons.length > 0;
  const dermatologist: DermatologistAdvice = {
    recommended,
    reasons,
    message: recommended
      ? 'Vos indices ou votre profil montrent des signaux marqués : en complément de cette routine cosmétique, un avis dermatologique est recommandé. Ce plan ne pose pas de diagnostic.'
      : 'Ce plan est cosmétique et ne pose pas de diagnostic. Consultez un dermatologue ou votre médecin si les signes sont sévères, douloureux, soudains ou s’aggravent, ou s’ils persistent au-delà de 4 à 8 semaines malgré une routine adaptée.',
    redFlags: [
      'Signes sévères, douloureux ou qui s’aggravent rapidement',
      'Apparition soudaine, peau chaude, gonflée, rouge ou suintante, fièvre',
      'Persistance au-delà de 4 à 8 semaines malgré une routine régulière',
      'Retentissement sur le moral ou envie de gratter/gratter jusqu’au saignement',
    ],
  };

  const profileSummary = `${SKIN_LABEL[p.skinType]} · ${SENSITIVITY_LABEL[p.sensitivity]}`;
  let headline: string;
  if (recommended) {
    headline = 'Points d’attention marqués sur cette photo : routine douce et avis dermatologique recommandé.';
  } else if (focusAreas.length === 0) {
    headline = 'Votre peau paraît équilibrée sur cette photo : routine simple de maintien.';
  } else {
    headline = `Routine ciblée sur : ${focusAreas.map((f) => f.label.toLowerCase()).join(', ')}.`;
  }

  return {
    profileUsed,
    profileSummary,
    headline,
    focusAreas,
    morning,
    evening,
    weekly,
    favor,
    avoid,
    precautions,
    followUp,
    dermatologist,
    disclaimer: ROUTINE_DISCLAIMER,
    sources: ROUTINE_SOURCES,
  };
}

// Garantit que les clés de préoccupations/objectifs restent alignées avec le moteur cosmétique.
export type RoutineConcernKey = CosmeticProfile['concerns'][number];
