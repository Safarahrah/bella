# BELLA — Journal de projet

Journal des phases de conception, de développement et de validation. Les résultats indiqués sont ceux réellement obtenus le 26 décembre 2026.

## Phase 0 — Cadrage et audit public

- Audit des pages publiques de sites concurrents uniquement (pages publiques et rendu navigateur) ; captures de recherche conservées hors dépôt.
- Aucun accès aux pages privées/backend ; aucun actif propriétaire réutilisé.
- Décision : reconstruction indépendante nommée BELLA, design system original, polices libres OFL (Fraunces, Manrope), icônes Lucide.
- Revue de l'environnement : Node 26.13.1, Docker, PostgreSQL 16 (`bella-db`), Ollama (`qwen2.5:3b`, `llama3.2:3b`), accès Open Beauty Facts / Open Food Facts.

## Phase 1 — Fondations et backend

- Projet Next.js 15 / React 19 / TypeScript / Tailwind 4 dans `C:\AI-BUSINESS\BELLA`.
- Schéma PostgreSQL (26 tables) et migration `001_init.sql`.
- Seed idempotent : 70 ingrédients curatés, 19 produits Open Beauty Facts, admin, démo.
- Bibliothèques : auth scrypt/sessions, crypto AES-256-GCM, validation Zod, rate limiting, audit, quotas, moteurs cosmétique/alimentaire/routine, analyse visage, assistant IA, Stripe, e-mails.
- Toutes les routes API et pages frontend créées.
- Tests unitaires : 73 tests verts.

## Phase 2 — Vérifications réelles et corrections

- Probe réel exécuté contre un serveur local : auth, profil, routine, journal, scans, assistant Ollama réel, facturation 503, admin 403, export, suppression de compte.
- Corrections : consentement visage vérifié côté serveur (403), image corrompue → 400, métadonnées Sharp typées.
- Harnais d'intégration : `globalSetup` démarre `next start` sur le port 3100, nettoie les comptes `@integration.bella.test`, exécution séquentielle, IP de test randomisées par processus.
- `auth-profile.test.ts` : 12 tests verts.
- `scans.test.ts` : 4 tests verts (cosmétique, alimentaire, visage : chiffrement disque, EXIF, propriété, quota, suppression).
- `account-billing-admin.test.ts` : 6 tests verts (journal, rappels, cron, dashboard, facturation non configurée, admin, export RGPD, suppression).
- `assistant.test.ts` : 3 tests verts avec réponse réelle Ollama, persistance, urgence allergique, isolation, suppression.
- `npx tsc --noEmit` et `npm run build` : exit 0.

## Phase 3 — E2E navigateur

- Écriture de `tests/e2e/run.ts` (playwright-core + Edge headless, serveur dédié port 3200, artefacts dans `tests/e2e/artifacts/`).
- Premier passage : 3/9. Corrections réelles apportées :
  - alerte de bienvenue du profil affichée uniquement à la première visite (`fromWelcome && isNew`) ;
  - bloc repliable des ingrédients non reconnus ouvert par le test avant vérification de « Mica » ;
  - attentes du test alimentaire alignées sur le rendu réel (titre Nutella, « Décomposition du repère ») ;
  - sélecteur robuste de la carte de rappel ;
  - attente de l'état Stripe non configuré avant lecture du texte ;
  - préfixe `ITEST ` pour les produits manuels créés par l'E2E afin qu'ils soient nettoyés ;
  - journaux `INFO:` de TFLite classés comme non applicatifs.
- Deuxième passage : 8/9 ; dernier écart corrigé (attente du résultat alimentaire).
- Troisième passage : **9/9 scénarios réussis** (32 captures, rapport Markdown/JSON).
- Nettoyage des artefacts de test : 5 produits manuels orphelins et 8 dossiers de photos orphelins supprimés après vérification qu'aucun compte ne leur correspondait ; base revenue à 2 comptes et 19 produits.
- Nouveau passage après renommage des produits de test : 9/9, base propre (0 compte de test, 0 produit manuel, 0 dossier de photos résiduel).

## Phase 4 — Suite complète et installation

- `npm test` : **10 fichiers, 98 tests réussis** (73 unitaires + 25 intégration), 56,59 s.
- Validation de `node scripts/setup.mjs` : échec initial sur Windows (`npm.cmd` lancé sans shell) → correction (`shell: true` pour `.cmd`/`.bat`) → exit 0 ; `.env.local` conservé, migrations/seed idempotents, modèles présents, base inchangée (2 users, 19 produits, 70 ingrédients).
- Vérification qu'aucun serveur de test ne restait en écoute sur les ports 3000/3100/3200.

## Phase 5 — Documentation et livraison

