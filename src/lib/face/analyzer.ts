// Analyse visage locale (navigateur) — mesures réelles de couleur et de texture.
// Aucune image n'est envoyée au serveur pour l'analyse : seuls les indicateurs et la photo chiffrée le sont ensuite.
import type { FaceLandmarker } from '@mediapipe/tasks-vision';

export const ANALYZER_VERSION = 'face-metrics-v1';

export interface FaceIndicator {
  key: string;
  label: string;
  value: number;
  confidence: number;
  description: string;
  method: string;
}

export interface FaceQuality {
  faceDetected: boolean;
  faceCount: number;
  brightness: number;
  sharpness: number;
  faceFill: number;
  pose: number;
  score: number;
  warnings: string[];
  landmarks: number;
  imageWidth: number;
  imageHeight: number;
}

export interface RegionHighlight {
  region: string;
  observation: string;
  indicator: string;
  value: number;
}

export interface FaceAnalysisResult {
  indicators: FaceIndicator[];
  quality: FaceQuality;
  summary: { headline: string; notes: string; regionHighlights: RegionHighlight[] };
  overallIndex: number;
  modelInfo: { name: string; version: string; analyzerVersion: string; durationMs: number };
  previewCanvas: HTMLCanvasElement;
}

type LM = { x: number; y: number; z?: number };
type Lab = { L: number; a: number; b: number };

const clamp = (n: number, min = 0, max = 100) => Math.max(min, Math.min(max, n));
const round1 = (n: number) => Math.round(n * 10) / 10;

let landmarkerPromise: Promise<FaceLandmarker> | null = null;

async function getLandmarker(): Promise<FaceLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await vision.FilesetResolver.forVisionTasks('/mediapipe/wasm');
      try {
        return await vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: '/models/face_landmarker.task', delegate: 'CPU' },
          runningMode: 'IMAGE',
          numFaces: 2,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
          outputFaceBlendshapes: false,
          outputFacialTransformationMatrixes: false,
        });
      } catch (e) {
        console.error('[face] initialisation du modèle impossible', e);
        throw new Error('Impossible de charger le modèle d’analyse visage. Vérifiez votre connexion puis rechargez la page.');
      }
    })();
  }
  return landmarkerPromise;
}

// ---------- Colorimétrie CIE Lab (illuminant D65) ----------
function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
function rgbToLab(r: number, g: number, b: number): Lab {
  const R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b);
  let x = (R * 0.4124564 + G * 0.3575761 + B * 0.1804375) / 0.95047;
  let y = R * 0.2126729 + G * 0.7151522 + B * 0.072175;
  let z = (R * 0.0193339 + G * 0.119192 + B * 0.9503041) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x); y = f(y); z = f(z);
  return { L: 116 * y - 16, a: 500 * (x - y), b: 200 * (y - z) };
}

type RegionName = 'face' | 'forehead' | 'cheekL' | 'cheekR' | 'nose' | 'underEyeL' | 'underEyeR' | 'eyeL' | 'eyeR' | 'mouth' | 'chin';

interface PixelSample { r: number; g: number; b: number; x: number; y: number; L: number; a: number; bLab: number }

function pointInPolygon(x: number, y: number, poly: Array<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const LEFT_EYE = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
const RIGHT_EYE = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
const OUTER_LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];

