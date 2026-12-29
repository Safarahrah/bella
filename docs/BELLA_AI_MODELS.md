# BELLA — Modèles, moteurs et algorithmes

Ce document décrit précisément ce qui calcule quoi, et ce qui a été réellement validé. BELLA distingue trois familles :

1. **Modèles statistiques réels** : MediaPipe FaceLandmarker (vision) et OCR Tesseract.js (lecture d'étiquette), exécutés dans le navigateur.
2. **Moteurs de règles déterministes et explicables** : `cosmetic-rules-v1`, `food-rules-v1`, `routine-rules-v1`, `face-metrics-v1`. Chaque point de score est tracé avec sa raison.
3. **Assistant conversationnel** : un vrai LLM via fournisseur configuré, avec repli de sécurité explicitement signalé.

Aucun résultat n'est aléatoire, aucune note fixe n'est simulée, aucune composition d'ingrédient n'est inventée à l'exécution.

## 1. Assistant IA (`src/lib/ai.ts`)

### Fournisseurs et ordre
`AI_PROVIDER` = `auto` | `ollama` | `gemini` | `openai`.

- `auto` essaie dans l'ordre : **Ollama local** → **Gemini** → **OpenAI-compatible**, et s'arrête au premier succès.
- Ollama : `POST {OLLAMA_BASE_URL}/api/chat`, modèle `OLLAMA_MODEL` (défaut `qwen2.5:3b`), `stream: false`, `temperature: 0.4`, `num_predict: 700`, timeout 120 s.
- Gemini : `generateContent` sur `GEMINI_MODEL` (défaut `gemini-flash-latest`), timeout 25 s (porté depuis 45 s le 29/12 pour laisser le repli dans la limite serverless de 60 s), `maxOutputTokens: 2048` (porté depuis 800 le 27/12 : les modèles récents consomment des jetons de réflexion internes qui tronquaient la réponse visible) ; les parties `thought: true` sont exclues du texte.
- OpenAI-compatible : `POST {OPENAI_BASE_URL}/chat/completions`, modèle `OPENAI_MODEL` (défaut `gpt-4o-mini`), timeout 20 s, `max_tokens: 1200` (porté depuis 800 le 29/12).

### Contexte transmis
- Message système : rôle d'assistant de suivi cosmétique et de bien-être cutané, règles strictes (français, 150–250 mots, pas de diagnostic, orientation urgences en cas de signes graves, prudence grossesse, pas de mélange d'actifs, SPF, ne prétend pas voir une image, résistance aux injections de prompt, rappel non médical).
- Résumé texte du profil (`profilePromptSummary`) : type de peau, sensibilité, préoccupations, objectifs, allergies, ingrédients à éviter, grossesse/allaitement, préférences, consentement.
- **Contexte produits réel** (`src/lib/ai-context.ts`, `loadAiProductContext`, ajouté le 26/12/2026, plafonné à 6 000 caractères) : routine active générée, produits ajoutés à la routine, recommandations vérifiées `reco-rules-v1` (avec leurs explications et exclusions), derniers scans, fiches réelles du catalogue local liées au profil (nom, marque, INCI tronquée, score et sous-scores `cosmetic-rules-v1`, allergènes / ingrédients à éviter détectés), avec consigne de ne s'appuyer que sur ces données.
- Les **12 derniers messages** de la conversation, puis la question de l'utilisateur.
- Aucune image n'est jamais envoyée au fournisseur.

### Règles produits renforcées (`AI_PRODUCT_RULES`)
- Ne jamais inventer de composition, de propriété, de pourcentage ou de résultat clinique ; si l'INCI ou une donnée manque, le dire explicitement (« information non disponible dans le catalogue »).
- Ne jamais recommander un ingrédient auquel l'utilisateur a déclaré une allergie ou qu'il souhaite éviter ; ne pas contredire les exclusions du moteur de règles.
- Distinguer les faits vérifiés (données du catalogue, analyse `cosmetic-rules-v1`) des suggestions IA ; rappeler que l'analyse est indicative et non médicale.
- Ne pas pousser à l'achat si la routine est déjà complète ; expliquer les avantages et les limites d'un produit.
- La réponse API `POST /api/assistant/messages` inclut `grounding: { products, recommendations, routineSteps }` : nombre de produits, de recommandations vérifiées et d'étapes de routine réellement transmis au modèle (0 si le contexte n'a pas pu être chargé, l'assistant répond alors sans contexte). `notice` reste réservé au repli de sécurité (`fallback: true`).

