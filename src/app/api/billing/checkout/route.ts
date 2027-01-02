import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { HttpError, requireUser } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import { checkoutSchema } from '@/lib/validation';
import { billingReady, billingStatus, getStripe, priceIdForPro } from '@/lib/stripe';
import { audit } from '@/lib/audit';

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireUser();
    const ip = clientIp(req);
    enforceRateLimit(`checkout:${user.id}`, 10, 15 * 60 * 1000);
    const { plan } = checkoutSchema.parse(await readJson(req));
    const status = billingStatus();
    const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');

    if (!billingReady()) {
      const missing: string[] = [];
      if (!status.configured) missing.push('STRIPE_SECRET_KEY');
      if (!status.pricesConfigured) missing.push('STRIPE_PRICE_PRO_MONTHLY');
      if (!status.webhookConfigured) missing.push('STRIPE_WEBHOOK_SECRET');
      if (status.demoAllowed) {
        // Mode démonstration explicite (développement local uniquement) : aucun paiement réel n'est effectué.
        await query(
          `INSERT INTO subscriptions (user_id, plan, status, current_period_end) VALUES ($1,$2,'active', now() + interval '30 days')
           ON CONFLICT (user_id) DO UPDATE SET plan = EXCLUDED.plan, status = 'active', current_period_end = now() + interval '30 days', updated_at = now()`,
          [user.id, plan],
        );
        await audit('billing.demo_plan_change', { actorId: user.id, metadata: { plan, simulated: true }, ip });
        return json({ demo: true, url: `/billing?demo=1&plan=${plan}`, notice: 'Mode démonstration : abonnement BELLA Pro activé sans paiement réel (ALLOW_BILLING_DEMO=true).' });
      }
      throw new HttpError(503, `Paiements indisponibles : configuration Stripe incomplète (${missing.join(', ')}). Aucun paiement ne peut être effectué pour le moment.`);
    }
    if (!status.testMode) {
      throw new HttpError(503, 'Cette installation accepte uniquement les paiements Stripe en mode test (clé sk_test_…). Aucune transaction réelle n’est autorisée.');
    }

    const stripe = getStripe();
    const priceId = priceIdForPro();
    if (!stripe) throw new HttpError(503, 'Stripe non configuré.');
    let customerId = await queryOne<{ stripe_customer_id: string | null }>('SELECT stripe_customer_id FROM subscriptions WHERE user_id = $1', [user.id]).then((r) => r?.stripe_customer_id || null);
    if (!customerId) {
      const customer = await stripe.customers.create({ email: user.email, name: user.name, metadata: { userId: user.id } });
      customerId = customer.id;
      // Ligne technique pour mémoriser le client Stripe : plan 'free' = aucun abonnement actif tant que le webhook n'a pas confirmé le paiement.
      await query(
        `INSERT INTO subscriptions (user_id, plan, status, stripe_customer_id) VALUES ($1,'free','active',$2)
         ON CONFLICT (user_id) DO UPDATE SET stripe_customer_id = EXCLUDED.stripe_customer_id`,
        [user.id, customerId],
      );
    }
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      client_reference_id: user.id,
      line_items: [{ price: priceId, quantity: 1 }],
      // Pas d'essai gratuit et pas de code promotionnel : seul un paiement validé ouvre l'abonnement BELLA Pro.
      allow_promotion_codes: false,
      success_url: `${appUrl}/billing?checkout=success`,
      cancel_url: `${appUrl}/billing?checkout=cancel`,
      metadata: { userId: user.id, plan },
      subscription_data: { metadata: { userId: user.id, plan } },
    });
    await audit('billing.checkout_created', { actorId: user.id, metadata: { plan, testMode: true }, ip });
    return json({ url: session.url, sessionId: session.id, testMode: true });
  } catch (e) {
    return errorResponse(e);
  }
}
