# BELLA — Tests réellement exécutés

Tous les résultats ci-dessous proviennent d'exécutions réelles sur la machine de développement (Windows, Node 26.13.1, PostgreSQL 16 dans Docker, Edge headless), les **26 et 27 décembre 2026**. Aucun résultat n'est estimé ni simulé. Les tests Google OAuth utilisent un **faux fournisseur Google local** (clé RSA éphémère, JWKS, PKCE) : aucun appel réel à Google n'est effectué par la suite de tests.

## 1. Synthèse des dernières exécutions (27/12/2026, après intégration Open Beauty Facts, recommandations et connexion Google OAuth 2.0)

| Vérification | Commande | Résultat |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | Exit 0, aucune erreur |
| Build production | `npm run build` | Exit 0 |
| Tests unitaires + intégration | `npm test` | **15 fichiers, 180 tests réussis** (129 unitaires + 51 intégration), 165,05 s |
| Parcours navigateur | `npm run test:e2e` | **10/10 scénarios réussis** (dernier passage après OAuth : assistant 280 caractères via Ollama local ; export RGPD 1,6 Ko ; rapport et 38 captures générés dans `tests/e2e/artifacts/`, ignoré par Git puis purgé) |
| Google OAuth non configuré (serveur local réel sur port 3300, `.env.local` sans identifiants Google) | script de contrôle ponctuel | `checks.googleOAuthConfigured = false` ; `GET /api/auth/google/start` → 303 `http://localhost:3000/login?oauth=indisponible`, aucun cookie posé ; `GET /api/auth/google/callback?code=abc&state=def` → 303 même destination, aucun cookie ; `/login` et `/register` contiennent « Continuer avec Google » et le lien `/api/auth/google/start`, sans secret ; `/api/auth/me` → `user: null` |
| Base locale après tests | requête SQL de contrôle | migrations `001`, `002`, `003` appliquées ; 4 comptes (`admin@bella.local`, `demo@bella.local`, `rh.safa88@gmail.com`, `ayetkaabi@hotmail.com`), `oauth_accounts` = 0, aucun compte `@integration.bella.test`, 19 produits OBF, 0 signalement, 0 produit de routine, 0 cache OBF |
| Serveurs de test | ports 3000/3100/3200/3300 | Aucun processus laissé en écoute après les tests |

Références précédentes : 26/12/2026 avant OBF : 98 tests (73 unitaires + 25 intégration) et 9/9 E2E ; 27/12/2026 après OBF (avant OAuth) : 13 fichiers, 144 tests (109 unitaires + 35 intégration) et 10/10 E2E. Les nouveaux tests s'ajoutent sans régression.

Chaque exécution E2E écrit son rapport dans `tests/e2e/artifacts/` (`rapport.md`, `rapport.json` avec horodatage, navigateur, durée par scénario et erreurs console collectées). Ce dossier est ignoré par Git et a été purgé après la recette de livraison ; il est régénéré par `npm run test:e2e`.

## 2. Tests unitaires (129)

