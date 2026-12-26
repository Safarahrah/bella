import { findIngredient, type IngredientInfo, type SkinType, type Sensitivity } from '@/data/ingredients';
import { normalizeInciName, parseInciList } from '../inci';

export interface CosmeticProfile {
  skinType: SkinType;
  sensitivity: Sensitivity;
  concerns: string[];
  goals: string[];
  imperfections?: string[];
  preferences?: string[];
  knownAllergies?: string;
  pregnancy?: boolean;
  breastfeeding?: boolean;
  avoidIngredients?: string;
}

export interface AnalysisProfile extends CosmeticProfile {}

export interface MatchedIngredient {
  inci: string;
  canonical: string;
  displayName: string;
  functions: string[];
  role: 'benefit' | 'caution' | 'neutral';
  note: string;
  flags: IngredientInfo['flags'];
}

export interface ScoreBreakdown {
  axis: 'safety' | 'effectiveness' | 'suitability';
  delta: number;
  reason: string;
}

export interface CosmeticAnalysis {
  score: number;
  grade: string;
  headline: string;
  subscores: { safety: number; effectiveness: number; suitability: number };
  matched: MatchedIngredient[];
  unknown: string[];
  breakdown: ScoreBreakdown[];
  flags: string[];
  recommendations: string[];
  coverage: number;
  engineVersion: string;
}

const clamp = (n: number, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(n)));

export function gradeForScore(score: number): string {
  if (score >= 90) return 'Excellent';
  if (score >= 75) return 'Très bon';
  if (score >= 60) return 'Correct';
  if (score >= 45) return 'Moyen';
  return 'Peu adapté';
}

function has(list: string[] | undefined, value: string): boolean {
  return !!list?.includes(value);
}

function activeSet(matched: IngredientInfo[]): Set<string> {
  const s = new Set<string>();
  for (const m of matched) for (const a of m.actives || []) s.add(a);
  return s;
}

