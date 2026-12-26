import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { HttpError, requireUser } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import { faceScanSchema } from '@/lib/validation';
import { checkQuota, recordUsage } from '@/lib/usage';
import { encryptBuffer, randomToken, sha256Hex, writeEncryptedFile } from '@/lib/crypto';
import { audit } from '@/lib/audit';
import { ALLOWED_INDICATORS, REQUIRED_INDICATORS } from '@/lib/face/indicators';
import { getProfile } from '@/lib/profile';

export const dynamic = 'force-dynamic';

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

function decodeDataUrl(dataUrl: string): { mime: string; buf: Buffer } {
  const m = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!m) throw new HttpError(400, 'Format d’image non accepté (JPEG, PNG ou WebP uniquement).');
  const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (buf.length === 0) throw new HttpError(400, 'Image vide.');
  if (buf.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'Image trop volumineuse (6 Mo maximum).');
  return { mime: m[1] === 'image/jpg' ? 'image/jpeg' : m[1], buf };
}

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const limit = Math.min(50, Number(req.nextUrl.searchParams.get('limit') || 20));
    const scans = await query(
      `SELECT id, image_file_id, thumb_file_id, captured_at, quality, indicators, summary, overall_index, model_info, notes, created_at
         FROM face_scans WHERE user_id = $1 ORDER BY captured_at DESC LIMIT $2`,
      [user.id, limit],
    );
    return json({
      scans: scans.map((s) => ({
        ...s,
        imageUrl: `/api/files/${s.image_file_id}`,
        thumbUrl: s.thumb_file_id ? `/api/files/${s.thumb_file_id}` : null,
      })),
    });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireUser();
    const ip = clientIp(req);
    enforceRateLimit(`face:${user.id}`, 10, 10 * 60 * 1000);
    const body = faceScanSchema.parse(await readJson(req, 12_000_000));

    // Consentement explicite vérifié côté serveur (le blocage côté interface ne suffit pas).
    const profile = await getProfile(user.id);
    if (!profile?.consentFaceAt) {
      throw new HttpError(403, 'Consentement requis : autorisez l’analyse de vos photos de visage dans votre profil avant d’enregistrer un scan.');
    }

    if (!body.quality.faceDetected) throw new HttpError(400, 'Aucun visage détecté. Reprenez une photo de face, bien éclairée.');
    if (body.quality.faceCount > 1) throw new HttpError(400, 'Plusieurs visages détectés : la photo doit contenir une seule personne.');
    if (body.quality.score < 35) throw new HttpError(422, `Qualité de photo insuffisante (${body.quality.score}/100). Suivez les conseils de cadrage et d’éclairage.`);
    const keys = body.indicators.map((i) => i.key);
    if (new Set(keys).size !== keys.length) throw new HttpError(400, 'Indicateurs en double.');
    for (const k of keys) if (!ALLOWED_INDICATORS.has(k)) throw new HttpError(400, `Indicateur inconnu : ${k}`);
    if (!REQUIRED_INDICATORS.every((k) => keys.includes(k))) {
      throw new HttpError(400, 'Analyse incomplète : les indicateurs de base sont manquants.');
    }

    await checkQuota(user.id, user.plan, 'face_scan');

    const main = decodeDataUrl(body.imageData);
    let normalized: Buffer;
    let thumb: Buffer;
    let nMeta: { width?: number; height?: number };
    try {
      const meta = await sharp(main.buf).metadata();
      if (!meta.width || !meta.height) throw new HttpError(400, 'Image illisible.');
      if (meta.width < 320 || meta.height < 320) throw new HttpError(400, 'Image trop petite (320 px minimum).');
      if (meta.width > 8000 || meta.height > 8000) throw new HttpError(400, 'Image trop grande (8000 px maximum).');

      // Ré-encodage : supprime les métadonnées EXIF/GPS et normalise le format.
      normalized = await sharp(main.buf).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
      thumb = await sharp(main.buf).rotate().resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();
      nMeta = await sharp(normalized).metadata();
    } catch (e) {
      if (e instanceof HttpError) throw e;
      // Fichier corrompu ou qui n'est pas réellement une image : erreur client, pas erreur interne.
      throw new HttpError(400, 'Image illisible ou corrompue.');
    }

    const ids = { main: crypto.randomUUID(), thumb: crypto.randomUUID() };
    const aadMain = `${user.id}:${ids.main}`;
    const aadThumb = `${user.id}:${ids.thumb}`;
    const encMain = encryptBuffer(normalized, aadMain);
    const encThumb = encryptBuffer(thumb, aadThumb);
    const keyMain = `${randomToken(12)}.enc`;
    const keyThumb = `${randomToken(12)}.enc`;
    await writeEncryptedFile(user.id, keyMain, encMain);
    await writeEncryptedFile(user.id, keyThumb, encThumb);

    // L'indice global est recalculé côté serveur à partir des indicateurs (moyenne pondérée simple).
    const weighted = body.indicators.map((i) => i.value * (i.key === 'under_eye' ? 0.7 : 1));
    const overall = Math.round(weighted.reduce((a, b) => a + b, 0) / weighted.reduce((a, _b, idx) => a + (body.indicators[idx].key === 'under_eye' ? 0.7 : 1), 0));
    const overallIndex = Math.max(0, Math.min(100, overall));

    const thumbFileId = ids.thumb;
    const mainFileId = ids.main;
    await query(
      `INSERT INTO files (id, user_id, kind, mime, size_bytes, width, height, enc_iv, enc_tag, storage_key, sha256)
       VALUES ($1,$2,'face_photo','image/jpeg',$3,$4,$5,$6,$7,$8,$9)`,
      [mainFileId, user.id, normalized.length, nMeta.width || 0, nMeta.height || 0, encMain.iv, encMain.tag, keyMain, sha256Hex(normalized)],
    );
    await query(
      `INSERT INTO files (id, user_id, kind, mime, size_bytes, width, height, enc_iv, enc_tag, storage_key, sha256)
       VALUES ($1,$2,'face_thumb','image/jpeg',$3,$4,$5,$6,$7,$8,$9)`,
      [thumbFileId, user.id, thumb.length, nMeta.width ? Math.min(320, nMeta.width) : 0, nMeta.height ? Math.min(320, nMeta.height) : 0, encThumb.iv, encThumb.tag, keyThumb, sha256Hex(thumb)],
    );
    const row = await queryOne(
      `INSERT INTO face_scans (user_id, image_file_id, thumb_file_id, quality, indicators, summary, overall_index, model_info)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, image_file_id, thumb_file_id, captured_at, quality, indicators, summary, overall_index, model_info, notes, created_at`,
      [
        user.id, mainFileId, thumbFileId, JSON.stringify(body.quality), JSON.stringify(body.indicators),
        JSON.stringify(body.summary), overallIndex, JSON.stringify(body.modelInfo),
      ],
    );
    await recordUsage(user.id, 'face_scan');
    await audit('scan.face', { actorId: user.id, entityType: 'face_scan', entityId: (row as { id: string }).id, metadata: { overallIndex, quality: body.quality.score }, ip });
    return json({ scan: { ...row, imageUrl: `/api/files/${mainFileId}`, thumbUrl: `/api/files/${thumbFileId}` } }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
