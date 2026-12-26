import type { Product } from '../products';
import { analyzeCosmetic, type AnalysisProfile, type CosmeticAnalysis } from './cosmetic';

export interface RoutineStep {
  key: string;
  period: 'am' | 'pm';
  order: number;
  title: string;
  productId: string;
  productName: string;
  brand: string;
  category: string;
  frequency: string;
  instructions: string;
  rationale: string;
  keyActives: string[];
  cautions: string[];
  score: number;
}

export interface RoutineAlert {
  level: 'info' | 'warning' | 'danger';
  title: string;
  message: string;
}

export interface GeneratedRoutine {
  name: string;
  amSteps: RoutineStep[];
  pmSteps: RoutineStep[];
  alerts: RoutineAlert[];
  summary: string;
  engineVersion: string;
}

type Scored = { product: Product; analysis: CosmeticAnalysis };

function actives(a: CosmeticAnalysis): Set<string> {
  // On relit les ingrédients reconnus via les correspondances de l'analyse.
  return new Set(a.matched.flatMap((m) => m.functions));
}

function hasActive(a: CosmeticAnalysis, label: RegExp): boolean {
  return a.matched.some((m) => label.test(m.canonical) || label.test(m.displayName));
}

/** Vrai si la formule contient un ingrédient déconseillé (avoid) ou à prudence (caution) pendant la grossesse/allaitement. */
function hasPregnancyRisk(a: CosmeticAnalysis): boolean {
  return a.matched.some((m) => m.flags.pregnancy === 'avoid' || m.flags.pregnancy === 'caution');
}

function pickBest(candidates: Scored[], profile: AnalysisProfile, opts: { allow?: (s: Scored) => boolean; require?: (s: Scored) => boolean; exclude?: string[] } = {}): Scored | null {
  const filtered = candidates.filter((c) => {
    if (opts.exclude?.includes(c.product.id)) return false;
    if (opts.require && !opts.require(c)) return false;
    if (opts.allow && !opts.allow(c)) return false;
    if (profile.sensitivity === 'high' && c.analysis.subscores.suitability < 55) return false;
    return true;
  });
  if (!filtered.length) return null;
  return filtered.sort((a, b) => {
    // Pour un soin actif, privilégier l'efficacité et la tolérance plutôt que le score global.
    const sa = a.analysis.score * 0.5 + a.analysis.subscores.suitability * 0.3 + a.analysis.subscores.effectiveness * 0.2;
    const sb = b.analysis.score * 0.5 + b.analysis.subscores.suitability * 0.3 + b.analysis.subscores.effectiveness * 0.2;
    return sb - sa;
  })[0];
}

function stepFrom(s: Scored, period: 'am' | 'pm', order: number, key: string, title: string, frequency: string, instructions: string, rationale: string): RoutineStep {
  const cautions = s.analysis.matched
    .filter((m) => m.role === 'caution')
    .slice(0, 3)
    .map((m) => `${m.displayName} : ${m.note.split('. ').slice(-1)[0]}`);
  return {
    key,
    period,
    order,
    title,
    productId: s.product.id,
    productName: s.product.name,
    brand: s.product.brand,
    category: s.product.category,
    frequency,
    instructions,
    rationale,
    keyActives: s.analysis.matched.filter((m) => (m.functions || []).some((f) => /actif|exfoliant|humectant|rétinoïde|retinoide|filtre|antioxydant|apaisant|régulateur|soin/i.test(f))).slice(0, 4).map((m) => m.displayName),
    cautions,
    score: s.analysis.score,
  };
}

const SUN_RE = /avobenzone|zinc oxide|titanium dioxide|tinosorb|uvinul|ethylhexyl triazone|homosalate|octocrylene|octisalate|benzophenone/i;

