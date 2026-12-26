# BELLA — Tests réellement exécutés

Tous les résultats ci-dessous proviennent d'exécutions réelles sur la machine de développement (Windows, Node 26.13.1, PostgreSQL 16 dans Docker, Edge 159 headless), le **26 décembre 2026**. Aucun résultat n'est estimé ni simulé.

## 1. Synthèse des dernières exécutions

| Vérification | Commande | Résultat |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | Exit 0, aucune erreur |
| Build production | `npm run build` | Exit 0 (après correctifs) |
| Tests unitaires + intégration | `npm test` | **10 fichiers, 98 tests réussis** (73 unitaires + 25 intégration), 56,59 s |
| Parcours navigateur | `npm run test:e2e` | **9/9 scénarios réussis**, 32 captures, rapport `tests/e2e/artifacts/rapport.md` |
| Script d'installation | `node scripts/setup.mjs` | Exit 0 après correction Windows (`npm.cmd`), idempotent : `.env.local` conservé, migrations/seed rejoués sans doublon (2 users, 19 produits, 70 ingrédients) |
| Serveurs de test | ports 3000/3100/3200 | Aucun processus laissé en écoute après les tests |

Dernier rapport E2E : `tests/e2e/artifacts/rapport.json` (horodatage de l'exécution, navigateur, durée par scénario, erreurs console collectées).

## 2. Tests unitaires (73)

| Fichier | Nombre | Couverture |
|---|---|---|
| `tests/unit/cosmetic.test.ts` | 17 | Moteur `cosmetic-rules-v1` : déterminisme, pondération, sécurité (allergies, grossesse, parfum, interdits UE), INCI inconnue, catégories, rôles d'ingrédients |
| `tests/unit/crypto.test.ts` | 15 | AES-256-GCM (aller-retour, AAD erronée, altération), scrypt (hash/vérification), hachage IP/jeton, helpers |
| `tests/unit/food.test.ts` | 9 | Moteur `food-rules-v1` : Nutri-Score, NOVA, sucres, allergènes, alcool/grossesse, bornes |
| `tests/unit/inci.test.ts` | 7 | Découpage et normalisation des listes INCI, alias |
| `tests/unit/routine.test.ts` | 9 | Moteur `routine-rules-v1` : étapes matin/soir, SPF, grossesse, sensibilité, progressivité |
| `tests/unit/validation-ai.test.ts` | 16 | Schémas Zod et détection de sujets sensibles / repli de sécurité |

## 3. Tests d'intégration (25) — serveur réel `next start` sur le port 3100

Harnais : `tests/integration/global-setup.ts` démarre le serveur de production, attend `/api/health`, nettoie les données `@integration.bella.test`. Chaque fichier s'exécute séquentiellement ; les utilisateurs de test sont créés par l'API et supprimés en fin de suite.

### 3.1 `auth-profile.test.ts` — 12 tests réussis
- Pages/API non authentifiées protégées (dont `PUT /api/profile` → 401).
- Inscription, e-mail dupliqué, validations, politique de mot de passe.
- Connexion, mauvais mot de passe, déconnexion, `/api/auth/me`.
- Rate limiting (429) avec IP de test isolées.
- Profil : enregistrement, normalisation des allergies tenaces (chaîne `'Parfum, Nickel'`), consentements, historique, isolation entre utilisateurs.

### 3.2 `scans.test.ts` — 4 tests réussis
- Cosmétique : code-barres du catalogue seed, quota (4ᵉ requête → 429), INCI inconnue, code-barres inconnu 404.
- Alimentaire : Nutella réel Open Food Facts, cache local, 404 inconnu, 400 code invalide.
- Visage : consentement 403, validations, image EXIF/GPS supprimée, chiffrement sur disque (`raw.length === size_bytes`, pas de magie JPEG), téléchargement propriétaire, 404 pour un autre utilisateur, quota mensuel (2ᵉ → 429), suppression des fichiers + idempotence.

### 3.3 `account-billing-admin.test.ts` — 6 tests réussis
- Journal : upsert quotidien, validations, isolation.
- Rappels et notifications : lecture, PATCH (marquer comme lu).
- Cron : 401 sans jeton, 200 avec `Bearer CRON_SECRET`, notification créée, e-mail en outbox `skipped_not_configured`, déduplication à la seconde exécution.
- Tableau de bord : forme de la réponse, profil de peau présent.
- Facturation : flags `configured:false`, `testMode:false`, `webhookConfigured:false`, `pricesConfigured:false` ; checkout/portal/webhook → 503 ; méthode non autorisée → 405.
- Administration : 403 pour un membre, 200 pour l'admin, désactivation → sessions supprimées + login 403 + audit, réactivation.
- Export RGPD : format `bella-export-v1`, absence de secrets (hash, clés de stockage).
- Suppression du compte : mauvais mot de passe 401, mauvaise confirmation 400, succès → cascade en base et dossier de fichiers supprimé.

### 3.4 `assistant.test.ts` — 3 tests réussis (≈ 87 s à la première exécution)
- 400 sans profil, 403 sans consentement IA, validations.
- Réponse réelle du fournisseur local Ollama (`provider: 'ollama'`, `fallback: false`), persistance de la conversation et des messages, continuité avec `conversationId`.
- Détection d'urgence allergique (`urgence_allergique`), isolation inter-utilisateurs (404), suppression de conversation.

## 4. Parcours E2E (9/9) — Edge headless sur `next start`, port 3200

Fichier : `tests/e2e/run.ts` (`npm run test:e2e`). Chaque scénario utilise un contexte navigateur isolé ; `cleanupTestData()` supprime les comptes `@integration.bella.test`, les produits manuels préfixés `ITEST ` et les fichiers orphelins. Les `window.confirm` (admin, suppression de journal) sont acceptés par le pilote. Les erreurs console des bibliothèques (`INFO: Created TensorFlow Lite…`) et les 4xx attendus (quota 429, code inconnu 404, admin 403) sont collectées dans le rapport mais ne sont pas comptées comme erreurs applicatives.

| Scénario | Durée | Vérifications réelles |
|---|---|---|
| `public-landing-legal` | 4,4 s | Landing 200, en-têtes `X-Frame-Options: DENY`, `nosniff`, CSP, HSTS, pas de `X-Powered-By` ; titre et sections `#methode`, `#fonctionnalites`, `#confidentialite`, `#tarifs`, `#faq` ; liens `/register` et `/login` ; 4 pages légales 200 avec contenu et thème attendus ; `/dashboard` anonyme → redirection `/login` |
| `register-profile-routine` | 5,3 s | Inscription réelle (2 cases de consentement) → `/profile?bienvenue=1` ; sélection type/sensibilité/préoccupations/objectifs/préférences, champs texte, consentements ; « Enregistrer et générer ma routine » → `/routine` ; routine de 8 étapes avec Matin, Soir et SPF ; première étape cochée puis persistée après rechargement ; tableau de bord ; déconnexion puis `/dashboard` → `/login` |
| `scan-cosmetic` | 3,3 s | Code-barres 0787734079020 → fiche Paula's Choice, score, détail, reconnaissance, `cosmetic-rules-v1` ; INCI manuelle → reconnaissance 86 %, Niacinamide en atout, Mica dans le bloc « non reconnus » ouvert ; liste inconnue → « Analyse impossible » ; 4ᵉ analyse → message de quota (HTTP 429) |
| `scan-food` | 2,4 s | Bouton Nutella → fiche réelle Open Food Facts, source, `food-rules-v1`, décomposition ; code inconnu → message « introuvable » (404) ; second scan → « cache local » |
| `scan-face-mediapipe` | 4,1 s | Sans consentement : « Autorisez d'abord l'analyse de photos » ; avec consentement : import d'une image JPEG unie → MediaPipe WASM s'exécute dans Edge → « Aucun visage détecté », alerte « Photo non exploitable en l'état », bouton d'enregistrement absent/désactivé, aucun scan enregistré |
| `assistant-ia` | 16,7 s | Écran vide, question réelle envoyée, réponse réelle Ollama (186 caractères), fournisseur affiché, rechargement, réouverture depuis l'historique, réponse identique et question conservée |
| `tracking-journal-reminders` | 3,5 s | Journal : échelles confort/hydratation/stress, sommeil 7,5 h, symptôme « Tiraillements », note ; confirmation ; rechargement → note affichée et formulaire en mode « Entrée existante — modification » ; rappel « Routine du matin » activé → « Enregistré » → reste coché après rechargement |
| `settings-billing-admin-delete` | 10,3 s | Export RGPD téléchargé (1,6 Ko, `bella-export-v1`, profil présent, aucun secret) ; abonnement : « Paiements en ligne indisponibles sur cette installation », 0 bouton de souscription actif, aucun paiement possible ; admin : membre → « Accès administrateur requis » ; admin → tableau de bord, désactivation d'un compte cible, connexion refusée (« désactivé »), réactivation, `admin.user_update` visible dans l'audit ; suppression : confirmation mot de passe + `SUPPRIMER` → redirection `/?compte=supprime`, compte absent de la base, connexion 401 |
| `mobile-responsive` | 2,9 s | Viewport 390×844 (mobile, tactile, DPR 2) : landing sans débordement horizontal ; tableau de bord, bouton « Ouvrir le menu », lien « Ma routine », routine et scanner cosmétique sans débordement |

Captures : `tests/e2e/artifacts/01-landing-desktop.png` à `32-mobile-cosmetic.png` (32 fichiers), `export-e2e.json`, `rapport.md`, `rapport.json`.

### Corrections issues des passages E2E
- `profile/page.tsx` : l'alerte de bienvenue s'affiche désormais seulement lors d'une première visite (`fromWelcome && isNew`), et non à chaque retour sur le profil.
- Le test cosmétique ouvre le bloc repliable des ingrédients non reconnus avant de vérifier « Mica ».
- Le test alimentaire attend le titre du produit et « Décomposition du repère » (le libellé « Repère alimentaire » existe aussi dans l'état vide).
- Le test de rappel cible la carte par le champ d'heure et le bouton « Enregistrer » (sélecteur XPath stable).
- Les produits manuels créés par le test E2E sont préfixés `ITEST ` pour être nettoyés par `cleanupTestData()` ; les erreurs console `INFO:/WARNING:` de TFLite sont classées comme non applicatives.
- `scripts/setup.mjs` : lancement de `npm.cmd` via shell sous Windows (correction après échec réel de `db:migrate`).

## 5. Ce qui n'a PAS été testé

| Sujet | Raison | À faire pour valider |
|---|---|---|
| Paiements Stripe réels (checkout, portail, webhook) | Aucune clé/prix/webhook dans `.env.local` ; mode test uniquement | Fournir des clés `sk_test_`, prix et secret webhook de test, puis ajouter un test de bout en bout (Stripe CLI) |
| Fournisseurs IA Gemini et OpenAI | Gemini HTTP 503 lors des essais, pas de clé OpenAI | Tester avec une clé valide et vérifier `provider`/`model` |
| Précision du scan visage sur de vrais visages | Pas de jeu de photos annotées ni d'étude | Collecter des photos consenties et comparer les indices à des mesures de référence |
| Indicateurs faciaux côté serveur | Non revérifiés (seul l'indice global l'est) | Recette serveur ou signature des mesures si le modèle de menace l'exige |
| OCR Tesseract d'une étiquette réelle | Non couvert par l'E2E | Ajouter un scénario avec une photo d'étiquette INCI |
| Envoi réel d'e-mails (Resend) | Aucune clé Resend | Configurer `RESEND_API_KEY` et vérifier l'outbox |
| Mode démo facturation (`ALLOW_BILLING_DEMO=true`) | Désactivé par défaut | Activer uniquement en démo et tester |
| Pages `/catalog` et navigation complète sur mobile | Non couvertes par un scénario dédié | Ajouter un scénario E2E |
| Charge, montée en charge, multi-instances, navigateurs autres qu'Edge | Hors périmètre de cette itération | Tests de charge et matrice navigateurs |
| Accessibilité formelle (WCAG) | Non auditée avec un outil dédié | Audit axe/Lighthouse |
