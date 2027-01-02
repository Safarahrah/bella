import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { assertSameOrigin, clientIp, enforceRateLimit, errorResponse, json, readJson } from '@/lib/http';
import { HttpError } from '@/lib/auth';
import { requireProUser } from '@/lib/plan';
import { query, queryOne, withTransaction } from '@/lib/db';
import { faceScanSchema } from '@/lib/validation';
import { checkQuota } from '@/lib/usage';
import { deleteUploadFile, encryptBuffer, EncryptionNotConfiguredError, encryptionKeySource, randomToken, sha256Hex } from '@/lib/crypto';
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

export async function GET(_req: NextRequest) {
  try {
    const user = await requireProUser();
    // Une seule photo de visage par compte (contrainte unique sur user_id) : le tableau `scans`
    // est conservé pour compatibilité avec les clients existants (0 ou 1 élément).
    const scans = await query(
      `SELECT id, image_file_id, thumb_file_id, captured_at, quality, indicators, summary, overall_index, model_info, notes, created_at
         FROM face_scans WHERE user_id = $1 ORDER BY captured_at DESC LIMIT 1`,
      [user.id],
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
    const user = await requireProUser();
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

    // Vérifie la disponibilité du chiffrement AVANT de consommer du quota ou de préparer l'image :
    // sans clé exploitable, aucun scan ne doit échouer silencieusement en 500.
    if (encryptionKeySource() === 'none') {
      throw new EncryptionNotConfiguredError();
    }

    // Remplacement : un compte ne conserve qu'une seule photo de visage. Remplacer son scan
    // existant ne consomme pas un nouveau quota (sinon un abonné devrait attendre 30 jours pour
    // corriger sa photo) ; seul le premier enregistrement est décompté.
    const existing = await queryOne<{ id: string }>('SELECT id FROM face_scans WHERE user_id = $1', [user.id]);
    const isReplacement = !!existing;
    if (!isReplacement) await checkQuota(user.id, 'face_scan');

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

    // L'indice global est recalculé côté serveur à partir des indicateurs (moyenne pondérée simple).
    const weighted = body.indicators.map((i) => i.value * (i.key === 'under_eye' ? 0.7 : 1));
    const overall = Math.round(weighted.reduce((a, b) => a + b, 0) / weighted.reduce((a, _b, idx) => a + (body.indicators[idx].key === 'under_eye' ? 0.7 : 1), 0));
    const overallIndex = Math.max(0, Math.min(100, overall));

    const thumbFileId = ids.thumb;
    const mainFileId = ids.main;

    // Transaction : l'ancien scan et ses fichiers ne sont remplacés que si tout réussit.
    // Le verrou consultatif par utilisateur sérialise deux enregistrements simultanés.
    const outcome = await withTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`face_scan:${user.id}`]);
      const prevRes = await client.query<{ id: string; image_file_id: string; thumb_file_id: string | null }>(
        'SELECT id, image_file_id, thumb_file_id FROM face_scans WHERE user_id = $1',
        [user.id],
      );
      const prev = prevRes.rows[0] ?? null;

      // Octets chiffrés stockés en base (files.enc_data) : fonctionne sur Vercel (disque non persistant).
      await client.query(
        `INSERT INTO files (id, user_id, kind, mime, size_bytes, width, height, enc_iv, enc_tag, storage_key, sha256, enc_data)
         VALUES ($1,$2,'face_photo','image/jpeg',$3,$4,$5,$6,$7,$8,$9,$10)`,
        [mainFileId, user.id, normalized.length, nMeta.width || 0, nMeta.height || 0, encMain.iv, encMain.tag, keyMain, sha256Hex(normalized), encMain.data],
      );
      await client.query(
        `INSERT INTO files (id, user_id, kind, mime, size_bytes, width, height, enc_iv, enc_tag, storage_key, sha256, enc_data)
         VALUES ($1,$2,'face_thumb','image/jpeg',$3,$4,$5,$6,$7,$8,$9,$10)`,
        [thumbFileId, user.id, thumb.length, nMeta.width ? Math.min(320, nMeta.width) : 0, nMeta.height ? Math.min(320, nMeta.height) : 0, encThumb.iv, encThumb.tag, keyThumb, sha256Hex(thumb), encThumb.data],
      );

      // Remplacement atomique : une seule ligne par compte (contrainte unique face_scans(user_id)).
      const rowRes = await client.query(
        `INSERT INTO face_scans (user_id, image_file_id, thumb_file_id, quality, indicators, summary, overall_index, model_info)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (user_id) DO UPDATE SET
           image_file_id = EXCLUDED.image_file_id,
           thumb_file_id = EXCLUDED.thumb_file_id,
           captured_at = now(),
           quality = EXCLUDED.quality,
           indicators = EXCLUDED.indicators,
           summary = EXCLUDED.summary,
           overall_index = EXCLUDED.overall_index,
           model_info = EXCLUDED.model_info,
           notes = '',
           created_at = now()
         RETURNING id, image_file_id, thumb_file_id, captured_at, quality, indicators, summary, overall_index, model_info, notes, created_at`,
        [
          user.id, mainFileId, thumbFileId, JSON.stringify(body.quality), JSON.stringify(body.indicators),
          JSON.stringify(body.summary), overallIndex, JSON.stringify(body.modelInfo),
        ],
      );
      if (!prev) {
        await client.query(`INSERT INTO usage_events (user_id, kind) VALUES ($1, 'face_scan')`, [user.id]);
      }
      return { row: rowRes.rows[0], prev };
    });

    const row = outcome.row as { id: string };
    const prev = outcome.prev;

    // L'ancienne image n'est supprimée qu'APRÈS la réussite complète du nouvel enregistrement.
    // Un échec de nettoyage ne remet pas en cause le nouveau scan (les lignes orphelines seront
    // ignorées et pourront être purgées ultérieurement).
    if (prev) {
      const oldIds = [prev.image_file_id, prev.thumb_file_id].filter(
        (id): id is string => !!id && id !== mainFileId && id !== thumbFileId,
      );
      if (oldIds.length > 0) {
        try {
          const oldFiles = await query<{ id: string; storage_key: string }>(
            'SELECT id, storage_key FROM files WHERE user_id = $1 AND id = ANY($2::uuid[])',
            [user.id, oldIds],
          );
          await query('DELETE FROM files WHERE user_id = $1 AND id = ANY($2::uuid[])', [user.id, oldIds]);
          for (const f of oldFiles) {
            // Anciens fichiers stockés sur disque (avant migration 004) : nettoyage au mieux.
            await deleteUploadFile(user.id, f.storage_key).catch(() => undefined);
          }
        } catch (e) {
          console.error('[face] nettoyage de l’ancienne image différé:', e instanceof Error ? e.message : 'erreur');
        }
      }
    }

    await audit('scan.face', {
      actorId: user.id,
      entityType: 'face_scan',
      entityId: row.id,
      metadata: { overallIndex, quality: body.quality.score, replaced: !!prev },
      ip,
    });
    return json(
      { scan: { ...row, imageUrl: `/api/files/${mainFileId}`, thumbUrl: `/api/files/${thumbFileId}` }, replaced: !!prev },
      { status: 201 },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
