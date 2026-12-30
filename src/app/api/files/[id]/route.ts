import { NextRequest, NextResponse } from 'next/server';
import { errorResponse } from '@/lib/http';
import { HttpError, requireUser } from '@/lib/auth';
import { queryOne } from '@/lib/db';
import { decryptBuffer, readEncryptedFile } from '@/lib/crypto';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'Identifiant invalide.');
    const file = await queryOne<{ id: string; user_id: string; mime: string; enc_iv: string; enc_tag: string; storage_key: string; enc_data: Buffer | null }>(
      'SELECT * FROM files WHERE id = $1 AND user_id = $2',
      [id, user.id],
    );
    if (!file) throw new HttpError(404, 'Fichier introuvable.');
    // Les nouveaux fichiers sont stockés chiffrés en base (files.enc_data) ; les fichiers
    // antérieurs restent lisibles depuis le disque local.
    let enc: Buffer;
    if (file.enc_data && file.enc_data.length > 0) {
      enc = file.enc_data;
    } else {
      try {
        enc = await readEncryptedFile(user.id, file.storage_key);
      } catch {
        throw new HttpError(404, 'Fichier chiffré introuvable.');
      }
    }
    const plain = decryptBuffer(file, enc, `${user.id}:${file.id}`);
    return new NextResponse(new Uint8Array(plain), {
      headers: {
        'Content-Type': file.mime,
        'Content-Length': String(plain.length),
        'Cache-Control': 'private, no-store',
        'Content-Disposition': 'inline',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
