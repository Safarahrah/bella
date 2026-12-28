# BELLA — plateforme indépendante de suivi et de compréhension de la peau

BELLA est une application web complète (frontend, API, base PostgreSQL, authentification, scans, catalogue cosmétique Open Beauty Facts, recommandations personnalisées vérifiées, assistant IA contextualisé, suivi, facturation Stripe et administration). L'identité, les textes, le code et le design system sont originaux ; les seules données tierces sont ouvertes et attribuées (Open Beauty Facts / Open Food Facts, licence ODbL 1.0).

> **Nouveautés 26–27/12/2026** : catalogue enrichi Open Beauty Facts (recherche nom / marque / catégorie / code-barres, fiche détaillée INCI, import contrôlé anti-doublon, signalements), recommandations personnalisées `reco-rules-v1` (exclusions absolues des allergènes déclarés, explications, ajout à la routine), visuels de scan 3D sur la page d'accueil, et **connexion / inscription Google OAuth 2.0** (« Continuer avec Google » sur `/login` et `/register`, sans second système de session). Détails : [`docs/BELLA_FEATURES.md`](docs/BELLA_FEATURES.md) §9, §14 et §15.

> **BELLA n'est pas un dispositif médical.** Les scores et indices sont des estimations de bien-être et de cosmétique, expliquées et déterministes. Ils ne remplacent jamais un avis médical.

## Démarrage rapide

Prérequis : Node.js ≥ 20, Docker Desktop (pour PostgreSQL 16), environ 1 Go d'espace disque pour les modèles navigateur.

```bash
npm run setup          # Node, .env.local (secrets aléatoires), PostgreSQL, migrations, seed, modèles MediaPipe
npm run build
npm start              # http://localhost:3000
```

`npm run setup` est idempotent et non destructif : un `.env.local` existant n'est jamais modifié, le seed ne supprime rien. Options : `--skip-db`, `--skip-seed`, `--skip-models`.

BELLA utilise sa propre base PostgreSQL : conteneur Docker `bella-db`, volume `bella_pgdata`, port local `5433` (pour ne pas entrer en conflit avec une autre instance PostgreSQL sur le port 5432).

Comptes de démonstration créés par le seed (développement uniquement) :

| Rôle | E-mail | Mot de passe |
|---|---|---|
| Administrateur | `admin@bella.local` (ou `ADMIN_EMAIL`) | `ChangezMoi!2026` (ou `ADMIN_PASSWORD`) |
| Démo | `demo@bella.local` | `DemoBELLA!2026` |

**Changez `ADMIN_PASSWORD` et `EMAIL_FROM` dans `.env.local` avant toute exposition.** La facturation Stripe est volontairement désactivée par défaut (clés vides après `npm run setup`).

## Scripts

| Commande | Rôle |
|---|---|
| `npm run dev` / `npm run build` / `npm start` | Développement, build de production, démarrage (port 3000) |
| `npm run setup` | Installation locale complète et idempotente |
| `npm test` | 129 tests unitaires + 51 tests d'intégration (soit 180 ; serveur `next start` auto-démarré sur le port 3100, faux fournisseur Google local pour les tests OAuth) |
| `npm run test:e2e` | 10 scénarios navigateur réels (Edge via `playwright-core`, serveur sur le port 3200, build préalable requis) |
| `npm run typecheck` | Vérification TypeScript |
| `npm run db:migrate` / `db:seed` / `db:reset` | Base de données (`reset` est destructif et réservé au développement) |
| `npm run models` | Copie des WASM MediaPipe et téléchargement du modèle de visage |

## Catalogue Open Beauty Facts, recommandations et IA