/** Analyse déterministe et explicable d'une liste INCI vis-à-vis d'un profil. */
export function analyzeCosmetic(
  inciText: string,
  profile: CosmeticProfile,
  opts: { category?: string; productName?: string; brand?: string } = {},
): CosmeticAnalysis {
  const rawList = parseInciList(inciText);
  const breakdown: ScoreBreakdown[] = [];
  const flags: string[] = [];
  const recommendations: string[] = [];

  const matchedPairs: Array<{ raw: string; info: IngredientInfo }> = [];
  const unknown: string[] = [];
  for (const raw of rawList) {
    const info = findIngredient(raw);
    if (info) matchedPairs.push({ raw, info });
    else unknown.push(raw);
  }
  const infos = matchedPairs.map((p) => p.info);
  const uniqueInfos = [...new Map(infos.map((i) => [i.inci, i])).values()];
  const actives = activeSet(infos);
  const coverage = rawList.length ? matchedPairs.length / rawList.length : 0;

  const add = (axis: ScoreBreakdown['axis'], delta: number, reason: string) => {
    breakdown.push({ axis, delta, reason });
  };

  // ---------- Sécurité ----------
  let safety = 100;
  const pregnant = !!(profile.pregnancy || profile.breastfeeding);
  const sensitive = profile.sensitivity === 'high';
  const sensitiveMod = profile.sensitivity === 'moderate';
  const dry = profile.skinType === 'dry';
  const oily = profile.skinType === 'oily';
  const acneProne = oily || has(profile.concerns, 'acne') || has(profile.imperfections, 'papules') || has(profile.imperfections, 'whiteheads');
  const fragranceFree = has(profile.preferences, 'fragrance_free');
  const avoidList = (profile.avoidIngredients || '')
    .split(/[,;\n]+/)
    .map((s) => normalizeInciName(s))
    .filter((s) => s.length > 2);
  const allergyList = (profile.knownAllergies || '')
    .split(/[,;\n]+/)
    .map((s) => normalizeInciName(s))
    .filter((s) => s.length > 2);

  let highIrritants = 0;
  let knownCount = 0;
  for (const info of uniqueInfos) {
    const f = info.flags;
    const label = info.displayName || info.inci;
    if (f.prohibitedEu) {
      safety -= 70;
      add('safety', -70, `${label} : ingrédient interdit dans les cosmétiques de l’Union européenne.`);
      flags.push(`Ingrédient interdit dans l’UE : ${label}`);
    }
    if (f.irritation === 'high') {
      highIrritants += 1;
      const dmg = sensitive ? 24 : sensitiveMod ? 16 : 10;
      safety -= dmg;
      add('safety', -dmg, `${label} : potentiel irritant élevé${sensitive ? ' (peau sensible)' : ''}.`);
    } else if (f.irritation === 'moderate') {
      knownCount += 1;
      const dmg = sensitive ? 14 : sensitiveMod ? 8 : 4;
      safety -= dmg;
      add('safety', -dmg, `${label} : potentiel irritant modéré${sensitive ? ' (peau sensible)' : ''}.`);
    }
    if (f.drying && !actives.has('exfoliant_bha') && !actives.has('exfoliant_aha')) {
      const dmg = dry ? 14 : sensitive ? 8 : 4;
      safety -= dmg;
      add('safety', -dmg, `${label} : effet desséchant${dry ? ' sur peau sèche' : ''}.`);
    }
    if (f.fragrance) {
      const dmg = fragranceFree ? (sensitive ? 22 : 14) : sensitive ? 16 : sensitiveMod ? 8 : 3;
      safety -= dmg;
      add('safety', -dmg, `${label} : substance parfumante${sensitive || fragranceFree ? ' à éviter selon votre profil' : ''}.`);
      flags.push(`Parfum / allergène : ${label}`);
    }
    if (f.comedogenic === 'high' && acneProne) {
      safety -= 12;
      add('safety', -12, `${label} : potentiel comédogène élevé, peu adapté aux peaux grasses ou acnéiques.`);
    }
    if (f.pregnancy === 'avoid') {
      if (pregnant) {
        safety -= 45;
        add('safety', -45, `${label} : à éviter pendant la grossesse ou l’allaitement.`);
        flags.push(`Grossesse / allaitement : éviter ${label}`);
      } else {
        knownCount += 1;
      }
    } else if (f.pregnancy === 'caution') {
      if (pregnant) {
        safety -= 15;
        add('safety', -15, `${label} : prudence pendant la grossesse ou l’allaitement, avis professionnel recommandé.`);
        flags.push(`Grossesse / allaitement : prudence avec ${label}`);
      }
    }
    if (f.comedogenic === 'moderate' && acneProne) {
      safety -= 6;
      add('safety', -6, `${label} : émollient riche pouvant contribuer à obstruer les pores.`);
    }
    if (f.irritation) knownCount += 1;

    const norm = normalizeInciName(info.inci);
    const aliasNorms = info.aliases.map(normalizeInciName);
    if (avoidList.some((a) => norm.includes(a) || aliasNorms.some((al) => al.includes(a)))) {
      safety -= 40;
      add('safety', -40, `${label} : figure dans vos ingrédients à éviter.`);
      flags.push(`Ingrédient à éviter selon votre profil : ${label}`);
    }
    if (allergyList.some((a) => norm.includes(a) || aliasNorms.some((al) => al.includes(a)))) {
      safety -= 35;
      add('safety', -35, `${label} : correspond à une allergie connue renseignée dans votre profil.`);
      flags.push(`Allergie déclarée : ${label}`);
    }
  }
  if (highIrritants >= 2) {
    safety -= 8;
    add('safety', -8, 'Plusieurs actifs potentiellement irritants sont associés dans la même formule.');
  }
  safety = clamp(safety);

  // ---------- Efficacité (adéquation actifs ↔ objectifs) ----------
  let effectiveness = 22;
  const concernSet = new Set(profile.concerns || []);
  const goalSet = new Set(profile.goals || []);
  const relevantActives: string[] = [];
  const seenActive = new Set<string>();
  for (const info of uniqueInfos) {
    for (const a of info.actives || []) {
      if (seenActive.has(a)) continue;
      seenActive.add(a);
      const byConcern = (info.concerns || []).filter((c) => concernSet.has(c)).length;
      const byGoal = (info.goals || []).filter((g) => goalSet.has(g)).length;
      const relevance = byConcern * 2 + byGoal * 2;
      if (relevance > 0) {
        const gain = Math.min(18, 6 + relevance * 2);
        effectiveness += gain;
        relevantActives.push(info.displayName || info.inci);
        add('effectiveness', gain, `${info.displayName || info.inci} cible ${[...(info.concerns || []), ...(info.goals || [])].length ? 'vos préoccupations' : 'la formule'} (${byConcern + byGoal} correspondance${byConcern + byGoal > 1 ? 's' : ''}).`);
      } else if (info.actives?.length) {
        effectiveness += 2;
        add('effectiveness', 2, `${info.displayName || info.inci} : actif reconnu, sans cible directe dans votre profil.`);
      }
    }
  }
  const cat = opts.category || 'other';
  const categoryRules: Record<string, { test: () => boolean; delta: number; reason: string }[]> = {
    cleanser: [
      { test: () => actives.has('surfactant_mild') && !actives.has('surfactant_harsh'), delta: 28, reason: 'Tensioactifs doux adaptés à un nettoyage quotidien.' },
      { test: () => actives.has('surfactant_harsh'), delta: -12, reason: 'Tensioactif décapant : efficacité nettoyante réelle mais tolérance moindre.' },
      { test: () => !actives.has('surfactant_mild') && !actives.has('surfactant_harsh'), delta: -8, reason: 'Aucun tensioactif identifié dans la base : pouvoir nettoyant incertain.' },
    ],
    moisturizer: [
      { test: () => ['humectant', 'emollient', 'barrier', 'ceramide'].some((a) => actives.has(a)), delta: 26, reason: 'Contient des humectants, émollients ou lipides de barrière adaptés à l’hydratation.' },
      { test: () => !['humectant', 'emollient', 'barrier', 'ceramide'].some((a) => actives.has(a)), delta: -10, reason: 'Peu d’actifs hydratants ou émollients identifiés.' },
    ],
    sunscreen: [
      { test: () => actives.has('uv_filter'), delta: 45, reason: 'Filtres UV identifiés dans la formule.' },
      { test: () => !actives.has('uv_filter'), delta: -22, reason: 'Aucun filtre UV reconnu : la protection solaire n’est pas démontrée par cette liste.' },
    ],
    treatment: [
      { test: () => relevantActives.length > 0, delta: 20, reason: 'Actif ciblant directement vos objectifs.' },
      { test: () => relevantActives.length === 0 && ['exfoliant_bha', 'exfoliant_aha', 'retinoid', 'niacinamide', 'vitamin_c', 'soothing', 'peptide', 'acne_active', 'brightening', 'antioxidant'].some((a) => actives.has(a)), delta: 6, reason: 'Actif reconnu mais peu aligné avec vos objectifs actuels.' },
      { test: () => ![...actives].some((a) => ['exfoliant_bha', 'exfoliant_aha', 'retinoid', 'niacinamide', 'vitamin_c', 'soothing', 'peptide', 'acne_active', 'brightening', 'antioxidant', 'oil_control'].includes(a)), delta: -12, reason: 'Aucun actif ciblé identifié pour un soin de type traitement.' },
    ],
    eye: [
      { test: () => actives.has('antioxidant') || actives.has('peptide') || actives.has('humectant'), delta: 24, reason: 'Actifs adaptés au contour des yeux (hydratation, antioxydants ou peptides).' },
      { test: () => !(actives.has('antioxidant') || actives.has('peptide') || actives.has('humectant')), delta: -10, reason: 'Peu d’actifs pertinents pour le contour des yeux.' },
    ],
    toner: [{ test: () => relevantActives.length > 0 || ['humectant', 'soothing'].some((a) => actives.has(a)), delta: 18, reason: 'Tonifiant avec actifs ciblés ou apaisants.' }],
    mask: [{ test: () => relevantActives.length > 0 || ['oil_control', 'soothing'].some((a) => actives.has(a)), delta: 18, reason: 'Masque avec actifs ciblés.' }],
    other: [],
  };
  for (const rule of categoryRules[cat] || []) {
    if (rule.test()) {
      effectiveness += rule.delta;
      add('effectiveness', rule.delta, rule.reason);
      break;
    }
  }
  if (cat === 'other' && relevantActives.length === 0 && actives.size === 0) {
    effectiveness -= 5;
    add('effectiveness', -5, 'Aucun actif identifiable : efficacité impossible à estimer.');
  }
  effectiveness = clamp(effectiveness);

  // ---------- Adéquation au profil ----------
  let suitability = 76;
  const addSuit = (d: number, reason: string) => {
    suitability += d;
    add('suitability', d, reason);
  };
  if (dry) {
    if (actives.has('surfactant_harsh')) addSuit(-16, 'Tensioactifs décapants : risque de tiraillements sur peau sèche.');
    if (['emollient', 'barrier', 'ceramide', 'humectant'].some((a) => actives.has(a))) addSuit(8, 'Actifs hydratants et émollients bien adaptés à une peau sèche.');
    if (actives.has('exfoliant_bha') || actives.has('exfoliant_aha')) addSuit(-6, 'Exfoliant : à introduire prudemment sur peau sèche.');
  }
  if (oily) {
    let rich = false;
    for (const info of uniqueInfos) {
      if (info.flags.comedogenic === 'high') {
        addSuit(-16, `${info.displayName || info.inci} : comédogénicité élevée, risque de pores obstrués sur peau grasse.`);
        rich = true;
      } else if (info.flags.comedogenic === 'moderate') {
        addSuit(-6, `${info.displayName || info.inci} : texture riche, à surveiller sur peau grasse.`);
        rich = true;
      }
    }
    if (['oil_control', 'exfoliant_bha', 'niacinamide', 'humectant'].some((a) => actives.has(a))) addSuit(8, 'Actifs matifiants, séborégulateurs ou hydratants légers adaptés à une peau grasse.');
    if (rich && !['oil_control', 'exfoliant_bha'].some((a) => actives.has(a))) addSuit(-4, 'Formule relativement riche pour une peau grasse.');
  }
  if (sensitive) {
    const hasSoothing = ['soothing', 'barrier', 'ceramide'].some((a) => actives.has(a));
    if (hasSoothing) addSuit(10, 'Actifs apaisants ou réparateurs adaptés à une peau sensible.');
    if (uniqueInfos.some((i) => i.flags.irritation === 'high' || i.flags.fragrance || i.flags.drying)) addSuit(-12, 'Présence d’ingrédients irritants, parfumants ou desséchants : peu adapté à une peau sensible.');
    if (uniqueInfos.length > 0 && uniqueInfos.length <= 14 && !uniqueInfos.some((i) => i.flags.fragrance)) addSuit(5, 'Formule relativement courte et sans parfum identifié.');
  }
  if (pregnant) {
    if (uniqueInfos.some((i) => i.flags.pregnancy === 'avoid')) addSuit(-45, 'Contient un ingrédient déconseillé pendant la grossesse ou l’allaitement.');
    else if (uniqueInfos.some((i) => i.flags.pregnancy === 'caution')) addSuit(-12, 'Contient un ingrédient à utiliser avec prudence pendant la grossesse ou l’allaitement.');
    else addSuit(5, 'Aucun ingrédient signalé comme déconseillé pendant la grossesse dans notre base.');
  }
  if (fragranceFree && uniqueInfos.some((i) => i.flags.fragrance)) addSuit(-15, 'Vous préférez sans parfum : des substances parfumantes ou allergènes sont présentes.');
  if ((has(profile.preferences, 'rich_texture') && dry) || (has(profile.preferences, 'light_texture') && oily)) addSuit(5, 'Texture cohérente avec votre préférence déclarée.');
  if (avoidList.length && uniqueInfos.some((i) => avoidList.some((a) => normalizeInciName(i.inci).includes(a) || i.aliases.map(normalizeInciName).some((al) => al.includes(a))))) {
    addSuit(-30, 'Un ingrédient présent figure dans votre liste d’exclusion.');
  }
  // Une peau grasse avec préférence texture légère et un produit riche
  if (oily && has(profile.preferences, 'rich_texture')) addSuit(3, 'Préférence pour les textures riches prise en compte.');
  suitability = clamp(suitability);

  // ---------- Synthèse ----------
  // Aucun ingrédient reconnu : rien n'est évaluable. On neutralise sécurité et adéquation (avec les lignes
  // explicatives correspondantes) pour qu'une liste vide ou illisible n'obtienne jamais un score élevé.
  const recognized = uniqueInfos.length > 0;
  if (!recognized) {
    safety = 0;
    suitability = 0;
    add('safety', -100, 'Aucun ingrédient reconnu : la sécurité de la formule ne peut pas être évaluée.');
    add('suitability', -76, 'Aucun ingrédient reconnu : l’adéquation au profil ne peut pas être évaluée.');
  }
  const score = clamp(safety * 0.4 + effectiveness * 0.35 + suitability * 0.25);

  if (coverage < 0.5) {
    flags.push(`Liste INCI partiellement reconnue (${Math.round(coverage * 100)} % des ingrédients) : l’analyse peut être incomplète.`);
    recommendations.push('Vérifiez l’orthographe de la liste INCI ou photographiez l’étiquette pour améliorer la reconnaissance.');
  }
  if (rawList.length === 0) flags.push('Aucun ingrédient détecté.');
  if (cat === 'sunscreen' && !actives.has('uv_filter')) recommendations.push('Choisissez un solaire dont la liste contient des filtres UV reconnus (par ex. avobenzone, oxyde de zinc, Tinosorb, Uvinul).');
  if (sensitive && ['exfoliant_bha', 'exfoliant_aha', 'retinoid'].some((a) => actives.has(a))) recommendations.push('Peau sensible : espacez cet actif et effectuez un test sur une petite zone avant utilisation.');
  if ((actives.has('retinoid') && (actives.has('exfoliant_aha') || actives.has('exfoliant_bha'))) || (actives.has('exfoliant_aha') && actives.has('exfoliant_bha'))) {
    flags.push('Plusieurs actifs forts sont présents : n’ajoutez pas d’autre exfoliant ou rétinoïde le même soir.');
    recommendations.push('Alternez les soirs entre exfoliant et rétinoïde, et appliquez une protection solaire le matin.');
  }
  if (actives.has('retinoid')) recommendations.push('Utilisez le rétinoïde le soir, 2 à 3 fois par semaine au début, avec un hydratant et un SPF le jour.');
  if (actives.has('exfoliant_aha') || actives.has('exfoliant_bha')) recommendations.push('Exfoliant : limitez la fréquence et surveillez toute sensation de brûlure ou de desquamation.');
  if (actives.has('uv_filter') && profile.goals && !goalSet.has('protect')) recommendations.push('Astuce : ajoutez « Protéger du soleil » à vos objectifs pour recevoir des rappels de SPF quotidien.');
  if (dry && ['surfactant_harsh', 'drying'].some((a) => actives.has(a))) recommendations.push('Préférez un nettoyant doux sans tensioactif décapant pour votre peau sèche.');
  if (pregnant && uniqueInfos.some((i) => i.flags.pregnancy === 'avoid')) recommendations.push('Grossesse ou allaitement : parlez de cette formule à votre médecin ou à votre sage-femme avant de l’utiliser.');
  if (recommendations.length === 0) recommendations.push('Introduisez ce produit seul, un actif à la fois, pendant 1 à 2 semaines pour évaluer votre tolérance.');

  // Rôles par ingrédient
  const matched: MatchedIngredient[] = [];
  for (const { raw, info } of matchedPairs) {
    if (matched.some((m) => m.canonical === info.inci)) continue;
    const caution =
      info.flags.prohibitedEu ||
      info.flags.irritation === 'high' ||
      (info.flags.irritation === 'moderate' && (sensitive || sensitiveMod || info.flags.fragrance)) ||
      info.flags.fragrance ||
      info.flags.drying ||
      (pregnant && !!info.flags.pregnancy) ||
      (acneProne && (info.flags.comedogenic === 'high' || info.flags.comedogenic === 'moderate'));
    const benefit =
      (info.actives || []).some((a) => relevantActives.length >= 0 && (info.concerns || []).some((c) => concernSet.has(c))) ||
      (info.actives || []).some((a) => (info.goals || []).some((g) => goalSet.has(g))) ||
      (!caution && ['soothing', 'barrier', 'humectant', 'ceramide', 'emollient', 'uv_filter'].some((a) => info.actives?.includes(a as never)));
    let note = info.description;
    if (info.cautions?.length) note = `${info.description} ${info.cautions[0]}`;
    matched.push({
      inci: raw,
      canonical: info.inci,
      displayName: info.displayName || info.inci,
      functions: info.functions,
      role: caution ? 'caution' : benefit ? 'benefit' : 'neutral',
      note,
      flags: info.flags,
    });
  }

  let headline = 'Analyse terminée.';
  if (!recognized) headline = 'Analyse impossible : aucun ingrédient n’a été reconnu dans la liste.';
  else if (flags.some((f) => f.startsWith('Ingrédient interdit'))) headline = 'Formule à éviter : un ingrédient interdit dans l’UE a été identifié.';
  else if (pregnant && flags.some((f) => f.includes('Grossesse / allaitement : éviter'))) headline = 'Formule déconseillée pendant la grossesse ou l’allaitement.';
  else if (score >= 85) headline = 'Formule globalement bien adaptée à votre profil.';
  else if (score >= 65) headline = 'Formule correcte, avec quelques points d’attention.';
  else if (score >= 45) headline = 'Formule moyennement adaptée : lisez les points de vigilance.';
  else headline = 'Formule peu adaptée à votre profil selon nos critères.';

  return {
    score,
    grade: gradeForScore(score),
    headline,
    subscores: { safety, effectiveness, suitability },
    matched,
    unknown,
    breakdown,
    flags: [...new Set(flags)],
    recommendations: [...new Set(recommendations)],
    coverage,
    engineVersion: 'cosmetic-rules-v1',
  };
}
