import { describe, expect, it } from 'vitest';
import { generateRoutine } from '@/lib/engine/routine';
import type { Product } from '@/lib/products';
import type { AnalysisProfile } from '@/lib/engine/cosmetic';

const base = { barcode: null, routine_step: '', image_url: null, source: 'manual', source_url: null };

function catalog(): Product[] {
  return [
    { ...base, id: 'c-gentle', name: 'Nettoyant doux', brand: 'A', category: 'cleanser', product_type: 'Nettoyant doux', inci_text: 'Aqua, Glycerin, Cocamidopropyl Betaine, Coco-Glucoside, Panthenol, Niacinamide' },
    { ...base, id: 'c-sa', name: 'Nettoyant SA', brand: 'B', category: 'cleanser', product_type: 'Nettoyant exfoliant', inci_text: 'Aqua, Glycerin, Cocamidopropyl Betaine, Salicylic Acid, Niacinamide, Panthenol' },
    { ...base, id: 'm-1', name: 'Crème hydratante', brand: 'A', category: 'moisturizer', product_type: 'Crème hydratante', inci_text: 'Aqua, Glycerin, Cetearyl Alcohol, Ceramide NP, Panthenol, Sodium Hyaluronate' },
    { ...base, id: 's-1', name: 'Solaire minéral', brand: 'A', category: 'sunscreen', product_type: 'Solaire SPF 50', inci_text: 'Aqua, Zinc Oxide, Titanium Dioxide, Glycerin, Tocopherol' },
    { ...base, id: 't-retinol', name: 'Sérum rétinol', brand: 'A', category: 'treatment', product_type: 'Sérum rétinol', inci_text: 'Aqua, Glycerin, Retinol, Tocopherol' },
    { ...base, id: 't-nia', name: 'Sérum niacinamide', brand: 'A', category: 'treatment', product_type: 'Sérum niacinamide', inci_text: 'Aqua, Niacinamide, Glycerin, Zinc PCA, Sodium Hyaluronate' },
    { ...base, id: 't-bha', name: 'Sérum BHA', brand: 'A', category: 'treatment', product_type: 'Exfoliant BHA', inci_text: 'Aqua, Salicylic Acid, Glycerin, Niacinamide' },
  ];
}

const dryProfile: AnalysisProfile = { skinType: 'dry', sensitivity: 'low', concerns: ['dryness', 'fine_lines'], goals: ['hydrate', 'anti_age', 'protect'] };
const oilyProfile: AnalysisProfile = { skinType: 'oily', sensitivity: 'moderate', concerns: ['acne', 'pores'], goals: ['clarify'] };
const pregnantProfile: AnalysisProfile = { skinType: 'normal', sensitivity: 'low', concerns: ['fine_lines'], goals: ['anti_age'], pregnancy: true };
const sensitiveProfile: AnalysisProfile = { skinType: 'combination', sensitivity: 'high', concerns: ['redness', 'texture'], goals: ['calm'], preferences: ['short_routine'] };

describe('generateRoutine — structure et déterminisme', () => {
  it('génère une routine matin/soir ordonnée avec version de moteur', () => {
    const r = generateRoutine(dryProfile, catalog());
    expect(r.engineVersion).toBe('routine-rules-v1');
    expect(r.amSteps.map((s) => s.key)).toEqual(['cleanser-am', 'treatment-am', 'moisturizer-am', 'sunscreen-am']);
    expect(r.pmSteps.map((s) => s.key)).toEqual(['cleanser-pm', 'treatment-pm', 'moisturizer-pm']);
    for (const list of [r.amSteps, r.pmSteps]) {
      const orders = list.map((s) => s.order);
      expect(orders).toEqual([...orders].sort((a, b) => a - b));
      for (const s of list) {
        expect(s.productId).toBeTruthy();
        expect(s.instructions.length).toBeGreaterThan(20);
        expect(s.rationale.length).toBeGreaterThan(15);
      }
    }
    expect(r.summary).toContain('peau sèche');
  });

  it('est déterministe', () => {
    expect(generateRoutine(oilyProfile, catalog())).toEqual(generateRoutine(oilyProfile, catalog()));
  });

  it('sans aucun produit au catalogue : aucune étape, aucune erreur', () => {
    const r = generateRoutine(dryProfile, []);
    expect(r.amSteps).toEqual([]);
    expect(r.pmSteps).toEqual([]);
    expect(r.alerts.some((a) => a.title === 'Aucun solaire dans le catalogue')).toBe(true);
  });

  it('signale l’absence de solaire dans le catalogue', () => {
    const r = generateRoutine(dryProfile, catalog().filter((p) => p.category !== 'sunscreen'));
    expect(r.amSteps.some((s) => s.key === 'sunscreen-am')).toBe(false);
    expect(r.alerts.some((a) => a.level === 'warning' && a.title === 'Aucun solaire dans le catalogue')).toBe(true);
  });
});

