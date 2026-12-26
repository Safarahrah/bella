import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ path: '.env', quiet: true });
import { getPool } from '../src/lib/db';

// Réinitialise uniquement les données applicatives (pas les migrations).
async function main() {
  const pool = getPool();
  await pool.query(`TRUNCATE TABLE
    users, sessions, skin_profiles, skin_profile_history, routines, routine_logs,
    ingredients, products, files, face_scans, cosmetics_scans, food_products, food_scans,
    journal_entries, reminders, notifications, conversations, messages,
    subscriptions, payments, stripe_events, usage_events, audit_logs, email_outbox, app_settings
    RESTART IDENTITY CASCADE`);
  await pool.end();
  console.log('Données applicatives effacées. Relancez `npm run db:seed`.');
}
main().catch((e) => { console.error(e); process.exit(1); });
