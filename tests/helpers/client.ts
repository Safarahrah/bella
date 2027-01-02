import crypto from 'node:crypto';
import sharp from 'sharp';
import { resolveTestBaseUrl } from './server';
import { dbQuery, TEST_EMAIL_DOMAIN, TEST_PRODUCT_PREFIX } from './db';

export interface ApiResponse<T = any> {
  status: number;
  data: T;
  headers: Headers;
  text: string;
}

export interface RequestOptions {
  body?: unknown;
  headers?: Record<string, string>;
  /** Par défaut, l'en-tête Origin est envoyé avec l'origine du serveur de test. */
  origin?: string | null;
  /** Par défaut, un X-Forwarded-For propre au client est envoyé (isole les limiteurs de débit par IP). */
  ip?: string | null;
  /** Corps brut (ex. webhook Stripe) sans sérialisation JSON. */
  rawBody?: string | Uint8Array;
}

let ipCounter = 0;
// Graine aléatoire par processus de test : évite que deux fichiers de test (ou deux exécutions
// successives sur un même serveur) partagent le même bucket de limitation de débit par IP.
const IP_SEED_A = crypto.randomInt(1, 250);
const IP_SEED_B = crypto.randomInt(1, 250);

export function nextTestIp(): string {
  ipCounter += 1;
  return `10.${128 + IP_SEED_A}.${IP_SEED_B}.${((ipCounter + crypto.randomInt(0, 200)) % 250) + 1}`;
}

/** Client HTTP minimal avec bocal à cookies et en-têtes de navigateur, pour tester l'API réelle. */
export class TestClient {
  readonly baseUrl: string;
  readonly ip: string;
  readonly userAgent = 'BELLA-Integration-Tests/1.0';
  cookie = '';
  csrfHits = 0;

  constructor(baseUrl: string = resolveTestBaseUrl(), ip: string = nextTestIp()) {
    this.baseUrl = baseUrl;
    this.ip = ip;
  }

  private captureCookies(res: Response): void {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const sc of list) {
      const first = sc.split(';')[0] || '';
      const eq = first.indexOf('=');
      if (eq < 0) continue;
      const name = first.slice(0, eq).trim();
      const value = first.slice(eq + 1).trim();
      if (name !== 'bella_session') continue;
      this.cookie = value ? `bella_session=${value}` : '';
    }
  }

  async request<T = any>(method: string, path: string, opts: RequestOptions = {}): Promise<ApiResponse<T>> {
    const headers: Record<string, string> = { accept: 'application/json', 'user-agent': this.userAgent };
    if (this.cookie) headers.cookie = this.cookie;
    const origin = opts.origin === undefined ? this.baseUrl : opts.origin;
    if (origin) headers.origin = origin;
    const ip = opts.ip === undefined ? this.ip : opts.ip;
    if (ip) headers['x-forwarded-for'] = ip;
    let body: BodyInit | undefined;
    if (opts.rawBody !== undefined) {
      body = opts.rawBody as BodyInit;
    } else if (opts.body !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }
    Object.assign(headers, opts.headers || {});
    const res = await fetch(this.baseUrl + path, { method, headers, body, redirect: 'manual' });
    this.captureCookies(res);
    const text = await res.text();
    let data: any = null;
    const ct = res.headers.get('content-type') || '';
    if (text && (ct.includes('json') || text.startsWith('{') || text.startsWith('['))) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    return { status: res.status, data: data as T, headers: res.headers, text };
  }

  /** Téléchargement binaire (fichiers chiffrés servis par /api/files/:id). */
  async getBinary(path: string, opts: RequestOptions = {}): Promise<{ status: number; headers: Headers; buffer: Buffer; text: string }> {
    const headers: Record<string, string> = { 'user-agent': this.userAgent };
    if (this.cookie) headers.cookie = this.cookie;
    const ip = opts.ip === undefined ? this.ip : opts.ip;
    if (ip) headers['x-forwarded-for'] = ip;
    Object.assign(headers, opts.headers || {});
    const res = await fetch(this.baseUrl + path, { method: 'GET', headers, redirect: 'manual' });
    const buffer = Buffer.from(await res.arrayBuffer());
    const isJson = (res.headers.get('content-type') || '').includes('json');
    return { status: res.status, headers: res.headers, buffer, text: isJson ? buffer.toString('utf8') : '' };
  }

  get<T = any>(path: string, opts?: RequestOptions) {
    return this.request<T>('GET', path, opts);
  }
  post<T = any>(path: string, body?: unknown, opts?: RequestOptions) {
    return this.request<T>('POST', path, { ...opts, body });
  }
  put<T = any>(path: string, body?: unknown, opts?: RequestOptions) {
    return this.request<T>('PUT', path, { ...opts, body });
  }
  patch<T = any>(path: string, body?: unknown, opts?: RequestOptions) {
    return this.request<T>('PATCH', path, { ...opts, body });
  }
  del<T = any>(path: string, body?: unknown, opts?: RequestOptions) {
    return this.request<T>('DELETE', path, { ...opts, body });
  }
}

export const TEST_PASSWORD = 'BELLATest!2026';

export function uniqueTestEmail(prefix: string): string {
  return `it-${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}@${TEST_EMAIL_DOMAIN}`;
}

export interface TestUser {
  client: TestClient;
  email: string;
  password: string;
  user: { id: string; email: string; name: string; role: string; plan?: string };
}

