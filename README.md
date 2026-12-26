# BELLA — plateforme indépendante de suivi et de compréhension de la peau

BELLA est une application web complète (frontend, API, base PostgreSQL, authentification, scans, assistant IA, suivi, facturation Stripe et administration). L'identité, les textes, le code et le design system sont originaux : aucun logo, aucune image, aucune police ni aucun contenu propriétaire d'un site tiers n'est réutilisé.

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
| `npm test` | 73 tests unitaires + 25 tests d'intégration (serveur `next start` auto-démarré sur le port 3100) |
| `npm run test:e2e` | 9 scénarios navigateur réels (Edge via `playwright-core`, serveur sur le port 3200, build préalable requis) |
| `npm run typecheck` | Vérification TypeScript |
| `npm run db:migrate` / `db:seed` / `db:reset` | Base de données (`reset` est destructif et réservé au développement) |
| `npm run models` | Copie des WASM MediaPipe et téléchargement du modèle de visage |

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

- **Assistant IA** : nécessite un fournisseur réel configuré (Ollama local, Gemini ou OpenAI-compatible). Sans fournisseur disponible, BELLA affiche explicitement une réponse de sécurité prédéfinie, jamais présentée comme une réponse d'IA.
- **Scan visage** : le modèle MediaPipe s'exécute dans le navigateur. Le serveur revérifie l'indice global et chiffre la photo, mais ne recalcule pas les indicateurs. La précision sur de vrais visages n'a pas été validée par une étude clinique.
- **Stripe** : le code est présent (checkout, portail, webhook signé) mais seuls les comportements « non configuré » ont été testés ; aucun paiement réel n'a été effectué.
- **Mode production** : voir la checklist de `docs/BELLA_DEPLOYMENT.md` (HTTPS, proxy de confiance, `X-Forwarded-For`, secrets, sauvegardes).
