# BELLA — Architecture

## 1. Vue d'ensemble

```
Navigateur (React 19 / Next.js 15 App Router)
   │  cookies httpOnly, fetch same-origin
   ▼
Next.js 15 (serveur Node)  ──►  API Routes /api/*
   │                              ├─ Auth maison (scrypt + sessions hachées)
   │                              ├─ Google OAuth 2.0 (PKCE, state/nonce signés, id_token RS256 via jose)
   │                              ├─ Moteurs déterministes (cosmétique, alimentaire, routine)
   │                              ├─ Assistant IA (Ollama / Gemini / OpenAI-compatible)
   │                              ├─ Chiffrement AES-256-GCM des photos
   │                              └─ Stripe (test uniquement, désactivé par défaut)
   ▼
PostgreSQL 16 (Docker « bella-db »)  +  stockage local chiffré data/uploads/<userId>/
```

Tout est dans un seul projet TypeScript. Aucun service SaaS n'est requis pour démarrer, hormis Docker pour PostgreSQL ; Internet n'est nécessaire que pour le premier téléchargement du modèle MediaPipe, Open Beauty Facts / Open Food Facts et un éventuel fournisseur IA distant.

## 2. Stack et dépendances

| Couche | Technologie |
|---|---|
| Framework | Next.js 15.5.31 (App Router, React 19.1.10), TypeScript 5.9.3 |
| Styles | Tailwind CSS 4.3.5 + design system CSS original (variables crème/forêt/argile/or) |
| Base de données | PostgreSQL 16 (conteneur `bella-db`), driver `pg`, SQL brut paramétré |
| Validation | Zod 4.6.7 |
| Authentification | Maison : `crypto.scrypt`, cookie `bella_session` httpOnly/SameSite=Lax, jeton haché SHA-256 en base |
| Connexion Google | OAuth 2.0 natif (Authorization Code + PKCE S256), `jose` 6.3.1 pour vérifier l'`id_token` RS256 via JWKS ; sessions BELLA réutilisées |
| Photos | `sharp` 0.35.6 (ré-encodage, miniaturage, suppression EXIF/GPS), AES-256-GCM |
| Scan visage | `@mediapipe/tasks-vision` 1.5.0 (WASM + `public/models/face_landmarker.task`), analyse couleur/texture locale |
| OCR cosmétique | `tesseract.js` 7.0.0 (navigateur) |
| Graphiques | `recharts` 3.11.3 |
| Facturation | `stripe` 23.4.0 (checkout, portail, webhook) |
| Tests | `vitest` 5.1.2, `playwright-core` 1.66.1 avec Edge |

## 3. Arborescence

```
BELLA/
├─ src/
│  ├─ app/
│  │  ├─ page.tsx                 landing publique
│  │  ├─ legal/{terms,privacy,medical,sources}/page.tsx
│  │  ├─ (auth)/login, register    + bouton « Continuer avec Google » (GoogleAuthButton)
│  │  ├─ (app)/layout.tsx         garde d'accès serveur (redirige vers /login)
│  │  ├─ (app)/dashboard, profile, routine, tracking, assistant, settings, billing, admin, catalog
│  │  ├─ (app)/scan/{face,cosmetic,food}
│  │  └─ api/...                  routes REST (voir §5), dont api/auth/google/{start,callback}
│  ├─ components/                 AppShell, GoogleAuthButton, RecommendationsPanel, ScanPortrait, formulaires, primitives UI
│  ├─ data/ingredients.ts         base INCI curatée (70 ingrédients, sourcée)
│  ├─ lib/
│  │  ├─ ai.ts, ai-context.ts     fournisseurs IA + prompt + contexte produits + repli de sécurité
│  │  ├─ google-oauth.ts          config Google, URL d'autorisation, échange de code, vérification id_token, provisioning
│  │  ├─ oauth-state.ts, oauth-shared.ts  état signé HMAC, PKCE, validation de redirection interne (safeNextPath)
│  │  ├─ auth.ts, crypto.ts, http.ts, audit.ts, db.ts
│  │  ├─ validation.ts            schémas Zod
│  │  ├─ usage.ts                 quotas et comptage d'usage
│  │  ├─ engine/{cosmetic,food,routine,recommendations}.ts
│  │  ├─ face/{analyzer,indicators}.ts
│  │  ├─ obf.ts, product-mapping.ts, routine-products.ts   Open Beauty Facts + catalogue + routine produits
│  │  └─ inci.ts, products.ts, openfoodfacts.ts, profile.ts, stripe.ts, email.ts
│  └─ next.config.ts (en-têtes de sécurité, CSP)
├─ database/migrations/001_init.sql, 002_open_beauty_facts.sql, 003_google_oauth.sql
├─ scripts/                       setup.mjs, migrate.ts, seed.ts, reset.ts, download-models.mjs
├─ tests/
│  ├─ unit/                       9 fichiers, 129 tests
│  ├─ integration/                6 fichiers, 51 tests + global-setup
│  ├─ helpers/                    client HTTP, DB, serveur de test, mock-google (faux fournisseur OAuth)
│  └─ e2e/run.ts                  parcours navigateur + artifacts/
├─ public/                        polices OFL, WASM MediaPipe, modèle face_landmarker.task
└─ docs/                          documentation de livraison
```

