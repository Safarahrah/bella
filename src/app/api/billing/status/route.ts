import { errorResponse, json } from '@/lib/http';
import { requireUser } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import { PLANS } from '@/lib/constants';
import { billingStatus, priceIdForPlan } from '@/lib/stripe';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await requireUser();
    const sub = await queryOne('SELECT plan, status, current_period_end, cancel_at_period_end, trial_end, stripe_customer_id IS NOT NULL AS has_stripe_customer FROM subscriptions WHERE user_id = $1', [user.id]);
    const payments = await query('SELECT id, amount_cents, currency, status, description, hosted_invoice_url, paid_at, created_at FROM payments WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20', [user.id]);
    const b = billingStatus();
    const prices = {
      plus: !!priceIdForPlan('plus'),
      pro: !!priceIdForPlan('pro'),
    };
    return json({
      subscription: sub,
      payments,
      plans: PLANS,
      billing: {
        configured: b.configured,
        testMode: b.testMode,
        webhookConfigured: b.webhookConfigured,
        pricesConfigured: b.pricesConfigured,
        demoAllowed: b.demoAllowed,
        checkoutAvailable: b.configured && b.testMode && b.webhookConfigured && b.pricesConfigured,
        prices,
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
