import { NextRequest } from 'next/server';
import { assertSameOrigin, errorResponse, json } from '@/lib/http';
import { HttpError, requireUser } from '@/lib/auth';
import { queryOne } from '@/lib/db';
import { billingReady, billingStatus, getStripe } from '@/lib/stripe';

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireUser();
    if (!billingReady() || !billingStatus().testMode) throw new HttpError(503, 'Portail de facturation indisponible : Stripe (mode test) n’est pas entièrement configuré.');
    const sub = await queryOne<{ stripe_customer_id: string | null }>('SELECT stripe_customer_id FROM subscriptions WHERE user_id = $1', [user.id]);
    if (!sub?.stripe_customer_id) throw new HttpError(400, 'Aucun client Stripe associé à ce compte. Choisissez d’abord un abonnement.');
    const stripe = getStripe();
    if (!stripe) throw new HttpError(503, 'Stripe non configuré.');
    const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const portal = await stripe.billingPortal.sessions.create({ customer: sub.stripe_customer_id, return_url: `${appUrl}/billing` });
    return json({ url: portal.url });
  } catch (e) {
    return errorResponse(e);
  }
}
