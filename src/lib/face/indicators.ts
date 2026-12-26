// Indicateurs acceptés par l'API de scan visage : ils correspondent aux mesures
// calculées dans le navigateur (src/lib/face/analyzer.ts).
export const ALLOWED_INDICATORS = new Set([
  'evenness',
  'radiance',
  'redness',
  'under_eye',
  'texture',
  'pores',
  'oiliness',
  'hydration',
  'symmetry',
  'barrier',
]);

export const REQUIRED_INDICATORS = ['evenness', 'radiance', 'redness', 'texture'] as const;
