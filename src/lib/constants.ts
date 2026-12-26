// Constantes partagées client/serveur (aucun import serveur ici).

export type PlanId = 'free' | 'plus' | 'pro';

export const SKIN_TYPES = [
  { id: 'dry', label: 'Sèche', hint: 'Tiraillements, finitions qui accrochent, impression de manque de confort.' },
  { id: 'oily', label: 'Grasse', hint: 'Brillance rapide, pores visibles, sensations de film sur la peau.' },
  { id: 'combination', label: 'Mixte', hint: 'Zone T grasse et joues plus sèches ou normales.' },
  { id: 'normal', label: 'Normale', hint: 'Équilibrée, confortable, peu de brillance ou de tiraillements.' },
] as const;

export const SENSITIVITY_LEVELS = [
  { id: 'low', label: 'Faible', hint: 'Réagit rarement aux produits ; tolère bien les actifs.' },
  { id: 'moderate', label: 'Modérée', hint: 'Réactions occasionnelles aux actifs forts ou aux parfums.' },
  { id: 'high', label: 'Élevée', hint: 'Rougeurs, picotements ou inconfort fréquents ; formule simple recommandée.' },
] as const;

export const CONCERNS = [
  { id: 'acne', label: 'Boutons et imperfections', short: 'Imperfections' },
  { id: 'redness', label: 'Rougeurs', short: 'Rougeurs' },
  { id: 'pigmentation', label: 'Taches et manque d’uniformité', short: 'Taches' },
  { id: 'dullness', label: 'Teint terne', short: 'Éclat' },
  { id: 'fine_lines', label: 'Ridules et signes de l’âge', short: 'Ridules' },
  { id: 'texture', label: 'Grain de peau irrégulier', short: 'Texture' },
  { id: 'pores', label: 'Pores dilatés', short: 'Pores' },
  { id: 'dryness', label: 'Déshydratation et tiraillements', short: 'Hydratation' },
  { id: 'oiliness', label: 'Excès de sébum', short: 'Brillance' },
  { id: 'dark_circles', label: 'Cernes', short: 'Cernes' },
  { id: 'barrier', label: 'Barrière cutanée fragilisée', short: 'Barrière' },
  { id: 'sun_protection', label: 'Protection solaire quotidienne', short: 'Soleil' },
] as const;

export type ConcernKey = (typeof CONCERNS)[number]['id'];
export const CONCERN_IDS = CONCERNS.map((c) => c.id);

export const GOALS = [
  { id: 'hydrate', label: 'Hydrater et conforter' },
  { id: 'brighten', label: 'Unifier le teint' },
  { id: 'smooth', label: 'Lisser le grain de peau' },
  { id: 'calm', label: 'Apaiser les sensations d’inconfort' },
  { id: 'protect', label: 'Protéger du soleil et des agressions' },
  { id: 'anti_age', label: 'Prévenir les signes de l’âge' },
  { id: 'clarify', label: 'Réduire les imperfections' },
  { id: 'minimize_pores', label: 'Atténuer l’apparence des pores' },
] as const;

export const IMPERFECTIONS = [
  { id: 'blackheads', label: 'Points noirs' },
  { id: 'whiteheads', label: 'Microkystes' },
  { id: 'papules', label: 'Boutons rouges' },
  { id: 'post_acne', label: 'Marques post-acné' },
  { id: 'flaking', label: 'Tiraillements / desquamation' },
  { id: 'tightness', label: 'Sensations d’inconfort' },
  { id: 'none', label: 'Aucune de ces mentions' },
] as const;

export const HABIT_OPTIONS = [
  { id: 'sun_daily', label: 'Je porte une protection solaire tous les jours' },
  { id: 'cleanse_twice', label: 'Je me nettoie le visage matin et soir' },
  { id: 'actives', label: 'J’utilise déjà des actifs (rétinoïdes, acides, vitamine C…)' },
  { id: 'makeup_daily', label: 'Je porte du maquillage la plupart des jours' },
  { id: 'smoker', label: 'Je fume' },
  { id: 'poor_sleep', label: 'Mon sommeil est souvent insuffisant' },
  { id: 'stress', label: 'Je vis une période de stress importante' },
  { id: 'outdoor_work', label: 'Je passe beaucoup de temps dehors' },
] as const;

export const PRODUCT_PREFERENCES = [
  { id: 'fragrance_free', label: 'Sans parfum' },
  { id: 'simple_formula', label: 'Formule courte et simple' },
  { id: 'vegan', label: 'Vegan' },
  { id: 'light_texture', label: 'Textures légères' },
  { id: 'rich_texture', label: 'Textures riches et nourrissantes' },
  { id: 'budget', label: 'Budget maîtrisé' },
  { id: 'short_routine', label: 'Routine courte (3 à 4 étapes)' },
] as const;

export const JOURNAL_SYMPTOMS = [
  'Tiraillements',
  'Rougeurs',
  'Boutons',
  'Sécheresse',
  'Brillance',
  'Sensibilité',
  'Démangeaisons',
  'Aucun symptôme particulier',
] as const;

