import { redirect } from 'next/navigation';
import { getCurrentUser } from './auth';
import { isProPlan } from './constants';

/**
 * Contrôle d'accès serveur pour les pages de l'espace Pro :
 * redirige vers /login si non connecté, vers /billing?required=1 si aucun abonnement BELLA Pro actif.
 */
export async function requireProPage(): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (!isProPlan(user.plan)) redirect('/billing?required=1');
}
