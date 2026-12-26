import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, errorResponse, json } from '@/lib/http';
import { HttpError, requireUser } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import { deleteUploadFile } from '@/lib/crypto';
import { audit } from '@/lib/audit';

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const user = await requireUser();
    const { id } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'Identifiant invalide.');
    const scan = await queryOne<{ id: string; image_file_id: string; thumb_file_id: string | null }>(
      'SELECT id, image_file_id, thumb_file_id FROM face_scans WHERE id = $1 AND user_id = $2',
      [id, user.id],
    );
    if (!scan) throw new HttpError(404, 'Scan introuvable.');
    const files = await query<{ id: string; storage_key: string }>(
      'SELECT id, storage_key FROM files WHERE user_id = $1 AND id = ANY($2::uuid[])',
      [user.id, [scan.image_file_id, scan.thumb_file_id].filter(Boolean)],
    );
    await query('DELETE FROM face_scans WHERE id = $1 AND user_id = $2', [id, user.id]);
    for (const f of files) {
      await deleteUploadFile(user.id, f.storage_key);
      await query('DELETE FROM files WHERE id = $1 AND user_id = $2', [f.id, user.id]);
    }
    await audit('scan.face.delete', { actorId: user.id, entityType: 'face_scan', entityId: id, ip: clientIp(req) });
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
