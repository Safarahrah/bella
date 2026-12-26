import { NextRequest } from 'next/server';
import { assertSameOrigin, clientIp, errorResponse, json } from '@/lib/http';
import { destroySession, getCurrentUser } from '@/lib/auth';
import { audit } from '@/lib/audit';

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await getCurrentUser();
    await destroySession();
    if (user) await audit('auth.logout', { actorId: user.id, ip: clientIp(req) });
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
