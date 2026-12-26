import { afterEach, describe, expect, it } from 'vitest';
import {
  cosmeticScanSchema,
  deleteAccountSchema,
  emailSchema,
  faceScanSchema,
  foodScanSchema,
  journalSchema,
  loginSchema,
  messageSchema,
  passwordSchema,
  registerSchema,
  routineLogSchema,
} from '@/lib/validation';
import { aiStatus, fallbackSafetyMessage, generateAiReply, safetyFlagFor, AiUnavailableError } from '@/lib/ai';
import { guessCategory } from '@/lib/products';
import type { Profile } from '@/lib/profile';

describe('validation — comptes', () => {
  it('email : normalise en minuscules et rejette les formats invalides', () => {
    expect(emailSchema.parse('  Camille@Example.COM ')).toBe('camille@example.com');
    expect(() => emailSchema.parse('pas-un-email')).toThrow();
  });

  it('mot de passe : 10 caractères minimum, au moins une lettre et un chiffre', () => {
    expect(passwordSchema.parse('MotDePasse123')).toBe('MotDePasse123');
    expect(() => passwordSchema.parse('court1')).toThrow();
    expect(() => passwordSchema.parse('sanschiffres')).toThrow();
    expect(() => passwordSchema.parse('1234567890')).toThrow();
  });

  it('inscription : consentements obligatoires', () => {
    const ok = registerSchema.parse({ email: 'a@b.fr', password: 'MotDePasse123', name: 'Camille', acceptTerms: true, acceptPrivacy: true });
    expect(ok.email).toBe('a@b.fr');
    expect(() => registerSchema.parse({ email: 'a@b.fr', password: 'MotDePasse123', name: 'Camille', acceptTerms: false, acceptPrivacy: true })).toThrow();
    expect(() => registerSchema.parse({ email: 'a@b.fr', password: 'MotDePasse123', name: 'C', acceptTerms: true, acceptPrivacy: true })).toThrow();
  });

  it('connexion : champs requis', () => {
    expect(() => loginSchema.parse({ email: 'a@b.fr', password: '' })).toThrow();
    expect(loginSchema.parse({ email: 'A@B.FR', password: 'x' }).email).toBe('a@b.fr');
  });

  it('suppression de compte : confirmation exacte SUPPRIMER', () => {
    expect(deleteAccountSchema.parse({ password: 'x', confirm: 'SUPPRIMER' }).confirm).toBe('SUPPRIMER');
    expect(() => deleteAccountSchema.parse({ password: 'x', confirm: 'supprimer' })).toThrow();
  });
});

describe('validation — scans, journal, messages', () => {
  it('scan cosmétique : code-barres OU liste INCI requis', () => {
    expect(cosmeticScanSchema.parse({ barcode: '3600542451625' }).barcode).toBe('3600542451625');
    expect(cosmeticScanSchema.parse({ inciText: 'Aqua, Glycerin, Niacinamide' }).inciText).toBeTruthy();
    expect(() => cosmeticScanSchema.parse({ productName: 'Sans rien' })).toThrow();
    expect(() => cosmeticScanSchema.parse({ inciText: 'court' })).toThrow();
    expect(() => cosmeticScanSchema.parse({ barcode: 'abc' })).toThrow();
  });

  it('scan alimentaire : 6 à 14 chiffres uniquement', () => {
    expect(foodScanSchema.parse({ barcode: '3017620422003' }).barcode).toBe('3017620422003');
    expect(() => foodScanSchema.parse({ barcode: '30176204220AB' })).toThrow();
    expect(() => foodScanSchema.parse({ barcode: '123' })).toThrow();
  });

  it('scan visage : rejette un indice hors bornes, une confidence > 1 ou un type d’image non data-URL', () => {
    const indicator = { key: 'evenness', label: 'Uniformité', value: 80, confidence: 0.9, description: 'x', method: 'y' };
    const base = {
      imageData: 'data:image/jpeg;base64,AAAA',
      indicators: [indicator, { ...indicator, key: 'radiance' }, { ...indicator, key: 'redness' }],
      quality: { faceDetected: true, faceCount: 1, brightness: 50, sharpness: 50, faceFill: 50, pose: 80, score: 70, warnings: [], landmarks: 478, imageWidth: 800, imageHeight: 600 },
      summary: { headline: 'ok' },
      overallIndex: 70,
      modelInfo: { name: 'mediapipe', version: '1', analyzerVersion: '1' },
    };
    expect(faceScanSchema.parse(base).overallIndex).toBe(70);
    expect(() => faceScanSchema.parse({ ...base, overallIndex: 150 })).toThrow();
    expect(() => faceScanSchema.parse({ ...base, imageData: 'https://exemple.fr/photo.jpg' })).toThrow();
    expect(() => faceScanSchema.parse({ ...base, indicators: [{ ...indicator, value: -1 }, base.indicators[1], base.indicators[2]] })).toThrow();
    expect(() => faceScanSchema.parse({ ...base, indicators: [{ ...indicator, confidence: 1.5 }, base.indicators[1], base.indicators[2]] })).toThrow();
    expect(() => faceScanSchema.parse({ ...base, indicators: [indicator] })).toThrow(); // moins de 3 indicateurs
  });

  it('journal : date AAAA-MM-JJ et échelles 1..5', () => {
    expect(journalSchema.parse({ entryDate: '2026-01-15', skinFeel: 4, notes: 'ok' }).symptoms).toEqual([]);
    expect(() => journalSchema.parse({ entryDate: '15/01/2026' })).toThrow();
    expect(() => journalSchema.parse({ entryDate: '2026-01-15', stress: 6 })).toThrow();
    expect(() => journalSchema.parse({ entryDate: '2026-01-15', sleepHours: 25 })).toThrow();
  });

  it('message assistant : non vide après trim, 4000 caractères max', () => {
    expect(messageSchema.parse({ content: '  Bonjour  ' }).content).toBe('Bonjour');
    expect(() => messageSchema.parse({ content: '   ' })).toThrow();
    expect(() => messageSchema.parse({ content: 'a'.repeat(4001) })).toThrow();
  });

  it('log de routine : période valide', () => {
    expect(routineLogSchema.parse({ logDate: '2026-01-15', period: 'am', stepKey: 'cleanser-am' }).period).toBe('am');
    expect(() => routineLogSchema.parse({ logDate: '2026-01-15', period: 'midi', stepKey: 'x' })).toThrow();
  });
});