/** Génère une routine matin/soir à partir du catalogue et du profil, avec règles de prudence. */
export function generateRoutine(profile: AnalysisProfile, products: Product[]): GeneratedRoutine {
  const scored: Scored[] = products
    .filter((p) => p.inci_text)
    .map((p) => ({ product: p, analysis: analyzeCosmetic(p.inci_text, profile, { category: p.category, productName: p.name, brand: p.brand }) }));

  const cleansers = scored.filter((s) => s.product.category === 'cleanser');
  const moisturizers = scored.filter((s) => s.product.category === 'moisturizer');
  const sunscreens = scored.filter((s) => s.product.category === 'sunscreen');
  const treatments = scored.filter((s) => s.product.category === 'treatment');
  const eyes = scored.filter((s) => s.product.category === 'eye');

  const concerns = new Set(profile.concerns || []);
  const goals = new Set(profile.goals || []);
  const pregnant = !!(profile.pregnancy || profile.breastfeeding);
  const sensitive = profile.sensitivity === 'high';
  const acneProne = profile.skinType === 'oily' || concerns.has('acne') || concerns.has('oiliness') || concerns.has('pores');
  const wantsAging = concerns.has('fine_lines') || goals.has('anti_age');
  const wantsBrightening = concerns.has('pigmentation') || concerns.has('dullness') || goals.has('brighten');
  const wantsCalm = concerns.has('redness') || concerns.has('barrier') || goals.has('calm') || sensitive;
  const wantsHydration = concerns.has('dryness') || goals.has('hydrate') || profile.skinType === 'dry';
  const wantsTexture = concerns.has('texture') || concerns.has('acne') || concerns.has('pores') || goals.has('smooth') || goals.has('clarify');

  const am: RoutineStep[] = [];
  const pm: RoutineStep[] = [];
  const alerts: RoutineAlert[] = [];
  const used = new Set<string>();

  // --- Nettoyants ---
  const morningCleanser =
    pickBest(cleansers, profile, { allow: (s) => s.product.product_type.toLowerCase().includes('doux') || s.product.product_type.toLowerCase().includes('hydratant') }) ||
    pickBest(cleansers, profile, { allow: (s) => !hasActive(s.analysis, /salicylic/i) });
  const isExfoliatingCleanser = (s: Scored) => /SA |salicylic|exfoliant/i.test(s.product.name + ' ' + s.product.product_type) || hasActive(s.analysis, /salicylic acid/i);
  const eveningCleanser =
    (acneProne || concerns.has('texture')) && !sensitive && !pregnant
      ? pickBest(cleansers, profile, { allow: isExfoliatingCleanser })
      : null;
  // Hors profils à imperfections, le soir reste sur un nettoyant doux : on ne bascule sur un nettoyant
  // exfoliant que si aucun nettoyant non exfoliant n'est disponible (et jamais pendant la grossesse).
  const pmCleanser =
    eveningCleanser ||
    (morningCleanser
      ? pickBest(cleansers, profile, { exclude: [morningCleanser.product.id], allow: (s) => !isExfoliatingCleanser(s) && (!pregnant || !hasPregnancyRisk(s.analysis)) })
      : null) ||
    morningCleanser ||
    pickBest(cleansers, profile, { allow: (s) => !pregnant || !hasPregnancyRisk(s.analysis) });
  const amCleanser = morningCleanser || pickBest(cleansers, profile, { allow: (s) => !pregnant || !hasPregnancyRisk(s.analysis) });

  if (amCleanser) {
    am.push(stepFrom(amCleanser, 'am', 1, 'cleanser-am', 'Nettoyant doux', 'Chaque matin', 'Appliquez sur peau humide, massez doucement 30 secondes puis rincez à l’eau tiède.', 'Élimine le sébum nocturne sans décaper la barrière cutanée.'));
    used.add(amCleanser.product.id);
  }
  if (pmCleanser) {
    const isSa = hasActive(pmCleanser.analysis, /salicylic/i);
    pm.push(
      stepFrom(
        pmCleanser,
        'pm',
        1,
        'cleanser-pm',
        isSa ? 'Nettoyant exfoliant doux' : 'Nettoyant du soir',
        isSa ? '3 à 4 soirs par semaine (pas le même soir qu’un rétinoïde)' : 'Chaque soir',
        isSa
          ? 'Massez 20 à 30 secondes en évitant le contour des yeux, rincez. Ne laissez pas poser comme un masque.'
          : 'Massez doucement pour retirer pollution, sébum et résidus de maquillage, puis rincez.',
        isSa ? 'L’acide salicylique aide à désobstruer les pores sur peau grasse ou à imperfections.' : 'Retire les résidus de la journée pour préparer les soins.',
      ),
    );
    used.add(pmCleanser.product.id);
  }

  // --- Traitement matin ---
  let amTreatment: Scored | null = null;
  if (!sensitive) {
    const amCandidates = treatments.filter(
      (s) =>
        !hasActive(s.analysis, /retinol|retinal|retinyl|retinoate/i) &&
        !hasActive(s.analysis, /glycolic acid|salicylic acid/i) &&
        !(pregnant && hasPregnancyRisk(s.analysis)),
    );
    if (wantsBrightening) {
      amTreatment = pickBest(amCandidates, profile, { allow: (s) => hasActive(s.analysis, /niacinamide|ascorbic/i) });
    } else if (wantsCalm || wantsHydration) {
      amTreatment = pickBest(amCandidates, profile, { allow: (s) => hasActive(s.analysis, /niacinamide|sodium hyaluronate|panthenol|centella/i) });
    } else if (wantsAging) {
      amTreatment = pickBest(amCandidates, profile, { allow: (s) => hasActive(s.analysis, /niacinamide|ascorbic|peptide/i) });
    }
    if (!amTreatment && !pregnant) {
      amTreatment = pickBest(amCandidates, profile, { allow: (s) => hasActive(s.analysis, /niacinamide|ascorbic/i) && !used.has(s.product.id) });
    }
  }
  if (amTreatment) {
    const isVitC = hasActive(amTreatment.analysis, /ascorbic/i);
    am.push(
      stepFrom(
        amTreatment,
        'am',
        2,
        'treatment-am',
        isVitC ? 'Sérum antioxydant' : 'Sérum ciblé',
        'Chaque matin',
        'Appliquez 3 à 4 gouttes sur peau propre et sèche avant l’hydratant. Attendez 1 minute.',
        isVitC
          ? 'La vitamine C soutient la protection antioxydante et l’uniformité du teint ; le SPF potentialise cet effet.'
          : 'Actif choisi pour répondre à vos objectifs sans surcharger votre routine du matin.',
      ),
    );
    used.add(amTreatment.product.id);
  }

  // --- Hydratant matin ---
  const amMoist = pickBest(moisturizers, profile, {
    require: (s) => !hasActive(s.analysis, /avobenzone|octocrylene|homosalate/i) || profile.skinType === 'dry',
    allow: (s) => (profile.skinType === 'oily' ? !/baume|riche/i.test(s.product.product_type) : true),
  }) || pickBest(moisturizers, profile);
  if (amMoist) {
    am.push(stepFrom(amMoist, 'am', 3, 'moisturizer-am', 'Hydratant', 'Chaque matin', 'Appliquez une noisette sur l’ensemble du visage et du cou, en couche fine.', 'Préserve l’hydratation et la barrière cutanée avant la journée.'));
    used.add(amMoist.product.id);
  }

  // --- Solaire matin ---
  const spf = pickBest(sunscreens, profile, { require: (s) => SUN_RE.test(s.product.inci_text) }) || pickBest(sunscreens, profile);
  if (spf) {
    const oily = profile.skinType === 'oily';
    am.push(
      stepFrom(
        spf,
        'am',
        4,
        'sunscreen-am',
        oily ? 'Protection solaire fluide' : 'Protection solaire',
        'Chaque matin, même par temps couvert — à renouveler toutes les 2 heures en extérieur',
        'Appliquez l’équivalent de deux doigts sur le visage et le cou en dernière étape. En extérieur, renouvelez toutes les 2 heures.',
        'Étape essentielle pour prévenir le photo-vieillissement et les taches, et protéger la peau sous actifs.',
      ),
    );
    used.add(spf.product.id);
  } else {
    alerts.push({ level: 'warning', title: 'Aucun solaire dans le catalogue', message: 'Ajoutez une protection solaire SPF 30+ à votre routine du matin, surtout si vous utilisez des acides ou des rétinoïdes.' });
  }

  // --- Traitement soir ---
  let pmTreatment: Scored | null = null;
  const canRetinoid = wantsAging || wantsTexture || wantsBrightening;
  if (pregnant) {
    alerts.push({
      level: 'danger',
      title: 'Grossesse ou allaitement',
      message: 'Les rétinoïdes (rétinol, rétinal, rétinyl) sont exclus de votre routine. Parlez de tout actif anti-âge à votre médecin ou sage-femme.',
    });
  }
  if (!pregnant && canRetinoid && !sensitive) {
    pmTreatment = pickBest(treatments, profile, { allow: (s) => hasActive(s.analysis, /retinol|retinal|retinyl|retinoate/i), exclude: [...used] });
  }
  if (!pmTreatment) {
    // Alternative : BHA sur peau grasse/acnéique (hors grossesse/allaitement), sinon actif compatible.
    const pregnancySafe = (s: Scored) => !pregnant || !hasPregnancyRisk(s.analysis);
    if (acneProne && !sensitive) {
      pmTreatment = pickBest(treatments, profile, {
        allow: (s) => hasActive(s.analysis, /salicylic acid/i) && !used.has(s.product.id) && pregnancySafe(s),
      });
    }
    if (!pmTreatment) {
      pmTreatment = pickBest(treatments, profile, {
        // Pendant la grossesse/allaitement, seuls les soins sans ingrédient à éviter ou à prudence sont retenus.
        allow: (s) => pregnancySafe(s) && (!pregnant && wantsAging ? hasActive(s.analysis, /niacinamide|peptide|bakuchiol/i) : true),
        exclude: [...used],
      });
    }
  }
  let strengthNote = '';
  if (pmTreatment) {
    const retinoid = hasActive(pmTreatment.analysis, /retinol|retinal|retinyl|retinoate/i);
    const bha = hasActive(pmTreatment.analysis, /salicylic acid/i);
    const aha = hasActive(pmTreatment.analysis, /glycolic acid|lactic acid|mandelic acid/i);
    if (retinoid) strengthNote = 'Rétinoïde';
    else if (bha) strengthNote = 'BHA';
    else if (aha) strengthNote = 'AHA';
    const frequency = retinoid
      ? '2 soirs par semaine pendant 2 semaines, puis 3 à 4 soirs par semaine selon la tolérance'
      : bha || aha
        ? '2 à 3 soirs par semaine, jamais le même soir qu’un rétinoïde'
        : hasActive(pmTreatment.analysis, /salicylic acid/i)
          ? '2 soirs par semaine'
          : 'Chaque soir';
    pm.push(
      stepFrom(
        pmTreatment,
        'pm',
        2,
        'treatment-pm',
        strengthNote === 'Rétinoïde' ? 'Soin rétinoïde' : strengthNote === 'BHA' ? 'Exfoliant BHA' : strengthNote === 'AHA' ? 'Exfoliant AHA' : 'Sérum du soir',
        frequency,
        retinoid
          ? 'Appliquez une petite quantité (1 pression) sur peau sèche, évitez le contour des yeux et des lèvres. Terminez par un hydratant. Le matin, SPF obligatoire.'
          : bha || aha
            ? 'Appliquez sur peau propre et sèche en évitant le contour des yeux. Ne rincez pas. Terminez par un hydratant réparateur.'
            : 'Appliquez quelques gouttes sur peau propre, puis scellez avec l’hydratant.',
        retinoid
          ? 'Actif de référence pour les ridules, la texture et les taches, introduit progressivement pour limiter l’irritation.'
          : bha || aha
            ? 'Aide à lisser la surface cutanée et à désobstruer les pores, avec une fréquence encadrée.'
            : 'Actif complémentaire pour vos objectifs du soir.',
      ),
    );
    used.add(pmTreatment.product.id);
    if (retinoid || bha || aha) {
      alerts.push({
        level: 'warning',
        title: strengthNote === 'Rétinoïde' ? 'Introduction progressive du rétinoïde' : 'Fréquence des exfoliants',
        message:
          strengthNote === 'Rétinoïde'
            ? 'Commencez 2 soirs par semaine. Si picotements ou desquamation persistent, espacez et hydratez. Pas de gommage ni d’autre acide le même soir. SPF quotidien indispensable.'
            : 'N’utilisez pas d’autre exfoliant ou rétinoïde le même soir. Arrêtez dès que la peau tiraille ou brûle.',
      });
    }
  }

  // Un nettoyant exfoliant et un rétinoïde ne doivent pas être utilisés le même soir : on rend la consigne explicite.
  const pmCleanserStep = pm.find((s) => s.key === 'cleanser-pm');
  if (pmCleanserStep && pmCleanser && pmTreatment && hasActive(pmCleanser.analysis, /salicylic acid/i) && hasActive(pmTreatment.analysis, /retinol|retinal|retinyl|retinoate/i)) {
    pmCleanserStep.frequency = '3 à 4 soirs par semaine, uniquement les soirs sans rétinoïde';
    pmCleanserStep.instructions = 'Massez 20 à 30 secondes en évitant le contour des yeux, rincez. Les soirs de rétinoïde, remplacez-le par le nettoyant doux du matin.';
    alerts.push({
      level: 'warning',
      title: 'Alternez nettoyant exfoliant et rétinoïde',
      message: 'Le nettoyant à l’acide salicylique et le rétinoïde ne doivent pas être utilisés le même soir. Utilisez le nettoyant doux les soirs de rétinoïde, ou espacez les deux.',
    });
  }

  // --- Hydratant soir ---
  const pmMoist = pickBest(moisturizers, profile, { exclude: [amMoist?.product.id || ''] }) || amMoist || pickBest(moisturizers, profile);
  if (pmMoist) {
    pm.push(
      stepFrom(
        pmMoist,
        'pm',
        3,
        'moisturizer-pm',
        'Hydratant réparateur du soir',
        'Chaque soir',
        hasActive(pmMoist.analysis, /petrolatum|dimethicone/i) || /baume/i.test(pmMoist.product.product_type)
          ? 'Appliquez une couche fine en dernière étape pour limiter la perte en eau pendant la nuit. Réduisez la quantité si la peau est grasse.'
          : 'Appliquez une noisette sur visage et cou pour sceller l’hydratation et favoriser la récupération nocturne.',
        'Soutient la barrière cutanée et améliore la tolérance aux actifs.',
      ),
    );
    used.add(pmMoist.product.id);
  }

  // --- Contour des yeux (optionnel) ---
  const hasEyeConcern = concerns.has('dark_circles') || wantsAging || profile.skinType === 'dry';
  if (hasEyeConcern) {
    const eye = pickBest(eyes, profile);
    if (eye) {
      pm.push(
        stepFrom(
          eye,
          'pm',
          4,
          'eye-pm',
          'Contour des yeux',
          'Chaque soir (facultatif)',
          'Tapotez une petite quantité avec l’annulaire autour de l’orbite, sans frotter.',
          'Soin ciblé pour le contour des yeux, zone plus fine et plus sèche que le reste du visage.',
        ),
      );
    }
  }

  // --- Alertes globales ---
  const retUsed = pmTreatment && hasActive(pmTreatment.analysis, /retinol|retinal|retinyl|retinoate/i);
  const exfUsed = pmTreatment && hasActive(pmTreatment.analysis, /salicylic acid|glycolic acid|lactic acid|mandelic acid/i);
  if (retUsed && exfUsed) {
    alerts.push({ level: 'danger', title: 'Association à éviter', message: 'Un rétinoïde et un exfoliant sont proposés le même soir : à ne pas appliquer simultanément.' });
  }
  if (sensitive) {
    alerts.push({ level: 'info', title: 'Profil sensible : routine simplifiée', message: 'Les actifs forts ont été écartés. Introduisez un seul produit à la fois et arrêtez en cas d’inconfort.' });
  }
  if (profile.preferences?.includes('short_routine')) {
    alerts.push({ level: 'info', title: 'Routine courte demandée', message: 'Les étapes essentielles ont été conservées ; le contour des yeux est facultatif, et le sérum du matin peut être retiré si vous manquez de temps.' });
  }
  if (profile.goals?.includes('protect') || spf) {
    alerts.push({ level: 'info', title: 'Protection solaire quotidienne', message: 'Le SPF est l’étape la plus efficace pour prévenir les taches et le vieillissement cutané. Renouvelez toutes les 2 heures en extérieur.' });
  }

  const amNames = am.map((s) => s.title).join(', ');
  const pmNames = pm.map((s) => s.title).join(', ');
  const summary = `Routine ${profile.skinType === 'dry' ? 'peau sèche' : profile.skinType === 'oily' ? 'peau grasse' : profile.skinType === 'combination' ? 'peau mixte' : 'peau normale'}${sensitive ? ', sensible' : ''} : le matin ${amNames || '—'} ; le soir ${pmNames || '—'}.`;

  return {
    name: 'Ma routine personnalisée',
    amSteps: am,
    pmSteps: pm,
    alerts,
    summary,
    engineVersion: 'routine-rules-v1',
  };
}
