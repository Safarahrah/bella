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

## État final

| Élément | État |
|---|---|
| Code applicatif | Complet et compilé (`next build` exit 0) |
| Base | Migrée + seed, propre (2 comptes seed, 19 produits, 70 ingrédients) |
| Tests automatisés | 98/98 (unitaires + intégration) et 9/9 E2E |
| Installation | `node scripts/setup.mjs` validé (idempotent) |
| Facturation Stripe | Désactivée par défaut, comportement « non configuré » testé, paiements réels non testés |
| Déploiement production | Non effectué (checklist dans `BELLA_DEPLOYMENT.md`) |
