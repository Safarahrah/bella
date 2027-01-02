import { NextRequest } from 'next/server';
import { assertSameOrigin, errorResponse, json, readJson } from '@/lib/http';
import { requireProUser } from '@/lib/plan';
import { query, queryOne } from '@/lib/db';
import { conversationSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await requireProUser();
    const conversations = await query(
      `SELECT c.id, c.title, c.provider, c.model, c.created_at, c.updated_at,
              (SELECT content FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message,
              (SELECT count(*)::int FROM messages m WHERE m.conversation_id = c.id) AS message_count
         FROM conversations c WHERE c.user_id = $1 ORDER BY c.updated_at DESC LIMIT 50`,
      [user.id],
    );
    return json({ conversations });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireProUser();
    const body = conversationSchema.parse(await readJson(req));
    const row = await queryOne(
      'INSERT INTO conversations (user_id, title) VALUES ($1, $2) RETURNING id, title, provider, model, created_at, updated_at',
      [user.id, body.title || 'Nouvelle conversation'],
    );
    return json({ conversation: row }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