function mean(values: number[]): number { return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0; }
function std(values: number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(mean(values.map((v) => (v - m) ** 2)));
}
function quantile(values: number[], q: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
function median(values: number[]): number { return quantile(values, 0.5); }
function dist(a: LM, b: LM): number { return Math.hypot(a.x - b.x, a.y - b.y); }

function indicator(key: string, label: string, value: number, confidence: number, description: string, method: string): FaceIndicator {
  return { key, label, value: Math.round(clamp(value)), confidence: round1(confidence * 100) / 100, description, method };
}

/**
 * Détecte le visage, mesure les zones cutanées et calcule les indices.
 * @param image image déjà chargée (HTMLImageElement, canvas ou bitmap)
 */
export async function analyzeFaceImage(image: HTMLImageElement | HTMLCanvasElement | ImageBitmap): Promise<FaceAnalysisResult> {
  const started = performance.now();
  const landmarker = await getLandmarker();

  // Redimensionne pour borner le temps de calcul (max 960 px de large).
  const srcW = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
  const srcH = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
  const scale = Math.min(1, 960 / Math.max(srcW, srcH));
  const W = Math.max(1, Math.round(srcW * scale));
  const H = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D indisponible dans ce navigateur.');
  ctx.drawImage(image, 0, 0, W, H);

  let result;
  try {
    result = landmarker.detect(canvas);
  } catch (e) {
    console.error('[face] détection impossible', e);
    throw new Error('La détection du visage a échoué. Réessayez avec une autre photo (JPEG ou PNG).');
  }
  const faces = result.faceLandmarks || [];
  const faceCount = faces.length;
  const imageData = ctx.getImageData(0, 0, W, H);
  const data = imageData.data;
  const pix = (x: number, y: number) => (Math.max(0, Math.min(H - 1, Math.round(y))) * W + Math.max(0, Math.min(W - 1, Math.round(x)))) * 4;

  const baseQuality = {
    faceDetected: faceCount > 0,
    faceCount,
    brightness: 0, sharpness: 0, faceFill: 0, pose: 0, score: 0, warnings: [] as string[],
    landmarks: 0, imageWidth: srcW, imageHeight: srcH,
  };

  if (faceCount === 0) {
    return {
      indicators: [],
      quality: { ...baseQuality, warnings: ['Aucun visage détecté. Placez-vous de face, visage dégagé, dans un endroit bien éclairé.'] },
      summary: { headline: 'Analyse impossible', notes: 'Aucun visage n’a été détecté sur cette photo.', regionHighlights: [] },
      overallIndex: 0,
      modelInfo: { name: 'MediaPipe Face Landmarker', version: '1.5.0', analyzerVersion: ANALYZER_VERSION, durationMs: Math.round(performance.now() - started) },
      previewCanvas: canvas,
    };
  }

  // Si plusieurs visages : on s'arrête et on signale (on ne choisit pas à la place de l'utilisateur).
  if (faceCount > 1) {
    return {
      indicators: [],
      quality: { ...baseQuality, warnings: ['Plusieurs visages détectés : la photo doit contenir une seule personne.'] },
      summary: { headline: 'Plusieurs visages détectés', notes: 'Pour protéger la vie privée et garantir la fiabilité des mesures, une photo ne doit contenir qu’un seul visage.', regionHighlights: [] },
      overallIndex: 0,
      modelInfo: { name: 'MediaPipe Face Landmarker', version: '1.5.0', analyzerVersion: ANALYZER_VERSION, durationMs: Math.round(performance.now() - started) },
      previewCanvas: canvas,
    };
  }

  const lm: LM[] = faces[0].map((p: { x: number; y: number; z?: number }) => ({ x: p.x * W, y: p.y * H, z: p.z }));
  const d = Math.max(2, dist(lm[33], lm[263])); // écart entre les coins externes des yeux
  const facePoly = FACE_OVAL.map((i) => lm[i]);
  const xs = facePoly.map((p) => p.x), ys = facePoly.map((p) => p.y);
  const minX = Math.max(0, Math.floor(Math.min(...xs))), maxX = Math.min(W - 1, Math.ceil(Math.max(...xs)));
  const minY = Math.max(0, Math.floor(Math.min(...ys))), maxY = Math.min(H - 1, Math.ceil(Math.max(...ys)));

  // Centres des zones
  const avg = (ids: number[]): LM => ({ x: mean(ids.map((i) => lm[i].x)), y: mean(ids.map((i) => lm[i].y)) });
  const foreheadCenter = { x: (lm[10].x + lm[151].x) / 2, y: (lm[10].y + lm[151].y) / 2 + d * 0.06 };
  const cheekLCenter = avg([50, 101, 118, 117, 123, 187]);
  const cheekRCenter = avg([280, 330, 347, 346, 352, 411]);
  const noseCenter = avg([4, 1, 2, 98, 327]);
  const underLCenter = { x: avg([145, 153, 154, 155]).x, y: avg([145, 153, 154, 155]).y + d * 0.14 };
  const underRCenter = { x: avg([374, 380, 381, 382]).x, y: avg([374, 380, 381, 382]).y + d * 0.14 };
  const eyeLCenter = avg([33, 133, 159, 145]);
  const eyeRCenter = avg([263, 362, 386, 374]);
  const mouthCenter = avg([61, 291, 0, 17, 13, 14]);
  const chinCenter = avg([152, 175, 199, 200, 18, 83, 313]);

  const circle = (c: { x: number; y: number }, rpx: number) => ({ kind: 'circle' as const, x: c.x, y: c.y, r: rpx });
  const regionDefs: Array<{ name: RegionName; test: (x: number, y: number) => boolean }> = [
    { name: 'cheekL', test: (() => { const c = circle(cheekLCenter, d * 0.34); return (x: number, y: number) => Math.hypot(x - c.x, y - c.y) <= c.r; })() },
    { name: 'cheekR', test: (() => { const c = circle(cheekRCenter, d * 0.34); return (x: number, y: number) => Math.hypot(x - c.x, y - c.y) <= c.r; })() },
    { name: 'forehead', test: (() => { const c = circle(foreheadCenter, d * 0.5); return (x: number, y: number) => Math.hypot(x - c.x, (y - c.y) * 1.15) <= c.r; })() },
    { name: 'nose', test: (() => { const c = circle(noseCenter, d * 0.26); return (x: number, y: number) => Math.hypot(x - c.x, y - c.y) <= c.r; })() },
    { name: 'underEyeL', test: (() => { const c = circle(underLCenter, d * 0.17); return (x: number, y: number) => Math.hypot(x - c.x, (y - c.y) * 1.5) <= c.r; })() },
    { name: 'underEyeR', test: (() => { const c = circle(underRCenter, d * 0.17); return (x: number, y: number) => Math.hypot(x - c.x, (y - c.y) * 1.5) <= c.r; })() },
  ];

  // Échantillonnage des pixels : grille tous les 1 px pour les zones (rayons ~ d*0.3 ⇒ ~1500 px chacune).
  const regionPixels: Record<RegionName, PixelSample[]> = { face: [], forehead: [], cheekL: [], cheekR: [], nose: [], underEyeL: [], underEyeR: [], eyeL: [], eyeR: [], mouth: [], chin: [] };

  // Masque des zones exclues (yeux, lèvres) pour les mesures de texture
  const eyeLTest = (x: number, y: number) => Math.hypot((x - eyeLCenter.x) / (d * 0.34), (y - eyeLCenter.y) / (d * 0.17)) <= 1;
  const eyeRTest = (x: number, y: number) => Math.hypot((x - eyeRCenter.x) / (d * 0.34), (y - eyeRCenter.y) / (d * 0.17)) <= 1;
  const mouthTest = (x: number, y: number) => {
    const rx = d * 0.52, ry = d * 0.26;
    return Math.hypot((x - mouthCenter.x) / rx, (y - (mouthCenter.y + d * 0.02)) / ry) <= 1;
  };

  // Pré-calcul Lab pour tout le visage (bounding box) afin d'aller vite.
  const labCache = new Float32Array(W * H * 3);
  const ensureLab = (x: number, y: number, p: number) => {
    const idx = (y * W + x) * 3;
    if (labCache[idx] === 0 && labCache[idx + 1] === 0 && labCache[idx + 2] === 0) {
      const lab = rgbToLab(data[p], data[p + 1], data[p + 2]);
      labCache[idx] = lab.L + 0.001; labCache[idx + 1] = lab.a; labCache[idx + 2] = lab.b;
    }
  };

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!pointInPolygon(x, y, facePoly)) continue;
      if (eyeLTest(x, y) || eyeRTest(x, y) || mouthTest(x, y)) continue;
      const p = pix(x, y);
      ensureLab(x, y, p);
      const idx = (y * W + x) * 3;
      const sample: PixelSample = { r: data[p], g: data[p + 1], b: data[p + 2], x, y, L: labCache[idx] - 0.001, a: labCache[idx + 1], bLab: labCache[idx + 2] };
      regionPixels.face.push(sample);
      for (const reg of regionDefs) {
        if (reg.test(x, y)) regionPixels[reg.name].push(sample);
      }
    }
  }

  if (regionPixels.face.length < 500) throw new Error('Le visage est trop petit ou masqué pour être analysé. Rapprochez-vous et dégagez votre visage.');

  // ---------- Qualité de l'image ----------
  const faceL = regionPixels.face.map((p) => p.L);
  const faceMedianL = Math.max(5, median(faceL));
  const meanFaceL = mean(faceL);

  // Netteté : gradient de Sobel moyen normalisé, sur le visage
  let gradSum = 0, gradCount = 0;
  for (let y = minY + 1; y < maxY; y += 2) {
    for (let x = minX + 1; x < maxX; x += 2) {
      if (!pointInPolygon(x, y, facePoly)) continue;
      if (eyeLTest(x, y) || eyeRTest(x, y) || mouthTest(x, y)) continue;
      const lum = (xx: number, yy: number) => { const p = pix(xx, yy); return 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]; };
      const gx = -lum(x - 1, y - 1) - 2 * lum(x - 1, y) - lum(x - 1, y + 1) + lum(x + 1, y - 1) + 2 * lum(x + 1, y) + lum(x + 1, y + 1);
      const gy = -lum(x - 1, y - 1) - 2 * lum(x, y - 1) - lum(x + 1, y - 1) + lum(x - 1, y + 1) + 2 * lum(x, y + 1) + lum(x + 1, y + 1);
      gradSum += Math.hypot(gx, gy); gradCount += 1;
    }
  }
  const gradMean = gradCount ? gradSum / gradCount : 0;
  const gradRel = (gradMean / faceMedianL) * 100;

  const bboxArea = (maxX - minX) * (maxY - minY);
  const fill = bboxArea / (W * H);
  const fillScore = clamp(fill < 0.16 ? (fill / 0.16) * 85 : fill > 0.62 ? 100 - (fill - 0.62) * 220 : 100);

  // Pose : lacet (nez vs milieu des yeux), roulis (ligne des yeux), tangage (ratios verticaux)
  const eyeMid = { x: (lm[33].x + lm[263].x) / 2, y: (lm[33].y + lm[263].y) / 2 };
  const yaw = Math.abs(lm[1].x - eyeMid.x) / d;
  const rollDeg = Math.abs((Math.atan2(lm[263].y - lm[33].y, lm[263].x - lm[33].x) * 180) / Math.PI);
  const upper = Math.max(1, eyeMid.y - lm[10].y);
  const lower = Math.max(1, lm[152].y - eyeMid.y);
  const pitchDev = Math.abs(lower / upper - 1.55) / 1.55;
  const yawScore = clamp(100 - yaw * 230);
  const rollScore = clamp(100 - rollDeviation(rollDeg));
  const pitchScore = clamp(100 - pitchDev * 115);
  const poseScore = clamp(0.45 * yawScore + 0.25 * rollScore + 0.3 * pitchScore);

  const brightScore = clamp(meanFaceL < 44 ? 100 - (44 - meanFaceL) * 4.2 : meanFaceL > 79 ? 100 - (meanFaceL - 79) * 5.5 : 100);
  const sharpScore = clamp((gradRel - 0.9) * 22);
  let qScore = clamp(0.24 * brightScore + 0.3 * sharpScore + 0.2 * fillScore + 0.26 * poseScore);
  const warnings: string[] = [];
  if (meanFaceL < 42) { warnings.push('Photo sombre : privilégiez la lumière naturelle indirecte, face à une fenêtre.'); qScore -= 6; }
  if (meanFaceL > 80) { warnings.push('Photo surexposée : évitez le flash direct et les ampoules trop proches.'); qScore -= 6; }
  if (sharpScore < 45) { warnings.push('Image un peu floue : stabilisez l’appareil et nettoyez l’objectif.'); qScore -= 5; }
  if (fill < 0.16) { warnings.push('Visage trop petit : rapprochez-vous pour que le visage occupe une bonne partie de la photo.'); qScore -= 5; }
  if (fill > 0.62) { warnings.push('Visage trop près du bord : reculez légèrement pour éviter toute déformation.'); qScore -= 5; }
  if (yawScore < 55) { warnings.push('Tête tournée : regardez droit devant l’objectif, visage de face.'); qScore -= 5; }
  if (rollScore < 55) { warnings.push('Tête inclinée : gardez les yeux à l’horizontale.'); qScore -= 4; }
  if (pitchScore < 55) { warnings.push('Menton trop levé ou trop baissé : tenez l’appareil à hauteur des yeux.'); qScore -= 3; }
  qScore = clamp(qScore);

  // ---------- Mesures par zone ----------
  const get = (name: RegionName) => regionPixels[name];
  const cheekL = get('cheekL'), cheekR = get('cheekR'), forehead = get('forehead'), nose = get('nose');
  const underEye = [...get('underEyeL'), ...get('underEyeR')];
  const cheekAll = [...cheekL, ...cheekR];
  const skinZones = [...forehead, ...cheekAll];
  const foreheadSafe = forehead.length > 40 ? forehead : skinZones;
  const noseSafe = nose.length > 30 ? nose : cheekAll;

  const meanOf = (arr: PixelSample[], key: 'L' | 'a' | 'bLab') => mean(arr.map((p) => p[key]));

  // Luminosité de référence : front + joues (zone éclairée de façon relativement homogène)
  const skinL = skinZones.map((p) => p.L);
  const skinA = skinZones.map((p) => p.a);
  const skinB = skinZones.map((p) => p.bLab);
  const skinLMed = Math.max(5, median(skinL));

  // 1) Uniformité : variations chromatiques + lumineuses + taches sombres locales
  const chromaStd = Math.sqrt(std(skinA) ** 2 + std(skinB) ** 2);
  const lumStd = std(skinL);
  // Proportion de pixels nettement plus sombres que la médiane de la zone (taches, ombres locales, rougeurs sombres)
  const darkFrac = skinL.filter((v) => v < skinLMed - 11).length / skinL.length;
  const brightFracZ = skinL.filter((v) => v > skinLMed + 13).length / skinL.length;
  const evenness = clamp(96 - (chromaStd - 1.2) * 5.2 - Math.max(0, lumStd - 4.5) * 2.4 - darkFrac * 70 - brightFracZ * 25);

  // 2) Éclat relatif : contraste des reflets sur les zones saillantes + faible présence de zones ternes
  const p90 = quantile(skinL, 0.9), p10 = quantile(skinL, 0.1);
  const macroContrast = (p90 - skinLMed); // contraste lumineux dans la peau
  const satMean = Math.sqrt(mean(skinA) ** 2 + mean(skinB) ** 2);
  const radiance = clamp(52 + macroContrast * 4.2 - Math.max(0, darkFrac - 0.03) * 90 - Math.max(0, skinLMed - 78) * 1.4 - Math.max(0, 38 - skinLMed) * 0.8 + (satMean > 8 ? 4 : 0));

  // 3) Confort (rougeurs relatives) : joues + nez vs front
  const aCheekNose = mean([...cheekAll, ...noseSafe].map((p) => p.a));
  const aForehead = mean(foreheadSafe.map((p) => p.a));
  const deltaA = aCheekNose - aForehead;
  const aSpread = quantile(skinA, 0.9) - quantile(skinA, 0.1);
  const redness = clamp(86 - Math.max(0, deltaA) * 5.5 - Math.max(0, aSpread - 4) * 2.6 - Math.max(0, mean(skinA) - 17) * 2.2);

  // 4) Contour des yeux : écart de luminosité et de rougeur sous les yeux vs joues
  const underL = mean(underEye.map((p) => p.L));
  const underA = mean(underEye.map((p) => p.a));
  const cheekLMean = mean(cheekAll.map((p) => p.L));
  const cheekAMean = mean(cheekAll.map((p) => p.a));
  const eyeDeltaL = cheekLMean - underL; // positif = cernes plus sombres
  const eyeSpread = quantile(underEye.map((p) => p.L), 0.9) - quantile(underEye.map((p) => p.L), 0.1);
  const underEyeScore = clamp(86 - Math.max(0, eyeDeltaL) * 3.2 - Math.max(0, underA - cheekAMean) * 4 - Math.max(0, eyeSpread - 8) * 0.9 + (eyeDeltaL < 0 ? 3 : 0));

  // 5) Douceur de surface : haute fréquence (écart local à la moyenne 3×3) sur les zones cutanées
  const lumAt = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= W || y >= H) return faceMedianL;
    const p = pix(x, y);
    return 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
  };
  let hfSum = 0, hfAbsSum = 0, hfCount = 0;
  let localMinCount = 0, sampleCount = 0, minDepthSum = 0;
  // Grille plus lâche pour rester fluide sur les téléphones
  const stepTex = Math.max(1, Math.round(d / 70));
  for (let y = minY + 2; y <= maxY - 2; y += stepTex) {
    for (let x = minX + 2; x <= maxX - 2; x += stepTex) {
      if (!pointInPolygon(x, y, facePoly)) continue;
      if (eyeLTest(x, y) || eyeRTest(x, y) || mouthTest(x, y)) continue;
      const c = lumAt(x, y);
      const nb = (lumAt(x - 1, y) + lumAt(x + 1, y) + lumAt(x, y - 1) + lumAt(x, y + 1) + lumAt(x - 1, y - 1) + lumAt(x + 1, y - 1) + lumAt(x - 1, y + 1) + lumAt(x + 1, y + 1)) / 8;
      const hf = c - nb;
      // Ignore les contours très intenses (sourcils, narines, mèches) qui ne sont pas de la texture cutanée
      if (Math.abs(hf) < faceMedianL * 0.11) {
        hfSum += hf * hf; hfAbsSum += Math.abs(hf); hfCount += 1;
        sampleCount += 1;
        // Micro-creux : pixel localement plus sombre que son voisinage (pore / grain)
        const ring = [lumAt(x - 2, y), lumAt(x + 2, y), lumAt(x, y - 2), lumAt(x, y + 2)];
        const ringMax = Math.max(...ring);
        if (c < ringMax - faceMedianL * 0.022 && c <= lumAt(x - 1, y) && c <= lumAt(x + 1, y)) {
          localMinCount += 1;
          minDepthSum += (ringMax - c) / faceMedianL;
        }
      }
    }
  }
  const hfAbsRel = hfCount ? (hfAbsSum / hfCount / skinLMed) * 100 : 2;
  const texture = clamp(95 - Math.max(0, hfAbsRel - 0.55) * 13 - Math.sqrt(hfSum / Math.max(1, hfCount)) * 2.2);
  const poreDensity = sampleCount ? (localMinCount / sampleCount) * 1000 : 0; // pour mille
  const poreDepth = localMinCount ? minDepthSum / localMinCount : 0;
  const pores = clamp(92 - Math.max(0, poreDensity - 4) * 1.35 - poreDepth * 28);

  // 6) Matité : proportion de reflets intenses
  const skinL95 = quantile(skinL, 0.95);
  const specFrac = skinL.filter((v) => v > skinL95 && v > skinLMed + 10).length / skinL.length;
  const specSpread = quantile(skinL, 0.99) - skinLMed;
  const oiliness = clamp(94 - Math.max(0, specFrac * 100 - 2) * 2.6 - Math.max(0, specSpread - 22) * 0.7);

  // 7) Symétrie : écart de mesures entre joue gauche et joue droite + écart géométrique
  const lMean = meanOf(cheekL, 'L'), rMean = meanOf(cheekR, 'L');
  const lA = meanOf(cheekL, 'a'), rA = meanOf(cheekR, 'a');
  const lB = meanOf(cheekL, 'bLab'), rB = meanOf(cheekR, 'bLab');
  const colorAsym = Math.abs(lMean - rMean) + 0.7 * Math.abs(lA - rA) + 0.5 * Math.abs(lB - rB);
  const geomAsym = (Math.abs((lm[50].x - eyeMid.x) + (lm[280].x - eyeMid.x)) / d) * 12;
  const symmetry = clamp(96 - colorAsym * 3.4 - geomAsym);

  // 8) Composites explicitement estimés
  const hydration = clamp(0.45 * radiance + 0.3 * evenness + 0.25 * texture);
  const barrier = clamp(0.45 * redness + 0.3 * evenness + 0.25 * texture);

  const confidence = clamp(qScore / 100 * 0.7 + 0.3, 0.3, 0.98);
  const indicators: FaceIndicator[] = [
    indicator('evenness', 'Uniformité du teint', evenness, confidence, 'Plus l’indice est élevé, plus les variations de couleur et de luminosité mesurées sur les joues et le front sont faibles.', 'Écart-type des composantes Lab (L*, a*, b*) sur les joues et le front, proportion de zones plus sombres ou plus claires que la médiane locale de la peau.'),
    indicator('radiance', 'Éclat relatif', radiance, confidence, 'Contraste des reflets lumineux et régularité de la luminosité dans les zones saillantes. La couleur de peau n’est pas jugée en soi : l’indice est relatif à la photo.', 'Écart entre le 90e percentile et la médiane de luminosité L* des joues et du front, pondéré par la proportion de zones ternes.'),
    indicator('redness', 'Confort (rougeurs relatives)', redness, confidence, 'Indice élevé = peu de variations rougeâtres entre le front et la zone joues/nez.', 'Écart moyen de la composante a* (axe vert-rouge) entre joues+nez et front, dispersion du a* sur la peau.'),
    indicator('under_eye', 'Éclat du contour des yeux', underEyeScore, confidence, 'Compare la luminosité et la teinte du dessous des yeux à celles des joues. Un indice bas peut refléter des cernes, une ombre ou la fatigue.', 'Différence de L* et de a* moyens entre la zone sous-orbitaire et les joues, dispersion locale.'),
    indicator('texture', 'Douceur de surface', texture, confidence, 'Évalue l’irrégularité fine de la surface cutanée (grain de peau, petites aspérités). Un indice élevé correspond à une surface plus lisse.', 'Énergie haute fréquence : écart absolu moyen entre chaque pixel et la moyenne de son voisinage 3×3, normalisé par la luminosité médiane, zones des yeux et des lèvres exclues.'),
    indicator('pores', 'Micro-reliefs (pores apparents)', pores, confidence, 'Estime l’apparence des pores et du grain de peau à partir des petits creux de luminance. Un indice élevé = moins de micro-reliefs visibles.', 'Détection des minima locaux de luminance (profondeur > 2,2 % de la médiane) sur une grille cutanée, densité pour mille et profondeur moyenne.'),
    indicator('oiliness', 'Matité (reflets)', oiliness, confidence, 'Un indice élevé indique peu de reflets lumineux intenses sur les zones cutanées.', 'Proportion de pixels Cutanés dépassant le 95e percentile de luminosité et situés au moins 10 unités L* au-dessus de la médiane, écart maximal des reflets.'),
    indicator('hydration', 'Confort hydratant estimé', hydration, confidence, 'Estimation composite du confort de surface : elle ne mesure pas la teneur en eau de la peau.', 'Combinaison pondérée : 45 % éclat relatif + 30 % uniformité + 25 % douceur de surface.'),
    indicator('symmetry', 'Symétrie perçue', symmetry, confidence, 'Compare les mesures de couleur et de luminosité des joues gauche et droite. La symétrie parfaite n’existe pas et n’est pas un objectif de santé.', 'Écart des moyennes L*, a*, b* entre les deux joues et écart géométrique des points des joues par rapport à l’axe du visage.'),
    indicator('barrier', 'Soutien de la barrière estimé', barrier, confidence, 'Estimation composite du confort et de la régularité de la barrière cutanée apparente ; ne remplace pas un avis médical.', 'Combinaison pondérée : 45 % confort/rougeurs + 30 % uniformité + 25 % douceur de surface.'),
  ];

  // Indice global : moyenne pondérée (contour des yeux compte pour 0,7)
  const weights = indicators.map((i) => (i.key === 'under_eye' ? 0.7 : 1));
  const overallIndex = Math.round(indicators.reduce((a, v, idx) => a + v.value * weights[idx], 0) / weights.reduce((a, b) => a + b, 0));

  // ---------- Synthèse localisée ----------
  const sorted = [...indicators].sort((a, b) => b.value - a.value);
  const strongest = sorted.slice(0, 2);
  const weakest = sorted.slice(-2).reverse();
  const regionForIndicator = (key: string): string => {
    if (key === 'under_eye') return 'Contour des yeux';
    if (key === 'redness') return 'Joues et nez';
    if (key === 'oiliness') return 'Zone T (front et nez)';
    if (key === 'evenness') return 'Joues et front';
    if (key === 'pores' || key === 'texture') return 'Joues et front';
    if (key === 'symmetry') return 'Joues gauche et droite';
    return 'Ensemble du visage';
  };
  const regionHighlights: RegionHighlight[] = [
    ...strongest.map((i) => ({ region: regionForIndicator(i.key), observation: `Point fort mesuré : ${i.label.toLowerCase()} (${i.value}/100).`, indicator: i.key, value: i.value })),
    ...weakest.map((i) => ({ region: regionForIndicator(i.key), observation: `Point d’attention : ${i.label.toLowerCase()} (${i.value}/100).`, indicator: i.key, value: i.value })),
  ];
  let headline = 'Indice global intermédiaire : observez surtout l’évolution dans le temps.';
  if (overallIndex >= 78) headline = 'Indice global favorable sur cette photo — à relativiser selon l’éclairage.';
  else if (overallIndex >= 63) headline = 'Indice global plutôt équilibré, avec quelques points d’attention.';
  else if (overallIndex < 48) headline = 'Indice global bas sur cette photo : vérifiez d’abord la qualité de l’image.';
  if (qScore < 55) headline = 'Qualité de photo limitée : interprétez ces indices avec prudence.';
  const notes = [
    warnings.length ? `Points à améliorer pour les prochains scans : ${warnings.join(' ')}` : 'Bonne qualité de photo : lumineux, net, cadré et de face.',
    'Mesures esthétiques indicatives, sensibles à la lumière, à l’appareil, au maquillage et à l’angle. Aucun diagnostic médical.',
  ].join(' ');

  return {
    indicators,
    quality: {
      faceDetected: true, faceCount, brightness: Math.round(brightScore), sharpness: Math.round(sharpScore), faceFill: Math.round(fillScore),
      pose: Math.round(poseScore), score: Math.round(qScore), warnings, landmarks: lm.length, imageWidth: srcW, imageHeight: srcH,
    },
    summary: { headline, notes, regionHighlights },
    overallIndex,
    modelInfo: { name: 'MediaPipe Face Landmarker', version: '1.5.0', analyzerVersion: ANALYZER_VERSION, durationMs: Math.round(performance.now() - started) },
    previewCanvas: canvas,
  };
}

function rollDeviation(deg: number): number {
  // Tolérance de 3° puis pénalité progressive
  const d = Math.max(0, Math.abs(deg) - 3);
  return d * 6.5;
}

/** Charge un fichier image en HTMLImageElement (vérifie le type et la taille). */
export function loadImageFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      reject(new Error('Format non accepté : utilisez une photo JPEG, PNG ou WebP.'));
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      reject(new Error('Photo trop volumineuse (15 Mo maximum).'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Impossible de lire cette image.')); };
    img.src = url;
  });
}

/** Ré-encode le canvas en data URL JPEG (qualité 0,9) pour l'envoi. */
export function canvasToJpegDataUrl(canvas: HTMLCanvasElement, quality = 0.9): string {
  return canvas.toDataURL('image/jpeg', quality);
}
