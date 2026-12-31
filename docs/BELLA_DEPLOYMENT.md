# BELLA — Installation et déploiement

> Aucun déploiement en production n'a été effectué. Ce document décrit la procédure validée localement et la checklist à respecter avant toute mise en ligne.

## 1. Installation locale (validée)

Prérequis : Node.js ≥ 20 (testé avec 26.13.1), Docker Desktop, ports 5433 (PostgreSQL BELLA) et 3000 (application) libres, Internet pour le premier téléchargement du modèle MediaPipe.

```bash
cd BELLA
npm run setup
```

`scripts/setup.mjs` (idempotent, non destructif) :

1. vérifie Node.js ≥ 20 et installe les dépendances si `node_modules/next` est absent ;
2. crée `.env.local` depuis `.env.example` **uniquement s'il est absent**, avec `AUTH_SECRET`, `DATA_ENCRYPTION_KEY` et `CRON_SECRET` aléatoires, et vide les variables Stripe ;
3. démarre PostgreSQL via `docker compose up -d db` et attend `pg_isready` (75 s max) ;
4. applique `npm run db:migrate` puis `npm run db:seed` ;
5. copie les WASM MediaPipe et télécharge `public/models/face_landmarker.task` via `scripts/download-models.mjs`.

Options : `--skip-db` (base gérée autrement), `--skip-seed`, `--skip-models`. Un `.env.local` existant n'est jamais écrasé.

Puis :

```bash
npm run build
npm start            # http://localhost:3000
```

Alternative développement : `npm run dev`.

### Comptes seed
- Admin : `ADMIN_EMAIL` / `ADMIN_PASSWORD` (défaut `admin@bella.local` / `ChangezMoi!2026`).
- Démo : `demo@bella.local` / `DemoBELLA!2026`.
- Seed : 70 ingrédients, 19 produits Open Beauty Facts. Le compte démo et l'admin ne sont jamais supprimés par les tests.

## 2. Variables d'environnement (33)

| Variable | Rôle | Défaut / remarque |
|---|---|---|
| `DATABASE_URL` | Connexion PostgreSQL | `postgresql://bella:bella_dev_password@127.0.0.1:5433/bella` |
| `APP_URL` | URL publique sans slash final | `http://localhost:3000` ; https active le cookie `Secure` et HSTS en production |
| `AUTH_URL` | URL publique canonique du callback OAuth Google (sans slash final) | `http://localhost:3000` en local ; `https://<domaine-vercel>` en production. Prioritaire sur `APP_URL` pour construire `redirect_uri` et les redirections post-connexion |
| `AUTH_SECRET` | Secret d'authentification (≥ 32 caractères) | aléatoire généré par `setup` ; sert aussi à signer le cookie d'état OAuth (HMAC-SHA256) et à hacher les IP |
| `GOOGLE_CLIENT_ID` | Identifiant client OAuth 2.0 « Application Web » | vide par défaut ; à créer dans Google Cloud Console. Laisser vide (ou un placeholder) désactive Google proprement |
| `GOOGLE_CLIENT_SECRET` | Secret client OAuth 2.0 Google | vide par défaut ; **strictement serveur**, ne jamais préfixer `NEXT_PUBLIC_` ni committer |
| `DATA_ENCRYPTION_KEY` | Clé AES-256-GCM (32 octets hex) | aléatoire généré par `setup` ; **ne pas perdre** : sans elle, les photos chiffrées sont irrécupérables. Recommandée en production. Si elle est absente ou invalide, BELLA dérive une clé de secours de `AUTH_SECRET` (HKDF-SHA256) pour que les scans visage fonctionnent ; le déchiffrement essaie ensuite la clé dédiée puis la clé dérivée. Sans aucune des deux, l'enregistrement répond 503 (`encryption_not_configured`) |
| `CRON_SECRET` | Jeton Bearer du cron | aléatoire généré par `setup` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Compte admin créé par le seed | à changer avant toute exposition |
| `AI_PROVIDER` | `auto` (défaut) \| `ollama` \| `gemini` \| `openai` | `auto` essaie Ollama puis Gemini puis OpenAI |
| `OLLAMA_BASE_URL` | Endpoint Ollama | `http://127.0.0.1:11434` |
| `OLLAMA_MODEL` | Modèle Ollama | `qwen2.5:3b` |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Fournisseur Gemini | vide ; défaut `gemini-flash-latest` |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL` | Fournisseur OpenAI-compatible | vide ; défaut `https://api.openai.com/v1`, `gpt-4o-mini` |
| `OBF_BASE_URL` | Base de l'API Open Beauty Facts | `https://world.openbeautyfacts.org` (données ODbL 1.0) |
| `OBF_TIMEOUT_MS` | Délai maximal d'un appel OBF | `12000` ms ; les erreurs sont mises en cache temporairement |
| `OBF_CONTACT`, `OBF_USER_AGENT` | Contact de l'en-tête `User-Agent` OBF (ou en-tête complet) | `dev@bella.local` ; renseigner un vrai contact en production |
| `UPCITEMDB_CONTACT` | Contact de l'en-tête `User-Agent` UPCitemdb (nom de l'application + contact) | vide → repli `OBF_CONTACT`, puis `dev@bella.local` ; renseigner un vrai contact en production |
| `UPCITEMDB_TIMEOUT_MS` | Délai maximal d'un appel UPCitemdb | `10000` ms |
| `UPCITEMDB_BASE_URL`, `UPCITEMDB_USER_AGENT` | Optionnels : base de l'API d'essai UPCitemdb et en-tête complet | `https://api.upcitemdb.com/prod/trial` ; aucune clé API requise (essai gratuit, 100 requêtes/jour par IP) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe (test uniquement) | vides → facturation désactivée |
| `STRIPE_PRICE_PLUS_MONTHLY`, `STRIPE_PRICE_PRO_MONTHLY` | Identifiants de prix | vides |
| `RESEND_API_KEY`, `EMAIL_FROM` | E-mails transactionnels | vide → outbox `skipped_not_configured` |
| `ALLOW_BILLING_DEMO` | Changement de plan simulé | `false` ; ne jamais activer en production |

