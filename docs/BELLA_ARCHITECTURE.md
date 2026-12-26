# BELLA — Architecture

## 1. Vue d'ensemble

```
Navigateur (React 19 / Next.js 15 App Router)
   │  cookies httpOnly, fetch same-origin
   ▼
Next.js 15 (serveur Node)  ──►  API Routes /api/*
   │                              ├─ Auth maison (scrypt + sessions hachées)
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
│  │  ├─ (auth)/login, register
│  │  ├─ (app)/layout.tsx         garde d'accès serveur (redirige vers /login)
│  │  ├─ (app)/dashboard, profile, routine, tracking, assistant, settings, billing, admin, catalog
│  │  ├─ (app)/scan/{face,cosmetic,food}
│  │  └─ api/...                  routes REST (voir §5)
│  ├─ components/                 AppShell, formulaires, graphiques, primitives UI
│  ├─ data/ingredients.ts         base INCI curatée (70 ingrédients, sourcée)
│  ├─ lib/
│  │  ├─ ai.ts                    fournisseurs IA + prompt + repli de sécurité
│  │  ├─ auth.ts, crypto.ts, http.ts, audit.ts, db.ts
│  │  ├─ validation.ts            schémas Zod
│  │  ├─ usage.ts                 quotas et comptage d'usage
│  │  ├─ engine/{cosmetic,food,routine}.ts
│  │  ├─ face/{analyzer,indicators}.ts
│  │  └─ inci.ts, products.ts, openfoodfacts.ts, profile.ts, stripe.ts, email.ts
│  └─ next.config.ts (en-têtes de sécurité, CSP)
├─ database/migrations/001_init.sql
├─ scripts/                       setup.mjs, migrate.ts, seed.ts, reset.ts, download-models.mjs
├─ tests/
│  ├─ unit/                       6 fichiers, 73 tests
│  ├─ integration/                4 fichiers, 25 tests + global-setup
│  ├─ helpers/                    client HTTP, DB, serveur de test
│  └─ e2e/run.ts                  parcours navigateur + artifacts/
├─ public/                        polices OFL, WASM MediaPipe, modèle face_landmarker.task
└─ docs/                          documentation de livraison
```

## 4. Base de données

Migration unique `database/migrations/001_init.sql`, suivie dans `schema_migrations`. 26 tables :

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
| Profil | `GET/PUT /api/profile`, `GET /api/profile/history` |
| Tableau de bord | `GET /api/dashboard` |
| Catalogue | `GET /api/products` |
| Routine | `GET/POST /api/routine`, `POST /api/routine/logs` |
| Scans | `GET/POST /api/scan/cosmetic`, `GET/POST /api/scan/food`, `GET/POST /api/scan/face`, `GET/DELETE /api/scan/face/[id]` |
| Fichiers | `GET /api/files/[id]` (propriétaire uniquement, déchiffrement à la volée) |
| Assistant | `GET/POST /api/assistant/conversations`, `GET/DELETE /api/assistant/conversations/[id]`, `POST /api/assistant/messages` |
| Suivi | `GET/POST/DELETE /api/journal`, `GET/PUT /api/reminders`, `GET/PATCH /api/notifications` |
| Compte | `GET/DELETE /api/account` (export RGPD, suppression définitive) |
| Facturation | `GET /api/billing/status`, `POST /api/billing/checkout`, `POST /api/billing/portal`, `POST /api/billing/webhook` |
| Administration | `GET /api/admin/overview`, `PATCH /api/admin/users/[id]` |
| Tâche planifiée | `GET/POST /api/cron/notifications` (Bearer `CRON_SECRET`) |

Détails de comportement :

- `GET /api/auth/me` → `{ user, profileComplete, profile, usage, unreadNotifications, subscription }`.
- `PUT /api/profile` enregistre un instantané d'historique et met à jour `updated_at`.
- `GET /api/routine` → `{ routine, profile, logs, hasProfile }` ; `POST /api/routine` → 201 `{ routine }` (`engine_version: routine-rules-v1`).
- `POST /api/scan/cosmetic` → 201 `{ scan, notice }` ; `POST /api/scan/food` → 201 `{ scan, notice, source }` ; `POST /api/scan/face` → 201 `{ scan }` (photo chiffrée).
- `POST /api/assistant/messages` → 201 `{ conversationId, isNew, userMessage, assistantMessage, provider, model, fallback, notice? }`.
- `GET /api/account` exporte `format: 'bella-export-v1'`, sans hash ni secret. `DELETE /api/account` exige `{ password, confirm: 'SUPPRIMER' }`.
- `GET /api/billing/status` renvoie `billing { configured, testMode, webhookConfigured, pricesConfigured, demoAllowed, checkoutAvailable, prices }`. Sans clé Stripe : checkout/portal/webhook répondent 503.

## 6. Frontend

- **Landing publique** (`/`) : hero, méthode, fonctionnalités, confidentialité, tarifs, FAQ, liens légaux.
- **Auth** : `/login`, `/register` (2 consentements obligatoires : CGU et politique de confidentialité), redirection vers `/profile?bienvenue=1`.
- **Espace personnel** `(app)/*` : garde serveur dans `(app)/layout.tsx` → redirection `/login` sans session.
- **Navigation** : barre latérale desktop, menu mobile (« Ouvrir le menu »).
- **Pages** : tableau de bord, profil, routine, suivi & journal, assistant, catalogue, scans (visage, cosmétique, alimentaire), réglages, abonnement, administration.
- **Design system** : variables CSS (`--forest`, `--mint`, `--gold`, `--clay`, `--paper`…), composants `.card`, `.btn`, `.badge`, `.shell`, `Alert`, `ScoreRing`, `Spinner`, polices Fraunces (titres) et Manrope (texte) auto-hébergées.
- **Accessibilité** : labels explicites, `aria-label` sur les boutons d'étape, rôles (`tablist`, `group`), focus visibles.

## 7. Harnais de test

- `vitest.config.ts` : `globalSetup` démarre `next start -p 3100 -H 127.0.0.1` (ou réutilise `TEST_BASE_URL`), nettoie les données `@integration.bella.test` avant/après, `fileParallelism: false`.
- `tests/helpers/server.ts` : `startTestServer({ port, url, reuseRunning })` ; utilisé par l'intégration (3100) et par l'E2E (3200).
- `tests/helpers/client.ts` : client HTTP avec gestion des cookies et IP de test isolées par processus.
- `tests/e2e/run.ts` : lance Edge headless, exécute 9 scénarios dans des contextes navigateur isolés, écrit `rapport.json`, `rapport.md` et 32 captures dans `tests/e2e/artifacts/`.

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

### Suppression de compte
1. Mot de passe revérifié + confirmation `SUPPRIMER`.
2. Suppression en cascade en base, suppression du dossier `data/uploads/<userId>`, puis déconnexion et redirection vers `/?compte=supprime`.
