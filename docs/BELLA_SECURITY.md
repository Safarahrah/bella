# BELLA — Sécurité, confidentialité et limites

## 1. Principes

- **Minimisation** : seules les données nécessaires au service sont collectées. Aucune donnée sensible n'est écrite dans les journaux applicatifs.
- **Contrôle d'accès systématique** : chaque route API vérifie la session, le rôle et la propriété des ressources.
- **Chiffrement adapté** : mots de passe hachés (scrypt), jetons de session hachés (SHA-256), photos chiffrées au repos (AES-256-GCM).
- **Consentement explicite** : CGU + confidentialité à l'inscription ; consentement IA et consentement photos de visage séparés, vérifiés côté serveur.
- **Droits des personnes** : export complet, suppression définitive, historique du profil.

## 2. Authentification et sessions

| Élément | Implémentation |
|---|---|
| Mots de passe | `crypto.scrypt` avec sel aléatoire par compte, format `scrypt$…`, comparaison à temps constant ; jamais renvoyés par l'API ni exportés |
| Sessions | Jeton aléatoire 32 octets, cookie `bella_session` `httpOnly`, `SameSite=Lax`, `Secure` en production, 14 jours ; seul le hash SHA-256 du jeton est en base |
| Révocation | Déconnexion supprime la session ; désactivation d'un compte supprime toutes ses sessions ; suppression de compte en cascade |
| Rôles | `user` / `admin` ; `requireAdmin()` sur `/api/admin/*` et contrôle d'accès à la page `/admin` |
| CSRF | Cookie SameSite=Lax + contrôle `Origin` sur les mutations (`assertSameOrigin`) |
| Connexion Google (OAuth 2.0) | Flux **Authorization Code + PKCE S256** natif (pas de NextAuth/Auth.js) ; `state`, `nonce`, `code_verifier` et destination `next` sont signés en HMAC-SHA256 avec `AUTH_SECRET` dans un cookie `bella_oauth_state` (`HttpOnly`, `SameSite=Lax`, `Secure` si `AUTH_URL` HTTPS, `Path=/`, 10 min) ; vérification à temps constant du `state` ; échange du code côté serveur uniquement (secret client jamais exposé) ; `id_token` vérifié via JWKS Google (`jose`, RS256 uniquement, `iss`, `aud`, `exp`, `nonce`, `sub`, `email_verified === true`) ; rate limit 30/15 min/IP sur `/api/auth/google/start`. Voir §9 |
| Limiteur de débit | En mémoire, par instance : inscription 8/h/IP, connexion 20/15 min/IP, démarrage OAuth Google 30/15 min/IP, puis limites par utilisateur sur les routes sensibles (visage 10/10 min, alimentaire 30/5 min, profil 60/15 min, assistant 30/5 min, suppression 5/h, checkout 10/15 min) |

Limites connues :

- Le limiteur est **en mémoire** : il se réinitialise au redémarrage et n'est pas partagé entre plusieurs instances.
- `clientIp()` accepte `X-Forwarded-For` tel quel. Exposée directement, l'application peut être contournée pour le rate limiting. **En production, placer BELLA derrière un reverse proxy de confiance qui réécrit `X-Forwarded-For`**, ou adapter `clientIp()` pour ne lire que l'en-tête posé par ce proxy.
- Pas encore de 2FA, pas de réinitialisation de mot de passe en libre-service. La vérification d'e-mail n'existe que via Google (`email_verified` vérifié côté Google) ; un compte créé par e-mail + mot de passe n'est pas vérifié (et ne devient vérifié qu'en se reliant à Google).

## 3. Confidentialité des photos

- **Consentement visage** : `skin_profiles.consent_face_at`. L'interface bloque sans consentement et `POST /api/scan/face` revérifie côté serveur (403 « Consentement requis… »).
- **Traitement local** : l'analyse MediaPipe et les mesures d'image s'exécutent dans le navigateur ; seuls les indicateurs et la photo (si l'utilisateur enregistre) sont envoyés.
- **Assainissement** : Sharp ré-encode l'image (rotation EXIF appliquée, EXIF/GPS supprimés) avant stockage ; MIME et dimensions vérifiés ; taille limitée par le schéma de validation ; image corrompue → 400.
- **Chiffrement au repos** : AES-256-GCM avec clé `DATA_ENCRYPTION_KEY` (32 octets hex), IV aléatoire par fichier, AAD `userId:fileId`. IV et tag stockés dans `files`, texte chiffré dans `data/uploads/<userId>/<storageKey>`. Seul le propriétaire peut télécharger via `GET /api/files/[id]` (`Cache-Control: private, no-store`), 404 pour tout autre utilisateur.
- **Suppression** : `DELETE /api/scan/face/[id]` efface les fichiers et la ligne (idempotent) ; la suppression du compte supprime tout le dossier `data/uploads/<userId>`.
- **Limite importante** : le serveur ne recalcule pas les indicateurs faciaux à partir de l'image ; il recalcule uniquement l'indice global (moyenne pondérée) à partir des indicateurs fournis par le client. Un client modifié pourrait donc fournir des indicateurs arbitraires. C'est un compromis assumé pour éviter une analyse serveur de la photo, à documenter dans toute promesse produit.

