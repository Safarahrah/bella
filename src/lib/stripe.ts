import Stripe from 'stripe';
import { PLANS } from './constants';

export function stripeSecret(): string {
  return (process.env.STRIPE_SECRET_KEY || '').trim();
}

export function stripeConfigured(): boolean {
  const key = stripeSecret();
  return key.startsWith('sk_test_') || key.startsWith('sk_live_');
}

export function stripeTestMode(): boolean {
  return stripeSecret().startsWith('sk_test_');
}

export function getStripe(): Stripe | null {
  const key = stripeSecret();
  if (!key) return null;
  return new Stripe(key, { timeout: 20_000, maxNetworkRetries: 1 });
}

/** Identifiant du prix Stripe de l'abonnement unique BELLA Pro (mensuel, USD). */
export function priceIdForPro(): string {
  return (process.env.STRIPE_PRICE_PRO_MONTHLY || '').trim();
}

/** Convertit un identifiant de prix Stripe en plan effectif : seul le prix Pro ouvre l'accès. */
export function planForPriceId(priceId: string | null | undefined): 'pro' | 'free' {
  if (!priceId) return 'free';
  const pro = priceIdForPro();
  return pro && priceId === pro ? 'pro' : 'free';
}

export function billingStatus(): { configured: boolean; testMode: boolean; webhookConfigured: boolean; pricesConfigured: boolean; demoAllowed: boolean } {
  const hasKey = stripeConfigured();
  const hasWebhook = !!((process.env.STRIPE_WEBHOOK_SECRET || '').trim());
  const hasPrices = !!priceIdForPro();
  return {
    configured: hasKey,
    testMode: stripeTestMode(),
    webhookConfigured: hasWebhook,
    pricesConfigured: hasPrices,
    // Mode démo : jamais en production ni sur un déploiement Vercel, uniquement en local explicite.
    demoAllowed:
      process.env.ALLOW_BILLING_DEMO === 'true' &&
      process.env.NODE_ENV !== 'production' &&
      !process.env.VERCEL_ENV,
  };
}

export function billingReady(): boolean {
  const s = billingStatus();
  return s.configured && s.webhookConfigured && s.pricesConfigured;
}

/** Libellé d'affichage du plan effectif. */
export function planLabel(plan: string): string {
  return plan === 'pro' ? PLANS.find((p) => p.id === 'pro')?.name || 'Pro' : 'Sans abonnement';
}
