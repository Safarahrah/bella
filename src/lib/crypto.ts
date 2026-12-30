import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

// ---------- Chiffrement des fichiers au repos (AES-256-GCM) ----------

/** Erreur dédiée : aucune clé de chiffrement exploitable n'est configurée côté serveur. */
export class EncryptionNotConfiguredError extends Error {
  constructor() {
    super(
      'Le chiffrement des photos n’est pas configuré sur le serveur. Ajoutez DATA_ENCRYPTION_KEY (64 caractères hexadécimaux) ou AUTH_SECRET (32 caractères minimum) dans les variables d’environnement, puis redéployez.',
    );
    this.name = 'EncryptionNotConfiguredError';
  }
}

export type EncryptionKeySource = 'dedicated' | 'auth-secret' | 'none';

function dedicatedKey(): Buffer | null {
  const hex = process.env.DATA_ENCRYPTION_KEY || '';
  return /^[0-9a-fA-F]{64}$/.test(hex) ? Buffer.from(hex, 'hex') : null;
}

/**
 * Clé dérivée de AUTH_SECRET (HKDF-SHA256, sel et info dédiés) si DATA_ENCRYPTION_KEY
 * n'est pas fournie. Permet aux scans visages de fonctionner sur une installation où
 * seul AUTH_SECRET est configuré, sans réutiliser directement le secret de session.
 */
function derivedKey(): Buffer | null {
  const secret = process.env.AUTH_SECRET || '';
  if (secret.length < 32) return null;
  const out = crypto.hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.from('bella-file-encryption-salt-v1'), Buffer.from('bella-file-encryption-v1'), 32);
  return Buffer.from(out);
}

/** Source de la clé utilisée pour chiffrer (jamais de valeur de clé exposée). */
export function encryptionKeySource(): EncryptionKeySource {
  if (dedicatedKey()) return 'dedicated';
  if (derivedKey()) return 'auth-secret';
  return 'none';
}

function encryptionKey(): Buffer {
  const key = dedicatedKey() || derivedKey();
  if (!key) throw new EncryptionNotConfiguredError();
  return key;
}

/** Clés candidates au déchiffrement : clé dédiée d'abord, puis clé dérivée (fichiers antérieurs). */
function decryptionKeys(): Buffer[] {
  const keys: Buffer[] = [];
  const dedicated = dedicatedKey();
  const derived = derivedKey();
  if (dedicated) keys.push(dedicated);
  if (derived) keys.push(derived);
  if (keys.length === 0) throw new EncryptionNotConfiguredError();
  return keys;
}

export interface EncryptedPayload {
  iv: string;
  tag: string;
  data: Buffer;
}

export function encryptBuffer(plain: Buffer, aad: string): EncryptedPayload {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data };
}

export function decryptBuffer(payload: { enc_iv: string; enc_tag: string }, encrypted: Buffer, aad: string): Buffer {
  let lastError: unknown;
  for (const key of decryptionKeys()) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(payload.enc_iv, 'base64'));
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(Buffer.from(payload.enc_tag, 'base64'));
      return Buffer.concat([decipher.update(encrypted), decipher.final()]);
    } catch (e) {
      // Une clé informative (dédiée) peut cohabiter avec des fichiers chiffrés par la clé dérivée.
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Déchiffrement impossible.');
}

/** Chiffre une chaîne sensible en base (ex. jeton OAuth) avec un préfixe de version. */
export function encryptString(plain: string, aad: string): string {
  const enc = encryptBuffer(Buffer.from(plain, 'utf8'), aad);
  return `v1.${enc.iv}.${enc.tag}.${enc.data.toString('base64')}`;
}

export function decryptString(value: string, aad: string): string {
  const [version, iv, tag, data] = value.split('.');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Format chiffré invalide');
  return decryptBuffer({ enc_iv: iv, enc_tag: tag }, Buffer.from(data, 'base64'), aad).toString('utf8');
}

// ---------- Stockage local des fichiers chiffrés ----------

export function uploadsRoot(): string {
  return path.resolve(process.env.UPLOAD_DIR || 'data/uploads');
}

export function storagePath(userId: string, storageKey: string): string {
  const safeUser = userId.replace(/[^a-zA-Z0-9-]/g, '');
  const safeKey = storageKey.replace(/[^a-zA-Z0-9._-]/g, '');
  return path.join(uploadsRoot(), safeUser, safeKey);
}

export async function writeEncryptedFile(userId: string, storageKey: string, payload: EncryptedPayload): Promise<void> {
  const full = storagePath(userId, storageKey);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, payload.data);
}

export async function readEncryptedFile(userId: string, storageKey: string): Promise<Buffer> {
  return fs.readFile(storagePath(userId, storageKey));
}

export async function deleteUserUploads(userId: string): Promise<void> {
  const dir = path.join(uploadsRoot(), userId.replace(/[^a-zA-Z0-9-]/g, ''));
  await fs.rm(dir, { recursive: true, force: true });
}

export async function deleteUploadFile(userId: string, storageKey: string): Promise<void> {
  await fs.rm(storagePath(userId, storageKey), { force: true });
}

// ---------- Hachage & jetons ----------

export function sha256Hex(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('base64')}$${derived.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [scheme, n, r, p, saltB64, hashB64] = stored.split('$');
    if (scheme !== 'scrypt' || !n || !r || !p || !saltB64 || !hashB64) return false;
    const salt = Buffer.from(saltB64, 'base64');
    const expected = Buffer.from(hashB64, 'base64');
    // Refuse les hachages dégénérés (sel ou empreinte vides/tronqués) : sinon un hash vide validerait n'importe quel mot de passe.
    if (salt.length < 16 || expected.length < 32) return false;
    const derived = crypto.scryptSync(password.normalize('NFKC'), salt, expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
    });
    return derived.length === expected.length && crypto.timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

/** Hache une IP avec un secret (pas d'IP en clair dans les journaux). */
export function hashIp(ip: string): string {
  const secret = process.env.AUTH_SECRET || 'dev-only';
  return crypto.createHmac('sha256', secret).update(ip).digest('hex').slice(0, 32);
}