describe('IA — détection de sécurité et repli explicite', () => {
  it('détecte les sujets urgents et médicaux', () => {
    expect(safetyFlagFor('j’ai des idées suicidaires')).toBe('urgence_psychologique');
    expect(safetyFlagFor('mon visage a gonflé et j’ai du mal à respirer')).toBe('urgence_allergique');
    expect(safetyFlagFor('mes lèvres enflent après avoir appliqué le produit')).toBe('urgence_allergique');
    expect(safetyFlagFor('j’ai les yeux un peu gonflés au réveil')).toBeNull(); // pas de sur-détection pour un simple réveil
    expect(safetyFlagFor('ça saigne beaucoup depuis hier')).toBe('orientation_medicale');
    expect(safetyFlagFor('je suis enceinte, puis-je utiliser du rétinol ?')).toBe('grossesse');
    expect(safetyFlagFor('comment hydrater ma peau grasse ?')).toBeNull();
  });

  it('le message de repli est explicitement un message de sécurité, jamais présenté comme une réponse IA', () => {
    const psy = fallbackSafetyMessage('urgence_psychologique');
    expect(psy).toContain('3114');
    expect(psy).toContain('15');
    const allerg = fallbackSafetyMessage('urgence_allergique');
    expect(allerg).toMatch(/15|112/);
    const generic = fallbackSafetyMessage('reponse_securite');
    expect(generic).toContain('indisponible');
    expect(generic).toContain('15 ou le 112');
  });

  it('aiStatus signale les fournisseurs configurés sans exposer de secret', () => {
    const prev = { ...process.env };
    try {
      delete process.env.OLLAMA_BASE_URL;
      delete process.env.GEMINI_API_KEY;
      delete process.env.OPENAI_API_KEY;
      process.env.AI_PROVIDER = 'auto';
      const none = aiStatus();
      expect(none.configured).toBe(false);
      expect(none.available).toEqual([]);

      process.env.GEMINI_API_KEY = 'secret-de-test-a-ne-pas-afficher';
      const some = aiStatus();
      expect(some.configured).toBe(true);
      expect(some.available).toEqual(['gemini']);
      expect(JSON.stringify(some)).not.toContain('secret-de-test');
    } finally {
      for (const k of ['OLLAMA_BASE_URL', 'GEMINI_API_KEY', 'OPENAI_API_KEY', 'AI_PROVIDER']) {
        if (prev[k] === undefined) delete process.env[k];
        else process.env[k] = prev[k];
      }
    }
  });

  it('generateAiReply lève AiUnavailableError quand aucun fournisseur ne répond (aucune fausse réponse IA)', async () => {
    const prev = { ...process.env };
    try {
      process.env.AI_PROVIDER = 'ollama';
      process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:9'; // port fermé → échec immédiat
      const profile = {
        skinType: 'combination', sensitivity: 'moderate', concerns: ['acne'], goals: ['clarify'], imperfections: [], habits: [], currentProducts: '',
        preferences: [], knownAllergies: '', pregnancy: false, breastfeeding: false, avoidIngredients: '', notes: '', consentAIAt: null, consentFaceAt: null,
        updatedAt: '',
      } as unknown as Profile;
      await expect(generateAiReply({ profile, history: [], userMessage: 'Bonjour' })).rejects.toBeInstanceOf(AiUnavailableError);
    } finally {
      for (const k of ['AI_PROVIDER', 'OLLAMA_BASE_URL']) {
        if (prev[k] === undefined) delete process.env[k];
        else process.env[k] = prev[k];
      }
    }
  });
});

describe('guessCategory (classification locale des produits Open Beauty Facts)', () => {
  it('classe les catégories usuelles', () => {
    expect(guessCategory('Anthelios UVMune SPF 50 fluide solaire')).toBe('sunscreen');
    expect(guessCategory('Gel nettoyant purifiant visage')).toBe('cleanser');
    expect(guessCategory('Sérum contour des yeux caffeine')).toBe('eye');
    expect(guessCategory('Sérum niacinamide 10%')).toBe('treatment');
    expect(guessCategory('Crème hydratante visage')).toBe('moisturizer');
    expect(guessCategory('Lotion tonique sans alcool')).toBe('toner');
    expect(guessCategory('Masque à l’argile')).toBe('mask');
    expect(guessCategory('Produit mystère')).toBe('other');
  });
});
