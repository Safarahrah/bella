import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { requireUser } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import { profileSchema } from '@/lib/validation';
import { getProfile } from '@/lib/profile';
import { audit } from '@/lib/audit';

export async function GET() {
  try {
    const user = await requireUser();
    const profile = await getProfile(user.id);
    return json({ profile });
  } catch (e) {
    return errorResponse(e);
  }
}

function splitList(value: string): string[] {
  return [...new Set(value.split(/[,;\n]+/).map((s) => s.trim()).filter((s) => s.length > 0))].slice(0, 40);
}

export async function PUT(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireUser();
    const ip = clientIp(req);
    enforceRateLimit(`profile:${user.id}`, 60, 15 * 60 * 1000);
    const body = profileSchema.parse(await readJson(req));
    const existing = await getProfile(user.id);
    // Les consentements sont gérés explicitement : on ne les révoque pas par omission.
    const consentAI = body.consentAI === undefined ? existing?.consentAIAt ?? null : body.consentAI ? existing?.consentAIAt || new Date().toISOString() : null;
    const consentFace = body.consentFace === undefined ? existing?.consentFaceAt ?? null : body.consentFace ? existing?.consentFaceAt || new Date().toISOString() : null;
    const prev = await queryOne('SELECT * FROM skin_profiles WHERE user_id = $1', [user.id]);
    if (prev) {
      await query(
        `INSERT INTO skin_profile_history (user_id, snapshot) VALUES ($1, $2)`,
        [user.id, JSON.stringify(prev)],
      );
    }
    await query(
      `INSERT INTO skin_profiles (user_id, skin_type, sensitivity, concerns, goals, imperfections, habits, current_products, preferences, known_allergies, pregnancy, breastfeeding, avoid_ingredients, responses, notes, consent_ai_at, consent_face_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,now())
       ON CONFLICT (user_id) DO UPDATE SET
         skin_type = EXCLUDED.skin_type, sensitivity = EXCLUDED.sensitivity, concerns = EXCLUDED.concerns,
         goals = EXCLUDED.goals, imperfections = EXCLUDED.imperfections, habits = EXCLUDED.habits,
         current_products = EXCLUDED.current_products, preferences = EXCLUDED.preferences,
         known_allergies = EXCLUDED.known_allergies, pregnancy = EXCLUDED.pregnancy, breastfeeding = EXCLUDED.breastfeeding,
         avoid_ingredients = EXCLUDED.avoid_ingredients, responses = EXCLUDED.responses, notes = EXCLUDED.notes,
         consent_ai_at = EXCLUDED.consent_ai_at, consent_face_at = EXCLUDED.consent_face_at, updated_at = now()`,
      [
        user.id, body.skinType, body.sensitivity, body.concerns, body.goals, body.imperfections, JSON.stringify(body.habits),
        body.currentProducts, JSON.stringify(body.preferences), splitList(body.knownAllergies), body.pregnancy, body.breastfeeding,
        splitList(body.avoidIngredients), JSON.stringify({ consentVersion: '2026-12-25' }), body.notes, consentAI, consentFace,
      ],
    );
    // Une mise à jour du profil invalide la routine active : elle devra être régénérée.
    await query('UPDATE routines SET active = false WHERE user_id = $1 AND active = true', [user.id]);
    await audit('profile.update', { actorId: user.id, entityType: 'skin_profile', entityId: user.id, metadata: { skinType: body.skinType, sensitivity: body.sensitivity }, ip });
    return json({ profile: await getProfile(user.id) });
  } catch (e) {
    return errorResponse(e);
  }
}