| Fichier | Nombre | Couverture |
|---|---|---|
| `tests/unit/cosmetic.test.ts` | 17 | Moteur `cosmetic-rules-v1` : déterminisme, pondération, sécurité (allergies, grossesse, parfum, interdits UE), INCI inconnue, catégories, rôles d'ingrédients |
| `tests/unit/crypto.test.ts` | 15 | AES-256-GCM (aller-retour, AAD erronée, altération), scrypt (hash/vérification), hachage IP/jeton, helpers |
| `tests/unit/food.test.ts` | 9 | Moteur `food-rules-v1` : Nutri-Score, NOVA, sucres, allergènes, alcool/grossesse, bornes |
| `tests/unit/inci.test.ts` | 7 | Découpage et normalisation des listes INCI, alias |
| `tests/unit/routine.test.ts` | 9 | Moteur `routine-rules-v1` : étapes matin/soir, SPF, grossesse, sensibilité, progressivité |
| `tests/unit/validation-ai.test.ts` | 16 | Schémas Zod et détection de sujets sensibles / repli de sécurité |
| `tests/unit/obf.test.ts` | 17 | Open Beauty Facts : mapping OBF → produit BELLA, catégories et priorisation peau/visage/corps/hygiène, déduplication, cache (fiches, recherches 24 h), 404 → `not_found`, 429 + `Retry-After`, timeout, erreur réseau, JSON invalide, HTTP 5xx, code invalide, fusion sans écrasement des champs protégés (`manual_fields`, `data_status='manual'`), doublons (code-barres, `source_id`, nom + marque, variantes), champs manquants, messages d'erreur |
| `tests/unit/recommendations.test.ts` | 19 | `findDeclaredConflicts` (allergènes, ingrédients à éviter, casse/accents/pourcentage, `displayName`, parfum), exclusions absolues, grossesse/allaitement, peau sensible, solaire avec filtre UV reconnu uniquement, routine complète sans doublon, produits ajoutés à la routine, optionnels (`maxOptional`, `short_routine`), fiches incomplètes non analysables, explications avec actifs, disclaimers sans promesse « sans risque », contexte IA |
| `tests/unit/google-oauth-state.test.ts` | 20 | État OAuth signé (HMAC) : aller-retour, mauvais secret, altération du contenu/de la signature, structure invalide, expiration, champs manquants/incohérents, `redirectUri` non http(s), normalisation de `next` ; `safeNextPath` (chemins internes acceptés ; URL absolues, `//`, backslashes, schémas, routes `/api`, `/login`, `/register`, caractères de contrôle et chaînes > 300 refusés) ; `normalizeBaseUrl` ; PKCE S256 (vecteur RFC 7636) ; `verifyGoogleIdToken` avec JWKS RS256 local : identité normalisée, mauvaise clé de signature, `aud`/`iss`/`exp`/`nonce`/`sub` invalides, `alg none` et `HS256` refusés, e-mail invalide ou `email_verified` faux/non booléen → `email_unverified`, nom de repli et avatar non HTTPS ignoré, configuration absente/placeholder/`AUTH_SECRET` court → `null` |

## 3. Tests d'intégration (51) — serveur réel `next start` sur le port 3100

Harnais : `tests/integration/global-setup.ts` démarre le serveur de production, attend `/api/health`, nettoie les données `@integration.bella.test`. Chaque fichier s'exécute séquentiellement ; les utilisateurs de test sont créés par l'API et supprimés en fin de suite. Depuis OAuth, quand le harnais démarre lui-même le serveur, il démarre d'abord le **faux Google local** (`tests/helpers/mock-google.ts`) et injecte `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OAUTH_AUTHORIZE_URL`, `GOOGLE_OAUTH_TOKEN_URL`, `GOOGLE_OAUTH_JWKS_URL`, `GOOGLE_OAUTH_ISSUER` et `AUTH_URL` ; `tests/.tmp/mock-google.json` (ignoré par Git) transmet l'URL et les identifiants factices aux tests. Si un serveur externe est réutilisé (`TEST_BASE_URL`), ces tests sont ignorés (`describe.skip`).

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

