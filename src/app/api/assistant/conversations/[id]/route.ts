import { NextRequest } from 'next/server';
import { assertSameOrigin, errorResponse, json } from '@/lib/http';
import { HttpError } from '@/lib/auth';
import { requireProUser } from '@/lib/plan';
import { query, queryOne } from '@/lib/db';

export const dynamic = 'force-dynamic';

async function ownConversation(userId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'Identifiant invalide.');
  const c = await queryOne<{ id: string; title: string; provider: string | null; model: string | null; created_at: string; updated_at: string }>(
    'SELECT id, title, provider, model, created_at, updated_at FROM conversations WHERE id = $1 AND user_id = $2',
    [id, userId],
  );
  if (!c) throw new HttpError(404, 'Conversation introuvable.');
  return c;
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireProUser();
    const { id } = await ctx.params;
    const conversation = await ownConversation(user.id, id);
    const messages = await query(
      'SELECT id, role, content, safety_flag, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC, id ASC',
      [id],
    );
    return json({ conversation, messages: messages.filter((m) => m.role !== 'system') });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const user = await requireProUser();
    const { id } = await ctx.params;
    await ownConversation(user.id, id);
    await query('DELETE FROM conversations WHERE id = $1 AND user_id = $2', [id, user.id]);
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
