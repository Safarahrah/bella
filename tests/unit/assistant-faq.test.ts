import { describe, expect, it } from 'vitest';
import { ASSISTANT_FAQ, findAssistantFaq } from '@/lib/assistant-faq';

describe('assistant — réponses standard immédiates (sans IA)', () => {
  it('propose les questions fréquentes essentielles avec des réponses complètes', () => {
    const questions = ASSISTANT_FAQ.map((f) => f.question);
    expect(questions).toContain('Comment scanner un produit ?');
    expect(questions).toContain('Produit introuvable, que faire ?');
    expect(questions).toContain('Dans quel ordre appliquer ma routine ?');
    for (const item of ASSISTANT_FAQ) {
      expect(item.id.length).toBeGreaterThan(2);
      expect(item.answer.length).toBeGreaterThan(80);
      expect(item.answer).not.toMatch(/undefined|null|\[object/i);
    }
  });

  it('les réponses standard décrivent le vrai comportement de BELLA sans inventer de produit', () => {
    const missing = findAssistantFaq('produit-introuvable');
    expect(missing).toBeDefined();
    expect(missing!.answer).toMatch(/n’est pas référencé|pas référencé/);
    expect(missing!.answer).toMatch(/n’invente|aucun produit/i);
    expect(missing!.answer).toMatch(/Liste INCI/);
    expect(missing!.answer).toMatch(/photographiez/);

    const routine = findAssistantFaq('ordre-routine');
    expect(routine).toBeDefined();
    expect(routine!.answer).toMatch(/SPF/);
    expect(routine!.answer).toMatch(/nettoyant/i);
    expect(routine!.answer).toMatch(/hydratant/i);

    const scan = findAssistantFaq('scanner-produit');
    expect(scan).toBeDefined();
    expect(scan!.answer).toMatch(/Open Beauty Facts/);
    expect(scan!.answer).toMatch(/OCR/);
    expect(findAssistantFaq('inconnu')).toBeUndefined();
  });
});
