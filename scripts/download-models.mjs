// Télécharge le modèle FaceLandmarker de MediaPipe et copie les fichiers WASM dans public/.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const wasmSrc = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const wasmDst = path.join(root, 'public', 'mediapipe', 'wasm');
fs.mkdirSync(wasmDst, { recursive: true });
for (const name of fs.readdirSync(wasmSrc)) {
  if (!/\.(wasm|js)$/.test(name)) continue;
  fs.copyFileSync(path.join(wasmSrc, name), path.join(wasmDst, name));
}
console.log('WASM copié vers public/mediapipe/wasm');

const modelDir = path.join(root, 'public', 'models');
fs.mkdirSync(modelDir, { recursive: true });
const modelPath = path.join(modelDir, 'face_landmarker.task');
const modelUrl = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
if (fs.existsSync(modelPath) && fs.statSync(modelPath).size > 1_000_000) {
  console.log('Modèle déjà présent:', modelPath, fs.statSync(modelPath).size, 'octets');
} else {
  console.log('Téléchargement du modèle FaceLandmarker...');
  const res = await fetch(modelUrl);
  if (!res.ok) throw new Error(`Téléchargement échoué: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(modelPath, buf);
  console.log('Modèle enregistré:', modelPath, buf.length, 'octets');
}