`UPLOAD_DIR` (optionnel) permet de déplacer le stockage des photos (défaut `data/uploads`). `TEST_BASE_URL` et `E2E_BROWSER_PATH` ne servent qu'aux tests.

Variables lues par le harnais de test : `TEST_BASE_URL` (réutiliser un serveur déjà lancé au lieu de démarrer `next start`), `E2E_BROWSER_PATH` (chemin du navigateur Chromium/Edge), et `GOOGLE_OAUTH_AUTHORIZE_URL`, `GOOGLE_OAUTH_TOKEN_URL`, `GOOGLE_OAUTH_JWKS_URL`, `GOOGLE_OAUTH_ISSUER` (points d'entrée du **faux fournisseur Google** utilisé par `npm test`). Ces quatre dernières variables sont injectées automatiquement par `tests/integration/global-setup.ts` quand le harnais démarre lui-même le serveur ; **ne jamais les définir en production** (les valeurs par défaut pointent sur les points d'entrée officiels de Google : `https://accounts.google.com/o/oauth2/v2/auth`, `https://oauth2.googleapis.com/token`, `https://www.googleapis.com/oauth2/v3/certs`, émetteurs `https://accounts.google.com` / `accounts.google.com`).

`npm run setup` ne modifie jamais un `.env.local` existant : sur une installation déjà en place, ajouter `AUTH_URL`, `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` (voir `.env.example`). `AUTH_SECRET` existant (généré aléatoirement par `setup`, 48 octets base64) est conservé.

## 3. Base de données et sauvegardes

