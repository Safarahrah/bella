// Construit le contexte « produits réels » transmis à l'assistant IA : routine active, produits
// ajoutés, recommandations vérifiées, derniers scans et listes INCI réelles. Aucune donnée n'est inventée :
// l'IA reçoit uniquement ce qui existe dans la base BELLA et doit signaler ce qui manque.

import { query, queryOne } from './db';
import { toCosmeticProfile, type Profile } from './profile';
import { listProducts } from './products';
import { listRoutineProducts, type RoutineProductEntry } from './routine-products';
import { analyzeCosmetic } from './engine/cosmetic';
import {
  buildRecommendations,
  findDeclaredConflicts,
  recommendationContextLines,
  type RecommendationsResult,
  type RoutineLikeStep,
} from './engine/recommendations';

export interface RecentScanSummary {
  name?: string;
  brand?: string;
  score?: number;
  source?: string;
  flags?: string[];
  createdAt?: string;
}

export interface AiProductContextInput {
  profile: Profile;
  routine?: { am_steps?: RoutineLikeStep[]; pm_steps?: RoutineLikeStep[] } | null;
  routineProducts?: RoutineProductEntry[];
  recommendations?: RecommendationsResult | null;
  recentScans?: RecentScanSummary[];
  maxChars?: number;
}

export interface AiProductContext {
  text: string;
  stats: { products: number; recommendations: number; routineSteps: number };
}

function clip(text: string, max: number): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function buildAiProductContext(input: AiProductContextInput): AiProductContext {
  const { profile, routine, routineProducts = [], recommendations, recentScans = [] } = input;
  const maxChars = input.maxChars ?? 6000;
  const lines: string[] = [];
  const productNames = new Set<string>();
  let routineSteps = 0;

  lines.push('=== DONNÉES RÉELLES BELLA (base locale + Open Beauty Facts, ODbL) ===');
  lines.push('N’utilise que les produits, listes INCI et recommandations ci-dessous. Si une information manque, dis-le sans supposer.');

  const allergies = (profile.knownAllergies || '').trim();
  const avoid = (profile.avoidIngredients || '').trim();
  lines.push(`Allergies déclarées : ${allergies || 'aucune renseignée'}. Ingrédients à éviter : ${avoid || 'aucun'}.`);
  lines.push('Règle absolue : ne recommande jamais un produit contenant un ingrédient de ces listes (même partiellement).');

  const am = routine?.am_steps || [];
  const pm = routine?.pm_steps || [];
  if (am.length || pm.length) {
    lines.push('');
    lines.push('Routine active générée par les règles BELLA :');
    for (const [label, steps] of [['Matin', am], ['Soir', pm]] as const) {
      if (!steps.length) {
        lines.push(`- ${label} : aucune étape.`);
        continue;
      }
      for (const s of steps) {
        routineSteps += 1;
        if (s.productId) productNames.add(s.productId);
        lines.push(`- ${label} — ${s.title || 'Étape'} : ${s.productName || 'produit'}${s.brand ? ` (${s.brand})` : ''}${s.frequency ? `, fréquence : ${s.frequency}` : ''}.`);
      }
    }
  } else {
    lines.push('');
    lines.push('Aucune routine générée n’est enregistrée : ne prétends pas connaître les étapes habituelles de l’utilisateur.');
  }

  if (routineProducts.length) {
    lines.push('');
    lines.push('Produits ajoutés manuellement à la routine actuelle :');
    for (const rp of routineProducts) {
      const p = rp.product;
      productNames.add(p.id);
      const cp = toCosmeticProfile(profile);
      const conflicts = findDeclaredConflicts(p.inci_text, profile);
      const analysis = p.inci_text ? analyzeCosmetic(p.inci_text, cp, { category: p.category, productName: p.name, brand: p.brand }) : null;
      const period = rp.period === 'both' ? 'matin et soir' : rp.period === 'am' ? 'matin' : 'soir';
      lines.push(
        `- ${p.brand ? `${p.brand} — ` : ''}${p.name} (${period}) | INCI : ${p.inci_text ? clip(p.inci_text, 260) : 'MANQUANTE'}${analysis ? ` | score ${analysis.score}/100, adéquation ${analysis.subscores.suitability}/100` : ''}${conflicts.length ? ` | ⚠ CONTIENT UN INGRÉDIENT DÉCLARÉ À ÉVITER/ALLERGÈNE : ${conflicts.map((c) => c.ingredient).join(', ')} — signale-le sans le recommander` : ''}${analysis?.flags.length ? ` | points de vigilance : ${clip(analysis.flags.join(' '), 200)}` : ''}`,
      );
    }
  }

  if (recommendations) {
    lines.push('');
    if (recommendations.recommendations.length) {
      lines.push('Recommandations VÉRIFIÉES par les règles BELLA (à ne pas contredire ; tu peux les expliquer) :');
      for (const line of recommendationContextLines(recommendations, 5)) lines.push(line);
    } else {
      lines.push('Recommandations vérifiées : aucune. ' + recommendations.summary);
    }
    const allergenExcluded = recommendations.excluded.filter((e) => e.kind === 'allergen' || e.kind === 'avoid');
    if (allergenExcluded.length) {
      lines.push(
        `Produits écartés par les règles (allergènes/ingrédients à éviter) : ${allergenExcluded.slice(0, 6).map((e) => e.name).join(', ')}. Ne les recommande jamais.`,
      );
    }
    lines.push('Si tu proposes une autre piste que ces recommandations, écris explicitement « Suggestion IA — à vérifier » et explique tes limites.');
  }

  if (recentScans.length) {
    lines.push('');
    lines.push('Derniers scans cosmétiques réels :');
    for (const s of recentScans) {
      lines.push(
        `- ${s.brand ? `${s.brand} — ` : ''}${s.name || 'produit'} : score ${s.score ?? '?'} /100${s.source ? `, source ${s.source}` : ''}${s.flags?.length ? `, signaux : ${clip(s.flags.join(' ; '), 220)}` : ''}${s.createdAt ? ` (${s.createdAt.slice(0, 10)})` : ''}.`,
      );
    }
  }

  const text = clip(lines.join('\n'), maxChars);
  return {
    text,
    stats: { products: productNames.size, recommendations: recommendations?.recommendations.length ?? 0, routineSteps },
  };
}

