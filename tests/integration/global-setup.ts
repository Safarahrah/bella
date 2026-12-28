import { resolveTestBaseUrl, startTestServer, type StartedServer } from '../helpers/server';
import { cleanupTestData, closeDb } from '../helpers/db';
import { clearMockGoogleRuntime, startMockGoogle, writeMockGoogleRuntime, type MockGoogleServer } from '../helpers/mock-google';

/**
 * Démarre un serveur Next.js de production sur le port 3100 (ou réutilise TEST_BASE_URL),
 * nettoie les éventuels restes de tests précédents, puis arrête le serveur et nettoie à la fin.
 *
 * Si le harnais démarre lui-même le serveur, un faux fournisseur Google OAuth local est démarré
 * avant Next.js et branché via GOOGLE_OAUTH_*_URL / GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET :
 * les tests d'intégration Google ne contactent jamais les serveurs réels de Google.
 */
export default async function setup(): Promise<() => Promise<void>> {
  await cleanupTestData();
  clearMockGoogleRuntime();
  let mockGoogle: MockGoogleServer | null = await startMockGoogle();
  const baseUrl = resolveTestBaseUrl();
  process.env.GOOGLE_CLIENT_ID = mockGoogle.clientId;
  process.env.GOOGLE_CLIENT_SECRET = mockGoogle.clientSecret;
  process.env.GOOGLE_OAUTH_AUTHORIZE_URL = `${mockGoogle.url}/authorize`;
  process.env.GOOGLE_OAUTH_TOKEN_URL = `${mockGoogle.url}/token`;
  process.env.GOOGLE_OAUTH_JWKS_URL = `${mockGoogle.url}/jwks`;
  process.env.GOOGLE_OAUTH_ISSUER = mockGoogle.url;
  process.env.AUTH_URL = baseUrl;

  const server: StartedServer = await startTestServer();
  if (server.spawned) {
    writeMockGoogleRuntime({ url: mockGoogle.url, clientId: mockGoogle.clientId, clientSecret: mockGoogle.clientSecret });
  } else if (mockGoogle) {
    // Serveur réutilisé (déjà lancé ou TEST_BASE_URL) : il n'est pas branché sur le faux Google.
    await mockGoogle.close();
    mockGoogle = null;
  }
  // Visible dans les logs Vitest pour tracer le serveur réellement utilisé.
  console.log(`[integration] serveur de test : ${server.baseUrl}${server.spawned ? ' (démarré par le harnais)' : ' (réutilisé)'}`);
  return async () => {
    await server.stop();
    clearMockGoogleRuntime();
    if (mockGoogle) await mockGoogle.close();
    await cleanupTestData();
    await closeDb();
  };
}