- **Catalogue** (`/catalog`, `/catalog/[id]`) : 19 produits seed Open Beauty Facts + saisies manuelles, recherche locale (nom, marque, code-barres, catégorie) et recherche étendue Open Beauty Facts (cache, priorisation peau/visage/corps/hygiène, jamais d'import automatique). L'import est contrôlé : détection de doublons (code-barres, identifiant source, nom + marque), fusion sans écrasement des champs vérifiés manuellement (`manual_fields`, `data_status='manual'`), provenance et date de synchronisation conservées. Une fiche sans INCI est importée en `missing_inci` : consultable, signalable, non analysable et refusée à la routine (422).
- **Recommandations** (`/api/recommendations`, panneaux dans le catalogue, le tableau de bord et la page routine) : moteur déterministe `reco-rules-v1` fondé sur le profil, la routine active, les produits ajoutés et les INCI réelles. Les allergènes et ingrédients à éviter déclarés sont exclus de façon absolue ; grossesse/allaitement, peau sensible, ingrédients interdits UE et solaires sans filtre UV reconnus sont écartés ; aucun doublon si l'étape est déjà couverte ; chaque proposition est expliquée et badgée « Recommandation vérifiée », jamais présentée comme médicalement nécessaire ni garantie hypoallergénique.
- **IA** : l'assistant reçoit un contexte produits réel (routine, produits ajoutés, recommandations vérifiées, INCI, allergies) et des règles anti-invention ; il signale les informations manquantes et ne recommande jamais un allergène déclaré.
- **Visuels** : les portraits fournis (`public/images/bella-portrait-1.jpg`, `bella-portrait-2.jpg`) remplacent les illustrations sur la page d'accueil (hero et section `#catalogue`), le tableau de bord et le scan visage, avec une surcouche de scannage 3D CSS/SVG purement illustrative (aucun indice calculé sur ces photos).
- **Variables** : `OBF_BASE_URL` (défaut `https://world.openbeautyfacts.org`) et `OBF_TIMEOUT_MS` (défaut `12000`). Migration `002_open_beauty_facts.sql` additive (colonnes de provenance, `obf_cache`, `obf_sync_runs`, `routine_products`, `product_feedback`).

## Connexion et inscription avec Google (OAuth 2.0)

L'authentification maison (sessions PostgreSQL + cookie `bella_session`) est conservée : Google est un **moyen de connexion supplémentaire**, pas un second système de session. Aucun paquet NextAuth/Auth.js n'est utilisé ; le flux OAuth 2.0 est natif (Authorization Code + PKCE S256 + `state`/`nonce` signés en HMAC-SHA256 avec `AUTH_SECRET`, vérification de l'`id_token` RS256 via le JWKS Google avec `jose`).

- **Routes** : `GET /api/auth/google/start` (redirection vers Google, cookie d'état `bella_oauth_state` HttpOnly/SameSite=Lax, 10 min) et `GET /api/auth/google/callback` (état, échange du code, `id_token` : `iss`, `aud`, `exp`, `nonce`, `email_verified`, `sub` ; puis session BELLA et redirection). Erreurs → `/login?oauth=…` (codes : `indisponible`, `refus`, `state`, `desactive`, `email_non_verifie`, `erreur`), jamais de détail sensible dans l'URL.
- **Comptes** : un premier consentement crée un compte (`users` sans mot de passe utilisable, `email_verified=true`, abonnement Découverte) et le relie dans `oauth_accounts` (migration additive `003_google_oauth.sql`, aucun jeton Google n'est stocké). Un consentement avec le même e-mail Google vérifié relie le compte existant sans écraser son nom ni son mot de passe. Un compte désactivé est refusé.
- **RGPD** : l'export `/api/account` inclut la liaison Google (sans jeton) ; un compte créé uniquement via Google peut être supprimé sans mot de passe (confirmation renforcée `SUPPRIMER` + session), un compte avec mot de passe exige toujours celui-ci.
- **Variables** (strictement côté serveur, jamais `NEXT_PUBLIC_`) : `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_URL` (URL publique canonique du callback), `AUTH_SECRET` (déjà généré par `npm run setup`). Sans identifiants, le bouton reste visible et explique que Google n'est pas configuré (`/login?oauth=indisponible`).
- **URI de redirection à déclarer dans Google Cloud Console** : `http://localhost:3000/api/auth/google/callback` (local) et `https://<domaine-vercel>/api/auth/google/callback` (production). Procédure détaillée : [`docs/BELLA_DEPLOYMENT.md`](docs/BELLA_DEPLOYMENT.md) §6.
- **État des tests** : flux complet validé contre un faux fournisseur Google local (JWKS, PKCE, signature, nonce, erreurs) ; **un vrai consentement Google n'a pas pu être joué** faute d'identifiants réels. Voir [`docs/BELLA_TESTS.md`](docs/BELLA_TESTS.md).

## Documentation

- [`docs/BELLA_AUDIT.md`](docs/BELLA_AUDIT.md) — audit initial et décisions d'originalité
- [`docs/BELLA_ARCHITECTURE.md`](docs/BELLA_ARCHITECTURE.md) — stack, schéma de base, API, arborescence
- [`docs/BELLA_FEATURES.md`](docs/BELLA_FEATURES.md) — fonctionnalités, moteurs de score et vérité terrain
- [`docs/BELLA_AI_MODELS.md`](docs/BELLA_AI_MODELS.md) — modèles et algorithmes : assistant, visage, cosmétique, alimentaire, routine
- [`docs/BELLA_SECURITY.md`](docs/BELLA_SECURITY.md) — sécurité, confidentialité, RGPD, limites connues
- [`docs/BELLA_TESTS.md`](docs/BELLA_TESTS.md) — tests réellement exécutés et résultats
- [`docs/BELLA_DEPLOYMENT.md`](docs/BELLA_DEPLOYMENT.md) — déploiement, exploitation, checklist production
- [`docs/BELLA_JOURNAL.md`](docs/BELLA_JOURNAL.md) — journal de projet par phases

Les captures de test E2E sont générées localement dans `tests/e2e/artifacts/` (ignoré par Git).

## Déploiement GitHub

Le dépôt est préparé pour être publié sur GitHub :

- `.gitignore` exclut `node_modules/`, `.next/`, les fichiers `.env*` (sauf `.env.example`), les uploads, les caches, les artefacts de test et les modèles téléchargés (`public/mediapipe/`, `public/models/face_landmarker.task`, recréés par `npm run setup`).
- `.env.example` ne contient aucun secret réel.
- Pour cloner et lancer :
  ```bash
  git clone https://github.com/Safarahrah/bella.git
  cd bella
  npm install
  npm run setup
  npm run build && npm start
  ```

## Avertissements et limites

- **Assistant IA** : nécessite un fournisseur réel configuré (Ollama local, Gemini ou OpenAI-compatible). En mode `auto`, Ollama local est essayé d'abord, puis Gemini/OpenAI s'ils sont configurés. Sans aucun fournisseur disponible, une question ordinaire reçoit une erreur 503 explicite (non comptabilisée) et les situations d'urgence affichent une réponse de sécurité prédéfinie clairement signalée, jamais présentée comme une réponse d'IA.
- **Scan visage** : le modèle MediaPipe s'exécute dans le navigateur. Le serveur revérifie l'indice global et chiffre la photo, mais ne recalcule pas les indicateurs. La précision sur de vrais visages n'a pas été validée par une étude clinique.
- **Stripe** : le code est présent (checkout, portail, webhook signé) mais seuls les comportements « non configuré » ont été testés ; aucun paiement réel n'a été effectué.
- **Open Beauty Facts** : base collaborative et externe, possiblement incomplète ou erronée (complétude et champs manquants affichés) ; le catalogue local ne contient que les 19 produits seed, les imports explicites et les saisies manuelles. Les tests d'intégration simulent les réponses OBF via le cache PostgreSQL pour être déterministes ; les appels réseau réels ne sont pas joués en E2E. Données sous licence ODbL 1.0 (attribution + partage à l'identique), voir `/legal/sources`.
- **Recommandations** : calculées par règles sur le catalogue local ; elles ne constituent pas un avis médical et ne garantissent jamais qu'un produit est sans risque ou hypoallergénique.
- **Connexion Google** : le flux OAuth 2.0 est couvert par des tests unitaires et d'intégration avec un fournisseur Google simulé ; l'affichage du bouton et le comportement « Google non configuré » ont été vérifiés sur un vrai serveur local. Un consentement Google réel, puis le callback sur un domaine Vercel réel, restent à valider après avoir renseigné `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` dans Google Cloud Console et Vercel. Un compte e-mail/mot de passe existant dont l'adresse est déjà vérifiée côté Google est relié automatiquement au premier consentement Google (le mot de passe reste valable).
- **Mode production** : voir la checklist de `docs/BELLA_DEPLOYMENT.md` (HTTPS, proxy de confiance, `X-Forwarded-For`, secrets, sauvegardes).