## 4. Données personnelles et RGPD

- **Export** (`GET /api/account`) : format `bella-export-v1` ; compte, profil, historique, routine, journal, scans (snapshots et analyses), conversations, notifications, rappels, abonnement/paiements, usage, et depuis la migration 002 : `routineProducts` (produits du catalogue ajoutés à la routine) et `productFeedback` (signalements rédigés par l'utilisateur) ; depuis la migration 003 : `oauthAccounts` (fournisseur, e-mail, nom, e-mail vérifié, dates — ni identifiant Google `sub`, ni jeton). Exclut les secrets : hash de mot de passe, IV/tag/clés de stockage, clés API, marqueur interne de mot de passe Google. Testé en intégration et en E2E (téléchargement réel, aucun secret) ; l'isolation des signalements et des produits de routine entre utilisateurs est testée dans `products-obf.test.ts`.
- **Suppression** (`DELETE /api/account`) : exige la confirmation exacte `SUPPRIMER` (sinon 400) et, pour tout compte disposant d'un mot de passe (« mauvais mot de passe » → 401 ; `password_hash` différent du marqueur `!google-oauth`), le mot de passe courant. Un compte créé **uniquement via Google** (pas de mot de passe BELLA) est supprimé avec la session authentifiée + `SUPPRIMER`, sans mot de passe ; l'origine est toujours contrôlée (`assertSameOrigin`) et le rythme limité à 5/h. Suppression en cascade de toutes les tables liées (dont `routine_products`, `product_feedback` et `oauth_accounts`, `ON DELETE CASCADE` sur `users`) + dossier de fichiers ; redirection vers `/?compte=supprime`. Testée en intégration et en E2E (ligne absente, login 401, suppression Google-only, compte mot de passe protégé).
- **Historique du profil** : chaque enregistrement crée un instantané dans `skin_profile_history`.
- **Journalisation** : `audit_logs` contient l'acteur, l'action, le type/ID d'entité, des métadonnées ciblées et un hash d'IP (jamais l'IP en clair). Les erreurs fournisseur IA sont journalisées sans contenu de message ni secret.
- **E-mails** : `email_outbox` conserve destinataire, modèle et charge utile ; sans `RESEND_API_KEY`, les lignes restent `skipped_not_configured`. Aucun e-mail réel n'a été envoyé.

## 5. Données tierces et contenu

- **Open Beauty Facts / Open Food Facts** : données publiques ouvertes, **base Open Beauty Facts sous licence ODbL 1.0** (attribution obligatoire et partage à l'identique des données dérivées) ; l'URL source, l'identifiant source et la date de synchronisation sont conservés avec chaque produit, la licence est rappelée sur la fiche produit, le catalogue et `/legal/sources`. BELLA n'invente aucune composition : un produit inconnu renvoie 404. Les appels OBF passent par un cache et un journal ; seuls des codes-barres ou requêtes ciblés sont envoyés (jamais de données de profil), avec un délai maximal et une limite de débit côté BELLA.
- **Signalements produit** (`product_feedback`) : visibles uniquement par leur auteur (`WHERE user_id = $1`), rate limit 20/h, message limité à 1000 caractères, produit inexistant → 404 ; exportés dans l'export RGPD et supprimés avec le compte.
- **Assistant IA** : en mode `auto`, Ollama local est privilégié (aucune donnée envoyée à un tiers). Si Gemini/OpenAI est utilisé, le résumé du profil, les 12 derniers messages et le **contexte produits** (noms, INCI, scores réelles du catalogue local issus d'Open Beauty Facts sous ODbL) sont transmis au fournisseur — l'utilisateur en est informé dans l'interface et consent explicitement (`consent_ai_at`). Les données OBF restent soumises à l'attribution ODbL ; aucune donnée de santé n'est ajoutée au contexte au-delà du résumé de profil existant.
- **Google (identité, facultatif)** : uniquement si l'utilisateur clique sur « Continuer avec Google ». BELLA redirige le navigateur vers `accounts.google.com` (scopes `openid email profile`) ; Google renvoie un code à échanger côté serveur contre un `id_token` auprès de `oauth2.googleapis.com`, dont la signature est vérifiée via le JWKS `www.googleapis.com/oauth2/v3/certs`. BELLA reçoit et conserve `sub`, l'e-mail vérifié, le nom et l'URL d'avatar publique ; **aucun jeton d'accès ou de rafraîchissement Google n'est stocké**, aucune API Google (Gmail, contacts, Drive…) n'est appelée, aucune donnée de profil/scans n'est envoyée à Google. Aucun script Google n'est chargé dans les pages BELLA (le bouton est un lien serveur, pas de Google Identity Services côté client) : la CSP n'a pas été élargie.
- **Aucune donnée de santé n'est revendue ni utilisée à des fins publicitaires.** Le projet n'intègre aucun traceur publicitaire ni analytics tiers.

## 6. En-têtes HTTP et durcissement (`next.config.ts`)

En production : `Content-Security-Policy` restrictive (scripts `self` + WASM + CDN jsDelivr autorisé pour MediaPipe/Tesseract, images limitées à `self`, `data:`, `blob:` et aux domaines Open Beauty/Open Food Facts), `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `poweredByHeader: false`. Vérifiés en E2E sur la landing servie par `next start`.

Recommandations de production : HTTPS obligatoire (HSTS), sauvegardes chiffrées, secrets aléatoires (générés par `npm run setup`), rotation de `DATA_ENCRYPTION_KEY` à planifier (pas d'outil de rotation fourni), `ALLOW_BILLING_DEMO=false`, révocation des comptes de démonstration.

## 7. Paiements

- Stripe est prévu pour le **mode test** : `stripeConfigured()` n'accepte que les clés `sk_test_`/`sk_live_` ; `stripeTestMode()` vérifie `sk_test_`. Le webhook vérifie la signature (`constructEvent`), enregistre les événements dans `stripe_events` (idempotence) et synchronise abonnements/paiements.
- État par défaut livré : `STRIPE_SECRET_KEY=""`, `STRIPE_WEBHOOK_SECRET=""`, prix vides, `ALLOW_BILLING_DEMO=false`. La facturation renvoie `configured:false`, la page l'indique honnêtement, checkout/portal/webhook répondent 503, aucun paiement ne peut être effectué.
- **Aucune transaction réelle n'a été effectuée ni testée.** Les chemins checkout/portail/webhook avec clés de test n'ont pas été validés faute de clés. Ne pas présenter les paiements comme opérationnels sans fournir des clés test, configurer webhook et prix, puis rejouer les tests.

## 8. Limites et dette de sécurité

1. `X-Forwarded-For` et rate limiting en mémoire (voir §2).
2. Indicateurs faciaux non revérifiés côté serveur (voir §3).
3. Pas de 2FA, vérification d'e-mail ni réinitialisation de mot de passe.
4. Chiffrement des photos au niveau applicatif avec une clé unique d'instance ; la sécurité dépend de la protection de `DATA_ENCRYPTION_KEY` et du système de fichiers. Pas de KMS ni de rotation automatisée.
5. Stockage local des fichiers : pour un déploiement multi-instances, prévoir un stockage partagé chiffré ou un stockage objet avec chiffrement applicatif.
6. La CSP autorise `'unsafe-inline'` pour les styles et scripts (nécessaire au fonctionnement actuel de Next.js) ; à resserrer avec des nonces si nécessaire.
7. Les captures de recherche publiques ne font pas partie du dépôt BELLA et ne doivent pas être exposées publiquement ni réutilisées graphiquement.
8. Les réponses Open Beauty Facts sont mises en cache telles quelles dans `obf_cache` (JSONB) et peuvent contenir des données collaboratives erronées ; l'affichage de la provenance, de la complétude et des champs manquants est la contre-mesure prévue. `raw_source` conserve la réponse source pour audit.
9. Les photos de la page d'accueil (`public/images/bella-portrait-*.jpg`) sont des visuels illustratifs fournis par la fondatrice, sans EXIF ni donnée personnelle, et aucun traitement d'image n'est effectué dessus.
10. Google OAuth 2.0 (voir §9 ci-dessous) : la liaison automatique par e-mail vérifié suppose que Google certifie l'adresse ; un compte e-mail/mot de passe créé par un tiers avec l'adresse d'autrui avant le premier consentement Google serait relié à ce tiers (pré-hijacking classique). Le mot de passe existant n'est jamais écrasé, aucun jeton Google n'est stocké et aucune donnée sensible n'existe dans un compte neuf. Un mécanisme de vérification d'e-mail à l'inscription ou de liaison explicite depuis un compte connecté serait la parade complète (non implémenté).

## 9. Connexion Google OAuth 2.0 — détail de sécurité

- **Configuration** : `getGoogleOAuthConfig()` retourne `null` si `GOOGLE_CLIENT_ID` ou `GOOGLE_CLIENT_SECRET` est vide ou ressemble à un placeholder (`remplacer…`, `placeholder`, `your_…`, `xxx…`) ou si `AUTH_SECRET` fait moins de 32 caractères. Dans ce cas, `/api/auth/google/start` et `/api/auth/google/callback` redirigent vers `/login?oauth=indisponible` sans poser de cookie ; `/api/health` expose seulement un booléen `googleOAuthConfigured` (jamais les identifiants ni le secret).
- **Prévention CSRF / fixation de session (login CSRF)** : `state` aléatoire (32 octets) généré par requête et stocké dans le cookie signé `bella_oauth_state` (lié au navigateur), comparé à temps constant avec le paramètre `state` renvoyé par Google ; `nonce` lié à l'`id_token` ; PKCE S256 (le `code_verifier` ne quitte jamais le cookie signé, le code d'autorisation seul transite par le navigateur) ; cookie `SameSite=Lax` nécessaire au retour top-level depuis Google, `HttpOnly`, `Secure` si `AUTH_URL` est en HTTPS ; TTL 10 minutes ; cookie effacé à chaque retour (succès ou erreur).
- **Validation de l'`id_token`** : `jose.jwtVerify` avec JWKS distant en cache, algorithmes restreints à `RS256` (refus de `none` et `HS256`), `issuer` limité à `https://accounts.google.com` / `accounts.google.com` (ou `GOOGLE_OAUTH_ISSUER` pour le faux fournisseur de test), `audience` = `GOOGLE_CLIENT_ID`, `exp`/`nbf` vérifiés par `jose`, puis `nonce` strictement égal, `sub` non vide (≤ 255), `email` valide et normalisé en minuscules, `email_verified === true` strict (booléen), `picture` acceptée seulement en `https://`. Toute anomalie → `/login?oauth=erreur` ou `email_non_verifie`.
- **Provisioning** (`provisionGoogleUser`, transaction) : (1) liaison existante `(provider='google', provider_account_id=sub)` → connexion (refus si compte `disabled_at`) ; (2) sinon compte existant avec le même e-mail (insensible à la casse) → liaison sans modifier nom, e-mail ni mot de passe, `email_verified` passé à vrai ; (3) sinon création d'un compte `role='user'`, `email_verified=true`, `terms_accepted_at=now()`, `password_hash='!google-oauth'` (marqueur non valide, `verifyPassword` le refuse toujours) et abonnement `free/active`. Contraintes uniques `(provider, provider_account_id)` et `(user_id, provider)` ; une liaison concurrente échoue proprement (redirection `erreur`).
- **Sessions** : identiques au reste de BELLA (`createSession` → cookie `bella_session`, hash SHA-256 en base). La déconnexion (`POST /api/auth/logout`) supprime la session ; la désactivation d'un compte (`disabled_at`) invalide immédiatement sessions et nouvelles connexions Google (`/login?oauth=desactive`).
- **Audit** : `auth.register` (nouveau compte) ou `auth.login` (compte existant/relié) avec `metadata={provider:'google', newAccount, linked}` ; `auth.login_failed` avec `reason:'disabled'` pour un compte désactivé ; jamais de jeton, de code, de secret ni d'e-mail dans `audit_logs`.
- **Journalisation** : en cas d'échec, seul un code générique est journalisé côté serveur (`[google-oauth] échec callback: <code>`), jamais le code d'autorisation, l'`id_token`, le secret client ou le contenu de la réponse Google.
- **Redirections** : `safeNextPath()` n'accepte qu'un chemin interne commençant par `/`, refuse `//`, les schémas, les backslashes, les caractères de contrôle, les routes `/api`, `/login`, `/register` et les chaînes > 300 caractères ; la destination est de nouveau validée à la lecture de l'état signé. Après une nouvelle inscription, la destination est toujours `/profile?bienvenue=1`.
- **Comptes** : aucun mot de passe ne peut être défini pour l'instant sur un compte Google-only (pas d'écran « définir un mot de passe »), pas de dissociation Google en libre-service ; la suppression du compte efface la liaison (`ON DELETE CASCADE`).
- **Variables réservées aux tests** : `GOOGLE_OAUTH_AUTHORIZE_URL`, `GOOGLE_OAUTH_TOKEN_URL`, `GOOGLE_OAUTH_JWKS_URL`, `GOOGLE_OAUTH_ISSUER` permettent de pointer vers le faux fournisseur local (`tests/helpers/mock-google.ts`) ; **ne jamais les définir en production** (valeurs par défaut : points d'entrée officiels Google).
- **Non testé en réel** : un consentement Google réel, le JWKS réel de Google et le callback sur un domaine Vercel réel n'ont pas été joués (identifiants absents, aucun déploiement). Voir `BELLA_TESTS.md`.
