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

## 2. Variables d'environnement (24)

| Variable | Rôle | Défaut / remarque |
|---|---|---|
| `DATABASE_URL` | Connexion PostgreSQL | `postgresql://bella:bella_dev_password@127.0.0.1:5433/bella` |
| `APP_URL` | URL publique sans slash final | `http://localhost:3000` ; https active le cookie `Secure` et HSTS en production |
| `AUTH_SECRET` | Secret d'authentification | aléatoire généré par `setup` |
| `DATA_ENCRYPTION_KEY` | Clé AES-256-GCM (32 octets hex) | aléatoire généré par `setup` ; **ne pas perdre** : sans elle, les photos chiffrées sont irrécupérables |
| `CRON_SECRET` | Jeton Bearer du cron | aléatoire généré par `setup` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Compte admin créé par le seed | à changer avant toute exposition |
| `AI_PROVIDER` | `auto` (défaut) \| `ollama` \| `gemini` \| `openai` | `auto` essaie Ollama puis Gemini puis OpenAI |
| `OLLAMA_BASE_URL` | Endpoint Ollama | `http://127.0.0.1:11434` |
| `OLLAMA_MODEL` | Modèle Ollama | `qwen2.5:3b` |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Fournisseur Gemini | vide ; défaut `gemini-flash-latest` |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL` | Fournisseur OpenAI-compatible | vide ; défaut `https://api.openai.com/v1`, `gpt-4o-mini` |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe (test uniquement) | vides → facturation désactivée |
| `STRIPE_PRICE_PLUS_MONTHLY`, `STRIPE_PRICE_PRO_MONTHLY` | Identifiants de prix | vides |
| `RESEND_API_KEY`, `EMAIL_FROM` | E-mails transactionnels | vide → outbox `skipped_not_configured` |
| `ALLOW_BILLING_DEMO` | Changement de plan simulé | `false` ; ne jamais activer en production |

`UPLOAD_DIR` (optionnel) permet de déplacer le stockage des photos (défaut `data/uploads`). `TEST_BASE_URL` et `E2E_BROWSER_PATH` ne servent qu'aux tests.

Variables lues par le harnais de test : `TEST_BASE_URL` (réutiliser un serveur déjà lancé au lieu de démarrer `next start`), `E2E_BROWSER_PATH` (chemin du navigateur Chromium/Edge).

## 3. Base de données et sauvegardes

- Conteneur `bella-db` défini dans `docker-compose.yml` (PostgreSQL 16, volume persistant).
- Migrations : `npm run db:migrate` (idempotent, table `schema_migrations`).
- Seed : `npm run db:seed` (idempotent, ne supprime rien).
- `npm run db:reset` est **destructif** et réservé au développement.
- Sauvegarde recommandée avant toute montée de version :
  ```bash
  docker exec bella-db pg_dump -U bella -d bella -F c -f /tmp/bella.dump
  docker cp bella-db:/tmp/bella.dump ./backup-bella.dump
  ```
- Sauvegarder ensemble la base **et** `data/uploads/` **et** la valeur de `DATA_ENCRYPTION_KEY` : les fichiers chiffrés sont inutilisables sans la clé, et les métadonnées (IV/tag) sont en base.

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

## 6. Limites connues en exploitation

- Stockage local non répliqué par défaut ; pas de KMS.
- Rate limiting en mémoire et confiance à `X-Forwarded-For` (à traiter avant exposition publique).
- Pas de rotation automatisée de `DATA_ENCRYPTION_KEY`.
- Les tests E2E nécessitent un navigateur Chromium/Edge installé (`E2E_BROWSER_PATH`).
- Le premier chargement du modèle MediaPipe dépend d'Internet (téléchargement initial) ; ensuite il est servi localement.