describe('generateRoutine — règles de prudence', () => {
  it('grossesse : aucun rétinoïde ni actif à précaution, alerte de niveau danger', () => {
    const r = generateRoutine(pregnantProfile, catalog());
    expect(r.alerts.some((a) => a.level === 'danger' && a.title === 'Grossesse ou allaitement')).toBe(true);
    const all = [...r.amSteps, ...r.pmSteps];
    expect(all.some((s) => /rétinol|retinol|BHA|exfoliant/i.test(s.productName + ' ' + s.title))).toBe(false);
    // Le sérum niacinamide (sans risque grossesse) reste utilisable le matin.
    expect(r.amSteps.some((s) => s.productId === 't-nia')).toBe(true);
  });

  it('profil sensible : pas de rétinoïde, pas d’exfoliant, nettoyant doux, routine simplifiée', () => {
    const r = generateRoutine(sensitiveProfile, catalog());
    const all = [...r.amSteps, ...r.pmSteps];
    expect(all.some((s) => /rétinol|retinol|BHA|exfoliant/i.test(s.productName + ' ' + s.title))).toBe(false);
    expect(r.pmSteps.find((s) => s.key === 'cleanser-pm')?.productId).toBe('c-gentle');
    expect(r.alerts.some((a) => a.title === 'Profil sensible : routine simplifiée')).toBe(true);
    expect(r.alerts.some((a) => a.title === 'Routine courte demandée')).toBe(true);
  });

  it('peau grasse acnéique : nettoyant exfoliant le soir, rétinoïde progressif et alerte d’alternance', () => {
    const r = generateRoutine(oilyProfile, catalog());
    const pmCleanser = r.pmSteps.find((s) => s.key === 'cleanser-pm');
    const pmTreatment = r.pmSteps.find((s) => s.key === 'treatment-pm');
    expect(pmCleanser?.productId).toBe('c-sa');
    expect(pmCleanser?.frequency).toContain('sans rétinoïde');
    expect(pmCleanser?.instructions).toContain('nettoyant doux');
    expect(pmTreatment?.title).toBe('Soin rétinoïde');
    expect(pmTreatment?.frequency).toContain('2 soirs par semaine');
    expect(r.alerts.some((a) => a.title === 'Introduction progressive du rétinoïde')).toBe(true);
    expect(r.alerts.some((a) => a.title === 'Alternez nettoyant exfoliant et rétinoïde')).toBe(true);
  });

  it('peau sèche sans imperfections : nettoyant doux matin ET soir (pas de nettoyant exfoliant détourné)', () => {
    const r = generateRoutine(dryProfile, catalog());
    expect(r.amSteps.find((s) => s.key === 'cleanser-am')?.productId).toBe('c-gentle');
    expect(r.pmSteps.find((s) => s.key === 'cleanser-pm')?.productId).toBe('c-gentle');
  });

  it('inclut toujours un rappel de protection solaire quotidienne quand un solaire est présent', () => {
    const r = generateRoutine(dryProfile, catalog());
    expect(r.amSteps.some((s) => s.key === 'sunscreen-am')).toBe(true);
    expect(r.alerts.some((a) => a.title === 'Protection solaire quotidienne')).toBe(true);
  });
});