### 3.5 `products-obf.test.ts` — 10 tests réussis (27/12/2026)
- **Catalogue et recherche** : 401 sans session ; `GET /api/products` local (19 produits seed, compatibilité sans pagination) ; recherche par nom (« Paula »), code-barres (`0787734079020` → 1 résultat), marque (« CeraVe »), filtre catégorie (`cleanser`) ; produit inexistant → liste vide honnête ; pagination sans chevauchement ; `scope=obf` sans critère → liste vide et invite (aucun appel réseau).
- **Fiche détaillée** : 400 UUID invalide, 404 inconnu, 401 sans session ; contenu `product` (source, `sourceLabel`, `hasInci`, INCI, URL OBF, champs manquants) et `analysis` (`cosmetic-rules-v1`, score, sous-scores, ingrédients reconnus, drapeaux) ; `inRoutine`, `routineEligible`, `hasProfile`, `licenseNote` ODbL, disclaimer ; sans profil → `hasProfile: false` ; saisie manuelle → licence « saisie localement ».
- **Import contrôlé** : fiche OBF injectée dans le cache PostgreSQL → `POST /api/products/lookup` → `imported: true`, fiche créée avec source, `source_id`, `last_synced_at`, catégorie, complétude ; journal `obf_sync_runs` (`mode: barcode`, `status: success`, `imported: 1`) ; second lookup → réponse locale immédiate, aucun doublon, aucune nouvelle ligne de synchronisation ; champ `name` protégé (`manual_fields`) et INCI vidée → fusion : nom conservé, INCI reconstituée depuis OBF, `updated: 1`, `skippedFields` contient `name` ; fiche consultable dans le catalogue local.
- **Fiche incomplète** : fiche OBF sans INCI → `incomplete: true`, `data_status: missing_inci`, `inci_text` vide, notice explicite ; fiche : `hasInci: false`, `analysis: null`, `routineEligible: false` (motif INCI manquante), champ manquant `inci_text` ; ajout à la routine → 422 ; recherche → score/grade/sous-scores `null` ; signalement `missing_inci` accepté (201).
- **Erreurs API** : 429 en cache → 503 avec message clair, aucune fiche créée ; validations 400 (code invalide, corps vide) ; code absent `0000000000000` → 404 (aucune fiche créée) ou 503 si l'API réelle est indisponible.
- **Signalements et RGPD** : création (201), validation 400 (type inconnu, message > 1000), 404 produit inconnu, 400 UUID, 401 sans session ; lecture limitée à l'auteur (B ne voit pas les signalements de A) ; export RGPD de A contient ses 2 signalements (`productFeedback`), pas ceux de B, et réciproquement.
- **Produits de routine** : ajout (201, `item`, `warnings`, `notice`), ré-ajout idempotent (201, période mise à jour, une seule ligne en base), `PATCH` (200), `GET /api/routine/products` et `GET /api/routine` (`products`), fiche (`inRoutine`), isolation entre utilisateurs (B ne peut pas retirer le produit de A → 404), validations 400 (UUID, période), 404 produit inconnu, export RGPD (`routineProducts` avec `product_name`), retrait (200 puis 404, `inRoutine` null).
- **Recommandations** : 400 sans profil ; profils sec vs gras → contenus, `engineVersion: reco-rules-v1`, `checkedCount ≥ 19`, badges « Recommandation vérifiée », raisons (score d'adéquation), `subscores`, disclaimer non médical sans « sans risque »/« hypoallergénique », `aiNote` ; une seule proposition par étape, étapes essentielles couvertes ou listées dans `gaps` ; solaire uniquement avec filtre UV reconnu dans l'INCI ; signatures différentes selon le profil ; `maxOptional=0` → aucun optionnel.
- **Allergènes déclarés** : profil allergique « Linalool, Parfum » → produits parfumés écartés (`kind: allergen`, raison « Allergène déclaré »), aucun produit recommandé ne contient de marqueur de parfum dans son INCI (vérifié en base) ; ingrédients à éviter « Salicylic Acid, acide salicylique » → exclusion (`kind: avoid`, raison « Ingrédient à éviter »), aucun produit recommandé ne contient `salicylic acid`.
- **Routine complète** : ajout de nettoyant + hydratant (matin et soir) + solaire (matin) → `routineComplete: true`, `recommendations: []`, `gaps: []`, résumé « couvre déjà les étapes essentielles », `coverage.am` / `coverage.pm` corrects, `alreadyInRoutineIds` contient les 3 produits.

### 3.6 `google-oauth.test.ts` — 16 tests réussis (27/12/2026, faux fournisseur Google)

- **Démarrage du flux** (2 tests) : `GET /api/auth/google/start` → 302 vers le faux Google avec `client_id`, `redirect_uri` = `${AUTH_URL}/api/auth/google/callback`, `response_type=code`, `scope=openid email profile`, `prompt=select_account`, `state`/`nonce` (≥ 32 car.), `code_challenge` S256 = SHA-256 du `code_verifier` signé ; le secret client n'apparaît jamais dans l'URL ; cookie `bella_oauth_state` HttpOnly, SameSite=Lax, Path=/, Max-Age=600, `Cache-Control: no-store`, pas de cookie de session ; `next` interne conservé, `next` externe (`https://evil.example`, `//evil.example`, `/\evil.example`, `javascript:`) neutralisé en `/dashboard`.
- **Création de compte et session** (1 test) : consentement → 303 `/profile?bienvenue=1`, cookie `bella_session` (HttpOnly, SameSite=Lax, Path=/) et cookie d'état effacé ; en base : `users.password_hash='!google-oauth'`, `email_verified=true`, `terms_accepted_at`/`last_login_at` renseignés, `oauth_accounts` (provider google, sub, e-mail, avatar), abonnement `free/active` ; audit `auth.register` (`provider:'google'`, `newAccount:true`) sans jeton ; session stockée hachée SHA-256 ; `/api/auth/me` (`hasPassword:false`, `oauthProviders:['google']`, sans `password_hash`) ; `/dashboard` et `/settings` en 200 HTML avec session, `/dashboard` anonyme → redirection `/login`, `/login` et `/register` publics en 200 ; export RGPD avec `oauthAccounts`, sans jeton ni secret ; déconnexion → session supprimée, cookie effacé, `/api/auth/me` `user:null`, `/dashboard` → `/login`.
- **Liaison à un compte e-mail existant** (1 test) : compte créé par mot de passe puis consentement Google avec le même e-mail (casse différente) → même `id`, e-mail/nom/mot de passe conservés, liaison `oauth_accounts` créée, audit `auth.login` Google (pas de `auth.register`), `/api/auth/me` `hasPassword:true`, connexion mot de passe toujours valide (et mauvais mot de passe → 401).
- **Reconnexion par `sub`** (1 test) : deuxième consentement avec le même `sub` et un e-mail Google modifié → même compte, e-mail BELLA inchangé, `oauth_accounts.email`/`name` mis à jour, une seule liaison, destination `next` (`/routine?jour=1`) respectée.
- **Validations de sécurité du callback** (7 tests) : e-mail non vérifié → `/login?oauth=email_non_verifie`, aucun compte ni session ; `state` altéré/absent ou cookie absent/falsifié/signé avec un autre secret/expiré → `/login?oauth=state` sans aucun échange de code ; `access_denied` → `refus`, autre erreur fournisseur → `erreur` ; code inconnu, échec HTTP 400 du token, code rejoué → `erreur` sans session ni doublon de compte ; `id_token` avec `nonce`/`aud`/`iss`/`exp` invalides → `erreur` sans compte créé ; compte désactivé → session existante invalidée (`/api/auth/me` `user:null`, `/dashboard` → `/login`) et nouvelle connexion → `/login?oauth=desactive` + audit `auth.login_failed` (`reason:'disabled'`).
- **Suppression et non-régression** (2 tests) : compte Google-only → suppression avec `{ confirm: 'SUPPRIMER' }` sans mot de passe (200), origine étrangère refusée (403, CSRF), mauvaise confirmation refusée (400), puis utilisateur/liaison/sessions supprimés et cookie de session effacé ; compte avec mot de passe relié à Google → suppression sans mot de passe ou avec mauvais mot de passe refusée (401), suppression avec le bon mot de passe acceptée (200) et liaison supprimée en cascade.
- **Configuration exposée** (1 test) : `GET /api/health` → `googleOAuthConfigured: true`, `authSecretConfigured: true`, sans exposer `client_id` ni `client_secret`.

## 4. Parcours E2E (10/10) — Edge headless sur `next start`, port 3200

Fichier : `tests/e2e/run.ts` (`npm run test:e2e`). Chaque scénario utilise un contexte navigateur isolé ; `cleanupTestData()` supprime les comptes `@integration.bella.test`, les produits manuels préfixés `ITEST ` et les fichiers orphelins. Les `window.confirm` (admin, suppression de journal) sont acceptés par le pilote. Les erreurs console des bibliothèques (`INFO: Created TensorFlow Lite…`) et les 4xx attendus (quota 429, code inconnu 404, admin 403) sont collectées dans le rapport mais ne sont pas comptées comme erreurs applicatives.

| Scénario | Durée | Vérifications réelles |
|---|---|---|
| `public-landing-legal` | 6,5 s | Landing 200, en-têtes `X-Frame-Options: DENY`, `nosniff`, CSP, HSTS, pas de `X-Powered-By` ; titre et sections `#methode`, `#fonctionnalites`, `#confidentialite`, `#tarifs`, `#faq` ; liens `/register` et `/login` ; 4 pages légales 200 avec contenu et thème attendus ; `/dashboard` anonyme → redirection `/login` |
| `register-profile-routine` | 9,9 s | Inscription réelle (2 cases de consentement) → `/profile?bienvenue=1` ; sélection type/sensibilité/préoccupations/objectifs/préférences, champs texte, consentements ; « Enregistrer et générer ma routine » → `/routine` ; routine de 8 étapes avec Matin, Soir et SPF ; première étape cochée puis persistée après rechargement ; tableau de bord ; déconnexion puis `/dashboard` → `/login` |
| `scan-cosmetic` | 4,2 s | Code-barres 0787734079020 → fiche Paula's Choice, score, détail, reconnaissance, `cosmetic-rules-v1` ; INCI manuelle → reconnaissance 86 %, Niacinamide en atout, Mica dans le bloc « non reconnus » ouvert ; liste inconnue → « Analyse impossible » ; 4ᵉ analyse → message de quota (HTTP 429) |
| `scan-food` | 3,1 s | Bouton Nutella → fiche réelle Open Food Facts, source, `food-rules-v1`, décomposition ; code inconnu → message « introuvable » (404) ; second scan → « cache local » |
| `scan-face-mediapipe` | 4,8 s | Sans consentement : « Autorisez d'abord l'analyse de photos » ; avec consentement : import d'une image JPEG unie → MediaPipe WASM s'exécute dans Edge → « Aucun visage détecté », alerte « Photo non exploitable en l'état », bouton d'enregistrement absent/désactivé, aucun scan enregistré |
| `assistant-ia` | 24,5 s | Écran vide, question réelle envoyée (avec contexte produits réel enrichi), réponse réelle Ollama locale (229 caractères), fournisseur affiché (`Ollama (local) - qwen2.5:3b`), rechargement, réouverture depuis l'historique, réponse identique et question conservée. Le test accepte tout fournisseur réel affiché (Ollama, Gemini, OpenAI) et trace celui qui a répondu |
| `tracking-journal-reminders` | 4,0 s | Journal : échelles confort/hydratation/stress, sommeil 7,5 h, symptôme « Tiraillements », note ; confirmation ; rechargement → note affichée et formulaire en mode « Entrée existante — modification » ; rappel « Routine du matin » activé → « Enregistré » → reste coché après rechargement |
| `settings-billing-admin-delete` | 11,9 s | Export RGPD téléchargé (1,6 Ko, `bella-export-v1`, profil présent, aucun secret) ; abonnement : « Paiements en ligne indisponibles sur cette installation », 0 bouton de souscription actif, aucun paiement possible ; admin : membre → « Accès administrateur requis » ; admin → tableau de bord, désactivation d'un compte cible, connexion refusée (« désactivé »), réactivation, `admin.user_update` visible dans l'audit ; suppression : confirmation mot de passe + `SUPPRIMER` → redirection `/?compte=supprime`, compte absent de la base, connexion 401 |
| `mobile-responsive` | 4,8 s | Viewport 390×844 (mobile, tactile, DPR 2) : landing sans débordement horizontal ; tableau de bord, bouton « Ouvrir le menu », lien « Ma routine », routine et scanner cosmétique sans débordement |
| `catalog-recommendations-routine` | 9,2 s | Catalogue local (cartes chargées) ; recherche « Paula » → 1 produit ; recherche par code-barres `0787734079020` → fiche produit (URL `/catalog/<uuid>`) ; fiche : « Compatibilité indicative », « Liste INCI complète », « Provenance & fraîcheur », `Source : Open Beauty Facts`, « Score d’adéquation » visible sous l'anneau, `cosmetic-rules-v1`, mention ODbL ; signalement `missing_photo` envoyé puis affiché dans « Vos signalements sur cette fiche » ; « Ajouter à ma routine » → « Dans votre routine » ; routine générée via l'API puis page routine : section « Produits ajoutés à ma routine » avec le produit et le bouton « Retirer », panneau `#recommandations` cohérent avec l'API (`alreadyInRoutineIds` contient le produit ; résultat de la passe : 0 proposition, 3 produits écartés, « Aucun produit à ajouter »). Aucun appel réseau OBF nécessaire. |

Captures : `tests/e2e/artifacts/01-landing-desktop.png` à `38-routine-product-recos.png` (38 fichiers PNG), avec `export-e2e.json`, `rapport.md` et `rapport.json`, générés à chaque exécution dans ce dossier ignoré par Git (purgé après la recette finale).

Mise à jour 27/12/2026 : `public-landing-legal` vérifie en plus que les deux portraits (`/images/bella-portrait-1.jpg` chargé avec `naturalWidth > 0`, `/images/bella-portrait-2.jpg` présent) et la section `#catalogue` figurent sur la page d'accueil.

Dernier passage E2E après ajout de la connexion Google (27/12/2026) : **10/10** — `public-landing-legal` 8,7 s, `register-profile-routine` 9,0 s, `scan-cosmetic` 3,8 s, `scan-food` 3,4 s, `scan-face-mediapipe` 6,1 s, `assistant-ia` 35,6 s (Ollama local, 280 caractères), `tracking-journal-reminders` 5,5 s, `settings-billing-admin-delete` 12,5 s (export 1,6 Ko), `mobile-responsive` 4,7 s, `catalog-recommendations-routine` 9,7 s. Aucune régression due au bouton Google (les boutons/lien de connexion classiques restent accessibles ; le lien Google a le rôle `link`, pas `button`).

### Corrections issues des passages E2E
- `profile/page.tsx` : l'alerte de bienvenue s'affiche désormais seulement lors d'une première visite (`fromWelcome && isNew`), et non à chaque retour sur le profil.
- Le test cosmétique ouvre le bloc repliable des ingrédients non reconnus avant de vérifier « Mica ».
- Le test alimentaire attend le titre du produit et « Décomposition du repère » (le libellé « Repère alimentaire » existe aussi dans l'état vide).
- Le test de rappel cible la carte par le champ d'heure et le bouton « Enregistrer » (sélecteur XPath stable).
- Les produits manuels créés par le test E2E sont préfixés `ITEST ` pour être nettoyés par `cleanupTestData()` ; les erreurs console `INFO:/WARNING:` de TFLite sont classées comme non applicatives.
- `scripts/setup.mjs` : lancement de `npm.cmd` via shell sous Windows (correction après échec réel de `db:migrate`).
- Fiche produit : le libellé « Score d’adéquation » est désormais rendu visible sous l'anneau de score (il n'existait qu'en `aria-label`) ; le scénario `catalog-recommendations-routine` le vérifie dans le texte de la page.
- Scénario `catalog-recommendations-routine` : génère la routine via l'API avant d'ouvrir `/routine` (la section « Produits ajoutés à ma routine » n'existe que dans le cadre d'une routine générée).
- Nettoyage des tests : les signalements des utilisateurs de test sont supprimés avant les comptes (sinon la FK `ON DELETE SET NULL` laissait une ligne orpheline à chaque exécution).

## 5. Ce qui n'a PAS été testé

| Sujet | Raison | À faire pour valider |
|---|---|---|
| **Consentement Google réel** (écran Google, vrai JWKS, callback sur domaine public) | `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` absents de `.env.local` ; aucun déploiement Vercel. Le flux complet (redirections, PKCE, échange du code, `id_token` RS256, création/liaison, session, erreurs) est validé contre le faux fournisseur local, et le comportement « Google non configuré » sur un vrai serveur local | Créer un client OAuth « Application Web » (voir `BELLA_DEPLOYMENT.md` §6), renseigner les variables en local puis sur Vercel, et rejouer : nouveau compte, compte existant, refus, déconnexion, suppression, avec les Redirect URIs local et Vercel déclarés |
| Callback OAuth derrière un proxy HTTPS / Vercel | Aucun déploiement ; attribut `Secure` du cookie d'état et `X-Forwarded-*` non exercés en réel | Vérifier après déploiement que `Set-Cookie` contient `Secure` et que `redirect_uri` vaut `https://<domaine>/api/auth/google/callback` |
| Paiements Stripe réels (checkout, portail, webhook) | Aucune clé/prix/webhook dans `.env.local` ; mode test uniquement | Fournir des clés `sk_test_`, prix et secret webhook de test, puis ajouter un test de bout en bout (Stripe CLI) |
| Fournisseurs IA Gemini et OpenAI | Gemini : repli automatique exercé une fois en E2E (provider `gemini`, réponse tronquée → budget de sortie porté à 2048, non rejoué depuis) ; OpenAI sans clé | Tester Gemini après le réglage du budget et OpenAI avec une clé valide, vérifier `provider`/`model` et la complétude de la réponse |
| Précision du scan visage sur de vrais visages | Pas de jeu de photos annotées ni d'étude | Collecter des photos consenties et comparer les indices à des mesures de référence |
| Indicateurs faciaux côté serveur | Non revérifiés (seul l'indice global l'est) | Recette serveur ou signature des mesures si le modèle de menace l'exige |
| OCR Tesseract d'une étiquette réelle | Non couvert par l'E2E | Ajouter un scénario avec une photo d'étiquette INCI |
| Envoi réel d'e-mails (Resend) | Aucune clé Resend | Configurer `RESEND_API_KEY` et vérifier l'outbox |
| Mode démo facturation (`ALLOW_BILLING_DEMO=true`) | Désactivé par défaut | Activer uniquement en démo et tester |
| Appels réseau réels Open Beauty Facts en E2E | Les tests d'intégration/E2E injectent les réponses OBF dans le cache PostgreSQL pour être déterministes et ne pas dépendre d'un service externe | Ajouter un test manuel ou nocturne contre `world.openbeautyfacts.org` (code-barres réel) avec tolérance d'échec |
| Pages `/catalog` et `/catalog/[id]` sur mobile | Couvertes sur desktop uniquement | Ajouter un contrôle de débordement mobile |
| Assistant contextualisé : qualité rédactionnelle de la réponse | Vérifié fonctionnellement (réponse réelle + `grounding`) ; la conformité sémantique fine des réponses du LLM n'est pas garantie par un juge automatique | Ajouter une évaluation par scénarios (LLM juge) sur les règles anti-invention |
| Charge, montée en charge, multi-instances, navigateurs autres qu'Edge | Hors périmètre de cette itération | Tests de charge et matrice navigateurs |
| Accessibilité formelle (WCAG) | Non auditée avec un outil dédié | Audit axe/Lighthouse |