- Rédaction du README et des 7 documents `docs/BELLA_*.md` + présent journal.
- Revalidation finale TypeScript, build et tests après dernières modifications.
- Périmètre non testé assumé et documenté : paiements Stripe réels, fournisseurs Gemini/OpenAI, précision du scan visage sur de vrais visages, OCR d'étiquette, envoi réel d'e-mails, mode démo facturation, charge/multi-instances, accessibilité formelle.

## État final (27/12/2026, après la phase 7)

| Élément | État |
|---|---|
| Code applicatif | Complet et compilé (`npx tsc --noEmit` et `next build` exit 0) |
| Base | Migrée (`001_init.sql` + `002_open_beauty_facts.sql` + `003_google_oauth.sql`) et seedée, propre : 19 produits Open Beauty Facts (tous `partial`, tous avec INCI), 70 ingrédients, 4 comptes (2 comptes seed + 2 comptes réels), `oauth_accounts` vide, 0 résidu de test |
| Tests automatisés | 180/180 (129 unitaires + 51 intégration, 15 fichiers, dont flux Google OAuth contre un faux fournisseur local) et 10/10 E2E (38 captures) |
| Installation | `node scripts/setup.mjs` validé (idempotent) |
| Connexion Google | Code, migration 003, UI et tests prêts ; identifiants Google réels non fournis (`.env.local` : `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` vides), consentement Google réel non joué |
| Facturation Stripe | Désactivée par défaut, comportement « non configuré » testé, paiements réels non testés |
| Déploiement production | Non effectué (checklist et configuration Vercel/Google Cloud dans `BELLA_DEPLOYMENT.md` §6) |

## Phase 6 — Open Beauty Facts, recommandations et visuels (26–27 décembre 2026)

- **Point de départ** : BELLA renommée, vérifiée (98 tests, 9 E2E) et poussée sur `https://github.com/Safarahrah/bella.git` (commit `3a7bfdb`).
- **Migration** : `database/migrations/002_open_beauty_facts.sql`, strictement additive et idempotente, préparée puis **exécutée sur la base locale `bella` (port 5433) après autorisation explicite** : colonnes de provenance/statut sur `products` (19 produits seed passés `data_status='partial'`), tables `obf_cache`, `obf_sync_runs`, `routine_products`, `product_feedback`. Aucune donnée supprimée, aucune migration destructive.
- **Backend** : client Open Beauty Facts avec cache et journalisation, mapping et fusion protégée (`src/lib/obf.ts`, `src/lib/product-mapping.ts`), import contrôlé (`src/lib/products.ts`), produits de routine (`src/lib/routine-products.ts`), moteur de recommandations `reco-rules-v1` (`src/lib/engine/recommendations.ts`), contexte IA produits (`src/lib/ai-context.ts`, `AI_PRODUCT_RULES`).
- **Routes** : `GET /api/products` étendu (`scope=obf`), `GET /api/products/[id]`, `POST /api/products/lookup`, `GET/POST /api/products/[id]/feedback`, `GET /api/recommendations`, `GET/POST/PATCH/DELETE /api/routine/products`, `GET /api/routine` enrichi (`products`), `POST /api/scan/cosmetic` via le lookup détaillé, `POST /api/assistant/messages` contextualisé (`grounding`), export RGPD enrichi (`routineProducts`, `productFeedback`).
- **UI** : catalogue enrichi et fiche produit détaillée, panneau de recommandations réutilisé (catalogue, tableau de bord, page routine avec ancre `#recommandations`), section « Produits ajoutés par moi », lien vers la fiche depuis le scan cosmétique, page `/legal/sources` mise à jour, landing page refondue avec les portraits fournis et une surcouche de scannage 3D (`ScanPortrait`).
- **Correctif moteur** : `findDeclaredConflicts` retire les pourcentages (« Salicylic Acid 2% ») et compare aussi le nom affiché français (`displayName`) pour que « acide salicylique », « alcool »… protègent réellement.
- **Tests ajoutés** : `tests/unit/obf.test.ts` (17), `tests/unit/recommendations.test.ts` (19), `tests/integration/products-obf.test.ts` (10), scénario E2E `catalog-recommendations-routine`, vérifications des portraits dans `public-landing-legal` ; `tests/helpers/db.ts` nettoie les nouvelles tables de test.
- **Résultats finaux** : `npx tsc --noEmit` exit 0 ; `npm run build` exit 0 ; `npm test` 13 fichiers, 144 tests réussis (109 unitaires + 35 intégration, 152,37 s au dernier passage) ; `npm run test:e2e` 10/10 scénarios, 38 captures. Référence précédente (98 tests, 9 E2E) dépassée sans régression.
- **Limites assumées** : pas de déploiement production, aucun paiement réel, appels OBF réels non joués en E2E (cache PostgreSQL utilisé), catalogue local limité aux 19 produits seed + imports explicites, OpenAI non validé (pas de clé), Gemini exercé une seule fois en repli réel avant le correctif du budget de sortie (`maxOutputTokens: 2048`, non rejoué depuis).

