import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  decryptBuffer,
  decryptString,
  deleteUploadFile,
  deleteUserUploads,
  encryptBuffer,
  encryptString,
  encryptionKeySource,
  hashIp,
  hashPassword,
  randomToken,
  readEncryptedFile,
  sha256Hex,
  storagePath,
  verifyPassword,
  writeEncryptedFile,
} from '@/lib/crypto';

const TEST_KEY = 'a'.repeat(64);
let originalKey: string | undefined;
let tempDir: string;

beforeAll(async () => {
  originalKey = process.env.DATA_ENCRYPTION_KEY;
  process.env.DATA_ENCRYPTION_KEY = TEST_KEY;
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bella-crypto-test-'));
  process.env.UPLOAD_DIR = tempDir;
});

afterAll(async () => {
  if (originalKey === undefined) delete process.env.DATA_ENCRYPTION_KEY;
  else process.env.DATA_ENCRYPTION_KEY = originalKey;
  await fs.rm(tempDir, { recursive: true, force: true });
});

describe('AES-256-GCM (fichiers)', () => {
  it('chiffre puis déchiffre à l’identique avec le bon AAD', () => {
    const plain = Buffer.from('Photo de visage — contenu de test binaire \x00\x01\x02', 'utf8');
    const enc = encryptBuffer(plain, 'user-1:file-1');
    expect(enc.data.equals(plain)).toBe(false);
    expect(enc.iv).toBeTruthy();
    expect(enc.tag).toBeTruthy();
    const dec = decryptBuffer({ enc_iv: enc.iv, enc_tag: enc.tag }, enc.data, 'user-1:file-1');
    expect(dec.equals(plain)).toBe(true);
  });

  it('utilise un IV aléatoire à chaque chiffrement', () => {
    const plain = Buffer.from('même contenu');
    const a = encryptBuffer(plain, 'aad');
    const b = encryptBuffer(plain, 'aad');
    expect(a.iv).not.toBe(b.iv);
    expect(a.data.equals(b.data)).toBe(false);
  });

  it('échoue si l’AAD ne correspond pas (protection contre la substitution de fichier)', () => {
    const enc = encryptBuffer(Buffer.from('secret'), 'user-1:file-1');
    expect(() => decryptBuffer({ enc_iv: enc.iv, enc_tag: enc.tag }, enc.data, 'user-2:file-1')).toThrow();
    expect(() => decryptBuffer({ enc_iv: enc.iv, enc_tag: enc.tag }, enc.data, 'user-1:file-2')).toThrow();
  });

  it('échoue si le contenu chiffré est altéré', () => {
    const enc = encryptBuffer(Buffer.from('secret'), 'aad');
    const tampered = Buffer.from(enc.data);
    tampered[0] ^= 0xff;
    expect(() => decryptBuffer({ enc_iv: enc.iv, enc_tag: enc.tag }, tampered, 'aad')).toThrow();
  });

  it('échoue avec une autre clé', () => {
    const enc = encryptBuffer(Buffer.from('secret'), 'aad');
    process.env.DATA_ENCRYPTION_KEY = 'b'.repeat(64);
    try {
      expect(() => decryptBuffer({ enc_iv: enc.iv, enc_tag: enc.tag }, enc.data, 'aad')).toThrow();
    } finally {
      process.env.DATA_ENCRYPTION_KEY = TEST_KEY;
    }
  });

  it('refuse une clé absente ou mal formée quand aucun repli n’est disponible', () => {
    const prevKey = process.env.DATA_ENCRYPTION_KEY;
    const prevSecret = process.env.AUTH_SECRET;
    process.env.DATA_ENCRYPTION_KEY = 'trop-court';
    delete process.env.AUTH_SECRET;
    try {
      expect(encryptionKeySource()).toBe('none');
      expect(() => encryptBuffer(Buffer.from('x'), 'aad')).toThrow(/DATA_ENCRYPTION_KEY/);
      expect(() => encryptBuffer(Buffer.from('x'), 'aad')).toThrow(/AUTH_SECRET/);
    } finally {
      process.env.DATA_ENCRYPTION_KEY = prevKey;
      if (prevSecret === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = prevSecret;
    }
  });

  it('replie sur une clé dérivée de AUTH_SECRET si DATA_ENCRYPTION_KEY est absente', () => {
    const prevKey = process.env.DATA_ENCRYPTION_KEY;
    const prevSecret = process.env.AUTH_SECRET;
    process.env.DATA_ENCRYPTION_KEY = 'trop-court';
    process.env.AUTH_SECRET = 'secret-de-test-suffisamment-long-pour-hkdf';
    try {
      expect(encryptionKeySource()).toBe('auth-secret');
      const enc = encryptBuffer(Buffer.from('photo'), 'user-1:file-1');
      expect(encryptionKeySource()).toBe('auth-secret');
      expect(decryptBuffer({ enc_iv: enc.iv, enc_tag: enc.tag }, enc.data, 'user-1:file-1').toString()).toBe('photo');
    } finally {
      process.env.DATA_ENCRYPTION_KEY = prevKey;
      if (prevSecret === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = prevSecret;
    }
  });

  it('déchiffre un fichier chiffré avec la clé dérivée même après ajout de DATA_ENCRYPTION_KEY', () => {
    const prevKey = process.env.DATA_ENCRYPTION_KEY;
    const prevSecret = process.env.AUTH_SECRET;
    process.env.DATA_ENCRYPTION_KEY = 'trop-court';
    process.env.AUTH_SECRET = 'secret-de-test-suffisamment-long-pour-hkdf';
    const enc = encryptBuffer(Buffer.from('ancien-scan'), 'aad-repli');
    process.env.DATA_ENCRYPTION_KEY = TEST_KEY;
    try {
      expect(encryptionKeySource()).toBe('dedicated');
      expect(decryptBuffer({ enc_iv: enc.iv, enc_tag: enc.tag }, enc.data, 'aad-repli').toString()).toBe('ancien-scan');
    } finally {
      process.env.DATA_ENCRYPTION_KEY = prevKey;
      if (prevSecret === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = prevSecret;
    }
  });
});

describe('encryptString / decryptString', () => {
  it('aller-retour avec préfixe de version', () => {
    const token = encryptString('jeton-sensible-123', 'user-1:oauth');
    expect(token.startsWith('v1.')).toBe(true);
    expect(token).not.toContain('jeton-sensible-123');
    expect(decryptString(token, 'user-1:oauth')).toBe('jeton-sensible-123');
  });

  it('rejette un format invalide ou un mauvais AAD', () => {
    expect(() => decryptString('nimporte-quoi', 'x')).toThrow();
    const token = encryptString('valeur', 'aad-1');
    expect(() => decryptString(token, 'aad-2')).toThrow();
  });
});

describe('stockage chiffré sur disque', () => {
  it('écrit puis relit un fichier chiffré et le supprime', async () => {
    const userId = '11111111-1111-1111-1111-111111111111';
    const key = 'fichier-test.enc';
    const enc = encryptBuffer(Buffer.from('contenu photo'), `${userId}:file`);
    await writeEncryptedFile(userId, key, enc);
    const onDisk = await readEncryptedFile(userId, key);
    expect(onDisk.equals(enc.data)).toBe(true);
    expect(storagePath(userId, key).startsWith(tempDir)).toBe(true);
    await deleteUploadFile(userId, key);
    await expect(readEncryptedFile(userId, key)).rejects.toThrow();
  });

  it('neutralise les traversées de chemin dans les identifiants de stockage', () => {
    for (const [user, key] of [['../../evil', '../../secret.enc'], ['user', '..\\..\\..\\etc\\passwd'], ['user', '/etc/passwd']]) {
      const p = storagePath(user, key);
      const rel = path.relative(tempDir, p);
      expect(rel.startsWith('..')).toBe(false);
      expect(path.isAbsolute(rel)).toBe(false);
      expect(p.startsWith(tempDir + path.sep)).toBe(true);
    }
  });

  it('supprime tous les fichiers d’un utilisateur', async () => {
    const userId = '22222222-2222-2222-2222-222222222222';
    await writeEncryptedFile(userId, 'a.enc', encryptBuffer(Buffer.from('a'), 'x'));
    await writeEncryptedFile(userId, 'b.enc', encryptBuffer(Buffer.from('b'), 'y'));
    await deleteUserUploads(userId);
    await expect(readEncryptedFile(userId, 'a.enc')).rejects.toThrow();
    await expect(readEncryptedFile(userId, 'b.enc')).rejects.toThrow();
  });
});

describe('mots de passe, jetons et hachage', () => {
  it('hache un mot de passe avec scrypt, sel aléatoire et vérifie correctement', () => {
    const h1 = hashPassword('MonMotDePasse!2026');
    const h2 = hashPassword('MonMotDePasse!2026');
    expect(h1).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(h1).not.toBe(h2); // sel différent
    expect(h1).not.toContain('MonMotDePasse!2026');
    expect(verifyPassword('MonMotDePasse!2026', h1)).toBe(true);
    expect(verifyPassword('MonMotDePasse!2027', h1)).toBe(false);
    expect(verifyPassword('', h1)).toBe(false);
  });

  it('refuse un hachage malformé sans lever d’exception', () => {
    expect(verifyPassword('x', 'bcrypt$abc')).toBe(false);
    expect(verifyPassword('x', '')).toBe(false);
    expect(verifyPassword('x', 'scrypt$16384$8$1$###$###')).toBe(false);
  });

  it('sha256Hex et randomToken sont déterministes / aléatoires', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    const t1 = randomToken(32);
    const t2 = randomToken(32);
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);
  });

  it('hashIp dépend du secret AUTH_SECRET', () => {
    const prev = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = 'secret-1';
    try {
      const a = hashIp('203.0.113.5');
      const b = hashIp('203.0.113.5');
      expect(a).toBe(b);
      expect(a).toHaveLength(32);
      expect(a).not.toContain('203.0.113.5');
      process.env.AUTH_SECRET = 'secret-2';
      expect(hashIp('203.0.113.5')).not.toBe(a);
    } finally {
      if (prev === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = prev;
    }
  });
});
