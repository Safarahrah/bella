import { HttpError, requireUser, type SessionUser } from './auth';
import { isProPlan } from './constants';

export const PRO_REQUIRED_MESSAGE =
  'Un abonnement BELLA Pro actif est requis pour accéder à cette fonction. Souscrivez depuis la page Abonnement.';

/**
 * Contrôle d'accès serveur : exige un utilisateur connecté dont l'abonnement BELLA Pro est actif.
 * Lève 401 si non connecté, 402 (Payment Required) si aucun abonnement Pro actif.
 */
export async function requireProUser(): Promise<SessionUser> {
  const user = await requireUser();
  if (!isProPlan(user.plan)) throw new HttpError(402, PRO_REQUIRED_MESSAGE);
  return user;
}

/** Variante pour les pages serveur : renvoie null si l'accès Pro n'est pas actif (sans lever d'erreur). */
export async function getProUser(): Promise<SessionUser | null> {
  const user = await requireUser().catch(() => null);
  if (!user || !isProPlan(user.plan)) return null;
  return user;
}
