import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ path: '.env', quiet: true });

import fs from 'node:fs';
import path from 'node:path';
import { getPool, query, queryOne } from '../src/lib/db';
import { hashPassword } from '../src/lib/crypto';
import { INGREDIENTS } from '../src/data/ingredients';
import { generateRoutine } from '../src/lib/engine/routine';
import type { Product } from '../src/lib/products';
import type { Profile } from '../src/lib/profile';
import { toCosmeticProfile } from '../src/lib/profile';

async function upsertUser(email: string, password: string, name: string, role: 'user' | 'admin'): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO users (email, password_hash, name, role, email_verified, terms_accepted_at)
     VALUES ($1, $2, $3, $4, true, now())
     ON CONFLICT (lower(email)) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, password_hash = EXCLUDED.password_hash
     RETURNING id`,
    [email.toLowerCase(), hashPassword(password), name, role],
  );
  return row!.id;
}

async function main() {
  console.log('— Seed BELLA —');
  // 1) Ingrédients (base de connaissances)
  for (const ing of INGREDIENTS) {
    await query(
      `INSERT INTO ingredients (inci_name, aliases, display_name, functions, description, benefits, cautions, flags, good_for, concerns, sources)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (inci_name) DO UPDATE SET
         aliases = EXCLUDED.aliases, display_name = EXCLUDED.display_name, functions = EXCLUDED.functions,
         description = EXCLUDED.description, benefits = EXCLUDED.benefits, cautions = EXCLUDED.cautions,
         flags = EXCLUDED.flags, good_for = EXCLUDED.good_for, concerns = EXCLUDED.concerns, sources = EXCLUDED.sources`,
      [
        ing.inci,
        ing.aliases,
        ing.displayName || ing.inci,
        ing.functions,
        ing.description,
        ing.benefits || [],
        ing.cautions || [],
        JSON.stringify(ing.flags),
        ing.goodFor || [],
        ing.concerns || [],
        JSON.stringify(ing.sources),
      ],
    );
  }
  console.log(`✓ ${INGREDIENTS.length} ingrédients`);

  // 2) Produits (Open Beauty Facts, ODbL)
  const productsFile = path.resolve('database/seed/products.json');
  const seedProducts = JSON.parse(fs.readFileSync(productsFile, 'utf8')) as Array<{
    barcode: string; name: string; brand: string; category: string; routineStep: string; productType: string;
    inciText: string; imageUrl: string | null; source: string; sourceUrl: string;
  }>;
  for (const p of seedProducts) {
    await query(
      `INSERT INTO products (barcode, name, brand, category, routine_step, product_type, inci_text, ingredients, image_url, source, source_url, last_fetched_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now())
       ON CONFLICT (barcode) DO UPDATE SET
         name = EXCLUDED.name, brand = EXCLUDED.brand, category = EXCLUDED.category, routine_step = EXCLUDED.routine_step,
         product_type = EXCLUDED.product_type, inci_text = EXCLUDED.inci_text, ingredients = EXCLUDED.ingredients,
         image_url = EXCLUDED.image_url, source = EXCLUDED.source, source_url = EXCLUDED.source_url, last_fetched_at = now()`,
      [
        p.barcode, p.name, p.brand, p.category, p.routineStep, p.productType, p.inciText,
        JSON.stringify(p.inciText.split(/,\s*/).filter(Boolean)), p.imageUrl, p.source, p.sourceUrl,
      ],
    );
  }
  console.log(`✓ ${seedProducts.length} produits (Open Beauty Facts — ODbL)`);

  // 3) Comptes
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@bella.local';
  const adminPassword = process.env.ADMIN_PASSWORD || 'ChangezMoi!2026';
  await upsertUser(adminEmail, adminPassword, 'Administratrice BELLA', 'admin');
  console.log(`✓ admin: ${adminEmail}`);

  const demoEmail = 'demo@bella.local';
  const demoPassword = 'DemoBELLA!2026';
  const demoId = await upsertUser(demoEmail, demoPassword, 'Camille (démo)', 'user');
  console.log(`✓ démo: ${demoEmail} / ${demoPassword}`);

  // 4) Profil démo
  const profile: Profile = {
    skinType: 'combination',
    sensitivity: 'moderate',
    concerns: ['acne', 'pigmentation', 'pores', 'dullness'],
    goals: ['clarify', 'brighten', 'hydrate', 'protect'],
    imperfections: ['blackheads', 'papules'],
    habits: ['sun_daily', 'cleanse_twice'],
    currentProducts: 'Nettoyant doux, crème hydratante légère',
    preferences: ['fragrance_free'],
    knownAllergies: '',
    pregnancy: false,
    breastfeeding: false,
    avoidIngredients: '',
    notes: 'Peau mixte à tendance acnéique sur la zone T, quelques marques post-acné.',
    consentAIAt: new Date().toISOString(),
    consentFaceAt: new Date().toISOString(),
  };
  await query(
    `INSERT INTO skin_profiles (user_id, skin_type, sensitivity, concerns, goals, imperfections, habits, current_products, preferences, known_allergies, pregnancy, breastfeeding, avoid_ingredients, responses, notes, consent_ai_at, consent_face_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,now(),now())
     ON CONFLICT (user_id) DO UPDATE SET
       skin_type = EXCLUDED.skin_type, sensitivity = EXCLUDED.sensitivity, concerns = EXCLUDED.concerns,
       goals = EXCLUDED.goals, imperfections = EXCLUDED.imperfections, habits = EXCLUDED.habits,
       current_products = EXCLUDED.current_products, preferences = EXCLUDED.preferences,
       notes = EXCLUDED.notes, updated_at = now()`,
    [
      demoId, profile.skinType, profile.sensitivity, profile.concerns, profile.goals, profile.imperfections,
      JSON.stringify(profile.habits), profile.currentProducts, JSON.stringify(profile.preferences), [],
      false, false, [], JSON.stringify({ source: 'seed-demo' }), profile.notes,
    ],
  );

  // 5) Routine démo
  const products = await query<Product>('SELECT * FROM products ORDER BY category, brand');
  const routine = generateRoutine(toCosmeticProfile(profile), products);
  const existingRoutine = await queryOne<{ id: string }>('SELECT id FROM routines WHERE user_id = $1 AND active = true', [demoId]);
  if (!existingRoutine) {
    await query(
      `INSERT INTO routines (user_id, name, am_steps, pm_steps, alerts, profile_snapshot, engine_version)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [demoId, routine.name, JSON.stringify(routine.amSteps), JSON.stringify(routine.pmSteps), JSON.stringify(routine.alerts), JSON.stringify({ profile, summary: routine.summary }), routine.engineVersion],
    );
  }

  // 6) Journal démo (14 jours)
  const demoEntries: Array<[number, number, number, number, number, string[], string]> = [
    [13, 2, 2, 4, 6.5, ['Boutons', 'Brillance'], 'Début de la routine, peau un peu réactive.'],
    [12, 3, 3, 3, 7, ['Brillance'], ''],
    [11, 3, 3, 3, 7.5, ['Brillance'], 'Bonne tolérance du sérum.'],
    [10, 4, 4, 2, 8, [], 'Peau plus confortable.'],
    [9, 4, 4, 2, 7, ['Brillance'], ''],
    [8, 4, 4, 3, 7.5, [], 'Quelques marques più visibles.'],
    [7, 3, 3, 4, 6, ['Boutons', 'Rougeurs'], 'Nuit courte, petite poussée.'],
    [6, 4, 4, 3, 8, [], 'Retour au calme.'],
    [5, 4, 4, 2, 7.5, [], ''],
    [4, 5, 4, 2, 8, [], 'Teint plus lumineux.'],
    [3, 5, 4, 1, 8, [], 'Très bonne journée.'],
    [2, 4, 4, 2, 7, ['Brillance'], ''],
    [1, 5, 4, 2, 7.5, [], 'La peau semble plus lisse.'],
  ];
  for (const [daysAgo, feel, hydra, stress, sleep, symptoms, notes] of demoEntries) {
    await query(
      `INSERT INTO journal_entries (user_id, entry_date, skin_feel, hydration, stress, sleep_hours, symptoms, notes)
       VALUES ($1, CURRENT_DATE - $2::int, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (user_id, entry_date) DO NOTHING`,
      [demoId, daysAgo, feel, hydra, stress, sleep, symptoms, notes],
    );
  }
  console.log('✓ journal démo (13 entrées)');

  // 7) Notifications de bienvenue
  await query(
    `INSERT INTO notifications (user_id, type, title, body, link, dedupe_key)
     VALUES ($1, 'info', 'Bienvenue sur BELLA', 'Complétez votre profil de peau pour recevoir une routine personnalisée.', '/profile', 'welcome')
     ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
    [demoId],
  );

  // 8) Comptes de démonstration et administrateur : abonnement BELLA Pro actif
  await query(
    `INSERT INTO subscriptions (user_id, plan, status) VALUES ($1, 'pro', 'active'), ($2, 'pro', 'active')
     ON CONFLICT (user_id) DO NOTHING`,
    [demoId, (await queryOne<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [adminEmail]))!.id],
  );

  await getPool().end();
  console.log('Seed terminé.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