- Conteneur `bella-db` défini dans `docker-compose.yml` (PostgreSQL 16, volume persistant).
- Migrations : `npm run db:migrate` (idempotent, table `schema_migrations`). La migration `002_open_beauty_facts.sql` est strictement additive : colonnes de provenance/statut sur `products` (19 produits seed passés en `data_status='partial'`), tables `obf_cache`, `obf_sync_runs`, `routine_products`, `product_feedback`. Elle a été appliquée sur la base locale `bella` (port 5433) après autorisation ; aucune migration destructive ni aucune donnée supprimée.
- Migration `003_google_oauth.sql` (strictement additive et idempotente, appliquée sur la base locale après autorisation explicite) : table `oauth_accounts` (liaison `user_id` → `users(id)` `ON DELETE CASCADE`, `provider='google'`, `provider_account_id`, `email`, `email_verified`, `name`, `avatar_url`, horodatages ; contraintes uniques `(provider, provider_account_id)` et `(user_id, provider)`). Aucun jeton d'accès ou de rafraîchissement Google n'est stocké. Un compte créé uniquement via Google porte le marqueur `users.password_hash = '!google-oauth'` (jamais un hash valide : `verifyPassword` le refuse toujours). La migration doit être appliquée (`npm run db:migrate`) sur toute base cible avant d'activer la connexion Google.
- Migration `004_face_scans_single_scan.sql` (appliquée en local puis sur Neon avant déploiement du code correspondant) : ajoute `files.enc_data bytea` (octets chiffrés des photos stockés en base, compatible avec le système de fichiers éphémère de Vercel ; la lecture retombe sur le disque pour d'anciens fichiers), déduplique d'éventuelles lignes `face_scans` par `user_id` (conserve la plus récente) et pose la contrainte unique `face_scans_user_id_unique (user_id)` utilisée par l'upsert `ON CONFLICT (user_id)` du scan visage. **À appliquer avant de déployer** : sans la contrainte, l'enregistrement d'un scan échoue.
- Migration `005_upcitemdb_cache.sql` (strictement additive et idempotente, appliquée en local puis sur Neon) : table `upcitemdb_cache` (clé `cache_key`, `query`, `status` limité à `hit`/`miss`, `http_status`, `payload` JSONB, `fetched_at`, `expires_at`, index sur `expires_at`). Seuls les produits identifiés (titre + marque uniquement, TTL 30 jours) et les absences valides (TTL 24 heures) y sont écrits ; **aucune erreur ni limite de débit n'est mise en cache**. **À appliquer avant de déployer** le code qui interroge UPCitemdb.
- Seed : `npm run db:seed` (idempotent, ne supprime rien).
- Open Beauty Facts : aucune clé API n'est requise ; l'API publique est soumise à des limites de débit (HTTP 429) gérées par le cache `obf_cache` et le respect de `Retry-After`. En cas d'indisponibilité, BELLA se replie sur le catalogue local sans bloquer les scans.
- UPCitemdb (essai gratuit, **strictement serveur**, dernier recours après le catalogue local et Open Beauty Facts) : aucune clé API n'est requise ; l'offre gratuite est limitée à **100 requêtes/jour par IP**. Seuls `title` et `brand` sont lus (jamais `description`, `images` ou `offers`) ; HTTP 429, `EXCEED_LIMIT`, `TOO_FAST`, timeout, erreur réseau ou JSON invalide renvoient une erreur 503 explicite (jamais « produit introuvable ») et ne sont jamais mis en cache. Les résultats positifs et absences valides sont mis en cache dans `upcitemdb_cache` pour préserver le quota ; renseigner `UPCITEMDB_CONTACT` (ou `OBF_CONTACT`) avec un vrai contact en production. En cas d'échec ou de limite atteinte, la saisie manuelle/photo INCI reste proposée.
- Obligations ODbL : conserver l'attribution « Open Beauty Facts » et l'URL source (déjà fait par BELLA), et partager à l'identique toute base dérivée redistribuée. Voir `/legal/sources`.
- `npm run db:reset` est **destructif** et réservé au développement.
- Sauvegarde recommandée avant toute montée de version :
  ```bash
  docker exec bella-db pg_dump -U bella -d bella -F c -f /tmp/bella.dump
  docker cp bella-db:/tmp/bella.dump ./backup-bella.dump
  ```
- Sauvegarder ensemble la base **et** la valeur de `DATA_ENCRYPTION_KEY` (et `AUTH_SECRET` si des fichiers ont été chiffrés avec la clé dérivée) : les photos chiffrées des nouveaux scans sont stockées dans `files.enc_data` avec leurs métadonnées (IV/tag) et sont inutilisables sans la clé. `data/uploads/` ne contient plus que d'éventuels fichiers hérités d'avant la migration `004`.

## 4. Checklist avant mise en production

### Sécurité
- [ ] Servir l'application derrière un reverse proxy HTTPS (nginx, Caddy, Traefik) qui termine TLS et **réécrit `X-Forwarded-For`** ; adapter `clientIp()` si nécessaire.
- [ ] `APP_URL` en `https://…` (cookie `Secure`, HSTS, CSP).
- [ ] Remplacer `ADMIN_PASSWORD`, `EMAIL_FROM`, `POSTGRES` par des secrets forts et uniques ; ne pas réutiliser les identifiants de démo.
- [ ] Supprimer ou désactiver le compte `demo@bella.local` et ne pas laisser le seed de démo tourner avec un mot de passe connu.
- [ ] `DATA_ENCRYPTION_KEY` stockée dans un gestionnaire de secrets, sauvegardée hors ligne ; prévoir une procédure de rotation (non automatisée).
- [ ] `ALLOW_BILLING_DEMO=false` ; Stripe configuré avec des clés de test d'abord, puis revue juridique avant tout passage live.
- [ ] Vérifier qu'aucune capture de recherche publique n'est présente dans le dossier déployé.
- [ ] Limiter l'accès à PostgreSQL au réseau interne ; sauvegardes chiffrées et testées en restauration.

### Facturation (Stripe test)
- [ ] Renseigner `STRIPE_SECRET_KEY=sk_test_…`, `STRIPE_PRICE_PLUS_MONTHLY`, `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_WEBHOOK_SECRET`.
- [ ] Configurer le webhook vers `https://<domaine>/api/billing/webhook` (événements d'abonnement, de facture et de paiement).
- [ ] Rejouer les parcours checkout, portail et webhook avec Stripe CLI avant de considérer les paiements comme opérationnels.
- [ ] Sans ces éléments, la page `/billing` doit continuer d'afficher honnêtement l'indisponibilité (comportement actuel testé).

### Assistant IA
- [ ] Option locale : installer Ollama et tirer le modèle (`ollama pull qwen2.5:3b`), prévoir ~2 Go de RAM disponible.
- [ ] Option distante : renseigner `GEMINI_API_KEY` ou `OPENAI_API_KEY`, vérifier la politique de confidentialité et le consentement IA.
- [ ] Vérifier qu'aucune clé n'apparaît dans les journaux ou les exports.

### Connexion Google OAuth 2.0
- [ ] Appliquer la migration `003_google_oauth.sql` (`npm run db:migrate`) sur la base cible.
- [ ] Appliquer la migration `004_face_scans_single_scan.sql` (`npm run db:migrate`) sur la base cible **avant** de déployer le code qui utilise `files.enc_data` et l'upsert `ON CONFLICT (user_id)`.
- [ ] Vérifier `GET /api/health` → `checks.encryptionAvailable === true` (idéalement `encryptionKeySource: "dedicated"` avec `DATA_ENCRYPTION_KEY` ; `"auth-secret"` = clé dérivée de `AUTH_SECRET`, `encryptionAvailable` reste vrai).
- [ ] Créer un client OAuth 2.0 « Application Web » dans Google Cloud Console (voir §6) et déclarer **exactement** les URI de redirection autorisés : `http://localhost:3000/api/auth/google/callback` (local) et `https://<domaine-vercel>/api/auth/google/callback` (production). Pas de slash final, pas de paramètre.
- [ ] Renseigner `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_URL` (et `APP_URL`) sur Vercel ; `AUTH_SECRET` identique ou distinct de la valeur locale (≥ 32 caractères, jamais commité).
- [ ] Vérifier `GET /api/health` → `checks.googleOAuthConfigured === true` et `checks.authSecretConfigured === true`.
- [ ] Rejouer un vrai parcours « Continuer avec Google » (nouveau compte puis compte existant), la déconnexion, la suppression d'un compte Google-only, et vérifier `/login?oauth=indisponible` quand les identifiants sont absents.
- [ ] Sans identifiants, le bouton reste affiché et redirige vers `/login?oauth=indisponible` avec un message clair (comportement voulu, vérifié en local).

### Recherche produit (Open Beauty Facts / UPCitemdb)
- [ ] Appliquer la migration `005_upcitemdb_cache.sql` (`npm run db:migrate`) sur la base cible **avant** de déployer le code qui interroge UPCitemdb.
- [ ] Renseigner `UPCITEMDB_CONTACT` (ou `OBF_CONTACT`) avec un vrai contact pour l'en-tête `User-Agent` ; ne jamais exposer UPCitemdb côté client (appels serveur uniquement, aucune clé API).
- [ ] Vérifier le quota d'essai gratuit (100 requêtes/jour par IP) et surveiller les 503 `rate_limited` ; la saisie manuelle/photo INCI reste le secours.
- [ ] Vérifier qu'aucune description, image ou offre UPCitemdb n'est enregistrée : seuls `title` et `brand` sont conservés, et l'INCI n'est enregistrée dans `products` qu'après photo/saisie et vérification par l'utilisateur.

### Tâches planifiées et e-mails
- [ ] Planifier un appel quotidien à `POST /api/cron/notifications` (ou GET) avec `Authorization: Bearer $CRON_SECRET` (cron, Task Scheduler, service de cron cloud).
- [ ] Configurer `RESEND_API_KEY` et `EMAIL_FROM` pour l'envoi réel ; sinon l'outbox reste en `skipped_not_configured` (aucun e-mail n'est envoyé).

### Exploitation
- [ ] `npm ci` (ou `npm install` verrouillé par `package-lock.json`) ; `npm run build` ; `npm start` géré par un superviseur (systemd, PM2, conteneur).
- [ ] Servir `public/models/face_landmarker.task` et `public/mediapipe/wasm/*` depuis le domaine (CSP déjà configurée pour `self` et jsDelivr).
- [ ] Volume persistant pour `data/uploads/` (ou stockage partagé chiffré en multi-instances). Le limiteur de débit en mémoire n'est pas partagé entre instances.
- [ ] Sonde de santé : `GET /api/health`.
- [ ] Journaux applicatifs sans données sensibles ; surveiller les erreurs `[ai] échec fournisseur`.
- [ ] `ALLOW_BILLING_DEMO=false`, pas de comptes de test `@integration.bella.test` en base.

## 5. Mise à jour et retour arrière

1. Sauvegarder base + uploads + clé.
2. Déployer le nouveau code, lancer `npm run db:migrate` (les migrations sont additives ; ne jamais supprimer de données).
3. Lancer `npm run build`, redémarrer.
4. Vérifier `/api/health`, `npm test` et `npm run test:e2e` sur un environnement de recette.
5. En cas de problème : restaurer le dump PostgreSQL et le dossier `data/uploads/` sauvegardés, puis redéployer la version précédente.

## 6. Déploiement Vercel et configuration Google OAuth 2.0

> **Aucun déploiement Vercel n'a été effectué** (ni CLI, ni projet lié, ni `.vercel/`). Cette section prépare l'envoi ultérieur : le code est prêt, les identifiants Google et les variables Vercel restent à renseigner par le titulaire des comptes. Aucune valeur secrète réelle ne figure dans le dépôt.

### 6.1 Créer les identifiants dans Google Cloud Console

1. Ouvrir [console.cloud.google.com](https://console.cloud.google.com) avec le compte Google propriétaire, créer un projet (ex. `bella-prod`) ou en sélectionner un.
2. **Google Auth Platform** (anciennement « Écran de consentement OAuth ») → *Get started* / *Branding* : renseigner le nom de l'application (« BELLA »), l'e-mail d'assistance et l'e-mail du développeur ; public visé : *External*.
3. *Audience* (Scopes) : laisser l'application en mode **Testing** avec les comptes autorisés pendant la recette, OU passer en **Production** après vérification. Scopes non sensibles utilisés : `openid`, `email`, `profile` (aucun accès Gmail, Drive, contacts ou autre API Google n'est demandé ; aucune vérification CASA n'est requise pour ces scopes de base).
4. *Clients* (Credentials) → **Créer un client** → type **Application Web** → nom ex. `BELLA Web`.
5. **URI de redirection autorisés** (AJOUTER LES DEUX) :
   - local : `http://localhost:3000/api/auth/google/callback`
   - Vercel : `https://<domaine-vercel>/api/auth/google/callback` (remplacer `<domaine-vercel>`, par ex. `bella.vercel.app` ou le domaine personnalisé ; sans slash final)
   - Ne pas déclarer d'URI « localhost » avec un autre port ni `127.0.0.1` sauf si `AUTH_URL`/`APP_URL` correspond exactement (le `redirect_uri` envoyé à Google est `${AUTH_URL}/api/auth/google/callback` et doit correspondre caractère pour caractère).
   - Origines JavaScript autorisées : facultatif (aucun script Google n'est chargé côté client ; le bouton est un lien serveur).
6. Cliquer sur **Créer** puis copier **Client ID** et **Client Secret** (le secret n'est affiché qu'à la création ; le stocker dans un gestionnaire de secrets). Le Client ID se termine par `.apps.googleusercontent.com`.
7. En mode *Testing*, ajouter les comptes Google de test dans *Audience → Test users* ; sinon Google refusera le consentement (`access_denied` → `/login?oauth=refus`).

### 6.2 Variables locales (`.env.local`, jamais commité)

```env
APP_URL=http://localhost:3000
AUTH_URL=http://localhost:3000
AUTH_SECRET=<secret aléatoire ≥ 32 caractères déjà généré par npm run setup ; ne pas le réécrire dans le dépôt>
GOOGLE_CLIENT_ID=<Client ID Google, se termine par .apps.googleusercontent.com>
GOOGLE_CLIENT_SECRET=<Client Secret Google>
DATABASE_URL=postgresql://...   # base PostgreSQL locale ou distante
DATA_ENCRYPTION_KEY=<64 caractères hexadécimaux>
CRON_SECRET=<secret aléatoire>
```

- `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` sont **vides** dans le `.env.local` livré : tant qu'ils le restent, `/api/auth/google/start` redirige vers `/login?oauth=indisponible` et `/api/health` indique `googleOAuthConfigured: false`. Aucun identifiant factice n'est utilisé.
- `AUTH_SECRET` du `.env.local` local a été généré par `setup.mjs` (48 octets aléatoires en base64, longueur 64) et n'est jamais affiché dans les journaux ni dans le dépôt.
- Après modification de `.env.local` : redémarrer `npm start` (ou `npm run dev`) et reconstruire si besoin (`npm run build`).

### 6.3 Variables à configurer sur Vercel (Project Settings → Environment Variables)

| Variable | Valeur à renseigner | Portée conseillée |
|---|---|---|
| `DATABASE_URL` | Chaîne de connexion PostgreSQL de production (Neon via Vercel > Storage : hôte `-pooler` et `?sslmode=require`, voir §6.5) ; y appliquer les migrations avec le garde-fou (`ALLOW_REMOTE_MIGRATE=1`) | Production (+ Preview si base dédiée) |
| `APP_URL` | `https://<domaine-vercel>` (sans slash final) | Production |
| `AUTH_URL` | `https://<domaine-vercel>` (identique à l'URI déclarée chez Google) | Production |
| `AUTH_SECRET` | Secret fort (≥ 32 caractères, ex. `openssl rand -base64 48` ; peut être la même valeur que `.env.local` ou une valeur distincte) | Production |
| `GOOGLE_CLIENT_ID` | Client ID créé au §6.1 | Production |
| `GOOGLE_CLIENT_SECRET` | Client Secret créé au §6.1 | Production |
| `DATA_ENCRYPTION_KEY` | 32 octets hexadécimaux (peut différer du local ; **ne pas perdre**). Si absente, une clé est dérivée de `AUTH_SECRET` (HKDF) : les scans fonctionnent quand même, mais définir une clé dédiée est recommandé pour ne pas dépendre de `AUTH_SECRET` | Production |
| `CRON_SECRET` | Secret aléatoire pour `/api/cron/notifications` | Production |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Compte admin de production (mot de passe fort) | Production |
| `AI_PROVIDER` (`auto`), `OLLAMA_BASE_URL`, `OLLAMA_MODEL` | Optionnel : Ollama n'est pas joignable depuis Vercel ; utiliser `gemini`/`openai` avec clé ou laisser `auto` sans fournisseur (503 propre) | Production |
| `GEMINI_API_KEY`, `GEMINI_MODEL` / `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL` | Selon le fournisseur choisi | Production |
| `OBF_BASE_URL`, `OBF_TIMEOUT_MS` | `https://world.openbeautyfacts.org`, `12000` (facultatif) | Production |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PLUS_MONTHLY`, `STRIPE_PRICE_PRO_MONTHLY` | Clés Stripe de test d'abord ; webhook `https://<domaine-vercel>/api/billing/webhook` | Production |
| `RESEND_API_KEY`, `EMAIL_FROM` | Selon configuration e-mail | Production |
| `ALLOW_BILLING_DEMO` | `false` | Production |

Notes Vercel :
- Ne **jamais** préfixer ces variables par `NEXT_PUBLIC_` (elles ne doivent pas être exposées au navigateur). `NEXT_PUBLIC_*` n'est pas utilisé pour Google.
- Les fichiers `.env.local` ne sont pas envoyés sur Vercel : les variables se saisissent dans l'onglet *Environment Variables* (ou via `vercel env add <NOM>`). Le dossier `.env*` (sauf `.env.example`) est ignoré par Git.
- Les *Preview Deployments* ont une URL différente à chaque déploiement : soit ajouter l'URL de preview aux URI autorisées Google (déconseillé), soit utiliser uniquement `AUTH_URL=https://<domaine-vercel>` en Production et ne pas tester Google OAuth sur les previews.
- Le stockage des photos (`data/uploads/`) est local au système de fichiers : sur Vercel (serverless, éphémère), les scans visage/photo ne sont pas persistants sans stockage objet externe (limite d'hébergement, voir §7).
- `npm run db:migrate` doit être exécuté contre la base de production (avec `DATABASE_URL` de production) avant la première mise en ligne, en incluant `003_google_oauth.sql`.
- Procédure d'envoi (quand elle sera autorisée) : `vercel link`, `vercel env add …` pour chaque variable, `vercel --prod` (ou import du dépôt GitHub `Safarahrah/bella` dans le tableau de bord Vercel). **Rien de tout cela n'a été exécuté.**
- Callbacks à vérifier après déploiement : `https://<domaine-vercel>/api/auth/google/start` → consentement Google → retour `https://<domaine-vercel>/api/auth/google/callback` → redirection interne ; penser aussi au callback local pour le développement.

### 6.4 Comportement en cas d'erreur

| Situation | Redirection | Message affiché sur `/login` |
|---|---|---|
| Identifiants Google absents ou placeholder | `/login?oauth=indisponible` | Google n'est pas configuré sur cette installation |
| Consentement refusé (`access_denied`) ou erreur fournisseur | `/login?oauth=refus` / `erreur` | Connexion Google annulée / échouée |
| Cookie d'état absent, altéré, expiré ou `state` différent | `/login?oauth=state` | Session de connexion Google expirée ou invalide |
| Compte désactivé | `/login?oauth=desactive` | Compte désactivé |
| E-mail Google non vérifié | `/login?oauth=email_non_verifie` | Adresse e-mail Google non vérifiée |
| Échange du code, jeton d'identité invalide, erreur interne | `/login?oauth=erreur` | Connexion Google échouée |

Aucun détail technique (code HTTP amont, jeton, secret) n'est placé dans l'URL ou renvoyé au navigateur.

### 6.5 Base PostgreSQL Neon pour la production (Vercel)

Constat (27/12/2026) : sur le déploiement Vercel `bella-blue-one.vercel.app`, le callback Google échouait avec `[google-oauth] erreur interne: DATABASE_URL manquant` — `.env.local` (base Docker locale `127.0.0.1:5433`) n'est jamais envoyé sur Vercel et `DATABASE_URL` n'était pas défini pour la Production. La connexion au démarrage (`/api/auth/google/start`) ne touche pas la base : seule la création de session (callback) échouait.

1. **Créer la base** : Vercel → projet BELLA → *Storage* → *Create Database* → **Neon** (région proche des utilisateurs, ex. Francfort/Paris), connecter au projet, portée **Production** (et Preview si base dédiée). Vercel injecte `DATABASE_URL` (hôte `-pooler`, `?sslmode=require`). Vérifier qu'elle existe bien pour *Production* : une URL distante sans `sslmode=require` est refusée par le garde-fou de migration.
2. **Deux URL** : l'application utilise l'URL poolée (`-pooler`) via `DATABASE_URL` ; la migration utilise de préférence l'URL **directe** (sans `-pooler`, fournie par Neon ou variable `DATABASE_URL_UNPOOLED`).
3. **Appliquer les migrations** (migrations uniquement, jamais `db:seed`, voir point 7), dans un terminal local, sans jamais écrire l'URL dans un fichier :

   ```powershell
   $env:DATABASE_URL = (Read-Host 'URL PostgreSQL Neon (directe, sans -pooler)' -MaskInput)  # PowerShell 7+ ; sinon : $env:DATABASE_URL = '<URL directe>'
   $env:ALLOW_REMOTE_MIGRATE = '1'
   npm run db:migrate
   Remove-Item Env:DATABASE_URL, Env:ALLOW_REMOTE_MIGRATE
   ```

   Garde-fou (`scripts/migrate.ts` + `src/lib/db-target.ts`) : n'affiche que le type de cible (jamais l'URL, l'hôte ni un identifiant) ; refuse une cible distante sans `ALLOW_REMOTE_MIGRATE=1` ; refuse `ALLOW_REMOTE_MIGRATE=1` si la cible effective est locale (`127.0.0.1`/`localhost`) ; refuse si `DATABASE_URL` ne provient pas de l'environnement (dotenv ne remplace jamais une variable existante, contrôle explicite) ou si SSL n'est pas demandé. Sortie attendue : `[migrate] cible distante (hors réseau local), SSL demandé, URL issue de l'environnement — OK`, puis `+ 001_init.sql appliquée`, `+ 002_open_beauty_facts.sql appliquée`, `+ 003_google_oauth.sql appliquée`, `+ 004_face_scans_single_scan.sql appliquée`, `+ 005_upcitemdb_cache.sql appliquée`, `Migrations terminées.`
4. **Redéployer** après ajout de `DATABASE_URL` : une variable ajoutée dans Vercel ne s'applique pas au déploiement existant (push sur `main` ou bouton *Redeploy*).
5. **Vérifier** : `GET https://<domaine-vercel>/api/health` → `200`, `checks.database: true`, `googleOAuthConfigured: true`, `authSecretConfigured: true`, `encryptionAvailable: true`, puis un vrai parcours « Continuer avec Google » (nouveau compte → `/profile?bienvenue=1`, déconnexion, reconnexion) et un enregistrement de scan visage (1 ligne dans `face_scans`, photo lisible via `/api/files/<id>`).
6. **SSL et pooling** : `pg@8.23.1` avec `Pool` (max 10 par instance) ; l'URL Neon contient `sslmode=require` (traité comme `verify-full` par `pg`) ; si une URL distante n'a ni `sslmode` ni `ssl`, `src/lib/db.ts` active TLS avec vérification du certificat (`buildPoolConfig`). `pool.on('error')` journalise seulement le message (sans URL).
7. **Ne pas lancer `npm run db:seed` sur la base Neon** : le seed actuel crée `demo@bella.local` avec le mot de passe public `DemoBELLA!2026` et un admin dont le mot de passe vient de `ADMIN_PASSWORD` (par défaut la valeur documentée du `.env.local` local). Après migrations seules, la connexion Google fonctionne (compte, abonnement Découverte, session, audit) mais le catalogue, les ingrédients et le compte admin restent à initialiser avec un seed de production dédié (sans compte démo, mot de passe admin fort fourni par l'environnement).

## 7. Limites connues en exploitation

- Les photos de scan visage sont chiffrées en base (`files.enc_data`), sans KMS ni rotation automatisée des clés. `data/uploads/` n'est plus utilisé que pour d'éventuels anciens fichiers.
- Rate limiting en mémoire et confiance à `X-Forwarded-For` (à traiter avant exposition publique).
- Pas de rotation automatisée de `DATA_ENCRYPTION_KEY`.
- Les tests E2E nécessitent un navigateur Chromium/Edge installé (`E2E_BROWSER_PATH`).
- Le premier chargement du modèle MediaPipe dépend d'Internet (téléchargement initial) ; ensuite il est servi localement.
- Open Beauty Facts : service public externe sans garantie de disponibilité ; le cache PostgreSQL et les erreurs mises en cache limitent l'impact. Les données sont collaboratives et peuvent être incomplètes ou erronées (complétude et champs manquants affichés).
- UPCitemdb : service tiers externe d'essai gratuit, limité à 100 requêtes/jour par IP et sans garantie de disponibilité ; une limite ou une panne renvoie 503 avec repli sur la saisie manuelle/photo INCI, jamais un faux « produit introuvable ». Seuls le titre et la marque sont utilisés ; le titre peut être imprécis et la composition n'est jamais déduite de la description.
- Les photos de la page d'accueil (`public/images/bella-portrait-1.jpg`, `bella-portrait-2.jpg`) sont servies localement, sans dépendance externe ; elles sont purement illustratives (aucun indice calculé dessus).
- Google OAuth 2.0 : le flux est testé avec un faux fournisseur local ; **un consentement Google réel et un callback sur un domaine Vercel réel n'ont pas encore été joués**. Les vérifications d'échange de code et de JWKS nécessitent un accès sortant HTTPS vers `oauth2.googleapis.com` et `www.googleapis.com` depuis le serveur. La liste blanche CSP n'a pas besoin d'inclure Google (aucun script Google côté client). Le limiteur de débit de `/api/auth/google/start` est en mémoire par instance.
- Comptes Google : les comptes créés uniquement via Google n'ont pas de mot de passe BELLA (pas encore de « définir un mot de passe ») ; la suppression de compte y utilise la confirmation renforcée `SUPPRIMER` sans mot de passe. Un compte e-mail existant dont l'adresse est vérifiée par Google est relié automatiquement au premier consentement (voir `BELLA_SECURITY.md` §9).
- Vercel : le stockage local des photos et le limiteur de débit en mémoire ne sont pas adaptés à un déploiement serverless multi-instances sans stockage partagé ; aucun déploiement n'a été effectué.
