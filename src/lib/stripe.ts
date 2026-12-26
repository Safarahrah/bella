import Stripe from 'stripe';
import { PLANS, whatForPlan } from './constants';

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

export function priceIdForPlan(plan: 'plus' | 'pro'): string {
  if (plan === 'plus') return (process.env.STRIPE_PRICE_PLUS_MONTHLY || '').trim();
  return (process.env.STRIPE_PRICE_PRO_MONTHLY || '').trim();
}

export function planForPriceId(priceId: string | null | undefined): 'free' | 'plus' | 'pro' {
  if (!priceId) return 'free';
  const plus = (process.env.STRIPE_PRICE_PLUS_MONTHLY || '').trim();
  const pro = (process.env.STRIPE_PRICE_PRO_MONTHLY || '').trim();
  if (priceId === plus) return 'plus';
  if (priceId === pro) return 'pro';
  return 'free';
}

export function billingStatus(): { configured: boolean; testMode: boolean; webhookConfigured: boolean; pricesConfigured: boolean; demoAllowed: boolean } {
  const hasKey = stripeConfigured();
  const hasWebhook = !!((process.env.STRIPE_WEBHOOK_SECRET || '').trim());
  const hasPrices = !!priceIdForPlan('plus') && !!priceIdForPlan('pro');
  return {
    configured: hasKey,
    testMode: stripeTestMode(),
    webhookConfigured: hasWebhook,
    pricesConfigured: hasPrices,
    demoAllowed: process.env.ALLOW_BILLING_DEMO === 'true',
  };
}

export function billingReady(): boolean {
  const s = billingStatus();
  return s.configured && s.webhookConfigured && s.pricesConfigured;
}

export function planLabel(plan: string): string {
  const id = whatForPlan(plan);
  return PLANS.find((p) => p.id === id)?.name || 'Découverte';
}
