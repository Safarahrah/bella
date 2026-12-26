import { startTestServer, type StartedServer } from '../helpers/server';
import { cleanupTestData, closeDb } from '../helpers/db';

/**
 * Démarre un serveur Next.js de production sur le port 3100 (ou réutilise TEST_BASE_URL),
 * nettoie les éventuels restes de tests précédents, puis arrête le serveur et nettoie à la fin.
 */
export default async function setup(): Promise<() => Promise<void>> {
  await cleanupTestData();
  const server: StartedServer = await startTestServer();
  // Visible dans les logs Vitest pour tracer le serveur réellement utilisé.
  console.log(`[integration] serveur de test : ${server.baseUrl}${server.spawned ? ' (démarré par le harnais)' : ' (réutilisé)'}`);
  return async () => {
    await server.stop();
    await cleanupTestData();
    await closeDb();
  };
}
