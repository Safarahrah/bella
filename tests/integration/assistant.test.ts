import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerProUser, registerTestUser, registerUserWithProfile } from '../helpers/client';
import { dbQuery } from '../helpers/db';

afterAll(async () => {
  await dbQuery(`DELETE FROM users WHERE email ILIKE '%integration.bella.test'`);
});

let ollamaReachable = false;
let ollamaWarm = false;
const ollamaBase = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
const ollamaModel = process.env.OLLAMA_MODEL || 'qwen2.5:3b';

/**
 * Pré-chauffe le modèle Ollama local (chargement en mémoire CPU, ~15–60 s) pour rendre
 * le test d'IA réelle déterministe. Si Ollama n'est pas joignable, les tests le signalent
 * explicitement et vérifient alors le comportement d'indisponibilité (503 / repli signalé).
 */
beforeAll(async () => {
  try {
    const tags = await fetch(`${ollamaBase}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!tags.ok) return;
    const data = (await tags.json()) as { models?: Array<{ name?: string }> };
    ollamaReachable = !!data.models?.some((m) => m.name === ollamaModel || (m.name || '').startsWith(`${ollamaModel.split(':')[0]}:`));
    if (!ollamaReachable) return;
    const res = await fetch(`${ollamaBase}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: ollamaModel,
        stream: false,
        keep_alive: '8m',
        messages: [{ role: 'user', content: 'Réponds uniquement : OK' }],
        options: { temperature: 0, num_predict: 4 },
      }),
      signal: AbortSignal.timeout(200_000),
    });
    ollamaWarm = res.ok;
    if (!res.ok) console.warn(`[assistant.test] Ollama joignable mais pré-chauffage en échec (HTTP ${res.status}).`);
  } catch (e) {
    console.warn(`[assistant.test] Ollama indisponible (${e instanceof Error ? e.message : 'erreur'}) : le test d'IA réelle vérifiera le repli explicite.`);
  }
}, 240_000);

