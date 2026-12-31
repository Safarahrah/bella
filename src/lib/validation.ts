import { z } from 'zod';
import { CONCERN_IDS, CONSENT_VERSION, GOALS, IMPERFECTIONS, PLAN_LIMITS } from './constants';

export const emailSchema = z.string().trim().toLowerCase().email('Adresse e-mail invalide.').max(254);
export const passwordSchema = z
  .string()
  .min(10, 'Le mot de passe doit contenir au moins 10 caractères.')
  .max(200, 'Mot de passe trop long.')
  .refine((v) => /[a-zA-Z]/.test(v) && /\d/.test(v), 'Le mot de passe doit contenir au moins une lettre et un chiffre.');

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string().trim().min(2, 'Indiquez votre prénom (2 caractères minimum).').max(80),
  acceptTerms: z.literal(true, { message: 'Vous devez accepter les conditions d’utilisation.' }),
  acceptPrivacy: z.literal(true, { message: 'Vous devez accepter la politique de confidentialité.' }),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Mot de passe requis.').max(200),
});

const concernEnum = z.enum(CONCERN_IDS as [string, ...string[]]);
const goalIds = GOALS.map((g) => g.id) as [string, ...string[]];
const imperfectionIds = IMPERFECTIONS.map((i) => i.id) as [string, ...string[]];

export const profileSchema = z.object({
  skinType: z.enum(['dry', 'oily', 'combination', 'normal']),
  sensitivity: z.enum(['low', 'moderate', 'high']),
  concerns: z.array(concernEnum).max(12).default([]),
  goals: z.array(z.enum(goalIds)).max(8).default([]),
  imperfections: z.array(z.enum(imperfectionIds)).max(7).default([]),
  habits: z.array(z.string().max(40)).max(20).default([]),
  currentProducts: z.string().max(2000).default(''),
  preferences: z.array(z.string().max(40)).max(20).default([]),
  knownAllergies: z.string().max(500).default(''),
  pregnancy: z.boolean().default(false),
  breastfeeding: z.boolean().default(false),
  avoidIngredients: z.string().max(500).default(''),
  notes: z.string().max(2000).default(''),
  consentAI: z.boolean().optional(),
  consentFace: z.boolean().optional(),
});

export type ProfileInput = z.infer<typeof profileSchema>;

export const cosmeticScanSchema = z
  .object({
    barcode: z.string().trim().regex(/^[0-9A-Za-z-]{4,32}$/).optional(),
    inciText: z.string().trim().min(8, 'Liste INCI trop courte.').max(8000).optional(),
    productName: z.string().trim().max(200).optional(),
    brand: z.string().trim().max(120).optional(),
    category: z.enum(['cleanser', 'moisturizer', 'sunscreen', 'treatment', 'eye', 'toner', 'mask', 'other']).optional(),
    identitySource: z.enum(['open_beauty_facts', 'upcitemdb']).optional(),
  })
  .refine((v) => !!v.barcode || !!v.inciText, { message: 'Fournissez un code-barres ou une liste INCI.' });

export const foodScanSchema = z.object({
  barcode: z.string().trim().regex(/^[0-9]{6,14}$/, 'Code-barres alimentaire invalide (6 à 14 chiffres).'),
});

export const faceScanSchema = z.object({
  imageData: z.string().startsWith('data:image/').max(9_000_000),
  thumbData: z.string().startsWith('data:image/').max(1_500_000).optional(),
  indicators: z
    .array(
      z.object({
        key: z.string().max(40),
        label: z.string().max(80),
        value: z.number().min(0).max(100),
        baseline: z.number().min(0).max(100).optional(),
        confidence: z.number().min(0).max(1),
        description: z.string().max(400),
        method: z.string().max(300),
      }),
    )
    .min(3)
    .max(12),
  quality: z.object({
    faceDetected: z.boolean(),
    faceCount: z.number().int().min(0).max(10),
    brightness: z.number().min(0).max(100),
    sharpness: z.number().min(0).max(100),
    faceFill: z.number().min(0).max(100),
    pose: z.number().min(0).max(100),
    score: z.number().min(0).max(100),
    warnings: z.array(z.string().max(200)).max(10),
    landmarks: z.number().int().min(0).max(1000),
    imageWidth: z.number().int().min(1).max(20000),
    imageHeight: z.number().int().min(1).max(20000),
  }),
  summary: z.object({
    headline: z.string().max(200),
    notes: z.string().max(1000).default(''),
    regionHighlights: z
      .array(z.object({ region: z.string().max(40), observation: z.string().max(200), indicator: z.string().max(40), value: z.number() }))
      .max(12)
      .default([]),
  }),
  overallIndex: z.number().int().min(0).max(100),
  modelInfo: z.object({
    name: z.string().max(100),
    version: z.string().max(40),
    analyzerVersion: z.string().max(40),
    durationMs: z.number().min(0).max(600000).optional(),
  }),
});

export const journalSchema = z.object({
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  skinFeel: z.number().int().min(1).max(5).nullable().optional(),
  hydration: z.number().int().min(1).max(5).nullable().optional(),
  stress: z.number().int().min(1).max(5).nullable().optional(),
  sleepHours: z.number().min(0).max(24).nullable().optional(),
  symptoms: z.array(z.string().max(60)).max(12).default([]),
  notes: z.string().max(2000).default(''),
});

export const messageSchema = z.object({
  content: z.string().trim().min(1, 'Message vide.').max(4000),
  conversationId: z.string().uuid().optional(),
});

export const conversationSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});

export const routineLogSchema = z.object({
  logDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  period: z.enum(['am', 'pm']),
  stepKey: z.string().min(1).max(80),
  completed: z.boolean().optional(),
});

export const checkoutSchema = z.object({
  plan: z.enum(['plus', 'pro']),
});

export const adminUserPatchSchema = z.object({
  disabled: z.boolean().optional(),
  role: z.enum(['user', 'admin']).optional(),
});

export const deleteAccountSchema = z.object({
  // Requis pour les comptes avec mot de passe ; facultatif pour un compte créé uniquement via Google.
  password: z.string().max(200).optional().default(''),
  confirm: z.literal('SUPPRIMER'),
});

export const consentSchema = z.object({
  consentAI: z.boolean().optional(),
  consentFace: z.boolean().optional(),
  version: z.string().default(CONSENT_VERSION),
});

// --- Catalogue enrichi Open Beauty Facts, routine manuelle, signalements ---

const barcodeLookup = z.string().trim().regex(/^[0-9A-Za-z-]{4,32}$/, 'Code-barres invalide (4 à 32 caractères alphanumériques).');

export const productLookupSchema = z
  .object({
    barcode: barcodeLookup.optional(),
    code: barcodeLookup.optional(),
  })
  .refine((v) => !!(v.barcode || v.code), { message: 'Indiquez un code-barres.' });

export const productFeedbackSchema = z.object({
  issueType: z.enum(['missing_inci', 'incorrect_name', 'incorrect_brand', 'incorrect_inci', 'missing_photo', 'other']),
  message: z.string().trim().max(1000, 'Message trop long (1000 caractères maximum).').default(''),
});

export const routineProductSchema = z.object({
  productId: z.string().uuid('Identifiant de produit invalide.'),
  period: z.enum(['am', 'pm', 'both']).default('both'),
});

export const uuidSchema = z.string().uuid();

export { PLAN_LIMITS };
