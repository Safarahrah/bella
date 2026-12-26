// Base de connaissances INCI de BELLA (rédigée pour le projet, sources générales citées).
// Elle décrit des familles d'ingrédients et des précautions générales ; elle ne remplace pas
// un avis médical ni une évaluation réglementaire. Les scores sont des heuristiques explicités.

export type SkinType = 'dry' | 'oily' | 'combination' | 'normal';
export type Sensitivity = 'low' | 'moderate' | 'high';

export type ConcernId =
  | 'acne'
  | 'blemishes'
  | 'redness'
  | 'pigmentation'
  | 'dullness'
  | 'fine_lines'
  | 'texture'
  | 'pores'
  | 'dryness'
  | 'oiliness'
  | 'dark_circles'
  | 'barrier'
  | 'sun_protection';

export type GoalId = 'hydrate' | 'brighten' | 'smooth' | 'calm' | 'protect' | 'anti_age' | 'clarify' | 'minimize_pores';

export interface IngredientFlags {
  irritation?: 'low' | 'moderate' | 'high';
  comedogenic?: 'low' | 'moderate' | 'high';
  pregnancy?: 'avoid' | 'caution';
  fragrance?: boolean;
  drying?: boolean;
  photosensitivity?: boolean;
  prohibitedEu?: boolean;
}

export interface IngredientInfo {
  inci: string;
  aliases: string[];
  displayName?: string;
  functions: string[];
  description: string;
  benefits?: string[];
  cautions?: string[];
  flags: IngredientFlags;
  goodFor?: SkinType[];
  concerns?: ConcernId[];
  goals?: GoalId[];
  /** Rôle fonctionnel utilisé par le moteur de score. */
  actives?: Array<'exfoliant_bha' | 'exfoliant_aha' | 'retinoid' | 'niacinamide' | 'vitamin_c' | 'hyaluronic' | 'ceramide' | 'soothing' | 'uv_filter' | 'humectant' | 'emollient' | 'peptide' | 'antioxidant' | 'oil_control' | 'brightening' | 'barrier' | 'acne_active' | 'surfactant_mild' | 'surfactant_harsh'>;
  sources: string[];
  /** Termes supplémentaires (préfixes) pour reconnaître les variantes INCI. */
  matchPrefixes?: string[];
}

const COSING = 'CosIng — base réglementaire des ingrédients cosmétiques (Commission européenne)';
const CIR = 'CIR — Cosmetic Ingredient Review (évaluations de sécurité)';
const EU_ALLERGENS = 'Règlement (UE) 2023/1545 — étiquetage des allergènes parfumants';
const EU_LILIAL = 'Règlement (UE) 2022/1531 — interdiction du Lilial (butylphenyl methylpropional)';
const PREGNANCY = 'Recommandations générales sur la vitamine A topique pendant la grossesse (avis médical requis)';

const f = (flags: IngredientFlags): IngredientFlags => flags;

