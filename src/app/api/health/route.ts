import { json } from '@/lib/http';
import { queryOne } from '@/lib/db';
import { aiStatus } from '@/lib/ai';
import { billingStatus } from '@/lib/stripe';
import { isGoogleOAuthConfigured } from '@/lib/google-oauth';
import { encryptionKeySource } from '@/lib/crypto';

export const dynamic = 'force-dynamic';

export async function GET() {
  let db = 'down';
  try {
    const r = await queryOne<{ ok: number }>('SELECT 1 AS ok');
    db = r?.ok === 1 ? 'up' : 'down';
  } catch {
    db = 'down';
  }
  const ai = aiStatus();
  const billing = billingStatus();
  const keySource = encryptionKeySource();
  return json(
    {
      status: db === 'up' ? 'ok' : 'degraded',
      time: new Date().toISOString(),
      checks: {
        database: db === 'up',
        encryptionKeyConfigured: keySource === 'dedicated',
        encryptionKeySource: keySource,
        encryptionAvailable: keySource !== 'none',
        authSecretConfigured: (process.env.AUTH_SECRET || '').length >= 32,
        googleOAuthConfigured: isGoogleOAuthConfigured(),
        ai: { configured: ai.configured, provider: ai.provider, available: ai.available },
        billing: { configured: billing.configured, testMode: billing.testMode, webhookConfigured: billing.webhookConfigured, pricesConfigured: billing.pricesConfigured },
        email: { configured: !!(process.env.RESEND_API_KEY || '').trim() },
      },
    },
    { status: db === 'up' ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