### Sécurité et repli
- `safetyFlagFor(texte)` classe heuristiquement la question : `urgence_psychologique`, `urgence_allergique`, `orientation_medicale`, `grossesse`, ou `null`. Le drapeau est stocké avec le message.
- Un message d'urgence allergique testé en intégration (`urgence_allergique`) est bien détecté, la réponse réelle du modèle a invité à consulter en urgence, puis la conversation a démontré l'isolation entre utilisateurs.
- En mode `auto`, seuls les fournisseurs réellement configurés sont essayés (Ollama n'est pas tenté sans `OLLAMA_BASE_URL` ; le 29/12/2026). La route `POST /api/assistant/messages` déclare `maxDuration = 60` et journalise fournisseur, modèle, durée et taille de réponse (jamais de secret). Les questions fréquentes (`src/lib/assistant-faq.ts`) sont des réponses standard côté navigateur, affichées sans aucun appel réseau ni IA ; elles ne remplacent pas le flux IA.
- Si tous les fournisseurs échouent : `AiUnavailableError` → l'API renvoie une **réponse de sécurité prédéfinie** (`fallbackSafetyMessage`), avec `fallback: true` et une mention explicite dans l'interface. Elle n'est **pas** présentée comme une réponse d'IA, n'est pas comptée dans le quota `assistant_message`, et reste enregistrée dans l'historique pour la transparence.
- Les conversations et messages sont persistés (`conversations`, `messages`), avec titre dérivé de la première question.

### Validation réelle
- Intégration : réponse réelle du fournisseur local Ollama (`provider: 'ollama'`, `fallback: false`), persistance, suite de conversation, isolation inter-utilisateurs (404), suppression.
- E2E finale (27/12/2026, après enrichissement du contexte) : question réelle depuis l'interface, réponse Ollama locale (`Fournisseur : Ollama (local) - qwen2.5:3b`, 229 caractères), persistance et réouverture identique après rechargement ; scénario réussi en 24,5 s.
- Repli automatique `auto` : lorsqu'Ollama n'a pas répondu dans les 120 s (modèle froid / mémoire libre ~0,7 Go), Gemini a pris le relais avec succès (`provider: 'gemini'`, `fallback: false`, fournisseur affiché dans l'historique). La réponse observée était tronquée (budget de sortie 800 consommé par la réflexion interne) → budget porté à 2048 ; ce réglage n'a pas été rejoué sur Gemini lors de la passe finale (Ollama a répondu).
- Limites : OpenAI n'a pas été validé (aucune clé disponible). Ollama dépend de la RAM et du CPU disponibles : sur une machine à ~0,7–0,8 Go libres, le modèle 3B peut dépasser 120 s ou échouer à se charger ; le relais Gemini s'il est configuré, ou le repli explicitement signalé, prennent alors le relais. Le test E2E accepte tout fournisseur réel affiché (Ollama, Gemini ou OpenAI) et trace celui qui a effectivement répondu.

## 2. Scan visage

### 2.1 Modèle de vision : MediaPipe FaceLandmarker
- Bibliothèque `@mediapipe/tasks-vision` 1.5.0, WASM servi localement (`public/mediapipe/wasm/`), modèle `public/models/face_landmarker.task`.
- Exécution **dans le navigateur** (CPU, délégué XNNPACK), seuils de détection/présence/suivi 0,5.
- Rôle : détecter le visage et fournir les points d'attention (contour, yeux, sourcils, lèvres, nez). Il ne s'agit pas d'un modèle de diagnostic dermatologique.
- Sans visage : `faceDetected: false`, avertissement « Aucun visage détecté » ; aucun indicateur n'est produit, l'enregistrement est désactivé.

### 2.2 Analyseur local (`src/lib/face/analyzer.ts`, `face-metrics-v1`)
Une fois le visage localisé, des mesures réelles de couleur et de texture sont calculées sur l'image :

- **Qualité photo** (`FaceQuality`) : luminosité moyenne de la peau (L* Lab), netteté par gradient relatif, remplissage du cadre par le visage, pose (lacet, roulis, tangage estimés par la géométrie des points). Score qualité = `0,24 × luminosité + 0,30 × netteté + 0,20 × cadrage + 0,26 × pose`, avec pénalités et avertissements explicites (photo sombre, surexposée, floue, visage trop petit/loin, tête tournée ou inclinée).
- **Indicateurs** (0–100) : `evenness`, `radiance`, `redness`, `under_eye`, `texture`, `pores`, `oiliness`, `hydration`, `symmetry`, `barrier`. Chacun est dérivé de statistiques de pixels dans des zones anatomiques (joues, front, nez, zone sous-orbitaire, menton) : écarts-types et médianes Lab, delta a* (rougeur), delta L* sous les yeux, énergie de gradient (texture/pores), reflets spéculaires, symétrie gauche/droite. Chaque indicateur porte une description, une méthode et une confiance dépendant de la qualité photo.
- Les indicateurs obligatoires envoyés à l'API : `evenness`, `radiance`, `redness`, `texture` ; les autres sont facultatifs (`ALLOWED_INDICATORS`).

### 2.3 Côté serveur (`POST /api/scan/face`)
- Vérifie session, consentement visage (403), schéma Zod, taille/type d'image, qualité et indicateurs.
- **Revérifie l'indice global** : moyenne pondérée des valeurs d'indicateurs, poids 0,7 pour `under_eye`, poids 1 pour les autres, arrondie et bornée 0–100. Exemple testé : 82, 74, 68, 77, 60 → 73.
- Limite importante : le serveur **ne recalcule pas** les valeurs d'indicateurs à partir de l'image (l'analyse est volontairement locale pour la confidentialité). Un client modifié pourrait envoyer d'autres valeurs ; l'indice global resterait cohérent avec ces valeurs, sans preuve de leur origine. À documenter comme limite de confiance côté client.
- L'image est ré-encodée via Sharp (rotation EXIF appliquée, métadonnées supprimées), miniaturée, puis chiffrée AES-256-GCM (AAD `userId:fileId`). Les métadonnées stockées dans `files` ne contiennent ni EXIF ni GPS.

### 2.4 Validation réelle
- Testé en intégration : consentement 403, image corrompue 400, EXIF/GPS retiré, sortie chiffrée illisible sur disque (`raw.length === size_bytes`), accès propriétaire uniquement, 404 pour un autre utilisateur, quota 2ᵉ scan = 429, suppression + idempotence.
- Testé en E2E : sans consentement → écran de blocage ; avec consentement, le modèle MediaPipe s'est chargé et a exécuté l'analyse dans Edge sur une image réelle sans visage → « Aucun visage détecté ».
- **Non validé** : la précision des indices sur de vrais visages (aucune étude clinique, aucun jeu de photos annotées). L'indice est une estimation de bien-être, pas une mesure médicale.

## 3. Scan cosmétique (`src/lib/engine/cosmetic.ts`, `cosmetic-rules-v1`)

### Données
- Base interne `src/data/ingredients.ts` : 70 ingrédients (nom INCI, alias, fonctions, description, bénéfices, précautions, drapeaux d'irritation, comédogénicité, parfum, statut grossesse, interdiction UE, actifs, cibles préoccupations/objectifs, sources). Contenu curaté à partir de sources publiques (réglementation cosmétique UE, fiches de sécurité/scientifiques) ; les sources sont référencées par ingrédient.
- Open Beauty Facts pour les produits par code-barres (produits importés mis en cache dans `products` avec source et URL).
- `parseInciList` / `normalizeInciName` gèrent les séparateurs, la casse, les alias courants.

### Calcul
`score = arrondi(0,40 × sécurité + 0,35 × efficacité + 0,25 × adéquation)`, borné 0–100.
Note : `grade` : ≥ 90 Excellent, ≥ 75 Très bon, ≥ 60 Correct, ≥ 45 Moyen, sinon Peu adapté.

- **Sécurité** (départ 100) : pénalités par ingrédient — interdit UE −70 ; irritant élevé −24/−16/−10 selon sensibilité ; irritant modéré −14/−8/−4 ; desséchant −14/−8/−4 ; parfum −22/−16/−8/−3 selon profil ; comédogène élevé −12 et modéré −6 si peau grasse/acnéique ; grossesse `avoid` −45 et `caution` −15 si grossesse/allaitement ; ingrédient dans la liste « à éviter » −40 ; allergie déclarée −35 ; cumul d'irritants élevés −8.
- **Efficacité** (départ 22) : chaque actif reconnu lié aux préoccupations/objectifs du profil apporte `min(18, 6 + 2 × nombre de correspondances)` ; actif sans cible +2 ; règle par catégorie (nettoyant, hydratant, solaire, traitement, contour des yeux, tonifiant, masque).
- **Adéquation** (départ 76) : pénalités/bonus selon type de peau (sèche, grasse), sensibilité, grossesse, préférence sans parfum, texture préférée, exclusions.
- **Couverture** : part des ingrédients de la liste reconnus dans la base. Si < 50 % → drapeau « partiellement reconnue » et recommandation de vérifier l'orthographe.
- **Aucun ingrédient reconnu** : `recognized = false` → sécurité = 0, adéquation = 0, efficacité issue des seules règles de catégorie (généralement faible), headline « Analyse impossible : aucun ingrédient n'a été reconnu dans la liste. ». Aucun score élevé n'est délivré à une liste illisible.
- Chaque modification de score est tracée (`breakdown` : axe, delta, raison) et chaque ingrédient reçoit un rôle `benefit` / `caution` / `neutral` avec une note.

### Validation réelle
- 17 tests unitaires (cas sains, allergie, grossesse, parfum, liste vide/inconnue, déterminisme, etc.).
- Intégration : code-barres local, code inconnu 404, INCI inconnue, quota.
- E2E : code-barres Paula's Choice, liste `Aqua, Glycerin, Niacinamide, Ceramide NP, Panthenol, Phenoxyethanol, Mica` → reconnaissance 86 % (6/7), Niacinamide en atout, Mica listé dans les non reconnus, puis « Analyse impossible » sur liste inconnue, puis 4ᵉ analyse bloquée par quota.

## 4. Scan alimentaire (`src/lib/engine/food.ts`, `food-rules-v1`)

### Données
- **Open Food Facts** uniquement (API produit par code-barres), mise en cache 30 jours dans `food_products` (nom, marque, Nutri-Score, groupe NOVA, ingrédients, additifs, nutriments, allergènes, catégories, URL source). Si l'API est indisponible, le cache est utilisé ; sinon erreur explicite.

### Calcul
Score « repère alimentaire » (départ 68, borné 0–100) avec détail additif :
- Nutri-Score A +22, B +14, C +4, D −10, E −22 ; absent → prudence.
- NOVA 1 +10, 2 +4, 3 −6, 4 −18 ; absent → prudence.
- Additifs : −2 par additif, plafonné à −12 ; ≥ 5 → avertissement.
- Sucres : > 22,5 g/100 g −14 ; > 10 g −6 ; ≤ 5 g +4. Si profil acnéique/gras et sucres > 15 g : −8 avec message nuancé (association, pas cause systématique).
- Graisses saturées > 5 g −8 ; ≤ 1,5 g +3. Sel > 1,5 g −8 ; ≤ 0,3 g +2. Fibres ≥ 3 g +5. Protéines ≥ 8 g +4.
- Allergies déclarées : si un allergène du profil apparaît dans les ingrédients/allergènes → −35 et alerte rouge.
- Grossesse/allaitement + alcool > 0 → −50 et alerte.
- Grades : ≥ 85 Très favorable, ≥ 70 Plutôt favorable, ≥ 50 À consommer avec modération, ≥ 30 Peu favorable, sinon Défavorable.
- Le résultat est présenté comme un repère de bien-être, jamais comme un avis médical ou nutritionnel personnalisé.

### Validation réelle
- 9 tests unitaires.
- Intégration : Nutella réel via Open Food Facts, cache, 404, 400.
- E2E : Nutella (fiche réelle, source Open Food Facts, moteur `food-rules-v1`), code inconnu → message explicite, second scan → « cache local ».

## 5. Routine (`src/lib/engine/routine.ts`, `routine-rules-v1`)

- Entrées : profil de peau + catalogue de produits (chacun analysé par `cosmetic-rules-v1`).
- Sélection : meilleur score par catégorie utile (nettoyant matin/soir, traitement matin/soir, hydratant, SPF, contour des yeux), en excluant les produits incompatibles avec la grossesse/allaitement ou la sensibilité.
- Règles : nettoyant exfoliant plutôt le soir ; pas de rétinoïde pendant la grossesse (alerte) ; rétinoïde réservé aux objectifs rides/texture/teint et aux peaux non sensibles ; progressivité (2 soirs/semaine au début) ; pas de rétinoïde + exfoliant le même soir (alerte) ; hydratant et SPF quotidiens ; routine simplifiée si sensible ou « courte » demandée.
- Sortie : étapes `amSteps` / `pmSteps` ordonnées avec titre, produit, fréquence, instructions, justification, actifs clés, précautions ; alertes ; résumé.
- **Validation réelle** : 9 tests unitaires ; intégration (génération après profil, persistance, logs) ; E2E (8 étapes, groupes Matin/Soir, SPF présent, première étape cochée persistée).

## 6. Recommandations personnalisées (`src/lib/engine/recommendations.ts`, `reco-rules-v1`)

- **Nature** : moteur déterministe, explicable, sans IA générative. Chaque proposition est `kind: 'verified'`, porte un badge « Recommandation vérifiée », `generatedBy: 'reco-rules-v1'` et un `aiNote` précisant qu'elle n'est pas générée par IA. L'IA ne fait que commenter ces données via l'assistant.
- **Entrées** : profil complet, routine générée (`routines`), produits ajoutés (`routine_products`), catalogue local analysé par `cosmetic-rules-v1`, INCI réelles.
- **Étapes** : essentielles (`cleanser-am`, `moisturizer-am`, `sunscreen-am`, `cleanser-pm`, `moisturizer-pm`) puis optionnelles (traitement ciblé, contour des yeux) selon préoccupations/objectifs ; optionnels plafonnés (`maxOptional` 0–2, défaut 1, `short_routine` → 0) ; une étape déjà couverte n'est pas reproposée ; un seul produit par étape ; un même produit peut couvrir matin et soir.
- **Exclusions de sécurité** (`excluded`, affichées dans un bloc repliable) :
  - `allergen` : allergène déclaré trouvé dans l'INCI, les alias ou le nom affiché ; regroupements parfum (`Parfum`, `Limonene`…). Exclusion absolue.
  - `avoid` : ingrédient à éviter déclaré (`findDeclaredConflicts`, `stripPercentage` pour « Salicylic Acid 2% »). Exclusion absolue.
  - `pregnancy` : ingrédient `avoid`/`caution` pendant grossesse/allaitement ; `prohibited` : ingrédient interdit UE ; `sensitivity` : adéquation < 55 pour une peau sensible ; `no_uv_filter` : produit solaire sans filtre UV reconnu (`SUN_FILTER_RE`) ; `missing_inci` : fiche non analysable.
- **Explications** : `reasons` (score d'adéquation, actifs contenus, bénéfices liés aux préoccupations), `cautions` (drapeaux et adéquation limitée), `matchedActives`, `missingInfo`, `score`, `subscores`.
- **Garde-fous éditoriaux** : `disclaimer` indique que les propositions ne sont pas un avis médical et ne garantissent jamais « sans risque » ni « hypoallergénique » ; pas de diagnostic ; pas de vente forcée.
- **Validation réelle** : `tests/unit/recommendations.test.ts` (allergènes, ingrédients à éviter, grossesse, sensibilité, routine complète sans doublon, optionnels, solaire sans filtre UV, fiches incomplètes, explications) et `tests/integration/products-obf.test.ts` (400 sans profil, contenus, exclusions réelles sur le catalogue seed, routine complète sans proposition, ajout à la routine).

## 7. Open Beauty Facts (`src/lib/obf.ts`, `src/lib/product-mapping.ts`, `src/lib/products.ts`)

- **API** : `https://world.openbeautyfacts.org/` — fiche par code-barres `GET /api/v2/product/{code}.json?fields=…` et recherche `GET /cgi/search.pl?json=1&…` (nom, marque, catégorie, page). Délai `OBF_TIMEOUT_MS` (12 s par défaut), User-Agent `BELLA/1.0`.
- **Cache** (`obf_cache`) : clé `product:{code}` / clé de recherche normalisée ; fiches 7 jours, 404 (`miss`) 24 h, recherches 24 h, erreurs 10 min (étendues si `Retry-After` est fourni pour un 429) avec `errorKind` (`rate_limited`, `timeout`, `network`, `invalid_json`, `http`, `bad_request`). Une fiche sans INCI reste une fiche valide mise en cache (statut `partial`/`missing_inci`), pas une erreur.
- **Journal** (`obf_sync_runs`) : chaque vrai appel réseau (barcode, search, import) est tracé (mode, requête, statut, compteurs, détails : source cache/réseau, correspondance doublon, champs modifiés et protégés).
- **Mapping** (`mapObfProduct`) : nom (français puis générique), marque, catégories OBF → catégorie BELLA (`guessCategory`), étape de routine, INCI (`ingredients_text_fr` puis `ingredients_text`), photos, labels, pays, quantité, complétude, date de modification source, `data_status` (`complete`, `partial`, `missing_inci`), `priority` (soins peau/visage/corps/hygiène).
- **Import contrôlé** (`importObfProduct`) : voir `BELLA_FEATURES.md` §14.3 ; fusion sans écrasement des champs manuels, détection de doublons par code-barres / `source_id` / nom + marque.
- **Validation réelle** : `tests/unit/obf.test.ts` (mapping, priorisation, cache, 404, 429 avec `Retry-After`, timeout, réseau, JSON invalide, 5xx, code invalide, fusion protégée, doublons, champs manquants) + 10 tests d'intégration `products-obf.test.ts` (recherche locale, fiche, import en cache, protection manuelle, fiche incomplète, erreur 429, 404, signalements, export RGPD).
- **Non validé** : appels réels répétés à l'API OBF en E2E (les tests utilisent le cache PostgreSQL pour être déterministes) ; comportement de l'API lors d'une indisponibilité prolongée au-delà des simulations unitaires.

## 8. Synthèse de la validation

| Composant | Nature | Validé réellement | Non validé / limites |
|---|---|---|---|
| Assistant Ollama | LLM génératif | Oui (intégration + E2E) | Dépend de la RAM ; variabilité des réponses |
| Assistant Ollama local | LLM génératif (CPU) | Oui (intégration + E2E finale) | Dépend de la RAM/CPU ; délai 120 s |
| Assistant Gemini | LLM génératif | Repli automatique exercé une fois en E2E (réponse tronquée, budget corrigé depuis) | Non rejoué après `maxOutputTokens: 2048` ; HTTP 503 observé lors d'essais antérieurs |
| Assistant OpenAI | LLM génératif | Non | Pas de clé |
| Repli de sécurité | Message fixe signalé | Oui (intégration) | — |
| MediaPipe FaceLandmarker | Modèle de vision | Chargement et exécution navigateur (E2E) | Précision sur vrais visages non évaluée |
| Indicateurs visage | Mesures d'image déterministes | Indice global recalculé (intégration) | Indicateurs non revérifiés serveur |
| Cosmétique | Règles + base curatée | Oui (unitaire + intégration + E2E) | Base de 70 ingrédients non exhaustive |
| Alimentaire | Règles + Open Food Facts | Oui (unitaire + intégration + E2E) | Données dépendantes de la qualité OFF |
| Routine | Règles | Oui (unitaire + intégration + E2E) | Catalogue démo limité à 19 produits |
| Recommandations personnalisées | Règles (`reco-rules-v1`) | Oui (unitaire + intégration + E2E) | Dépend du catalogue local (19 produits seed) ; pas d'IA générative |
| Open Beauty Facts | API externe + cache | Oui (unitaire + intégration avec cache réel PostgreSQL) | Appels réseau réels non joués en E2E ; base collaborative incomplète |
| Assistant contextualisé (produits réels) | Prompt + contexte réel | Oui (intégration / E2E finale via Ollama local) | Variabilité du LLM ; OpenAI non validé ; Gemini non rejoué après correction du budget de sortie |
| OCR étiquette | Tesseract.js navigateur | Non | Pas de test E2E sur photo d'étiquette |
