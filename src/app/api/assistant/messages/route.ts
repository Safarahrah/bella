import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { HttpError } from '@/lib/auth';
import { requireProUser } from '@/lib/plan';
import { query, queryOne } from '@/lib/db';
import { messageSchema } from '@/lib/validation';
import { checkQuota, recordUsage } from '@/lib/usage';
import { getProfile, toCosmeticProfile } from '@/lib/profile';
import { AiUnavailableError, fallbackSafetyMessage, generateAiReply, safetyFlagFor, type AiMessage } from '@/lib/ai';
import { loadAiProductContext } from '@/lib/ai-context';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';
// Un appel Gemini/OpenAI réel peut dépasser le délai serverless par défaut (souvent 10 s).
// Sans cette limite explicite, la fonction peut être coupée avant d'écrire la réponse.
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireProUser();
    const ip = clientIp(req);
    enforceRateLimit(`assistant:${user.id}`, 30, 5 * 60 * 1000);
    const body = messageSchema.parse(await readJson(req));
    const profile = await getProfile(user.id);
    if (!profile) throw new HttpError(400, 'Complétez votre profil de peau avant de solliciter l’assistant.');
    if (!profile.consentAIAt) throw new HttpError(403, 'Consentement requis : autorisez l’assistant IA dans votre profil pour continuer.');

    // Conversation existante ou nouvelle
    let conversationId = body.conversationId || null;
    if (conversationId) {
      const c = await queryOne<{ id: string }>('SELECT id FROM conversations WHERE id = $1 AND user_id = $2', [conversationId, user.id]);
      if (!c) throw new HttpError(404, 'Conversation introuvable.');
    }
    const isNew = !conversationId;
    if (isNew) {
      const title = body.content.replace(/\s+/g, ' ').trim().slice(0, 60) + (body.content.length > 60 ? '…' : '');
      const created = await queryOne<{ id: string }>('INSERT INTO conversations (user_id, title) VALUES ($1,$2) RETURNING id', [user.id, title]);
      conversationId = created!.id;
    }

    await checkQuota(user.id, 'assistant_message');

    const prev = await query<{ role: 'user' | 'assistant'; content: string }>(
      `SELECT role, content FROM messages WHERE conversation_id = $1 AND role IN ('user','assistant') ORDER BY created_at DESC, id DESC LIMIT 12`,
      [conversationId],
    );
    const history: AiMessage[] = prev.reverse();
    const flag = safetyFlagFor(body.content);

    // Contexte produits réel (routine, INCI, recommandations vérifiées, derniers scans).
    // En cas d'échec de chargement, l'assistant répond sans contexte plutôt que de bloquer.
    let aiContext = '';
    let grounding = { products: 0, recommendations: 0, routineSteps: 0 };
    try {
      const ctx = await loadAiProductContext(user.id, profile);
      aiContext = ctx.text;
      grounding = ctx.stats;
    } catch (e) {
      console.warn('[assistant] contexte produits indisponible:', e instanceof Error ? e.message : 'erreur inconnue');
    }

    let text: string;
    let provider = 'fallback';
    let model = 'fallback';
    let fallback = false;
    const aiStartedAt = Date.now();
    try {
      const ai = await generateAiReply({ profile, history, userMessage: body.content, context: aiContext || undefined });
      text = ai.text;
      provider = ai.provider;
      model = ai.model;
      console.info(`[assistant] réponse fournisseur=${provider} modèle=${model} durée=${Date.now() - aiStartedAt}ms caractères=${ai.text.length} produitsContexte=${grounding.products}`);
    } catch (e) {
      if (!(e instanceof AiUnavailableError)) throw e;
      if (flag === 'urgence_psychologique' || flag === 'urgence_allergique' || flag === 'orientation_medicale') {
        text = fallbackSafetyMessage(flag);
        fallback = true;
        console.warn(`[assistant] repli sécurité flag=${flag} durée=${Date.now() - aiStartedAt}ms`);
      } else {
        console.error(`[assistant] échec tous fournisseurs durée=${Date.now() - aiStartedAt}ms: ${e.message}`);
        throw new HttpError(503, 'L’assistant IA est momentanément indisponible (aucun fournisseur n’a répondu). Votre message n’a pas été comptabilisé, réessayez plus tard.');
      }
    }

    const userMsg = await queryOne(
      `INSERT INTO messages (conversation_id, role, content, safety_flag) VALUES ($1,'user',$2,$3) RETURNING id, role, content, safety_flag, created_at`,
      [conversationId, body.content, flag],
    );
    const assistantMsg = await queryOne(
      `INSERT INTO messages (conversation_id, role, content, safety_flag) VALUES ($1,'assistant',$2,$3) RETURNING id, role, content, safety_flag, created_at`,
      [conversationId, text, fallback ? 'reponse_securite' : flag],
    );
    await query('UPDATE conversations SET provider = $2, model = $3, updated_at = now() WHERE id = $1', [conversationId, provider, model]);
    if (!fallback) await recordUsage(user.id, 'assistant_message');
    await audit('assistant.message', { actorId: user.id, entityType: 'conversation', entityId: conversationId || undefined, metadata: { provider, model, fallback, flagged: !!flag }, ip });

    return json({
      conversationId,
      isNew,
      userMessage: userMsg,
      assistantMessage: assistantMsg,
      provider,
      model,
      fallback,
      grounding,
      notice: fallback ? 'Réponse de sécurité affichée car le fournisseur IA est indisponible ; elle ne remplace pas un avis médical.' : undefined,
    }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
