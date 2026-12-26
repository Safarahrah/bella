// ============================================================
// BELLA — script d'installation locale (idempotent, non destructif)
// ------------------------------------------------------------
// 1. Vérifie la version de Node.js.
// 2. Crée .env.local à partir de .env.example s'il est absent, avec des
//    secrets aléatoires (AUTH_SECRET, DATA_ENCRYPTION_KEY, CRON_SECRET).
//    Un .env.local existant n'est JAMAIS modifié.
// 3. Démarre PostgreSQL (docker compose up -d db) et attend qu'il soit prêt.
// 4. Applique les migrations puis le seed (idempotents, sans suppression).
// 5. Copie les fichiers WASM MediaPipe et télécharge le modèle de visage.
//
// Options :
//   --skip-db      n'utilise pas Docker (base déjà gérée autrement)
//   --skip-seed    applique les migrations sans rejouer le seed
//   --skip-models  ne télécharge pas / ne copie pas les modèles navigateur
// ============================================================
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const args = new Set(process.argv.slice(2));
const log = (msg) => console.log(`[setup] ${msg}`);
const fail = (msg) => {
  console.error(`[setup] ERREUR : ${msg}`);
  process.exit(1);
};
const run = (cmd, cmdArgs, opts = {}) => {
  // Sous Windows, les scripts .cmd (npm.cmd) ne peuvent être lancés sans shell.
  const needsShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
  const res = spawnSync(cmd, cmdArgs, {
    cwd: root,
    stdio: opts.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    shell: needsShell,
    encoding: 'utf8',
  });
  if (res.error) console.error(`[setup] Échec du lancement de « ${cmd} ${cmdArgs.join(' ')} » : ${res.error.message}`);
  return res;
};

// ---------- 1) Node.js ----------
const major = Number(process.versions.node.split('.')[0]);
if (major < 20) fail(`Node.js 20 ou supérieur requis (version détectée : ${process.versions.node}).`);
log(`Node.js ${process.versions.node} — OK`);

if (!fs.existsSync(path.join(root, 'node_modules', 'next'))) {
  log('Dépendances absentes : lancement de npm install…');
  const r = run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install']);
  if (r.status !== 0) fail('npm install a échoué.');
}

// ---------- 2) Environnement local ----------
const envExample = path.join(root, '.env.example');
const envLocal = path.join(root, '.env.local');
if (!fs.existsSync(envLocal)) {
  if (!fs.existsSync(envExample)) fail('.env.example introuvable.');
  // Les secrets par défaut de .env.example sont des marqueurs : on les remplace par des valeurs aléatoires.
  let content = fs.readFileSync(envExample, 'utf8');
  const replaceValue = (key, value) => {
    const re = new RegExp(`^(${key}=).*$`, 'm');
    if (!re.test(content)) content += `\n${key}=${value}\n`;
    else content = content.replace(re, `$1${value}`);
  };
  replaceValue('AUTH_SECRET', crypto.randomBytes(48).toString('base64'));
  replaceValue('DATA_ENCRYPTION_KEY', crypto.randomBytes(32).toString('hex'));
  replaceValue('CRON_SECRET', crypto.randomBytes(32).toString('base64url'));
  // Variables Stripe : on neutralise les valeurs d'exemple pour que la facturation reste désactivée par défaut.
  replaceValue('STRIPE_SECRET_KEY', '');
  replaceValue('STRIPE_WEBHOOK_SECRET', '');
  replaceValue('STRIPE_PRICE_PLUS_MONTHLY', '');
  replaceValue('STRIPE_PRICE_PRO_MONTHLY', '');
  fs.writeFileSync(envLocal, content, 'utf8');
  log('.env.local créé depuis .env.example avec des secrets aléatoires (facturation Stripe désactivée).');
  log('Pensez à changer ADMIN_PASSWORD et EMAIL_FROM dans .env.local avant toute exposition.');
} else {
  log('.env.local existant conservé tel quel.');
}

// ---------- 3) Base de données PostgreSQL ----------
if (!args.has('--skip-db')) {
  log('Démarrage de PostgreSQL via docker compose…');
  const up = run('docker', ['compose', 'up', '-d', 'db']);
  if (up.status !== 0) fail('docker compose up -d db a échoué. Vérifiez que Docker Desktop est démarré (ou utilisez --skip-db).');
  log('Attente de PostgreSQL (bella-db)…');
  let ready = false;
  const deadline = Date.now() + 75_000;
  while (Date.now() < deadline) {
    const ping = run('docker', ['exec', 'bella-db', 'pg_isready', '-U', 'bella', '-d', 'bella'], { capture: true });
    if (ping.status === 0) { ready = true; break; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  }
  if (!ready) fail('PostgreSQL ne répond pas dans le délai imparti (bella-db).');
  log('PostgreSQL prêt.');
}

// ---------- 4) Migrations + seed ----------
if (!args.has('--skip-db')) {
  log('Application des migrations…');
  const mig = run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'db:migrate']);
  if (mig.status !== 0) fail('Les migrations ont échoué.');
  if (!args.has('--skip-seed')) {
    log('Seed du catalogue et des comptes de démonstration (idempotent)…');
    const seed = run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'db:seed']);
    if (seed.status !== 0) fail('Le seed a échoué.');
  }
}

// ---------- 5) Modèles navigateur ----------
if (!args.has('--skip-models')) {
  log('Copie des WASM MediaPipe et récupération du modèle FaceLandmarker…');
  const models = run(process.execPath, ['scripts/download-models.mjs']);
  if (models.status !== 0) fail('Le téléchargement des modèles a échoué (connexion Internet requise).');
}

log('Installation terminée.');
log('Étapes suivantes :');
log('  1. npm run build && npm start        (ou npm run dev pour le développement)');
log('  2. Ouvrir http://localhost:3000');
log('  3. npm test                          (tests unitaires + intégration, serveur de test auto-démarré)');
log('  4. npm run test:e2e                  (parcours navigateur réels avec Edge)');
