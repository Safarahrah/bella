import { describe, expect, it } from 'vitest';
import { normalizeInciName, parseInciList, stripPercentage } from '@/lib/inci';

describe('parseInciList', () => {
  it('découpe une liste séparée par des virgules et retire le préfixe', () => {
    expect(parseInciList('Ingredients: Aqua, Glycerin, Niacinamide')).toEqual(['Aqua', 'Glycerin', 'Niacinamide']);
  });

  it('gère les points, les puces, les retours à la ligne et les tirets', () => {
    const raw = 'INGRÉDIENTS : Aqua • Glycerin\n- Niacinamide\n2) Panthenol\nAqua. Tocopherol.';
    expect(parseInciList(raw)).toEqual(['Aqua', 'Glycerin', 'Niacinamide', 'Panthenol', 'Tocopherol']);
  });

  it('supprime les doublons en gardant l’ordre et la première casse', () => {
    expect(parseInciList('Aqua, glycerin, AQUA, Glycerin')).toEqual(['Aqua', 'glycerin']);
  });

  it('ignore les fragments trop courts ou démesurés', () => {
    const long = 'X'.repeat(200);
    expect(parseInciList(`Aqua, A, ${long}, Glycerin`)).toEqual(['Aqua', 'Glycerin']);
  });

  it('renvoie un tableau vide pour une entrée vide', () => {
    expect(parseInciList('')).toEqual([]);
    expect(parseInciList('   ')).toEqual([]);
  });
});

describe('stripPercentage', () => {
  it('retire un pourcentage final avec espace ou virgule décimale', () => {
    expect(stripPercentage('Salicylic Acid 2%')).toBe('Salicylic Acid');
    expect(stripPercentage('Zinc Oxide 12,5 %')).toBe('Zinc Oxide');
    expect(stripPercentage('Aqua')).toBe('Aqua');
  });
});

describe('normalizeInciName', () => {
  it('normalise casse, accents, parenthèses et ponctuation', () => {
    expect(normalizeInciName('Butyl Methoxydibenzoylmethane')).toBe('butyl methoxydibenzoylmethane');
    expect(normalizeInciName('Acide Hyaluronique (sel) 2%')).toBe('acide hyaluronique');
    expect(normalizeInciName('Niacinamide 10%')).toBe('niacinamide');
    // La barre oblique est conservée (noms INCI composés type « Aqua/Water/Eau ») mais les espaces sont réduits.
    expect(normalizeInciName('Eau   /   Water')).toBe('eau / water');
    expect(normalizeInciName('  Parfum  ')).toBe('parfum');
  });
});