/** Charge depuis la base toutes les données réelles utiles à l'assistant pour un utilisateur. */
export async function loadAiProductContext(userId: string, profile: Profile): Promise<{ text: string; stats: { products: number; recommendations: number; routineSteps: number } }> {
  const [routine, routineProducts, products, scans] = await Promise.all([
    queryOne<{ am_steps: RoutineLikeStep[]; pm_steps: RoutineLikeStep[] }>(
      'SELECT am_steps, pm_steps FROM routines WHERE user_id = $1 AND active = true ORDER BY created_at DESC LIMIT 1',
      [userId],
    ),
    listRoutineProducts(userId),
    listProducts(),
    query<{ product_snapshot: Record<string, unknown>; score: number; source: string; analysis: { flags?: string[] }; created_at: string }>(
      'SELECT product_snapshot, score, source, analysis, created_at FROM cosmetics_scans WHERE user_id = $1 ORDER BY created_at DESC LIMIT 3',
      [userId],
    ),
  ]);
  const recommendations = buildRecommendations(toCosmeticProfile(profile), products, {
    routine: routine ? { amSteps: routine.am_steps, pmSteps: routine.pm_steps } : null,
    routineProducts: routineProducts.map((rp) => ({ productId: rp.productId, period: rp.period })),
  });
  const ctx = buildAiProductContext({
    profile,
    routine,
    routineProducts,
    recommendations,
    recentScans: scans.map((s) => ({
      name: typeof s.product_snapshot?.name === 'string' ? s.product_snapshot.name : undefined,
      brand: typeof s.product_snapshot?.brand === 'string' ? s.product_snapshot.brand : undefined,
      score: s.score,
      source: s.source,
      flags: Array.isArray(s.analysis?.flags) ? s.analysis.flags.slice(0, 3) : [],
      createdAt: s.created_at,
    })),
  });
  return ctx;
}
