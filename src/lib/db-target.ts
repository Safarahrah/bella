// Analyse pure d'une URL PostgreSQL et garde-fou de ciblage des migrations.
// Aucune fonction de ce module ne renvoie l'URL, le mot de passe ni un identifiant.

export interface DatabaseTarget {
  /** Hôte normalisé (sans crochets IPv6), en minuscules. */
  host: string;
  protocol: 'postgres:' | 'postgresql:';
  /** Vrai pour localhost, 127.0.0.1, 0.0.0.0, ::1. */
  local: boolean;
  /** Vrai si l'URL demande explicitement SSL (sslmode=require/verify-ca/verify-full/prefer ou ssl=true). */
  sslRequested: boolean;
  /** Vrai si l'URL contient déjà un paramètre `sslmode` ou `ssl` (même `disable`). */
  hasExplicitSslSetting: boolean;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1']);
const SSL_MODES = new Set(['require', 'verify-ca', 'verify-full', 'prefer']);

/** Classe une URL PostgreSQL (hôte local ou distant, SSL demandé ou non) sans exposer d'identifiants. */
export function classifyDatabaseTarget(raw: string | undefined | null): DatabaseTarget | null {
  const value = (raw || '').trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') return null;
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) return null;
  const sslmode = (url.searchParams.get('sslmode') || '').toLowerCase();
  const ssl = (url.searchParams.get('ssl') || '').toLowerCase();
  return {
    host,
    protocol: url.protocol,
    local: LOCAL_HOSTS.has(host),
    sslRequested: SSL_MODES.has(sslmode) || ssl === 'true' || ssl === '1',
    hasExplicitSslSetting: url.searchParams.has('sslmode') || url.searchParams.has('ssl'),
  };
}

export interface MigrationTargetDecision {
  ok: boolean;
  remote: boolean;
  /** Message sûr à afficher (jamais d'URL ni d'identifiant). */
  message: string;
}

/**
 * Décide si une migration peut cibler la base indiquée, sans jamais renvoyer l'URL.
 * - Cible locale : autorisée uniquement sans ALLOW_REMOTE_MIGRATE=1.
 * - Cible distante : exige ALLOW_REMOTE_MIGRATE=1, une URL issue de l'environnement
 *   (non remplacée par .env.local/.env) et SSL explicitement demandé.
 */
export function evaluateMigrationTarget(input: {
  effectiveUrl?: string | null;
  externalUrl?: string | null;
  allowRemote: boolean;
}): MigrationTargetDecision {
  const effective = (input.effectiveUrl || '').trim();
  const external = (input.externalUrl || '').trim();
  if (!effective) {
    return { ok: false, remote: false, message: 'DATABASE_URL absente. Arrêt.' };
  }
  const target = classifyDatabaseTarget(effective);
  if (!target) {
    return { ok: false, remote: false, message: 'DATABASE_URL invalide (URL PostgreSQL attendue). Arrêt.' };
  }

  if (input.allowRemote) {
    if (target.local) {
      return {
        ok: false,
        remote: false,
        message:
          'ALLOW_REMOTE_MIGRATE=1 mais la cible effective est locale (127.0.0.1/localhost). Refus : aucune écriture. Vérifiez DATABASE_URL dans votre terminal.',
      };
    }
    if (!external || effective !== external) {
      return {
        ok: false,
        remote: true,
        message:
          'ALLOW_REMOTE_MIGRATE=1 mais DATABASE_URL ne provient pas de l’environnement (issue d’un fichier .env ou modifiée). Refus : aucune écriture.',
      };
    }
    if (!target.sslRequested) {
      return {
        ok: false,
        remote: true,
        message: 'Cible distante sans SSL demandé : ajoutez ?sslmode=require à l’URL PostgreSQL. Refus.',
      };
    }
    return {
      ok: true,
      remote: true,
      message: 'cible distante (hors réseau local), SSL demandé, URL issue de l’environnement — OK',
    };
  }

  if (!target.local) {
    return {
      ok: false,
      remote: true,
      message:
        'Cible distante détectée sans ALLOW_REMOTE_MIGRATE=1. Refus : définissez ALLOW_REMOTE_MIGRATE=1 dans le terminal pour migrer une base distante.',
    };
  }
  return { ok: true, remote: false, message: 'cible locale (127.0.0.1/localhost) — migration locale' };
}