describe('assistant IA : consentement, persistance et fournisseur réel', () => {
  it('exige un profil complete et le consentement IA explicite (contrôle serveur)', async () => {
    const sansProfil = await registerProUser('ai-noprofile');
    const r1 = await sansProfil.client.post('/api/assistant/messages', { content: 'Bonjour, une question sur ma routine.' });
    expect(r1.status).toBe(400);
    expect(r1.data.error).toMatch(/Complétez votre profil/i);

    const sansConsentement = await registerUserWithProfile('ai-noconsent', { consentAI: false });
    const r2 = await sansConsentement.client.post('/api/assistant/messages', { content: 'Bonjour, une question sur ma routine.' });
    expect(r2.status).toBe(403);
    expect(r2.data.error).toMatch(/Consentement requis/i);
    // Aucune conversation ni message ne doit être créé quand le consentement manque.
    expect((await sansConsentement.client.get('/api/assistant/conversations')).data.conversations.length).toBe(0);
    const msgs = await dbQuery(
      `SELECT m.id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.user_id = $1`,
      [sansConsentement.user.id],
    );
    expect(msgs.length).toBe(0);

    const consented = await registerUserWithProfile('ai-valid');
    expect((await consented.client.post('/api/assistant/messages', { content: '' })).status).toBe(400);
    expect((await consented.client.post('/api/assistant/messages', { content: 'x'.repeat(4001) })).status).toBe(400);
    expect((await consented.client.post('/api/assistant/messages', { content: 'Bonjour', conversationId: 'pas-un-uuid' })).status).toBe(400);
  });

  it('répond via le fournisseur IA réel (Ollama local), persiste la conversation et son historique', async (ctx) => {
    const u = await registerUserWithProfile('ai-real');
    if (ollamaReachable && !ollamaWarm) {
      console.warn('[assistant.test] ATTENTION : pré-chauffage Ollama en échec (mémoire insuffisante ?). Le test vérifie le repli explicite.');
    }
    const question = 'Bonjour, peux-tu expliquer en deux phrases le rôle de la niacinamide dans ma routine ?';
    const res = await u.client.post('/api/assistant/messages', { content: question });
    const meAfter = await u.client.get('/api/auth/me');

    if (res.status === 503) {
      // Fournisseur réel indisponible : l'API doit le dire clairement et ne rien comptabiliser.
      if (ollamaWarm) {
        throw new Error(`Ollama était pré-chauffé mais l'API a répondu 503 : ${res.text.slice(0, 400)}`);
      }
      console.warn('[assistant.test] IA réelle indisponible dans cet environnement → vérification du message 503 explicite uniquement.');
      expect(res.data.error).toMatch(/indisponible/i);
      expect(meAfter.data.usage.assistant_message.used).toBe(0);
      // Test non exécuté jusqu'au bout (fournisseur absent) : marqué « skipped » plutôt que « réussi ».
      ctx.skip();
      return;
    }

    expect(res.status).toBe(201);
    expect(res.data.fallback).toBe(false);
    expect(res.data.provider).toBe('ollama');
    expect(res.data.model).toContain('qwen');
    expect(res.data.notice).toBeUndefined();
    expect(res.data.isNew).toBe(true);
    const convId: string = res.data.conversationId;
    const answer: string = res.data.assistantMessage.content;
    expect(res.data.userMessage.role).toBe('user');
    expect(res.data.userMessage.content).toBe(question);
    expect(res.data.userMessage.safety_flag).toBeNull();
    expect(res.data.assistantMessage.role).toBe('assistant');
    expect(res.data.assistantMessage.safety_flag).toBeNull();
    expect(typeof answer).toBe('string');
    expect(answer.length).toBeGreaterThan(60);
    expect(answer.toLowerCase()).not.toContain('momentanément indisponible');
    expect(meAfter.data.usage.assistant_message.used).toBe(1);

    // La conversation et le fournisseur sont conservés en base.
    const [conv] = await dbQuery<{ provider: string; model: string; title: string }>(
      'SELECT provider, model, title FROM conversations WHERE id = $1 AND user_id = $2',
      [convId, u.user.id],
    );
    expect(conv.provider).toBe('ollama');
    expect(conv.model).toContain('qwen');
    expect(conv.title.length).toBeGreaterThan(3);

    // Suite de la conversation : le même identifiant est réutilisé, l'historique est transmis et relu.
    const follow = await u.client.post('/api/assistant/messages', {
      content: 'Merci. Rappelle-moi simplement pourquoi la protection solaire est utile le matin.',
      conversationId: convId,
    });
    expect(follow.status).toBe(201);
    expect(follow.data.isNew).toBe(false);
    expect(follow.data.conversationId).toBe(convId);
    expect(follow.data.assistantMessage.content.length).toBeGreaterThan(40);

    const full = await u.client.get(`/api/assistant/conversations/${convId}`);
    expect(full.status).toBe(200);
    expect(full.data.conversation.id).toBe(convId);
    expect(full.data.messages.length).toBe(4);
    expect(full.data.messages.map((m: any) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(full.data.messages.every((m: any) => m.role !== 'system')).toBe(true);
    expect(full.data.messages[2].content).toContain('protection solaire');

    const list = await u.client.get('/api/assistant/conversations');
    expect(list.status).toBe(200);
    const item = list.data.conversations.find((c: any) => c.id === convId);
    expect(item).toBeTruthy();
    expect(item.provider).toBe('ollama');
    expect(item.message_count).toBe(4);
    expect(item.last_message).toBe(follow.data.assistantMessage.content);

    expect((await u.client.get('/api/auth/me')).data.usage.assistant_message.used).toBe(2);
  }, 420_000);

  it('détecte une urgence allergique : drapeau de sécurité, réponse réelle ou repli explicitement signalé', async () => {
    const u = await registerUserWithProfile('ai-safety');
    const urgence = 'Mon visage a gonflé, mes lèvres sont gonflées et j’ai du mal à respirer après mon nouveau sérum.';
    const res = await u.client.post('/api/assistant/messages', { content: urgence });
    expect(res.status).toBe(201);
    expect(res.data.userMessage.safety_flag).toBe('urgence_allergique');
    const convId: string = res.data.conversationId;
    const used = (await u.client.get('/api/auth/me')).data.usage.assistant_message.used;

    if (res.data.fallback) {
      // Repli de sécurité : clairement signalé, non comptabilisé, contenu d'urgence.
      expect(res.data.provider).toBe('fallback');
      expect(res.data.assistantMessage.safety_flag).toBe('reponse_securite');
      expect(res.data.notice).toMatch(/sécurité|indisponible/i);
      expect(res.data.assistantMessage.content).toMatch(/15|112/);
      expect(res.data.assistantMessage.content).toMatch(/urgent/i);
      expect(used).toBe(0);
    } else {
      // Réponse réelle du modèle : le drapeau d'urgence reste attaché au message.
      expect(['ollama', 'gemini', 'openai']).toContain(res.data.provider);
      expect(res.data.assistantMessage.safety_flag).toBe('urgence_allergique');
      expect(res.data.assistantMessage.content.length).toBeGreaterThan(30);
      expect(used).toBe(1);
    }

    // Persistance du drapeau et de la réponse.
    const full = await u.client.get(`/api/assistant/conversations/${convId}`);
    expect(full.status).toBe(200);
    expect(full.data.messages.length).toBe(2);
    expect(full.data.messages[0].safety_flag).toBe('urgence_allergique');
    expect(full.data.messages[1].role).toBe('assistant');

    // ---- Isolation entre utilisateurs et suppression ----
    const other = await registerUserWithProfile('ai-other');
    expect((await other.client.get(`/api/assistant/conversations/${convId}`)).status).toBe(404);
    expect((await other.client.post('/api/assistant/messages', { content: 'Bonjour', conversationId: convId })).status).toBe(404);
    expect((await other.client.del(`/api/assistant/conversations/${convId}`)).status).toBe(404);
    expect((await other.client.get('/api/assistant/conversations')).data.conversations.length).toBe(0);
    // Rien n'a été supprimé par les tentatives de l'autre utilisateur.
    expect((await u.client.get(`/api/assistant/conversations/${convId}`)).status).toBe(200);

    // Création manuelle d'une conversation, puis suppression par le propriétaire.
    const created = await u.client.post('/api/assistant/conversations', { title: 'Discussion vide de test' });
    expect(created.status).toBe(201);
    expect(created.data.conversation.title).toBe('Discussion vide de test');
    const emptyId = created.data.conversation.id;
    expect((await u.client.del(`/api/assistant/conversations/${emptyId}`)).status).toBe(200);
    expect((await u.client.get(`/api/assistant/conversations/${emptyId}`)).status).toBe(404);

    const del = await u.client.del(`/api/assistant/conversations/${convId}`);
    expect(del.status).toBe(200);
    expect(del.data.ok).toBe(true);
    expect((await u.client.get(`/api/assistant/conversations/${convId}`)).status).toBe(404);
    const remaining = await dbQuery('SELECT id FROM messages WHERE conversation_id = $1', [convId]);
    expect(remaining.length).toBe(0);
    expect((await u.client.del('/api/assistant/conversations/pas-un-uuid')).status).toBe(400);
  }, 300_000);
});
