import { NextRequest, NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { HttpError } from './auth';
import { EncryptionNotConfiguredError } from './crypto';

export function json<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json(data, init);
}

export function clientIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') || 'local';
}

/** Vérifie l'origine pour les requêtes mutantes (défense CSRF complémentaire à SameSite). */
export function assertSameOrigin(req: NextRequest): void {
  const origin = req.headers.get('origin');
  if (!origin) return; // clients non-navigateur (tests, curl) sans cookie cross-site
  const host = req.headers.get('host');
  try {
    const o = new URL(origin);
    if (host && o.host !== host) throw new HttpError(403, 'Origine non autorisée.');
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(403, 'Origine invalide.');
  }
}

// ---------- Limiteur de débit en mémoire (par instance) ----------
type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfterSec: 0 };
  }
  b.count += 1;
  if (b.count > limit) return { ok: false, retryAfterSec: Math.ceil((b.resetAt - now) / 1000) };
  return { ok: true, retryAfterSec: 0 };
}

export function enforceRateLimit(key: string, limit: number, windowMs: number, message = 'Trop de requêtes. Réessayez plus tard.'): void {
  const r = rateLimit(key, limit, windowMs);
  if (!r.ok) throw new HttpError(429, `${message} (${r.retryAfterSec}s)`);
  if (buckets.size > 5000) {
    const now = Date.now();
    for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
  }
}

export function errorResponse(e: unknown): NextResponse {
  if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
  if (e instanceof EncryptionNotConfiguredError) {
    console.error('[api] chiffrement non configuré:', e.message);
    return NextResponse.json({ error: e.message, code: 'encryption_not_configured' }, { status: 503 });
  }
  if (e instanceof ZodError) {
    return NextResponse.json(
      { error: 'Données invalides.', details: e.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) },
      { status: 400 },
    );
  }
  const msg = e instanceof Error ? e.message : 'Erreur inconnue';
  // Ne jamais renvoyer de stack ni de secret au client.
  console.error('[api] erreur interne:', msg);
  return NextResponse.json({ error: 'Erreur interne du serveur.' }, { status: 500 });
}

export async function readJson(req: NextRequest, maxBytes = 1_000_000): Promise<unknown> {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > maxBytes) throw new HttpError(413, 'Requête trop volumineuse.');
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, 'Requête trop volumineuse.');
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'JSON invalide.');
  }
}
