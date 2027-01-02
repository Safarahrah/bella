import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, errorResponse, json } from '@/lib/http';
import { HttpError } from '@/lib/auth';
import { requireProUser } from '@/lib/plan';
import { queryOne, withTransaction } from '@/lib/db';
import { deleteUploadFile } from '@/lib/crypto';
import { audit } from '@/lib/audit';

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const user = await requireProUser();
    const { id } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'Identifiant invalide.');
    const scan = await queryOne<{ id: string; image_file_id: string; thumb_file_id: string | null }>(
      'SELECT id, image_file_id, thumb_file_id FROM face_scans WHERE id = $1 AND user_id = $2',
      [id, user.id],
    );
    if (!scan) throw new HttpError(404, 'Scan introuvable.');
    const fileIds = [scan.image_file_id, scan.thumb_file_id].filter((v): v is string => !!v);

    // Suppression atomique en base : le scan et ses fichiers chiffrés (métadonnées + octets
    // enc_data) disparaissent ensemble. Les éventuels fichiers disque antérieurs sont nettoyés après.
    const files = await withTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`face_scan:${user.id}`]);
      const rows = await client.query<{ id: string; storage_key: string }>(
        'DELETE FROM files WHERE user_id = $1 AND id = ANY($2::uuid[]) RETURNING id, storage_key',
        [user.id, fileIds],
      );
      await client.query('DELETE FROM face_scans WHERE id = $1 AND user_id = $2', [id, user.id]);
      return rows.rows;
    });

    for (const f of files) {
      // Anciens fichiers stockés sur disque (avant migration 004) : nettoyage au mieux.
      await deleteUploadFile(user.id, f.storage_key).catch(() => undefined);
    }
    await audit('scan.face.delete', { actorId: user.id, entityType: 'face_scan', entityId: id, ip: clientIp(req) });
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
