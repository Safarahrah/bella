import { NextRequest, NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { getStripe, planForPriceId, stripeSecret } from '@/lib/stripe';
import { query, queryOne, withTransaction } from '@/lib/db';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

function periodEnd(sub: Stripe.Subscription): string | null {
  const anySub = sub as unknown as { current_period_end?: number; items?: { data?: Array<{ current_period_end?: number }> } };
  const ts = anySub.current_period_end ?? anySub.items?.data?.[0]?.current_period_end;
  return ts ? new Date(ts * 1000).toISOString() : null;
}

async function findUserIdByCustomer(customerId: string): Promise<string | null> {
  const r = await queryOne<{ user_id: string }>('SELECT user_id FROM subscriptions WHERE stripe_customer_id = $1', [customerId]);
  return r?.user_id || null;
}

async function syncSubscription(sub: Stripe.Subscription): Promise<void> {
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  let userId = sub.metadata?.userId || (await findUserIdByCustomer(customerId));
  if (!userId) {
    // fallback : retrouver via client_reference_id stocké dans les métadonnées de checkout non disponible ici
    console.warn('[stripe] abonnement sans utilisateur associé', sub.id);
    return;
  }
  const priceId = sub.items.data[0]?.price?.id || null;
  // Pas d'essai gratuit : seul le statut Stripe « active » ouvre l'abonnement BELLA Pro.
  const isActive = sub.status === 'active';
  const plan = isActive ? planForPriceId(priceId) : 'free';
  await query(
    `INSERT INTO subscriptions (user_id, plan, status, stripe_customer_id, stripe_subscription_id, stripe_price_id, current_period_start, current_period_end, cancel_at_period_end, trial_end, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,to_timestamp($7),$8,$9,$10,now())
     ON CONFLICT (user_id) DO UPDATE SET
       plan = EXCLUDED.plan, status = EXCLUDED.status, stripe_customer_id = EXCLUDED.stripe_customer_id,
       stripe_subscription_id = EXCLUDED.stripe_subscription_id, stripe_price_id = EXCLUDED.stripe_price_id,
       current_period_start = EXCLUDED.current_period_start, current_period_end = EXCLUDED.current_period_end,
       cancel_at_period_end = EXCLUDED.cancel_at_period_end, trial_end = EXCLUDED.trial_end, updated_at = now()`,
    [
      userId, plan, sub.status, customerId, sub.id, priceId, sub.start_date || null, periodEnd(sub),
      sub.cancel_at_period_end || false, sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null,
    ],
  );
  await audit('billing.subscription_synced', { actorId: userId, entityType: 'subscription', entityId: sub.id, metadata: { plan, status: sub.status, testMode: true } });
}

export async function POST(req: NextRequest) {
  const secret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  const sig = req.headers.get('stripe-signature');
  const stripe = getStripe();
  if (!secret || !stripe || !sig) {
    return NextResponse.json({ error: 'Webhook Stripe non configuré.' }, { status: 503 });
  }
  if (!stripeSecret().startsWith('sk_test_')) {
    return NextResponse.json({ error: 'Webhook refusé : mode test uniquement.' }, { status: 503 });
  }
  const payload = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(payload, sig, secret);
  } catch (e) {
    console.error('[stripe] signature invalide:', e instanceof Error ? e.message : 'inconnue');
    return NextResponse.json({ error: 'Signature invalide.' }, { status: 400 });
  }
  try {
    const already = await queryOne<{ id: string }>('SELECT id FROM stripe_events WHERE id = $1', [event.id]);
    if (already) return NextResponse.json({ received: true, duplicate: true });

    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const userId = session.metadata?.userId || session.client_reference_id || null;
        const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id || null;
        if (userId && customerId) {
          await query(
            `INSERT INTO subscriptions (user_id, plan, status, stripe_customer_id) VALUES ($1,'free','active',$2)
             ON CONFLICT (user_id) DO UPDATE SET stripe_customer_id = EXCLUDED.stripe_customer_id, updated_at = now()`,
            [userId, customerId],
          );
        }
        if (session.subscription) {
          const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription.id;
          const sub = await stripe.subscriptions.retrieve(subId);
          if (userId && !sub.metadata.userId) {
            // conserve l'association utilisateur pour les mises à jour ultérieures
            await query('UPDATE subscriptions SET stripe_customer_id = $2 WHERE user_id = $1', [userId, customerId]);
          }
          await syncSubscription(sub);
        }
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        await syncSubscription(event.data.object as Stripe.Subscription);
        break;
      }
      case 'invoice.paid': {
        const inv = event.data.object as Stripe.Invoice;
        const anyInv = inv as unknown as { subscription?: string | { id: string }; payment_intent?: string | { id: string } };
        const subId = typeof anyInv.subscription === 'string' ? anyInv.subscription : anyInv.subscription?.id || null;
        const pi = typeof anyInv.payment_intent === 'string' ? anyInv.payment_intent : anyInv.payment_intent?.id || null;
        const customerId = typeof inv.customer === 'string' ? inv.customer : inv.customer?.id || null;
        const userId = (subId ? (await queryOne<{ user_id: string }>('SELECT user_id FROM subscriptions WHERE stripe_subscription_id = $1', [subId]))?.user_id : null) || (customerId ? await findUserIdByCustomer(customerId) : null);
        if (userId) {
          await withTransaction(async (c) => {
            await c.query(
              `INSERT INTO payments (user_id, stripe_invoice_id, stripe_payment_intent_id, amount_cents, currency, status, description, hosted_invoice_url, paid_at)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())
               ON CONFLICT (stripe_invoice_id) DO NOTHING`,
              [userId, inv.id, pi, inv.amount_paid || 0, inv.currency || 'usd', 'paid', inv.description || 'Abonnement BELLA Pro', inv.hosted_invoice_url || null],
            );
          });
        }
        if (subId) {
          const sub = await stripe.subscriptions.retrieve(subId);
          await syncSubscription(sub);
        }
        break;
      }
      case 'invoice.payment_failed': {
        const inv = event.data.object as Stripe.Invoice;
        const anyInv = inv as unknown as { subscription?: string | { id: string } };
        const subId = typeof anyInv.subscription === 'string' ? anyInv.subscription : anyInv.subscription?.id || null;
        if (subId) {
          // Paiement en échec : l'accès Pro est coupé immédiatement (plan 'free', statut 'past_due').
          await query(`UPDATE subscriptions SET status = 'past_due', plan = 'free', updated_at = now() WHERE stripe_subscription_id = $1`, [subId]);
        }
        break;
      }
      default:
        break;
    }
    await query('INSERT INTO stripe_events (id, type) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING', [event.id, event.type]);
    return NextResponse.json({ received: true });
  } catch (e) {
    console.error('[stripe] erreur webhook:', e instanceof Error ? e.message : 'inconnue');
    return NextResponse.json({ error: 'Erreur de traitement du webhook.' }, { status: 500 });
  }
}
