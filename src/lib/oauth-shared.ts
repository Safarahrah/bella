/** N'accepte que des chemins internes relatifs (pas d'open redirect). Fonction partagée client/serveur. */
export function safeNextPath(raw: string | null | undefined, fallback = '/dashboard'): string {
  if (!raw) return fallback;
  const value = raw.trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  if (/[\u0000-\u001f\\]/.test(value)) return fallback;
  if (value.length > 300) return fallback;
  // Les routes d'authentification ne doivent pas servir de destination post-connexion.
  if (/^\/api(?:\/|$)/.test(value) || /^\/login(?:\?|$|\/)/.test(value) || /^\/register(?:\?|$|\/)/.test(value)) return fallback;
  try {
    const base = 'https://bella.invalid';
    const parsed = new URL(value, base);
    if (parsed.origin !== base) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