export const INGREDIENTS: IngredientInfo[] = [
  {
    inci: 'Aqua', aliases: ['water', 'eau', 'aqua/water/eau', 'aqua (water)', 'water (aqua)', 'eau (water)'],
    functions: ['Solvant'], description: "Base aqueuse de la majorité des formules ; ne hydrate pas à elle seule, elle transporte les actifs.",
    flags: f({}), sources: [COSING],
  },
  {
    inci: 'Glycerin', aliases: ['glycerine', 'glycérine', 'glycerol'], functions: ['Humectant', 'Agent de conditionnement'],
    displayName: 'Glycérine', description: 'Humectant de référence : attire et retient l’eau dans la couche cornée.', benefits: ['Hydratation', 'Confort', 'Soutien de la barrière'],
    flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['dryness', 'barrier'], goals: ['hydrate'], actives: ['humectant'], sources: [COSING, CIR],
  },
  {
    inci: 'Niacinamide', aliases: ['nicotinamide', 'vitamin b3'], functions: ['Agent de soin cutané', 'Régulateur de sébum'],
    displayName: 'Niacinamide (vitamine B3)', description: 'Actif polyvalent : soutient la barrière, aide à uniformiser le teint et à réguler la brillance.', benefits: ['Teint plus uniforme', 'Barrière cutanée', 'Sébum régulé', 'Rougeurs atténuées'],
    cautions: ['Peut provoquer des picotements transitoires chez certaines peaux très sensibles.'],
    flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['pigmentation', 'dullness', 'acne', 'pores', 'redness', 'barrier'], goals: ['brighten', 'calm', 'clarify', 'minimize_pores', 'hydrate'], actives: ['niacinamide'], sources: [COSING, 'Revues dermatologiques sur la niacinamide topique'],
  },
  {
    inci: 'Sodium Hyaluronate', aliases: ['hyaluronic acid', 'sodium hyaluronate crosspolymer', 'hydrolyzed hyaluronic acid', 'hydrolyzed sodium hyaluronate', 'hyaluronate sodium'], matchPrefixes: ['sodium hyaluronate', 'hydrolyzed hyaluronic', 'hydrolyzed sodium hyaluronate', 'hyaluronic acid'], functions: ['Humectant'],
    displayName: 'Acide hyaluronique / hyaluronate de sodium', description: 'Humectant capable de retenir l’eau en surface ; effet repulpant visuel temporaire.', benefits: ['Hydratation', 'Sensation de confort', 'Lissage visuel des ridules de déshydratation'],
    flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['dryness', 'fine_lines', 'barrier'], goals: ['hydrate'], actives: ['hyaluronic', 'humectant'], sources: [COSING],
  },
  {
    inci: 'Ceramide NP', aliases: ['ceramide 3', 'ceramide np'], matchPrefixes: ['ceramide'], functions: ['Lipide de barrière', 'Agent de conditionnement'],
    displayName: 'Céramides', description: 'Lipides identiques à ceux du stratum corneum ; ils renforcent la barrière cutanée et limitent la perte d’eau.', benefits: ['Barrière renforcée', 'Moins de tiraillements', 'Confort durable'],
    flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['dryness', 'barrier', 'redness'], goals: ['hydrate', 'calm'], actives: ['ceramide', 'barrier'], sources: [COSING],
  },
  {
    inci: 'Cholesterol', aliases: [], functions: ['Lipide de barrière'], description: 'Lipide physiologique de la barrière cutanée, souvent associé aux céramides et aux acides gras.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'normal', 'combination'], concerns: ['barrier', 'dryness'], actives: ['barrier'], sources: [COSING],
  },
  {
    inci: 'Salicylic Acid', aliases: ['bha', 'beta hydroxy acid'], functions: ['Kératolytique', 'Actif anti-imperfections'], displayName: 'Acide salicylique (BHA)', description: 'Actif lipophile qui aide à désobstruer les pores et à lisser la surface cutanée.', benefits: ['Pores dégagés', 'Imperfections', 'Texture lissée'],
    cautions: ['Peut assécher ou irriter ; introduction progressive recommandée.', 'À éviter ou à valider avec un professionnel en cas de grossesse, d’allaitement ou de traitement médicamenteux.', 'Ne pas associer au départ avec d’autres exfoliants ou rétinoïdes.'],
    flags: f({ irritation: 'moderate', drying: true, pregnancy: 'caution' }), goodFor: ['oily', 'combination', 'normal'], concerns: ['acne', 'pores', 'texture', 'dullness', 'blemishes'], goals: ['clarify', 'smooth', 'minimize_pores'], actives: ['exfoliant_bha'], sources: [COSING, CIR, PREGNANCY],
  },
  {
    inci: 'Glycolic Acid', aliases: ['aha', 'glycolic acid'], functions: ['Exfoliant chimique (AHA)'], displayName: 'Acide glycolique (AHA)', description: 'AHA de petite taille, exfoliant puissant et photosensibilisant.', benefits: ['Éclat', 'Texture', 'Aide sur les taches et ridules'],
    cautions: ['Forte probabilité d’irritation sur peau sensible.', 'Une protection solaire stricte est indispensable.', 'Éviter avec rétinoïdes, autres acides ou peau fragilisée le jour même.'],
    flags: f({ irritation: 'high', photosensitivity: true }), goodFor: ['oily', 'combination', 'normal'], concerns: ['dullness', 'pigmentation', 'texture', 'fine_lines'], goals: ['brighten', 'smooth', 'anti_age'], actives: ['exfoliant_aha'], sources: [COSING, CIR],
  },
  {
    inci: 'Lactic Acid', aliases: ['lactic acid'], functions: ['Exfoliant chimique (AHA)', 'Humectant'], displayName: 'Acide lactique', description: 'AHA plus doux que l’acide glycolique, avec un effet humectant.', benefits: ['Doux', 'Éclat', 'Texture'],
    cautions: ['Photosensibilisant : protection solaire recommandée.', 'À introduire progressivement.'],
    flags: f({ irritation: 'moderate', photosensitivity: true }), goodFor: ['dry', 'normal', 'combination'], concerns: ['dullness', 'texture', 'pigmentation', 'dryness'], goals: ['smooth', 'brighten', 'hydrate'], actives: ['exfoliant_aha'], sources: [COSING, CIR],
  },
  {
    inci: 'Mandelic Acid', aliases: [], functions: ['Exfoliant chimique (AHA)'], displayName: 'Acide mandélique', description: 'AHA de plus grande taille, souvent mieux toléré que l’acide glycolique.', benefits: ['Teint', 'Texture', 'Imperfections'],
    cautions: ['Photosensibilisant ; protection solaire recommandée.'],
    flags: f({ irritation: 'moderate', photosensitivity: true }), goodFor: ['oily', 'combination', 'normal'], concerns: ['acne', 'pigmentation', 'texture', 'dullness'], goals: ['brighten', 'smooth', 'clarify'], actives: ['exfoliant_aha'], sources: [COSING, CIR],
  },
  {
    inci: 'Azelaic Acid', aliases: [], functions: ['Actif polyvalent'], displayName: 'Acide azélaïque', description: 'Actif étudié pour les imperfections, la rosacée et les troubles pigmentaires.', benefits: ['Imperfections', 'Rougeurs', 'Taches'],
    cautions: ['Peut causer des picotements au début.', 'En cas de grossesse ou de traitement médical, demander l’avis d’un professionnel.'],
    flags: f({ irritation: 'moderate', pregnancy: 'caution' }), goodFor: ['oily', 'combination', 'normal'], concerns: ['acne', 'redness', 'pigmentation', 'blemishes'], goals: ['clarify', 'brighten', 'calm'], actives: ['acne_active', 'brightening'], sources: [COSING, 'Littérature dermatologique sur l’acide azélaïque'],
  },
  {
    inci: 'Benzoyl Peroxide', aliases: [], functions: ['Agent anti-acnéique'], displayName: 'Peroxyde de benzoyle', description: 'Antibactérien utilisé contre les lésions inflammatoires de l’acné.', benefits: ['Imperfections inflammatoires'],
    cautions: ['Irritant et desséchant fréquent.', 'Décolore les textiles.', 'Usage encadré : demander conseil à un professionnel de santé.'],
    flags: f({ irritation: 'high', drying: true }), goodFor: ['oily', 'combination'], concerns: ['acne', 'blemishes'], goals: ['clarify'], actives: ['acne_active'], sources: [COSING, 'CIR / littérature clinique sur le peroxyde de benzoyle'],
  },
  {
    inci: 'Retinol', aliases: ['vitamin a', 'retinyl retinoate', 'hydroxypinacolone retinoate', 'retinyl palmitate', 'retinal', 'retinaldehyde', 'retinyl propionate'], matchPrefixes: ['retinol', 'retinal', 'retinyl', 'retinoate'], functions: ['Rétinoïde', 'Actif anti-âge'],
    displayName: 'Rétinol et dérivés', description: 'Rétinoïdes : référence pour l’apparence des ridules, la texture et les taches, avec une période d’adaptation.', benefits: ['Ridules', 'Texture', 'Teint', 'Imperfections'],
    cautions: ['À éviter pendant la grossesse et l’allaitement.', 'Peut irriter, désécher et photosensibiliser : introduction progressive et SPF quotidien.', 'À ne pas associer le même soir à des exfoliants forts.'],
    flags: f({ irritation: 'high', pregnancy: 'avoid', photosensitivity: true, drying: true }), goodFor: ['oily', 'combination', 'normal'], concerns: ['fine_lines', 'acne', 'pigmentation', 'texture', 'dullness'], goals: ['anti_age', 'smooth', 'brighten'], actives: ['retinoid'], sources: [COSING, CIR, PREGNANCY],
  },
  {
    inci: 'Ascorbic Acid', aliases: ['vitamin c', 'l-ascorbic acid'], matchPrefixes: ['ascorbic acid', 'ascorbyl glucoside', 'sodium ascorbyl phosphate', 'magnesium ascorbyl phosphate', '3-o-ethyl ascorbic acid', 'ethyl ascorbic acid', 'ascorbyl tetraisopalmitate'], functions: ['Antioxydant', 'Éclaircissant'],
    displayName: 'Vitamine C et dérivés', description: 'Antioxydant hydrosoluble qui aide à protéger du stress oxydatif et à uniformiser le teint.', benefits: ['Éclat', 'Taches', 'Protection antioxydante'],
    cautions: ['La forme acide peut irriter les peaux sensibles ou fragilisées.', 'S’oxyde à la lumière et à l’air : flacon opaque recommandé.'],
    flags: f({ irritation: 'moderate' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['pigmentation', 'dullness', 'fine_lines', 'sun_protection'], goals: ['brighten', 'protect', 'anti_age'], actives: ['vitamin_c', 'antioxidant', 'brightening'], sources: [COSING, 'Revues sur la vitamine C topique'],
  },
  {
    inci: 'Tocopherol', aliases: ['vitamin e', 'tocopheryl acetate', 'tocopherol acetate'], matchPrefixes: ['tocopherol', 'tocopheryl'], functions: ['Antioxydant', 'Émollient'], displayName: 'Vitamine E', description: 'Antioxydant liposoluble qui protège les lipides de la formule et soutient la barrière.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'normal', 'combination'], concerns: ['barrier', 'fine_lines'], goals: ['protect', 'anti_age'], actives: ['antioxidant', 'emollient'], sources: [COSING, CIR],
  },
  {
    inci: 'Panthenol', aliases: ['dexpanthenol', 'provitamin b5', 'panthenyl triacetate'], matchPrefixes: ['panthenol', 'panthenyl'], functions: ['Soin apaisant', 'Humectant'], displayName: 'Panthénol (provitamine B5)', description: 'Humectant et apaisant, souvent utilisé pour le confort des peaux fragiles.', benefits: ['Apaisement', 'Hydratation', 'Confort'], flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['barrier', 'redness', 'dryness'], goals: ['calm', 'hydrate'], actives: ['soothing', 'humectant'], sources: [COSING],
  },
  {
    inci: 'Allantoin', aliases: [], functions: ['Apaisant', 'Kératolytique doux'], displayName: 'Allantoïne', description: 'Apaisant classique des formules réparatrices.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['redness', 'barrier'], goals: ['calm'], actives: ['soothing'], sources: [COSING, CIR],
  },
  {
    inci: 'Bisabolol', aliases: [], functions: ['Apaisant'], description: 'Composant de la camomille, utilisé pour apaiser les sensations d’inconfort.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['redness', 'barrier'], goals: ['calm'], actives: ['soothing'], sources: [COSING],
  },
  {
    inci: 'Centella Asiatica Extract', aliases: ['centella asiatica leaf extract', 'centella asiatica leaf water', 'madecassoside', 'asiaticoside', 'centella asiatica extract'], matchPrefixes: ['centella', 'madecassoside', 'asiaticoside'], functions: ['Apaisant', 'Antioxydant'], displayName: 'Centella asiatica', description: 'Extrait végétal utilisé pour ses propriétés apaisantes et antioxydantes.', benefits: ['Apaisement', 'Confort des peaux réactives'], cautions: ['Un extrait végétal peut rarement déclencher une réaction d’hypersensibilité.'], flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['redness', 'barrier', 'acne'], goals: ['calm'], actives: ['soothing', 'antioxidant'], sources: [COSING, 'Travaux sur les composés de Centella asiatica'],
  },
  {
    inci: 'Zinc PCA', aliases: [], functions: ['Régulateur de sébum', 'Humectant'], displayName: 'Zinc PCA', description: 'Astringent doux qui aide à réguler la brillance.', flags: f({ irritation: 'low' }), goodFor: ['oily', 'combination'], concerns: ['oiliness', 'pores', 'acne'], goals: ['clarify', 'minimize_pores'], actives: ['oil_control'], sources: [COSING],
  },
  {
    inci: 'Zinc Oxide', aliases: [], functions: ['Filtre UV minéral', 'Apaisant'], displayName: 'Oxyde de zinc', description: 'Filtre UV physique, bien toléré, avec un pouvoir couvrant blanc.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['sun_protection', 'redness'], goals: ['protect', 'calm'], actives: ['uv_filter', 'soothing'], sources: [COSING],
  },
  {
    inci: 'Titanium Dioxide', aliases: ['ci 77891'], functions: ['Filtre UV minéral', 'Pigment'], displayName: 'Dioxyde de titane', description: 'Filtre UV minéral et pigment blanc.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['sun_protection'], goals: ['protect'], actives: ['uv_filter'], sources: [COSING],
  },
  {
    inci: 'Bis-Ethylhexyloxyphenol Methoxyphenyl Triazine', aliases: ['tinosorb s', 'bemotrizinol'], functions: ['Filtre UV organique'], displayName: 'Tinosorb S (BEMT)', description: 'Filtre UV large spectre photostable.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['sun_protection'], goals: ['protect'], actives: ['uv_filter'], sources: [COSING],
  },
  {
    inci: 'Diethylamino Hydroxybenzoyl Hexyl Benzoate', aliases: ['uvinul a plus', 'dhbb'], functions: ['Filtre UV UVA'], displayName: 'Uvinul A Plus', description: 'Filtre UVA photostable.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['sun_protection'], goals: ['protect'], actives: ['uv_filter'], sources: [COSING],
  },
  {
    inci: 'Ethylhexyl Triazone', aliases: ['uvinul t 150'], functions: ['Filtre UVB'], displayName: 'Uvinul T 150', description: 'Filtre UVB très efficace à faible concentration.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['sun_protection'], goals: ['protect'], actives: ['uv_filter'], sources: [COSING],
  },
  {
    inci: 'Butyl Methoxydibenzoylmethane', aliases: ['avobenzone', 'parsol 1789'], functions: ['Filtre UV UVA'], displayName: 'Avobenzone', description: 'Filtre UVA organique, à stabiliser dans la formule.', cautions: ['Peut être irritant pour certaines peaux sensibles ; peut tacher les textiles.'], flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['sun_protection'], goals: ['protect'], actives: ['uv_filter'], sources: [COSING],
  },
  {
    inci: 'Homosalate', aliases: [], functions: ['Filtre UVB'], displayName: 'Homosalate', description: 'Filtre UVB organique.', cautions: ['Filtre sous évaluation réglementaire dans l’UE : privilégier des formules aux filtres plus récents si vous êtes sensible.'], flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['sun_protection'], goals: ['protect'], actives: ['uv_filter'], sources: [COSING],
  },
  {
    inci: 'Octocrylene', aliases: [], functions: ['Filtre UVB', 'Stabilisant'], displayName: 'Octocrylène', description: 'Filtre UVB organique.', cautions: ['Allergène de contact possible ; éviter sur peau très réactive.'], flags: f({ irritation: 'moderate' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['sun_protection'], goals: ['protect'], actives: ['uv_filter'], sources: [COSING],
  },
  {
    inci: 'Ethylhexyl Salicylate', aliases: ['octisalate', 'octyl salicylate'], functions: ['Filtre UVB'], displayName: 'Octisalate', description: 'Filtre UVB organique.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['sun_protection'], goals: ['protect'], actives: ['uv_filter'], sources: [COSING],
  },
  {
    inci: 'Benzophenone-3', aliases: ['oxybenzone'], functions: ['Filtre UV'], displayName: 'Oxybenzone', description: 'Filtre UV organique.', cautions: ['Allergène et perturbateur endocrinien suspecté ; restrictions renforcées dans plusieurs régions.'], flags: f({ irritation: 'moderate', fragrance: true }), goodFor: [], concerns: ['sun_protection'], goals: ['protect'], actives: ['uv_filter'], sources: [COSING, CIR],
  },
  {
    inci: 'Dimethicone', aliases: ['dimethicone', 'cyclopentasiloxane'], matchPrefixes: ['dimethicone', 'cyclopentasiloxane', 'polydimethylsiloxane'], functions: ['Émollient', 'Occlusif', 'Agent de texture'], displayName: 'Diméthicone (silicone)', description: 'Silicone formant un film protecteur qui limite la perte en eau sans effet gras.', flags: f({ irritation: 'low', comedogenic: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['barrier', 'dryness'], goals: ['hydrate'], actives: ['emollient', 'barrier'], sources: [COSING, CIR],
  },
  {
    inci: 'Squalane', aliases: [], functions: ['Émollient'], displayName: 'Squalane', description: 'Émollient léger, proche du sébum humain, bien toléré.', benefits: ['Confort sans film gras'], flags: f({ irritation: 'low', comedogenic: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['dryness', 'barrier'], goals: ['hydrate'], actives: ['emollient'], sources: [COSING, CIR],
  },
  {
    inci: 'Caprylic/Capric Triglyceride', aliases: ['caprylic/capric triglyceride'], functions: ['Émollient'], displayName: 'Triglycéride caprylique/caprique', description: 'Huile légère d’origine végétale utilisée comme émollient.', flags: f({ irritation: 'low', comedogenic: 'low' }), goodFor: ['dry', 'normal', 'combination'], concerns: ['dryness', 'barrier'], actives: ['emollient'], sources: [COSING, CIR],
  },
  {
    inci: 'Cetearyl Alcohol', aliases: ['cetyl alcohol', 'stearyl alcohol', 'cetearyl alcohol', 'behenyl alcohol', 'ceteareth-20'], matchPrefixes: ['cetearyl alcohol', 'cetyl alcohol', 'stearyl alcohol', 'behenyl alcohol'], functions: ['Émollient', 'Épaississant'], displayName: 'Alcools gras (cétéaryl, cétylique, stéarylique)', description: 'Alcools gras émollients et épaississants : ce ne sont pas des alcools desséchants.', flags: f({ irritation: 'low', comedogenic: 'low' }), goodFor: ['dry', 'normal', 'combination'], concerns: ['dryness', 'barrier'], actives: ['emollient'], sources: [COSING, CIR],
  },
  {
    inci: 'Isopropyl Myristate', aliases: [], functions: ['Émollient'], displayName: 'Myristate d’isopropyle', description: 'Émollient léger mais reconnu comme potentiellement comédogène.', cautions: ['Déconseillé sur peau acnéique ou grasse selon les préférences du profil.'], flags: f({ comedogenic: 'high', irritation: 'low' }), goodFor: ['dry', 'normal'], concerns: ['dryness'], actives: ['emollient'], sources: [CIR],
  },
  {
    inci: 'Cocos Nucifera Oil', aliases: ['coconut oil', 'cocos nucifera (coconut) oil'], functions: ['Émollient'], displayName: 'Huile de coco', description: 'Émollient riche, très confortable sur peau sèche mais potentiellement comédogène.', cautions: ['Susceptible de boucher les pores sur peau grasse ou acnéique.'], flags: f({ comedogenic: 'high', irritation: 'low' }), goodFor: ['dry'], concerns: ['dryness'], actives: ['emollient'], sources: [CIR],
  },
  {
    inci: 'Butyrospermum Parkii Butter', aliases: ['shea butter', 'butyrospermum parkii (shea) butter'], functions: ['Émollient'], displayName: 'Beurre de karité', description: 'Beurre végétal nourrissant et occlusif.', cautions: ['Texture riche : peut être trop occlusive sur peau grasse ou acnéique.'], flags: f({ comedogenic: 'moderate', irritation: 'low' }), goodFor: ['dry', 'normal'], concerns: ['dryness', 'barrier'], actives: ['emollient'], sources: [COSING, CIR],
  },
  {
    inci: 'Simmondsia Chinensis Seed Oil', aliases: ['jojoba oil', 'simmondsia chinensis (jojoba) seed oil'], functions: ['Émollient'], displayName: 'Huile de jojoba', description: 'Cire liquide proche des lipides cutanés, généralement bien tolérée.', flags: f({ comedogenic: 'low', irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['dryness', 'barrier'], actives: ['emollient'], sources: [CIR],
  },
  {
    inci: 'Alcohol Denat.', aliases: ['alcohol', 'ethanol', 'alcohol denat', 'denatured alcohol', 'sd alcohol 40-b'], functions: ['Solvant', 'Astringent'], displayName: 'Alcool dénaturé', description: 'Solvant volatile qui donne une finition rapide et légère, mais peut dessécher et irriter.', cautions: ['À limiter sur peau sèche, sensible ou fragilisée.'], flags: f({ drying: true, irritation: 'moderate' }), goodFor: ['oily', 'combination'], concerns: [], goals: [], sources: [COSING, CIR],
  },
  {
    inci: 'Sodium Lauryl Sulfate', aliases: ['sls'], functions: ['Tensioactif'], displayName: 'Sodium lauryl sulfate (SLS)', description: 'Tensioactif moussant puissant, connu pour son potentiel irritant et desséchant.', cautions: ['Peu recommandé sur peau sèche, sensible ou avec barrière altérée.'], flags: f({ irritation: 'high', drying: true }), goodFor: ['oily'], concerns: [], actives: ['surfactant_harsh'], sources: [CIR],
  },
  {
    inci: 'Sodium Laureth Sulfate', aliases: ['sles'], functions: ['Tensioactif'], displayName: 'Sodium laureth sulfate (SLES)', description: 'Tensioactif moins irritant que le SLS, mais encore décapant.', flags: f({ irritation: 'moderate', drying: true }), goodFor: ['oily', 'normal'], concerns: [], actives: ['surfactant_harsh'], sources: [CIR],
  },
  {
    inci: 'Cocamidopropyl Betaine', aliases: [], functions: ['Tensioactif doux'], displayName: 'Cocamidopropyl bétaïne', description: 'Tensioactif amphotère doux, associé aux nettoyants moussants.', cautions: ['Peut être allergisant chez une minorité de personnes.'], flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: [], actives: ['surfactant_mild'], sources: [CIR],
  },
  {
    inci: 'Coco-Glucoside', aliases: ['lauryl glucoside', 'decyl glucoside', 'coco-glucoside', 'caprylyl/capryl glucoside'], matchPrefixes: ['glucoside'], functions: ['Tensioactif doux'], displayName: 'Tensioactifs glucosides', description: 'Tensioactifs non ioniques doux, adaptés aux nettoyants pour peau sensible.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: [], actives: ['surfactant_mild'], sources: [COSING, CIR],
  },
  {
    inci: 'Sodium Lauroyl Sarcosinate', aliases: ['cocamidopropyl hydroxysultaine', 'sodium lauroamphoacetate', 'sodium cocoyl isethionate', 'sodium methyl cocoyl taurate'], matchPrefixes: ['sodium lauroyl sarcosinate', 'cocamidopropyl hydroxysultaine', 'sodium lauroamphoacetate', 'sodium cocoyl isethionate', 'sodium methyl cocoyl taurate'], functions: ['Tensioactif doux'], displayName: 'Tensioactifs doux (sarcosinate, iséthionate…)', description: 'Tensioactifs modérés, souvent choisis pour les nettoyants respectueux de la barrière.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: [], actives: ['surfactant_mild'], sources: [COSING, CIR],
  },
  {
    inci: 'Parfum', aliases: ['fragrance', 'aroma', 'perfume'], functions: ['Parfum'], displayName: 'Parfum / Fragrance', description: 'Composition parfumante dont tous les constituants ne sont pas détaillés.', cautions: ['Source fréquente de sensibilisation ou d’irritation chez les peaux réactives.', 'Les peaux sensibles peuvent préférer les formules sans parfum.'], flags: f({ fragrance: true, irritation: 'moderate' }), goodFor: ['normal'], concerns: [], sources: [COSING, EU_ALLERGENS],
  },
  {
    inci: 'Limonene', aliases: ['linalool', 'citronellol', 'geraniol', 'eugenol', 'coumarin', 'citral', 'benzyl alcohol', 'benzyl salicylate', 'alpha-isomethyl ionone', 'hexyl cinnamal', 'hydroxycitronellal'], matchPrefixes: ['limonene', 'linalool', 'citronellol', 'geraniol', 'eugenol', 'coumarin', 'citral', 'benzyl salicylate', 'alpha-isomethyl ionone', 'hexyl cinnamal', 'hydroxycitronellal'], functions: ['Composant de parfum'], displayName: 'Allergènes de parfum réglementés', description: 'Substances parfumantes soumises à étiquetage spécifique dans l’UE en raison de leur potentiel allergisant.', cautions: ['Peuvent déclencher une réaction allergique chez les personnes déjà sensibilisées.'], flags: f({ fragrance: true, irritation: 'moderate' }), goodFor: ['normal'], concerns: [], sources: [EU_ALLERGENS],
  },
  {
    inci: 'Butylphenyl Methylpropional', aliases: ['lilial', '2-(4-tert-butylbenzyl) propionaldehyde'], functions: ['Parfum'], displayName: 'Lilial (butylphenyl methylpropional)', description: 'Parfum classé cancérogène, mutagène ou toxique pour la reproduction ; interdit dans les cosmétiques de l’Union européenne.', cautions: ['Ingrédient interdit dans l’UE depuis 2022 : un produit qui en contient ne devrait pas être acheté en Europe.'], flags: f({ prohibitedEu: true, fragrance: true, irritation: 'high' }), goodFor: [], concerns: [], sources: [EU_LILIAL],
  },
  {
    inci: 'Phenoxyethanol', aliases: [], functions: ['Conservateur'], displayName: 'Phénoxyéthanol', description: 'Conservateur courant, efficace jusqu’à 1 % dans l’UE.', cautions: ['Bien toléré aux concentrations réglementées ; éviter sur peau très abîmée.'], flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], sources: [COSING, CIR],
  },
  {
    inci: 'Ethylhexylglycerin', aliases: [], functions: ['Conservateur', 'Humectant'], description: 'Booster de conservation et humectant doux.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], sources: [COSING],
  },
  {
    inci: 'Sodium Benzoate', aliases: ['potassium sorbate', 'benzoic acid', 'sorbic acid'], matchPrefixes: ['sodium benzoate', 'potassium sorbate'], functions: ['Conservateur'], description: 'Conservateurs alimentaires et cosmétiques courants.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], sources: [COSING],
  },
  {
    inci: 'Disodium EDTA', aliases: ['tetrasodium edta', 'edta', 'trisodium edta'], functions: ['Chélateur'], description: 'Stabilise les formules en neutralisant les ions métalliques.', flags: f({}), sources: [COSING],
  },
  {
    inci: 'Carbomer', aliases: ['xanthan gum', 'acrylates/c10-30 alkyl acrylate crosspolymer', 'hydroxyethylcellulose'], matchPrefixes: ['carbomer', 'xanthan gum', 'hydroxyethylcellulose'], functions: ['Gélifiant', 'Épaississant'], description: 'Agent de texture qui donne gel ou crème.', flags: f({}), sources: [COSING],
  },
  {
    inci: 'Butylene Glycol', aliases: ['propanediol', 'pentylene glycol', 'dipropylene glycol', '1,2-hexanediol', 'propylene glycol', 'hexylene glycol'], matchPrefixes: ['butylene glycol', 'propanediol', 'pentylene glycol', 'dipropylene glycol', '1,2-hexanediol', 'propylene glycol'], functions: ['Humectant', 'Solvant'], displayName: 'Glycols et propanediol', description: 'Solvants et humectants qui améliorent la texture et la pénétration des actifs.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['dryness'], actives: ['humectant'], sources: [COSING],
  },
  {
    inci: 'Adenosine', aliases: [], functions: ['Soin cutané', 'Apaisant'], description: 'Nucléoside utilisé pour son action apaisante et anti-âge.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['fine_lines', 'barrier'], goals: ['anti_age', 'calm'], actives: ['soothing'], sources: [COSING],
  },
  {
    inci: 'Caffeine', aliases: [], functions: ['Antioxydant', 'Vasoconstricteur topique'], displayName: 'Caféine', description: 'Antioxydant utilisé dans les soins contour des yeux pour son effet vasoconstricteur temporaire.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['dark_circles', 'fine_lines'], goals: ['anti_age'], actives: ['antioxidant'], sources: [COSING],
  },
  {
    inci: 'Palmitoyl Tripeptide-1', aliases: ['palmitoyl tetrapeptide-7', 'copper tripeptide-1', 'acetyl hexapeptide-8', 'palmitoyl pentapeptide-4', 'ghk-cu'], matchPrefixes: ['palmitoyl tripeptide', 'palmitoyl tetrapeptide', 'copper tripeptide', 'acetyl hexapeptide', 'palmitoyl pentapeptide', 'palmitoyl dipeptide'], functions: ['Peptides', 'Soin cutané'], displayName: 'Peptides', description: 'Chaînes d’acides aminés utilisées comme actifs de soin (fermeté, barrière).', cautions: ['Les preuves varient selon les peptides et les concentrations.'], flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['fine_lines', 'barrier'], goals: ['anti_age'], actives: ['peptide'], sources: [COSING, 'Littérature sur les peptides cosmétiques'],
  },
  {
    inci: 'Tranexamic Acid', aliases: [], functions: ['Éclaircissant'], displayName: 'Acide tranexamique', description: 'Actif étudié pour le mélasma et les troubles pigmentaires.', benefits: ['Taches', 'Uniformité du teint'], cautions: ['Usage cosmétique à valider avec un professionnel en cas de terrain thromboembolique ou de traitement médical.'], flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['pigmentation', 'redness'], goals: ['brighten'], actives: ['brightening'], sources: [COSING, 'Littérature dermatologique sur l’acide tranexamique topique'],
  },
  {
    inci: 'Kojic Acid', aliases: [], functions: ['Éclaircissant'], displayName: 'Acide kojique', description: 'Agent dépigmentant inhibant la tyrosinase.', cautions: ['Peut irriter ou sensibiliser ; à éviter sur peau sensible.'], flags: f({ irritation: 'moderate' }), goodFor: ['oily', 'combination', 'normal'], concerns: ['pigmentation'], goals: ['brighten'], actives: ['brightening'], sources: [COSING, CIR],
  },
  {
    inci: 'Alpha-Arbutin', aliases: ['arbutin', 'beta-arbutin'], functions: ['Éclaircissant'], displayName: 'Alpha-arbutine', description: 'Dérivé hydroquinonique utilisé pour uniformiser le teint.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['pigmentation', 'dullness'], goals: ['brighten'], actives: ['brightening'], sources: [COSING],
  },
  {
    inci: 'Urea', aliases: [], functions: ['Humectant', 'Kératolytique doux'], displayName: 'Urée', description: 'Humectant et kératolytique doux à faible concentration, utile sur peau sèche ou rugueuse.', cautions: ['À forte concentration, peut picoter sur peau lésée.'], flags: f({ irritation: 'low' }), goodFor: ['dry', 'normal'], concerns: ['dryness', 'texture'], goals: ['hydrate', 'smooth'], actives: ['humectant'], sources: [COSING, CIR],
  },
  {
    inci: 'Lanolin', aliases: ['lanolin alcohol'], functions: ['Émollient', 'Occlusif'], description: 'Cire de laine très occlusive.', cautions: ['Potentiel allergisant ; à éviter en cas d’allergie connue à la laine de lanoline.'], flags: f({ irritation: 'moderate', comedogenic: 'moderate' }), goodFor: ['dry'], concerns: ['dryness', 'barrier'], actives: ['emollient'], sources: [CIR],
  },
  {
    inci: 'Petrolatum', aliases: ['white petrolatum', 'mineral oil', 'paraffinum liquidum'], matchPrefixes: ['petrolatum', 'mineral oil'], functions: ['Occlusif'], displayName: 'Vaseline / huile minérale', description: 'Occlusif très efficace pour limiter la perte d’eau.', flags: f({ irritation: 'low', comedogenic: 'low' }), goodFor: ['dry', 'normal'], concerns: ['dryness', 'barrier'], goals: ['hydrate'], actives: ['emollient', 'barrier'], sources: [CIR],
  },
  {
    inci: 'Melaleuca Alternifolia Leaf Oil', aliases: ['tea tree oil'], functions: ['Huile essentielle', 'Actif anti-imperfections'], displayName: 'Huile essentielle d’arbre à thé', description: 'Huile essentielle étudiée pour son action sur les imperfections.', cautions: ['Peut irriter, sensibiliser et assécher : usage localisé et dilué.', 'À éviter chez la femme enceinte ou allaitante sans avis médical.'], flags: f({ irritation: 'moderate', drying: true, fragrance: true, pregnancy: 'caution' }), goodFor: ['oily'], concerns: ['acne'], goals: ['clarify'], actives: ['acne_active'], sources: [COSING, CIR],
  },
  {
    inci: 'Snail Secretion Filtrate', aliases: [], functions: ['Humectant', 'Soin cutané'], displayName: 'Filtrat de sécrétion d’escargot', description: 'Ingrédient hydratant et apaisant populaire en cosmétique coréenne.', cautions: ['Données cliniques limitées ; test cutané recommandé.'], flags: f({ irritation: 'low' }), goodFor: ['dry', 'normal', 'combination'], concerns: ['dryness', 'barrier', 'fine_lines'], goals: ['hydrate'], actives: ['humectant'], sources: [COSING],
  },
  {
    inci: 'Betaine', aliases: ['sorbitol', 'sodium pca', 'trehalose', 'mannitol'], matchPrefixes: ['betaine', 'sorbitol', 'sodium pca', 'trehalose'], functions: ['Humectant'], displayName: 'Humectants doux (bétaïne, sorbitol, PCA sodium…)', description: 'Humectants qui retiennent l’eau et améliorent le confort.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['dryness'], goals: ['hydrate'], actives: ['humectant'], sources: [COSING],
  },
  {
    inci: 'Ferulic Acid', aliases: ['resveratrol'], matchPrefixes: ['ferulic acid', 'resveratrol'], functions: ['Antioxydant'], description: 'Antioxydant souvent associé à la vitamine C et à la vitamine E pour stabiliser la formule.', flags: f({ irritation: 'low' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['fine_lines', 'sun_protection', 'pigmentation'], goals: ['protect', 'anti_age', 'brighten'], actives: ['antioxidant'], sources: [COSING],
  },
  {
    inci: 'Bakuchiol', aliases: [], functions: ['Actif anti-âge'], displayName: 'Bakuchiol', description: 'Actif végétal présenté comme une alternative plus douce aux rétinoïdes.', cautions: ['Les données de tolérance pendant la grossesse restent limitées : demander un avis médical.'], flags: f({ irritation: 'low', pregnancy: 'caution' }), goodFor: ['dry', 'oily', 'combination', 'normal'], concerns: ['fine_lines', 'texture', 'pigmentation'], goals: ['anti_age', 'smooth'], actives: ['antioxidant'], sources: [COSING, 'Littérature préliminaire sur le bakuchiol'],
  },
  {
    inci: 'Silica', aliases: [], functions: ['Absorbant', 'Agent de texture'], description: 'Silice matifiante qui absorbe l’excès de sébum.', flags: f({ irritation: 'low' }), goodFor: ['oily', 'combination'], concerns: ['oiliness', 'pores'], goals: ['minimize_pores'], actives: ['oil_control'], sources: [COSING],
  },
  {
    inci: 'Kaolin', aliases: ['bentonite', 'clay'], functions: ['Absorbant'], displayName: 'Argiles (kaolin, bentonite)', description: 'Argiles absorbantes utilisées dans les masques pour peaux grasses.', flags: f({ irritation: 'low', drying: true }), goodFor: ['oily', 'combination'], concerns: ['oiliness', 'pores', 'acne'], goals: ['clarify', 'minimize_pores'], sources: [COSING],
  },
  {
    inci: 'Citric Acid', aliases: ['sodium hydroxide', 'sodium citrate', 'sodium chloride', 'potassium hydroxide', 'triethanolamine', 'aminomethyl propanol', 'tromethamine'], matchPrefixes: ['citric acid', 'sodium hydroxide', 'sodium citrate', 'sodium chloride', 'potassium hydroxide', 'triethanolamine', 'tromethamine'], functions: ['Ajusteur de pH', 'Électrolyte'], description: 'Régulateur de pH ou électrolyte de formule, sans rôle actif revendiqué.', flags: f({}), sources: [COSING],
  },
];

export const INGREDIENT_BY_INCI = new Map(INGREDIENTS.map((i) => [normalizeInci(i.inci), i]));

/** Normalise un nom INCI : minuscules, sans accents, ponctuation simplifiée. */
export function normalizeInci(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9%+/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findIngredient(raw: string): IngredientInfo | null {
  const n = normalizeInci(raw);
  if (!n) return null;
  const direct = INGREDIENT_BY_INCI.get(n);
  if (direct) return direct;
  for (const ing of INGREDIENTS) {
    const names = [ing.inci, ...ing.aliases, ...(ing.matchPrefixes || [])].map(normalizeInci);
    for (const name of names) {
      if (!name) continue;
      if (n === name) return ing;
      if (ing.matchPrefixes && ing.matchPrefixes.some((p) => n.startsWith(normalizeInci(p)))) return ing;
    }
  }
  return null;
}