export const CONSENT_VERSION = '2026-12-25';

export const PLAN_LIMITS: Record<
  PlanId,
  {
    faceScansPerMonth: number;
    cosmeticScansPerDay: number;
    foodScansPerDay: number;
    assistantMessagesPerDay: number;
    historyCompare: boolean;
    progressCharts: boolean;
    weeklySummary: boolean;
    profileHistory: boolean;
    dataExport: boolean;
  }
> = {
  free: {
    faceScansPerMonth: 1,
    cosmeticScansPerDay: 3,
    foodScansPerDay: 3,
    assistantMessagesPerDay: 5,
    historyCompare: false,
    progressCharts: false,
    weeklySummary: false,
    profileHistory: true,
    dataExport: true,
  },
  plus: {
    faceScansPerMonth: 20,
    cosmeticScansPerDay: 100,
    foodScansPerDay: 100,
    assistantMessagesPerDay: 80,
    historyCompare: true,
    progressCharts: true,
    weeklySummary: true,
    profileHistory: true,
    dataExport: true,
  },
  pro: {
    faceScansPerMonth: 60,
    cosmeticScansPerDay: 500,
    foodScansPerDay: 500,
    assistantMessagesPerDay: 300,
    historyCompare: true,
    progressCharts: true,
    weeklySummary: true,
    profileHistory: true,
    dataExport: true,
  },
};

export const PLANS: Array<{
  id: PlanId;
  name: string;
  priceMonthly: number | null;
  tagline: string;
  highlights: string[];
  envPriceKey?: string;
  featured?: boolean;
}> = [
  {
    id: 'free',
    name: 'Découverte',
    priceMonthly: 0,
    tagline: 'Pour découvrir votre profil de peau et une routine de base.',
    highlights: ['Profil de peau complet', 'Routine matin et soir personnalisée', '1 scan visage par mois', '3 scans cosmétiques et 3 scans alimentaires par jour', '5 messages à l’assistant IA par jour', 'Export et suppression de vos données'],
  },
  {
    id: 'plus',
    name: 'Plus',
    priceMonthly: 9.99,
    envPriceKey: 'STRIPE_PRICE_PLUS_MONTHLY',
    tagline: 'Pour suivre votre peau dans la durée et ajuster votre routine.',
    highlights: ['Tout Découverte', '20 scans visage par mois', 'Comparaison avant/après et graphiques', '100 scans cosmétiques et alimentaires par jour', '80 messages à l’assistant IA par jour', 'Journal, rappels et résumé hebdomadaire'],
    featured: true,
  },
  {
    id: 'pro',
    name: 'Pro',
    priceMonthly: 19.99,
    envPriceKey: 'STRIPE_PRICE_PRO_MONTHLY',
    tagline: 'Pour une routines très suivie et un usage intensif.',
    highlights: ['Tout Plus', '60 scans visage par mois', '500 scans produits par jour', '300 messages IA par jour', 'Historique de profil conservé', 'Support prioritaire (selon canal configuré)'],
  },
];

export const PLAN_LABELS: Record<PlanId, string> = { free: 'Découverte', plus: 'Plus', pro: 'Pro' };

export const DISCLAIMER_MEDICAL =
  'BELLA fournit des informations de bien-être et de cosmétique à titre informatif. Les indices et scores ne constituent pas un diagnostic médical et ne remplacent pas l’avis d’un médecin ou d’un dermatologue. En cas de lésion qui change, saigne, démange fortement ou persiste, consultez un professionnel de santé.';

export const DISCLAIMER_SCAN =
  'Analyse d’image indicative et non médicale : les indices sont dérivés de mesures de couleur et de texture sur la photo, sensibles à l’éclairage, à l’appareil et au maquillage. Ils ne diagnostiquent aucune maladie et ne remplacent pas un examen clinique.';

export const DISCLAIMER_ROUTINE =
  'Une routine cosmétique ne traite pas les maladies de la peau. Introduisez un actif à la fois, testez-le sur une petite zone et interrompez en cas d’irritation persistante.';

export const DISCLAIMER_INGREDIENTS =
  'L’analyse de formulation est une aide à la lecture, fondée sur la liste INCI saisie ou importée et sur une base de connaissances interne. Elle ne tient pas compte de la concentration exacte, du pH, de la stabilité ni de la qualité des matières premières, et ne remplace pas un avis médical ou allergologique.';

export const DISCLAIMER_FOOD =
  'Les informations alimentaires proviennent d’Open Food Facts et peuvent être incomplètes ou erronées. Le score est un repère de bien-être explicable, pas une évaluation médicale ou nutritionnelle individualisée.';

export function formatPrice(amount: number | null): string {
  if (amount === null) return 'Bientôt';
  if (amount === 0) return 'Gratuit';
  return `${amount.toFixed(2).replace('.', ',')} € / mois`;
}

export function whatForPlan(plan: string): PlanId {
  return plan === 'plus' || plan === 'pro' ? plan : 'free';
}