export async function registerTestUser(prefix: string, name = 'Test Integration'): Promise<TestUser> {
  const client = new TestClient();
  const email = uniqueTestEmail(prefix);
  const res = await client.post('/api/auth/register', { name, email, password: TEST_PASSWORD, acceptTerms: true, acceptPrivacy: true });
  if (res.status !== 201) {
    throw new Error(`Inscription de test impossible (${res.status}) : ${res.text.slice(0, 400)}`);
  }
  return { client, email, password: TEST_PASSWORD, user: res.data.user };
}

/** Active un abonnement BELLA Pro actif en base pour un utilisateur de test (aucun paiement réel). */
export async function activatePro(userId: string): Promise<void> {
  await dbQuery(
    `INSERT INTO subscriptions (user_id, plan, status, current_period_end) VALUES ($1, 'pro', 'active', now() + interval '30 days')
     ON CONFLICT (user_id) DO UPDATE SET plan = 'pro', status = 'active', current_period_end = now() + interval '30 days', updated_at = now()`,
    [userId],
  );
}

/** Crée un utilisateur de test sans abonnement Pro actif (plan effectif « free »). */
export async function registerFreeUser(prefix: string, name = 'Test Integration'): Promise<TestUser> {
  return registerTestUser(prefix, name);
}

/** Crée un utilisateur de test avec un abonnement BELLA Pro actif. */
export async function registerProUser(prefix: string, name = 'Test Integration'): Promise<TestUser> {
  const u = await registerTestUser(prefix, name);
  await activatePro(u.user.id);
  return { ...u, user: { ...u.user, plan: 'pro' } };
}

export function profilePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    skinType: 'combination',
    sensitivity: 'moderate',
    concerns: ['acne', 'pores'],
    goals: ['clarify', 'hydrate'],
    imperfections: ['blackheads'],
    habits: ['cleanse_twice'],
    currentProducts: '',
    preferences: [],
    knownAllergies: '',
    pregnancy: false,
    breastfeeding: false,
    avoidIngredients: '',
    notes: 'Profil créé par les tests d’intégration.',
    consentAI: true,
    consentFace: true,
    ...overrides,
  };
}

/** Crée un utilisateur de test avec profil complet, consentements accordés et abonnement BELLA Pro actif (par défaut). */
export async function registerUserWithProfile(
  prefix: string,
  overrides: Record<string, unknown> = {},
  opts: { pro?: boolean } = {},
): Promise<TestUser & { profile: any }> {
  const u = opts.pro === false ? await registerFreeUser(prefix) : await registerProUser(prefix);
  const res = await u.client.put('/api/profile', profilePayload(overrides));
  if (res.status !== 200) throw new Error(`Mise à jour du profil impossible (${res.status}) : ${res.text.slice(0, 400)}`);
  return { ...u, profile: res.data.profile };
}

/** Connexion du compte administrateur seed (variables ADMIN_EMAIL / ADMIN_PASSWORD). */
export async function loginSeedAdmin(): Promise<TestClient> {
  const email = process.env.ADMIN_EMAIL || 'admin@bella.local';
  const password = process.env.ADMIN_PASSWORD || '';
  if (!password) throw new Error('ADMIN_PASSWORD manquant dans l’environnement pour les tests admin.');
  const client = new TestClient();
  const res = await client.post('/api/auth/login', { email, password });
  if (res.status !== 200) throw new Error(`Connexion admin impossible (${res.status}) : ${res.text.slice(0, 300)}`);
  return client;
}

export function uniqueProductName(label: string): string {
  return `${TEST_PRODUCT_PREFIX}${label} ${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
}

export function indicator(key: string, value: number, label = key) {
  return { key, label, value, confidence: 0.85, description: `Indicateur ${key} mesuré sur l’image de test.`, method: 'mesure de test' };
}

export interface FacePayloadOptions {
  imageData: string;
  faceDetected?: boolean;
  faceCount?: number;
  score?: number;
  indicators?: Array<ReturnType<typeof indicator>>;
  overallIndex?: number;
}

export function facePayload(imageData: string, opts: Omit<FacePayloadOptions, 'imageData'> = {}) {
  const indicators = opts.indicators ?? [
    indicator('evenness', 82),
    indicator('radiance', 74),
    indicator('redness', 68),
    indicator('texture', 77),
    indicator('under_eye', 60),
  ];
  return {
    imageData,
    indicators,
    quality: {
      faceDetected: opts.faceDetected ?? true,
      faceCount: opts.faceCount ?? 1,
      brightness: 72,
      sharpness: 70,
      faceFill: 64,
      pose: 88,
      score: opts.score ?? 76,
      warnings: [],
      landmarks: 478,
      imageWidth: 640,
      imageHeight: 640,
    },
    summary: { headline: 'Indice de test', notes: 'Données synthétiques de test.', regionHighlights: [] },
    overallIndex: opts.overallIndex ?? 74,
    modelInfo: { name: 'mediapipe-face-landmarker', version: 'test', analyzerVersion: 'test-1', durationMs: 12 },
  };
}

/** Image JPEG de test (avec EXIF si demandé) au format data-URL. */
export async function makeJpegDataUrl(opts: { width?: number; height?: number; withExif?: boolean } = {}): Promise<{ dataUrl: string; buffer: Buffer }> {
  const width = opts.width ?? 640;
  const height = opts.height ?? 640;
  let pipeline = sharp({ create: { width, height, channels: 3, background: { r: 208, g: 172, b: 150 } } });
  if (opts.withExif) {
    pipeline = pipeline.withExif({ IFD0: { Copyright: 'ITEST-EXIF-SECRET', ImageDescription: 'ITEST-EXIF-SECRET' } });
  }
  const buffer = await pipeline.jpeg({ quality: 85 }).toBuffer();
  return { dataUrl: `data:image/jpeg;base64,${buffer.toString('base64')}`, buffer };
}
