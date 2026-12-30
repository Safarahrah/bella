// Prépare les assets du scan visage : WASM MediaPipe (copiés depuis node_modules)
// et modèle FaceLandmarker (téléchargé une seule fois dans public/models).
// Exécuté automatiquement par `predev` et `prebuild` (scripts npm), sur la machine
// locale comme sur Vercel : public/mediapipe et public/models ne sont pas versionnés.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const wasmSrc = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const wasmDst = path.join(root, 'public', 'mediapipe', 'wasm');

// FilesetResolver.forVisionTasks('/mediapipe/wasm') charge exactement ces deux fichiers.
const WASM_FILES = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'];
if (!fs.existsSync(wasmSrc)) {
  throw new Error(
    `Dossier WASM MediaPipe introuvable (${wasmSrc}). Lancez « npm install » avant de démarrer ou compiler l'application.`,
  );
}
fs.mkdirSync(wasmDst, { recursive: true });
for (const name of WASM_FILES) {
  const from = path.join(wasmSrc, name);
  if (!fs.existsSync(from)) {
    throw new Error(`Fichier WASM MediaPipe introuvable dans node_modules : ${name}. Réinstallez @mediapipe/tasks-vision.`);
  }
  const to = path.join(wasmDst, name);
  const srcSize = fs.statSync(from).size;
  if (!fs.existsSync(to) || fs.statSync(to).size !== srcSize) {
    fs.copyFileSync(from, to);
  }
}
console.log('WASM MediaPipe prêt dans public/mediapipe/wasm (vision_wasm_internal.js/.wasm)');

const modelDir = path.join(root, 'public', 'models');
const modelPath = path.join(modelDir, 'face_landmarker.task');
const modelUrl =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const MIN_MODEL_BYTES = 3_000_000;

function modelReady() {
  return fs.existsSync(modelPath) && fs.statSync(modelPath).size >= MIN_MODEL_BYTES;
}

async function downloadModel() {
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(modelUrl, { signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < MIN_MODEL_BYTES) throw new Error(`réponse incomplète (${buf.length} octets)`);
      const tmp = `${modelPath}.tmp`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, modelPath);
      console.log('Modèle FaceLandmarker téléchargé :', modelPath, buf.length, 'octets');
      return;
    } catch (e) {
      lastError = e;
      console.warn(`Téléchargement du modèle FaceLandmarker (essai ${attempt}/3) échoué :`, e instanceof Error ? e.message : String(e));
    }
  }
  throw new Error(
    `Téléchargement du modèle FaceLandmarker impossible (${lastError instanceof Error ? lastError.message : 'erreur inconnue'}). ` +
      'Vérifiez l’accès réseau à storage.googleapis.com puis relancez.',
  );
}

fs.mkdirSync(modelDir, { recursive: true });
if (modelReady()) {
  console.log('Modèle FaceLandmarker déjà présent :', modelPath, fs.statSync(modelPath).size, 'octets');
} else {
  console.log('Téléchargement du modèle FaceLandmarker...');
  await downloadModel();
}