## Phase 7 — Connexion et inscription Google OAuth 2.0 (27 décembre 2026)

- **Objectif** : ajouter « Continuer avec Google » sur `/login` et `/register` sans remplacer l'authentification maison ni casser les parcours existants.
- **Choix d'architecture** : flux OAuth 2.0 **Authorization Code + PKCE S256** natif (aucun paquet NextAuth/Auth.js), `state`/`nonce`/`code_verifier`/`next` signés en HMAC-SHA256 avec `AUTH_SECRET` dans le cookie `bella_oauth_state` (HttpOnly, SameSite=Lax, 10 min), échange du code côté serveur, vérification de l'`id_token` RS256 via le JWKS Google avec `jose@6.3.1` (installé), puis réutilisation de `createSession`/`destroySession` (cookie `bella_session`).
- **Base** : migration `003_google_oauth.sql`, strictement additive et idempotente (table `oauth_accounts`, `ON DELETE CASCADE`, uniques `(provider, provider_account_id)` et `(user_id, provider)` ; aucun jeton Google stocké), **appliquée sur la base locale `bella` après accord explicite**. Les comptes créés uniquement via Google portent le marqueur non valide `users.password_hash = '!google-oauth'` (refusé par `verifyPassword`).
- **Fichiers** : `src/lib/google-oauth.ts`, `src/lib/oauth-state.ts`, `src/lib/oauth-shared.ts`, `src/app/api/auth/google/start/route.ts`, `src/app/api/auth/google/callback/route.ts`, `src/components/GoogleAuthButton.tsx`, pages `/login` et `/register`, `/api/auth/me` (`hasPassword`, `oauthProviders`), `/api/account` (export `oauthAccounts`, suppression Google-only sans mot de passe mais avec session + `SUPPRIMER` + contrôle d'origine), `/api/health` (`googleOAuthConfigured`), `/settings` (méthode de connexion, formulaire de suppression adapté), page confidentialité, `.env.example`, `.gitignore`.
- **Environnement** : `.env.local` complété par `AUTH_URL=http://localhost:3000`, `GOOGLE_CLIENT_ID=` et `GOOGLE_CLIENT_SECRET=` (vides, aucun identifiant factice) ; `AUTH_SECRET` existant (64 caractères) réutilisé pour signer l'état, jamais affiché. Sans identifiants, `/api/auth/google/start` redirige vers `/login?oauth=indisponible` et le bouton reste visible avec un message clair.
- **Tests ajoutés** : `tests/helpers/mock-google.ts` (faux fournisseur Google local : clé RSA éphémère, JWKS, endpoint token avec vérification PKCE, codes à usage unique, nonce dans l'`id_token`), `tests/integration/global-setup.ts` (démarre le faux Google et injecte les variables `GOOGLE_OAUTH_*_URL`, `GOOGLE_OAUTH_ISSUER`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_URL`), `tests/unit/google-oauth-state.test.ts` (20 tests), `tests/integration/google-oauth.test.ts` (16 tests).
- **Résultats réels** : `npx tsc --noEmit` exit 0 ; `npm run build` exit 0 ; `npm test` **15 fichiers, 180 tests réussis** (129 unitaires + 51 intégration, 165,05 s) ; `npm run test:e2e` **10/10** (aucune régression du bouton Google) ; contrôle sur serveur local réel sans identifiants : `googleOAuthConfigured:false`, redirections `oauth=indisponible`, bouton présent sur `/login` et `/register`, aucun secret exposé ; base locale propre après tests (4 comptes, `oauth_accounts` = 0).
- **Documentation** : `README.md`, `BELLA_ARCHITECTURE.md`, `BELLA_SECURITY.md` (§9), `BELLA_DEPLOYMENT.md` (§6 : Google Cloud Console, variables locales et Vercel, callbacks, erreurs), `BELLA_FEATURES.md` (§15), `BELLA_TESTS.md`, présent journal.
- **Limites assumées** : aucun consentement Google réel ni callback sur un domaine Vercel (identifiants absents, aucun déploiement) ; pas de « définir un mot de passe » ni de dissociation Google pour un compte Google-only ; la liaison automatique par e-mail vérifié suppose que Google certifie l'adresse (pré-hijacking classique documenté, parade complète = vérification d'e-mail à l'inscription).
