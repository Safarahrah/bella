import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_TEST_PORT = 3100;

/**
 * URL de base utilisée par les tests d'intégration.
 * - `TEST_BASE_URL` permet de cibler un serveur déjà lancé (jamais arrêté par les tests).
 * - Sinon, le harnais démarre `next start` sur le port 3100 et l'arrête à la fin.
 */
export function resolveTestBaseUrl(): string {
  const raw = (process.env.TEST_BASE_URL || `http://127.0.0.1:${DEFAULT_TEST_PORT}`).trim();
  return raw.replace(/\/+$/, '');
}

export function isExternalServer(): boolean {
  return !!process.env.TEST_BASE_URL;
}

export async function isHealthy(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(2500), cache: 'no-store' });
    if (!res.ok) return false;
    const data = (await res.json()) as { status?: string; checks?: { database?: boolean } };
    return data.status === 'ok' && data.checks?.database === true;
  } catch {
    return false;
  }
}

export interface StartedServer {
  baseUrl: string;
  spawned: boolean;
  stop: () => Promise<void>;
}

export async function startTestServer(opts: { port?: number; reuseRunning?: boolean; url?: string } = {}): Promise<StartedServer> {
  // `url` permet à un autre harnais (ex. E2E sur le port 3200) de démarrer un serveur dédié
  // sans dépendre de TEST_BASE_URL ni du port 3100 des tests d'intégration.
  const urlOverride = opts.url ? opts.url.replace(/\/+$/, '') : null;
  const port = opts.port ?? DEFAULT_TEST_PORT;
  const baseUrl = urlOverride ?? resolveTestBaseUrl();
  const external = !urlOverride && isExternalServer();
  const reuse = external || (opts.reuseRunning ?? true);

  if (reuse && (await isHealthy(baseUrl))) {
    return { baseUrl, spawned: false, stop: async () => {} };
  }

  const cwd = process.cwd();
  if (!fs.existsSync(path.join(cwd, '.next', 'BUILD_ID'))) {
    throw new Error('Build Next.js introuvable (.next/BUILD_ID). Lancez `npm run build` avant `npm test`.');
  }

  const nextBin = path.join(cwd, 'node_modules', 'next', 'dist', 'bin', 'next');
  const logs: string[] = [];
  const child: ChildProcess = spawn(process.execPath, [nextBin, 'start', '-p', String(port), '-H', '127.0.0.1'], {
    cwd,
    env: { ...process.env, NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const capture = (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (line.trim()) logs.push(line);
    }
    if (logs.length > 80) logs.splice(0, logs.length - 80);
  };
  child.stdout?.on('data', capture);
  child.stderr?.on('data', capture);

  let exitInfo: string | null = null;
  child.on('exit', (code, signal) => {
    exitInfo = `code=${code} signal=${signal}`;
  });

  const deadline = Date.now() + 75_000;
  let healthy = false;
  while (Date.now() < deadline) {
    if (exitInfo) break;
    if (await isHealthy(baseUrl)) {
      healthy = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  if (!healthy) {
    await stopChild(child);
    throw new Error(`Le serveur de test n'a pas démarré sur ${baseUrl} (${exitInfo || 'délai dépassé'}).\n${logs.join('\n')}`);
  }

  return {
    baseUrl,
    spawned: true,
    stop: async () => {
      await stopChild(child);
    },
  };
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    child.kill('SIGTERM');
  }
  // Laisse le temps au port d'être libéré.
  for (let i = 0; i < 20; i++) {
    if (child.exitCode !== null) return;
    await new Promise((r) => setTimeout(r, 150));
  }
}