## 4. Base de données

Migrations suivies dans `schema_migrations` : `001_init.sql` (26 tables), `002_open_beauty_facts.sql` et `003_google_oauth.sql` (additives, idempotentes, appliquées sur la base locale `bella`). La migration 003 ajoute :

- la table `oauth_accounts` (`id`, `user_id` → `users(id)` `ON DELETE CASCADE`, `provider` limité à `'google'`, `provider_account_id` = `sub` Google, `email`, `email_verified`, `name`, `avatar_url`, `created_at`, `updated_at`, contraintes uniques `(provider, provider_account_id)` et `(user_id, provider)`, index `user_id`) ; aucun jeton Google n'y est stocké. Un compte créé uniquement via Google utilise `users.password_hash = '!google-oauth'` (marqueur non valide, jamais accepté par `verifyPassword`).

La migration 002 ajoute :

- sur `products` : `source_id`, `obf_categories`, `photo_urls`, `labels`, `countries`, `quantity`, `completeness`, `data_status`, `manual_fields`, `last_fetched_at`, `last_synced_at`, `obf_last_modified`, `raw_source` (+ index de recherche et unicité partielle sur le code-barres) ; les 19 produits seed existants sont initialisés `data_status='partial'` ;
- les tables `obf_cache` (cache anti-appels inutiles : fiches, recherches, erreurs), `obf_sync_runs` (journal des synchronisations), `routine_products` (produits du catalogue ajoutés à la routine, unique `(user_id, product_id)`, `ON DELETE CASCADE` sur `users` et `products`), `product_feedback` (signalements d'informations manquantes, `ON DELETE CASCADE` sur `users`, `ON DELETE SET NULL` sur `products`).

Tables `001_init.sql` :

| Domaine | Tables |
|---|---|
| Comptes & accès | `users`, `sessions`, `audit_logs`, `app_settings` |
| Profil | `skin_profiles` (1–1 utilisateur), `skin_profile_history` |
| Catalogue & savoir | `ingredients`, `products`, `food_products` (cache OFF 30 j) |
| Scans | `cosmetics_scans`, `food_scans`, `face_scans`, `files` |
| Routine & suivi | `routines`, `routine_logs`, `journal_entries`, `reminders`, `notifications` |
| Assistant | `conversations`, `messages` |
| Usage & facturation | `usage_events`, `subscriptions`, `payments`, `stripe_events` |
| Emails | `email_outbox` |

Principes :

- Clés primaires UUID (`gen_random_uuid()`), contraintes `CHECK`/`UNIQUE`, index sur les clés étrangères et les colonnes de requête (e-mail, dates).
- Suppression en cascade depuis `users` pour toutes les données personnelles (profil, scans, conversations, journal, sessions, etc.).
- Les photos ne sont pas stockées en base : seuls `files` (métadonnées, IV et tag GCM, clé de stockage, empreinte SHA-256) y figurent ; le texte chiffré est dans `data/uploads/<userId>/`.
- `audit_logs` ne contient ni mot de passe ni contenu de message ; l'IP y est hachée (`ip_hash`).
- Le seed est idempotent : 70 ingrédients, 19 produits, compte admin et compte démo.

## 5. API REST

Toutes les routes renvoient du JSON (hors téléchargement de fichier), valident les entrées avec Zod et appliquent rate limiting + contrôle d'accès.

| Domaine | Endpoints |
|---|---|
| Santé | `GET /api/health` |
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` |
| Google OAuth 2.0 | `GET /api/auth/google/start` (302 vers Google + cookie d'état signé 10 min), `GET /api/auth/google/callback` (303 vers `/profile?bienvenue=1`, `next` interne ou `/login?oauth=…`) |
| Profil | `GET/PUT /api/profile`, `GET /api/profile/history` |
| Tableau de bord | `GET /api/dashboard` |
| Catalogue | `GET /api/products` (`scope=local` par défaut ou `scope=obf`), `GET /api/products/[id]`, `POST /api/products/lookup`, `GET/POST /api/products/[id]/feedback` |
| Recommandations | `GET /api/recommendations` (`maxOptional` 0–2) |
| Routine | `GET/POST /api/routine`, `POST /api/routine/logs`, `GET/POST/PATCH/DELETE /api/routine/products` |
| Scans | `GET/POST /api/scan/cosmetic`, `GET/POST /api/scan/food`, `GET/POST /api/scan/face`, `GET/DELETE /api/scan/face/[id]` |
| Fichiers | `GET /api/files/[id]` (propriétaire uniquement, déchiffrement à la volée) |
| Assistant | `GET/POST /api/assistant/conversations`, `GET/DELETE /api/assistant/conversations/[id]`, `POST /api/assistant/messages` |
| Suivi | `GET/POST/DELETE /api/journal`, `GET/PUT /api/reminders`, `GET/PATCH /api/notifications` |
| Compte | `GET/DELETE /api/account` (export RGPD, suppression définitive) |
| Facturation | `GET /api/billing/status`, `POST /api/billing/checkout`, `POST /api/billing/portal`, `POST /api/billing/webhook` |
| Administration | `GET /api/admin/overview`, `PATCH /api/admin/users/[id]` |
| Tâche planifiée | `GET/POST /api/cron/notifications` (Bearer `CRON_SECRET`) |

Détails de comportement :

- `GET /api/auth/me` → `{ user, profileComplete, profile, usage, unreadNotifications, subscription }` ; `user` inclut `hasPassword` (faux pour un compte créé uniquement via Google) et `oauthProviders` (ex. `['google']`), jamais de hash ni d'identifiant Google.
- `GET /api/auth/google/start` : 302 vers l'URL d'autorisation Google (`client_id`, `redirect_uri=${AUTH_URL}/api/auth/google/callback`, `response_type=code`, `scope=openid email profile`, `state`, `nonce`, PKCE S256, `prompt=select_account`) ; cookie `bella_oauth_state` signé (HttpOnly, SameSite=Lax, 10 min) ; identifiants absents → 303 `/login?oauth=indisponible`. `GET /api/auth/google/callback` : vérifie l'état signé, échange le code contre un `id_token`, le valide (JWKS, RS256, `iss`, `aud`, `exp`, `nonce`, `email_verified`, `sub`), crée/relie le compte (`oauth_accounts`), ouvre une session `bella_session`, audite, efface le cookie d'état et redirige. Erreurs → `/login?oauth=refus|state|desactive|email_non_verifie|erreur`.
- `PUT /api/profile` enregistre un instantané d'historique et met à jour `updated_at`.
- `GET /api/routine` → `{ routine, profile, logs, hasProfile, products }` ; `POST /api/routine` → 201 `{ routine }` (`engine_version: routine-rules-v1`).
- `GET /api/products` : sans `page`/`pageSize`, renvoie tous les résultats (`{ products, total, scope: 'local', paginated: false }`) ; avec pagination, `pageSize` 1–48. Chaque produit porte `sourceLabel`, `dataStatus`, `completeness`, `lastSyncedAt`, `missingFields`, `hasInci` ; `score/grade/subscores` valent `null` sans INCI. `scope=obf` interroge Open Beauty Facts (cache d'abord) sans importer, avec priorisation peau/visage/corps/hygiène ; sans critère, renvoie une liste vide et une invite.
- `POST /api/products/lookup` (rate limit 30 / 5 min) : fiche locale avec INCI → réponse immédiate sans réseau ; sinon cache OBF puis API, import/mise à jour contrôlée, `obf_sync_runs`. Fiche sans INCI → import `missing_inci` (`incomplete: true`). Absent → 404. Erreur OBF → repli local sinon 503.
- `GET /api/products/[id]` (UUID, 400/404) : `{ product, analysis, inRoutine, routineEligible, routineEligibleReason?, licenseNote, disclaimer, hasProfile }`.
- `GET/POST /api/products/[id]/feedback` (rate limit 20/h) : signalements personnels uniquement ; 404 si produit inconnu.
- `GET/POST/PATCH/DELETE /api/routine/products` (rate limit 60/h) : `POST` upsert idempotent (201, met à jour la période), `PATCH` 200, `DELETE` (`?productId=` ou corps) 200/404 ; 422 si INCI manquante ; `warnings` liés au profil ; 400 UUID invalide.
- `GET /api/recommendations` : 400 sans profil ; renvoie `{ hasProfile, engineVersion: 'reco-rules-v1', checkedCount, recommendations, excluded, gaps, coverage, routineComplete, routineHasSteps, alreadyInRoutineIds, summary, disclaimer, aiNote }`. Voir `BELLA_FEATURES.md` §14.1.
- `POST /api/scan/cosmetic` → 201 `{ scan, notice }` ; `POST /api/scan/food` → 201 `{ scan, notice, source }` ; `POST /api/scan/face` → 201 `{ scan }` (photo chiffrée).
- `POST /api/assistant/messages` → 201 `{ conversationId, isNew, userMessage, assistantMessage, provider, model, fallback, grounding, notice? }` ; `grounding = { products, recommendations, routineSteps }` reflète le contexte produits réel transmis au modèle, `notice` n'est renseigné qu'en repli de sécurité.
- `GET /api/account` exporte `format: 'bella-export-v1'`, sans hash ni secret, et inclut `routineProducts` (produits ajoutés à la routine, avec nom et code-barres), `productFeedback` (signalements de l'utilisateur) et `oauthAccounts` (liaison Google : fournisseur, e-mail, nom, e-mail vérifié, dates — sans `sub` ni jeton). `DELETE /api/account` exige `confirm: 'SUPPRIMER'` et, pour tout compte disposant d'un mot de passe, `password` (401 sinon) ; un compte créé uniquement via Google (marqueur `!google-oauth`) est supprimé sans mot de passe (session + confirmation renforcée, contrôle d'origine conservé).
- `GET /api/billing/status` renvoie `billing { configured, testMode, webhookConfigured, pricesConfigured, demoAllowed, checkoutAvailable, prices }`. Sans clé Stripe : checkout/portal/webhook répondent 503.

## 6. Frontend

- **Landing publique** (`/`) : hero, méthode, fonctionnalités, confidentialité, tarifs, FAQ, liens légaux.
- **Auth** : `/login`, `/register` (2 consentements obligatoires : CGU et politique de confidentialité), redirection vers `/profile?bienvenue=1`. Les deux pages affichent en tête le bouton « Continuer avec Google » (lien serveur `/api/auth/google/start`, aucun script Google côté client), la mention CGU/confidentialité et un séparateur « ou avec une adresse e-mail » ; `/login` affiche les messages d'erreur `?oauth=…` et transmet une destination `next` interne sans open redirect.
- **Espace personnel** `(app)/*` : garde serveur dans `(app)/layout.tsx` → redirection `/login` sans session.
- **Navigation** : barre latérale desktop, menu mobile (« Ouvrir le menu »).
- **Pages** : tableau de bord, profil, routine, suivi & journal, assistant, catalogue, scans (visage, cosmétique, alimentaire), réglages, abonnement, administration.
- **Design system** : variables CSS (`--forest`, `--mint`, `--gold`, `--clay`, `--paper`…), composants `.card`, `.btn`, `.badge`, `.shell`, `Alert`, `ScoreRing`, `Spinner`, polices Fraunces (titres) et Manrope (texte) auto-hébergées.
- **Accessibilité** : labels explicites, `aria-label` sur les boutons d'étape, rôles (`tablist`, `group`), focus visibles.

## 7. Harnais de test

- `vitest.config.ts` : `globalSetup` démarre `next start -p 3100 -H 127.0.0.1` (ou réutilise `TEST_BASE_URL`), nettoie les données `@integration.bella.test` avant/après, `fileParallelism: false`.
- `tests/helpers/server.ts` : `startTestServer({ port, url, reuseRunning })` ; utilisé par l'intégration (3100) et par l'E2E (3200).
- `tests/helpers/client.ts` : client HTTP avec gestion des cookies et IP de test isolées par processus.
- `tests/e2e/run.ts` : lance Edge headless, exécute les scénarios dans des contextes navigateur isolés (10 scénarios, 39 captures, ajout de `catalog-recommendations-routine`), écrit `rapport.json`, `rapport.md` dans `tests/e2e/artifacts/`.
- `tests/helpers/db.ts` : `cleanupTestData` nettoie aussi `oauth_accounts`, `product_feedback`, les produits `ITEST`, `obf_cache` et `obf_sync_runs` créés par les tests.
- `tests/helpers/mock-google.ts` : faux fournisseur Google OAuth 2.0 local (clé RSA éphémère, JWKS, endpoint token avec vérification PKCE, endpoint de contrôle `/__control/grant`). `global-setup.ts` le démarre avant `next start` quand le harnais lance lui-même le serveur, injecte `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OAUTH_*_URL`, `GOOGLE_OAUTH_ISSUER` et `AUTH_URL`, et écrit `tests/.tmp/mock-google.json` (ignoré par Git). Serveur réutilisé via `TEST_BASE_URL` → pas de faux Google, tests OAuth ignorés proprement.

## 8. Flux techniques clés

### Scan visage
1. Le navigateur charge MediaPipe FaceLandmarker (WASM local + `face_landmarker.task`).
2. L'image est analysée localement (`src/lib/face/analyzer.ts`) : qualité (luminosité, netteté, cadrage, pose) et indicateurs de couleur/texture.
3. L'utilisateur doit avoir consenti (`consentFaceAt`) ; le serveur revérifie ce consentement (403 sinon).
4. Le serveur valide l'image avec `sharp`, la ré-encode sans EXIF/GPS, produit une miniature, chiffre le tout (AES-256-GCM, AAD `userId:fileId`) et écrit les fichiers.
5. L'indice global est **recalculé côté serveur** (moyenne pondérée des indicateurs, poids 0,7 pour `under_eye`), puis le quota est consommé et l'action auditée.

### Scan cosmétique
1. Saisie d'un code-barres (catalogue local puis Open Beauty Facts) ou d'une liste INCI (saisie ou OCR Tesseract côté navigateur).
2. Moteur `cosmetic-rules-v1` : correspondance dans les 70 ingrédients, puis calcul `sécurité 40 % + efficacité 35 % + adéquation 25 %`.
3. Si aucun ingrédient n'est reconnu : headline « Analyse impossible… », sécurité et adéquation à 0, aucun score trompeur.
4. Résultat complet archivé (instantané produit, sous-scores, détail des deltas, avertissements, recommandations).

### Assistant IA
1. Vérifie session, profil complet, consentement IA (`consentAiAt` sinon 403), quota et rate limit.
2. Construit un résumé texte du profil + les 12 derniers messages + la question.
3. Interroge les fournisseurs dans l'ordre configuré (`AI_PROVIDER=auto` → Ollama local, puis Gemini, puis OpenAI-compatible).
4. En cas d'indisponibilité totale, renvoie un repli de sécurité **signalé** (`fallback: true`), non comptabilisé dans le quota « IA ».

### Connexion Google OAuth 2.0
1. L'utilisateur clique sur « Continuer avec Google » (`/login` ou `/register`) → `GET /api/auth/google/start`. Sans `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` → 303 `/login?oauth=indisponible`.
2. Génération de `state`, `nonce`, `code_verifier` (32–64 octets aléatoires) ; `code_challenge = BASE64URL(SHA-256(code_verifier))` ; destination `next` validée par `safeNextPath` ; cookie `bella_oauth_state` = `base64url(JSON).HMAC-SHA256(AUTH_SECRET)` (HttpOnly, SameSite=Lax, Secure si HTTPS, 10 min). Redirection 302 vers Google (`accounts.google.com/o/oauth2/v2/auth`, `prompt=select_account`).
3. Google redirige le navigateur vers `${AUTH_URL}/api/auth/google/callback?code=…&state=…`. Vérification de la signature et de l'expiration du cookie, comparaison à temps constant du `state`, gestion de `error` (`access_denied` → `refus`).
4. Échange serveur `POST https://oauth2.googleapis.com/token` (`code`, `client_id`, `client_secret`, `redirect_uri`, `code_verifier`) ; réponse `id_token` (l'`access_token` n'est ni stocké ni utilisé).
5. `verifyGoogleIdToken` : JWKS `https://www.googleapis.com/oauth2/v3/certs` en cache, RS256 uniquement, `iss`/`aud`/`exp` via `jose.jwtVerify`, puis `nonce`, `sub`, `email` et `email_verified === true`.
6. `provisionGoogleUser` (transaction) : liaison existante par `(google, sub)` → connexion ; sinon compte existant même e-mail → liaison sans écraser nom/mot de passe ; sinon création compte `email_verified=true`, `password_hash='!google-oauth'`, abonnement Découverte, ligne `oauth_accounts`.
7. `createSession` (cookie `bella_session`), audit `auth.register`/`auth.login` (`provider:'google'`), cookie d'état effacé, 303 vers `/profile?bienvenue=1` (nouveau compte) ou `next` (défaut `/dashboard`). Erreurs → `/login?oauth=…` sans session ni cookie résiduel.

### Suppression de compte
1. Pour un compte avec mot de passe : mot de passe revérifié (401 sinon) + confirmation `SUPPRIMER`. Pour un compte créé uniquement via Google (`password_hash='!google-oauth'`) : session authentifiée + confirmation `SUPPRIMER` (contrôle d'origine et rate limit conservés). Un compte avec mot de passe relié à Google exige toujours son mot de passe.
2. Suppression en cascade en base (dont `oauth_accounts`), suppression du dossier `data/uploads/<userId>`, puis déconnexion et redirection vers `/?compte=supprime`.

### Recherche et import Open Beauty Facts
1. `POST /api/scan/cosmetic` ou `POST /api/products/lookup` → `lookupCosmeticBarcodeOutcome(code)`.
2. Fiche locale avec INCI (> 20 caractères) → réponse immédiate, aucun appel réseau, aucun quota consommé.
3. Sinon, `ObfClient.lookupProduct` : cache `obf_cache` (hits 7 j, miss/erreurs temporisées) puis API v2 ; chaque vrai appel réseau est journalisé dans `obf_sync_runs`.
4. Fiche OBF avec INCI → `importObfProduct` (doublon par code-barres / `source_id` / nom + marque, fusion protégée `mergeObfIntoExisting`) → `imported | updated | skipped`.
5. Fiche OBF sans INCI → statut `incomplete` (import `missing_inci` via `/api/products/lookup`, consultation et signalement possibles ; analyse et routine impossibles). 404 → `not_found`. Erreur → repli local si existant, sinon 503 sans consommer de quota.
6. `GET /api/products?scope=obf` n'importe jamais : il affiche les fiches OBF (cache 24 h) et l'import reste un geste explicite.

### Recommandations personnalisées
1. `GET /api/recommendations` charge le profil, la routine générée, `routine_products`, et le catalogue local analysé par `cosmetic-rules-v1` avec le profil courant.
2. `buildRecommendations` calcule les exclusions absolues (allergènes / ingrédients à éviter via `findDeclaredConflicts`, grossesse, interdits UE, sensibilité, solaire sans filtre UV, INCI manquante), les étapes essentielles couvertes ou manquantes, les optionnels selon préoccupations/objectifs.
3. Sélection du meilleur score d'adéquation par étape non couverte, sans doublon (un même produit peut couvrir matin et soir), optionnels plafonnés.
4. Chaque proposition est expliquée (`reasons`, `cautions`, `matchedActives`, `missingInfo`) ; l'ajout à la routine se fait via `POST /api/routine/products`, puis la fiche et les recommandations sont recalculées.
