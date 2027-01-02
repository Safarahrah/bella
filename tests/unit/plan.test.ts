import { describe, expect, it } from 'vitest';
import {
  PLANS,
  PLAN_LABELS,
  PLAN_LIMITS,
  PLAN_PRICE_DISPLAY,
  PLAN_PRICE_USD,
  formatPrice,
  formatUsd,
  isProPlan,
} from '@/lib/constants';
import { checkoutSchema } from '@/lib/validation';
import { planLabel } from '@/lib/stripe';

describe('offre unique BELLA Pro', () => {
  it('un seul plan Pro à 19,99 USD, sans essai ni plan gratuit', () => {
    expect(PLANS).toHaveLength(1);
    const pro = PLANS[0];
    expect(pro.id).toBe('pro');
    expect(pro.priceMonthly).toBe(19.99);
    expect(pro.currency).toBe('USD');
    expect(pro.envPriceKey).toBe('STRIPE_PRICE_PRO_MONTHLY');
    expect(pro.featured).toBe(true);
    expect(PLAN_PRICE_USD).toBe(19.99);
    expect(PLAN_PRICE_DISPLAY).toBe('US$19.99');
    expect(PLAN_LABELS).toEqual({ pro: 'Pro' });
    expect(Object.keys(PLAN_LIMITS)).toEqual(['pro']);
  });

  it('quotas Pro : 60 visages/mois, 500 cosmétiques/jour, 500 alimentaires/jour, 300 messages IA/jour', () => {
    expect(PLAN_LIMITS.pro).toMatchObject({
      faceScansPerMonth: 60,
      cosmeticScansPerDay: 500,
      foodScansPerDay: 500,
      assistantMessagesPerDay: 300,
      historyCompare: true,
      progressCharts: true,
      weeklySummary: true,
      profileHistory: true,
      dataExport: true,
    });
  });

  it('formate les montants en US$', () => {
    expect(formatUsd(19.99)).toBe('US$19.99');
    expect(formatUsd(0)).toBe('US$0.00');
    expect(formatPrice(19.99)).toBe('US$19.99 / mois');
    expect(formatPrice(null)).toBe('Bientôt');
  });

  it('isProPlan n’accepte que « pro » (pas de grandfathering Plus)', () => {
    expect(isProPlan('pro')).toBe(true);
    expect(isProPlan('free')).toBe(false);
    expect(isProPlan('plus')).toBe(false);
    expect(isProPlan(null)).toBe(false);
    expect(isProPlan(undefined)).toBe(false);
    expect(planLabel('pro')).toBe('Pro');
    expect(planLabel('free')).toBe('Sans abonnement');
    expect(planLabel('plus')).toBe('Sans abonnement');
  });

  it('checkout : seul le plan « pro » est accepté', () => {
    expect(checkoutSchema.parse({ plan: 'pro' })).toEqual({ plan: 'pro' });
    expect(() => checkoutSchema.parse({ plan: 'free' })).toThrow();
    expect(() => checkoutSchema.parse({ plan: 'plus' })).toThrow();
    expect(() => checkoutSchema.parse({})).toThrow();
  });
});
