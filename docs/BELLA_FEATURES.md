# BELLA — Fonctionnalités

Légende de l'état : **Testé** = vérifié par un test automatisé exécuté avec succès ou un parcours E2E réel ; **Partiellement testé** = le code existe et une partie du comportement est vérifiée ; **Non testé** = implémenté mais non validé en conditions réelles.

## 1. Pages publiques et identité

| Fonctionnalité | Détail | État |
|---|---|---|
| Landing FR (`/`) | Hero, méthode en 4 temps, fonctionnalités, confidentialité, tarifs, FAQ, CTA inscription/connexion | Testé (E2E + en-têtes de sécurité) |
| Pages légales | `/legal/terms`, `/legal/privacy`, `/legal/medical`, `/legal/sources` | Testé (E2E : 200, contenu > 600 caractères, thème attendu) |
| Design system original | Palette crème/forêt/argile/or, polices OFL Fraunces + Manrope auto-hébergées, icônes Lucide | Testé visuellement (captures) |
| Responsive | Desktop 1366×900 et mobile 390×844, menu mobile | Testé (E2E : aucun débordement horizontal sur landing, dashboard, routine, scanner cosmétique) |

## 2. Comptes et sécurité utilisateur

| Fonctionnalité | Détail | État |
|---|---|---|
| Inscription | Nom, e-mail, mot de passe (politique de robustesse), 2 consentements obligatoires (CGU + confidentialité) | Testé (intégration + E2E) |
| Connexion / déconnexion | Cookie `bella_session` httpOnly, SameSite=Lax, 14 jours, jeton haché SHA-256 en base | Testé (intégration + E2E) |
| Rate limiting | Inscription 8/h/IP, connexion 20/15 min/IP, plus limites par route et par utilisateur | Testé (intégration : 429) |
| Protection des pages privées | Redirection serveur vers `/login` sans session | Testé (E2E) |
| Compte désactivé | Connexion refusée (403), sessions supprimées | Testé (intégration + E2E) |
| Export RGPD | `GET /api/account` : format `bella-export-v1`, téléchargement depuis les réglages, sans hash ni secret ; inclut `oauthAccounts` (liaison Google sans jeton) | Testé (intégration + E2E) |
| Suppression définitive | Mot de passe + « SUPPRIMER » (compte avec mot de passe), ou session + « SUPPRIMER » pour un compte créé uniquement via Google ; cascade base (dont `oauth_accounts`) + suppression des fichiers, redirection `/?compte=supprime` | Testé (intégration + E2E) |
| Connexion / inscription Google | Bouton « Continuer avec Google » sur `/login` et `/register` ; OAuth 2.0 natif (PKCE, state/nonce signés, `id_token` vérifié via JWKS), réutilise les sessions BELLA ; création de compte ou liaison par e-mail vérifié ; erreurs → `/login?oauth=…` | Testé avec faux fournisseur (16 tests d'intégration + 20 tests unitaires) ; **non testé avec un vrai consentement Google** (identifiants réels absents) |

## 3. Profil de peau

- Champs : type de peau (sèche, grasse, mixte, normale), sensibilité (faible, modérée, élevée), préoccupations, objectifs, imperfections, habitudes, produits actuels, préférences, allergies connues, grossesse/allaitement, ingrédients à éviter, notes, consentements (IA, photos de visage).
- Chaque enregistrement crée un instantané dans `skin_profile_history` (histogramme d'évolution).
- Interface par « chips » et champs texte, bouton « Enregistrer et générer ma routine » qui enchaîne enregistrement → génération → redirection `/routine`.
- **État** : Testé (intégration : validation, consentements, historique, propriété ; E2E : formulaire complet après inscription).

## 4. Routine personnalisée

- Moteur `routine-rules-v1` : sélectionne dans le catalogue les produits adaptés au profil et construit les étapes matin/soir (nettoyant, traitement, hydratant, SPF, contour des yeux selon les cas).
- Règles de prudence : pas de rétinoïde pendant la grossesse/allaitement, progressivité rétinoïde/exfoliants, pas d'association rétinoïde + exfoliant le même soir, routine simplifiée pour peau sensible, SPF quotidien.
- Alertes hiérarchisées (info / warning / danger) et résumé texte.
- Cocher/décocher une étape enregistre un `routine_logs` par jour et par créneau ; persistance vérifiée après rechargement.
- Graphiques d'observance sur le tableau de bord (Recharts).
- **État** : Testé (unitaire : 9 tests ; intégration ; E2E : 8 étapes générées, première étape cochée et persistée).

## 5. Scans

### 5.1 Scan cosmétique (`/scan/cosmetic`)
- Deux entrées : code-barres (catalogue local puis Open Beauty Facts) ou liste INCI (saisie manuelle ou OCR Tesseract.js dans le navigateur). Un produit absent d'Open Beauty Facts (404) peut être photographié (OCR) ou saisi à la main, **vérifié par l'utilisateur**, puis il est enregistré dans le catalogue local sous le code-barres scanné (`source='manual'`, `data_status='manual'`, champs protégés) : le scan suivant du même code-barres le retrouve localement.
- Scanner caméra : API native `BarcodeDetector` si disponible, sinon ponyfill `barcode-detector/ponyfill` (ZXing-C++ compilé en WebAssembly, chargé à la demande, WASM servi depuis le domaine de l'instance — aucun CDN tiers). Codes-barres linéaires (EAN-8/13, UPC-A/E, Code 128) et **QR codes** sur mobile (caméra arrière préférée, bascule si plusieurs caméras) et ordinateur ; les formats `qr_code`, `ean_13`, `ean_8`, `code_128`, `upc_a` sont toujours demandés et filtrés via `getSupportedFormats()` ; un QR numérique ou pointant vers une fiche Open Beauty Facts est traité comme le code-barres correspondant ; un QR générique est affiché (lien http(s) sécurisé ouvrable dans un nouvel onglet, copie, « Scanner à nouveau ») sans déclencher d'analyse ; la caméra s'ouvre sans message de blocage lié au détecteur et le flux `getUserMedia` est coupé à la fermeture du scanner, à la détection et sur `pagehide` (fermeture de l'onglet) ; saisie manuelle en secours si la caméra est refusée ou absente ; détection locale, aucune image envoyée.
- Moteur `cosmetic-rules-v1` sur 70 ingrédients : score global = sécurité 40 % + efficacité 35 % + adéquation au profil 25 %, avec détail de chaque delta et taux de reconnaissance.
- INCI inconnue (aucun ingrédient reconnu) → « Analyse impossible : aucun ingrédient n'a été reconnu dans la liste. », sécurité = 0, adéquation = 0, mention « partiellement reconnue ».
- **Bilan peau express** : avant le scan, un questionnaire guidé de 6 questions (une par écran, barre de progression, inspiré des parcours d'entretien cutané type Lovi et du bilan de peau Perfect Corp AI Skin Analysis) : type de peau, sensibilité, préoccupations (4 max.) + imperfections, objectifs (4 max.), habitudes et préférences, précautions (grossesse/allaitement, allergies, ingrédients à éviter). Écran de revue puis enregistrement dans `skin_profiles` via `PUT /api/profile` (produits actuels, notes et consentements existants préservés). Compte sans profil : le bilan est proposé en tête de page sans bloquer le scan ; profil existant : barre « Bilan peau pris en compte » avec bouton « Modifier mon bilan peau » (questionnaire prérempli) ; le résultat affiche « Profil pris en compte : … ». En cas de modification après un résultat, l'utilisateur est invité à relancer l'analyse.
- Quota plan Découverte : 3 analyses/jour ; un code-barres introuvable (404) ne consomme pas de quota.
- **État** : Testé (unitaire + intégration + E2E : code-barres local, code absent `3660005099675` → INCI vérifiée enregistrée sous ce code-barres, INCI à 86 % avec 6/7 reconnus, INCI inconnue, 4ᵉ analyse bloquée par quota). **OCR : non testé en E2E** (voir `BELLA_TESTS.md`).

### 5.2 Scan alimentaire (`/scan/food`)
- Recherche par code-barres via Open Food Facts, cache local `food_products` de 30 jours.
- Scanner caméra : API native `BarcodeDetector` ou, à défaut, ponyfill `barcode-detector/ponyfill` (WASM auto-hébergé) ; codes-barres EAN-8/13, UPC-A/E et Code 128 + QR codes (code numérique 6 à 14 chiffres ou lien Open Food Facts `/product/<code>` directement analysé ; autre QR affiché avec lien/copie sans analyse) ; flux caméra coupé à la fermeture du scanner/onglet ; saisie manuelle en secours si la caméra est refusée ou absente.
- Moteur `food-rules-v1` : score « repère alimentaire » (base 68, Nutri-Score, NOVA, additifs, sucres, graisses saturées, sel, fibres, protéines, alcool pendant grossesse, allergènes déclarés, profil imperfections).
- Alertes allergènes et grossesse ; distinction explicite entre repère de bien-être et diagnostic.
- **État** : Testé (unitaire + intégration + E2E : Nutella réel, code inconnu → erreur explicite, second scan servi par le cache).

### 5.3 Scan visage (`/scan/face`)
- Consentement explicite obligatoire : l'interface bloque sans `consentFaceAt` et le serveur revérifie (403).
- Analyse locale dans le navigateur : MediaPipe FaceLandmarker (WASM, CPU) + calculs couleur Lab, texture, symétrie, qualité photo.
- Sans visage détecté : avertissement « Aucun visage détecté », notice « Photo non exploitable en l'état », enregistrement désactivé.
- Enregistrement : ré-encodage Sharp sans EXIF/GPS, miniature, chiffrement AES-256-GCM (AAD `userId:fileId`), **octets chiffrés stockés en base dans `files.enc_data`** (aucune écriture disque nécessaire : compatible Vercel), indice global recalculé serveur, téléchargement propriétaire uniquement, suppression atomique du scan et de ses fichiers.
- **Une seule photo par compte** : contrainte unique `face_scans(user_id)` (migration `004_face_scans_single_scan.sql`) ; un nouvel enregistrement met à jour la même ligne (`ON CONFLICT (user_id) DO UPDATE`) dans une transaction verrouillée par utilisateur. L'ancienne image (et sa vignette) n'est supprimée qu'**après** la réussite complète du nouvel enregistrement ; en cas d'échec, l'ancien scan et son image restent intacts. Remplacer son scan ne consomme pas un second quota (seul le premier enregistrement est décompté).
- **Plan de routine personnalisé** affiché sous les résultats (dès qu'un visage valide est analysé) : `src/lib/face/routine-plan.ts` (fonction pure `buildRoutinePlan`) + `src/components/RoutinePlan.tsx`. Il combine les 9 indices du scan et le bilan peau (type de peau, sensibilité, préoccupations, objectifs, habitudes, préférences, grossesse/allaitement, allergies, ingrédients à éviter) : sections Matin, Soir, Chaque semaine, Ingrédients à privilégier, Ingrédients et gestes à éviter, Précautions personnelles, Suivi à 4–8 semaines, alerte « Quand consulter un dermatologue » (signes sévères, douloureux, soudains ou persistant au-delà de 4–8 semaines). Grossesse/allaitement : rétinoïdes, exfoliants concentrés et actifs forts écartés ; allergie déclarée : jamais conseillée et reprise dans « à éviter ». Plan cosmétique uniquement, sans diagnostic, sans prescription, sans marque ni achat ; sources citées (AAD, NHS, Lovi, Perfect Corp) et lien pour compléter/modifier son bilan peau.
- **État** : Testé (intégration : consentement, image corrompue, EXIF retiré, chiffrement en base, propriété, remplacement atomique, contrainte unique, quota, suppression ; E2E : portrait réel analysé par MediaPipe, plan de routine affiché avec le bilan peau, enregistrement puis remplacement — 1 seule ligne `face_scans`, ancienne image 404, nouvelle image 200, quota inchangé).

## 6. Assistant IA (`/assistant`)

- Conversation persistée (`conversations`, `messages`) avec historique, reprise et suppression.
- Requiert un profil complet et le consentement IA (`consentAiAt`), sinon 400/403.
- Fournisseur réel uniquement : Ollama local (`qwen2.5:3b` par défaut), Gemini (`gemini-flash-latest`), ou API OpenAI-compatible.
- Prompt système prudent : français, 150–250 mots, pas de diagnostic, orientation médicale en cas de signes d'alerte, prudence grossesse, pas de mélange d'actifs, SPF, pas d'images.
- Détection heuristique de sujets sensibles (urgence psychologique, urgence allergique, orientation médicale, grossesse) enregistrée dans `messages.safety_flag`.
- Repli de sécurité en cas d'indisponibilité totale : message explicitement étiqueté « Réponse de sécurité prédéfinie », `fallback: true`, non compté dans le quota.
- **Contexte produits réel (27/12/2026)** : chaque réponse reçoit le profil, la routine active, les produits ajoutés, les recommandations vérifiées, les derniers scans et les analyses réelles du catalogue local (INCI, score, allergies / ingrédients à éviter) avec des règles anti-invention (`AI_PRODUCT_RULES`). La réponse API expose `grounding` (`products`, `recommendations`, `routineSteps` réellement transmis) ; l'interface et le prompt distinguent les données vérifiées (badge « Recommandation vérifiée », moteur `reco-rules-v1`) des suggestions rédigées par l'IA (`aiNote`). Voir section 14.4 et `BELLA_AI_MODELS.md`.
- **État** : Testé (intégration + E2E finale : réponse réelle Ollama locale enregistrée, persistance et réouverture). Gemini : implémenté et exercé une fois en repli automatique réel lors d'un E2E (réponse tronquée par l'ancien budget de sortie de 800 jetons, porté à 2048 depuis, non rejoué après correction). OpenAI : implémenté, non validé faute de clé.

## 7. Suivi, journal et rappels (`/tracking`)

- Journal quotidien : confort, hydratation, stress (échelles), heures de sommeil, symptômes, notes. Un enregistrement par date (upsert) ; modification et suppression.
- Graphique d'évolution du confort sur le tableau de bord.
- Rappels matin/soir/heure libre : heure, jours, activation/désactivation.
- Notifications internes (`/api/notifications`, compteur non lues).
- Tâche cron `GET/POST /api/cron/notifications` protégée par `Authorization: Bearer CRON_SECRET` : crée les notifications dues, met en file les e-mails (outbox `skipped_not_configured` sans clé Resend), évite les doublons.
- **État** : Testé (intégration : upsert, validations, isolation, cron 401/200, notification, outbox, déduplication, PATCH ; E2E : saisie complète, persistance, rappel activé conservé).

## 8. Tableau de bord (`/dashboard`)

- Vue d'ensemble : plan et quotas, profil cutané, routine du jour avec case à cocher, notifications non lues, dernières analyses (cosmétique, alimentaire, visage), courbe de confort.
- **État** : Testé (intégration : forme de la réponse, plan, profil ; E2E : affichage du prénom, captures).

## 9. Catalogue enrichi et fiche produit (`/catalog`, `/catalog/[id]`)

- Catalogue local : produits Open Beauty Facts (source `open_beauty_facts`, licence ODbL 1.0) et saisies manuelles (`manual`, source affichée « Saisie locale »). Recherche par nom, marque, code-barres, type et catégorie ; filtre par catégorie ; pagination.
- Par produit : statut de la fiche (`complete`, `partial`, `missing_inci`, `manual`), complétude, champs manquants, dernière synchronisation, présence d'INCI ; score et sous-scores recalculés pour le profil courant uniquement si une INCI est disponible (sinon « Non analysable »).
- Recherche étendue Open Beauty Facts (« Étendre la recherche à Open Beauty Facts ») : nom, marque, catégorie, code-barres ; résultats mis en cache, priorisés peau/visage/corps/hygiène, **jamais importés automatiquement** ; bouton « Importer la fiche » (import contrôlé, anti-doublon).
- Fiche détaillée : photo, provenance (source, identifiant source, URL, dates, labels, pays, licence ODbL), analyse `cosmetic-rules-v1` (score, sous-scores, drapeaux, détail du calcul), INCI complète et ingrédients reconnus / non reconnus, conseils d'usage, ajout / retrait / période dans la routine (« Ajouter à ma routine »), formulaire de signalement (6 types de problème) avec historique personnel.
- INCI manquante → aucun score, ajout à la routine refusé (422), signalement possible. Erreurs API (429, 5xx, timeout, JSON invalide) → message clair, cache d'erreur, repli local si possible, quota de scan non consommé.
- **État** : Testé (unitaire `obf.test.ts`, intégration `products-obf.test.ts` 10 tests, E2E `catalog-recommendations-routine`).

## 10. Abonnement et facturation (`/billing`)

- Plans : Découverte (gratuit), Plus, Pro ; quotas par plan ; Stripe Checkout, portail client, webhook signé, synchronisation des abonnements et paiements.
- Sans clé Stripe : la page affiche « Paiements en ligne indisponibles sur cette installation » et aucun bouton de souscription n'est actif ; checkout/portal/webhook renvoient 503.
- `ALLOW_BILLING_DEMO=true` permettrait un changement de plan simulé clairement signalé (désactivé par défaut, non testé).
- **État** : Partiellement testé — état non configuré, flags, 503, 405 et absence de boutons actifs vérifiés (intégration + E2E). **Checkout, portail et webhook réels non testés** (aucune clé Stripe).

## 11. Administration (`/admin`)

- Tableau de bord admin : statistiques, liste des utilisateurs, journal d'audit.
- Un membre obtient « Accès administrateur requis » ; l'admin peut désactiver/réactiver un compte et changer les rôles (PATCH protégé, audit `admin.user_update`).
- **État** : Testé (intégration : 403/200, désactivation → sessions supprimées + login 403, audit, réactivation ; E2E : même parcours via l'interface).

## 12. Réglages (`/settings`)

- Compte (e-mail, **méthode de connexion** : « Google », « Google + mot de passe » ou « E-mail et mot de passe », plan, ancienneté), état des consentements avec lien vers le profil pour les modifier, historique des versions du profil, export RGPD téléchargeable, suppression définitive avec confirmation renforcée. Pour un compte créé uniquement via Google, le champ « mot de passe » de suppression est remplacé par une explication (pas de mot de passe BELLA) ; un compte avec mot de passe exige toujours celui-ci. Il n'existe pas de changement de mot de passe en libre-service (non implémenté).
- **État** : Export et suppression testés (intégration + E2E, y compris compte Google-only sans mot de passe et compte mot de passe relié à Google refusé sans mot de passe) ; l'historique de profil et les consentements sont couverts par les tests d'intégration du profil. Voir `BELLA_SECURITY.md` pour les limites.

## 13. Limites fonctionnelles connues

- Pas de vérification d'e-mail ni de réinitialisation de mot de passe par e-mail (l'outbox est prête mais Resend n'est pas configuré).
- Pas de paiements réels testés.
- Pas de scan maquillage/cheveux ni de boutique.
- L'analyse de visage n'a pas été validée sur un panel de vraies photos.
- Le limiteur de débit est en mémoire, par instance, et fait confiance à `X-Forwarded-For` (à corriger avant exposition publique).
- Open Beauty Facts est une base collaborative : fiches possiblement incomplètes ou erronées (la complétude et les champs manquants sont affichés) ; le catalogue local reste limité aux produits importés ou saisis (pas d'import massif).
- Les recommandations sont calculées sur le catalogue local : avec les 19 produits seed, certaines étapes peuvent manquer (`gaps` explicites) ; elles s'enrichissent au fil des imports ou saisies manuelles.
- Google OAuth 2.0 : un vrai consentement Google n'a pas encore été joué (identifiants absents, aucun déploiement) ; pas de « définir un mot de passe » ni de dissociation Google pour un compte Google-only ; pas de suppression du lien Google en libre-service.

## 14. Recommandations personnalisées et enrichissement Open Beauty Facts (26–27/12/2026)

### 14.1 Moteur de recommandations (`/api/recommendations`, `src/lib/engine/recommendations.ts`, `reco-rules-v1`)

- Entrées : profil complet (type de peau, sensibilité, préoccupations, objectifs, imperfections, préférences, produits actuels, allergies déclarées, ingrédients à éviter, grossesse/allaitement), routine générée (étapes matin/soir) et produits ajoutés à la routine, catalogue local, INCI réelles.
- Exclusions absolues : tout allergène déclaré ou ingrédient à éviter → produit écarté (`excluded[].kind = 'allergen' | 'avoid'`), jamais proposé. La détection couvre l'INCI, les alias, les regroupements parfum (`Parfum`, `Limonene`…), le nom affiché français (`displayName`) et tolère casse, accents et pourcentages (« Salicylic Acid 2% », « acide salicylique (BHA) »). Grossesse/allaitement : produits avec ingrédient `avoid`/`caution` écartés. Peau sensible (`sensitivity = high`) : adéquation < 55 écartée. Solaire : uniquement si un filtre UV reconnu figure dans l'INCI. Ingrédient interdit UE : écarté. Fiche sans INCI : non analysable, écartée avec motif.
- Anti-doublon : une étape déjà couverte par la routine générée ou par un produit ajouté n'est jamais reproposée ; un même produit peut couvrir la même catégorie matin et soir ; un seul produit par étape ; soins optionnels limités (`maxOptional` 0–2, défaut 1 ; `short_routine` → 0) ; routine complète → aucune proposition (« Aucun produit à ajouter »).
- Explications : chaque proposition porte `kind: 'verified'`, badge « Recommandation vérifiée », `reasons` (score d'adéquation, actifs contenus, bénéfices), `cautions`, `matchedActives`, `missingInfo`, `subscores`, `score`, `disclaimer` (« ne constituent pas un avis médical », aucune promesse « sans risque » ou « hypoallergénique »), `aiNote` rappelant que la proposition est calculée par règles et non générée par IA. Les produits écartés sont listés dans un bloc repliable.
- Le moteur ne pousse pas à l'achat : étapes essentielles d'abord, optionnels parcimonieux, produit déjà possédé privilégié.

### 14.2 Interface

- Panneau `RecommendationsPanel` réutilisé dans le catalogue (3 premières), le tableau de bord (3 premières) et la page routine (complet, ancre `#recommandations`), avec bouton « Ajouter à ma routine » (période matin / soir / les deux), messages de vigilance et lien vers la fiche.
- Page routine : section « Produits ajoutés par moi » (période modifiable, retrait, avertissements liés au profil), recalcul des recommandations après ajout.
- Scan cosmétique : lien direct vers la fiche produit complète quand le code-barres correspond à un produit du catalogue.

### 14.3 Enrichissement Open Beauty Facts

- Client `src/lib/obf.ts` : API officielle `https://world.openbeautyfacts.org/` (v2), timeout configurable (`OBF_TIMEOUT_MS`), en-tête `User-Agent: BELLA/1.0 (contact: …)` configurable via `OBF_CONTACT` / `OBF_USER_AGENT`, code-barres conservé en texte (zéro initial préservé), cache PostgreSQL `obf_cache` (fiches 7 jours, recherches et absences 24 h ; **les erreurs ne sont jamais mises en cache** et une entrée d'erreur héritée est ignorée), journal `obf_sync_runs` (mode, requête, statut, compteurs, champs protégés).
- Import contrôlé (`importObfProduct`) : jamais d'import massif du catalogue ; après scan si absent ou sur action explicite « Importer la fiche » ; doublons détectés par code-barres, identifiant source puis nom + marque normalisés (même nom/marque avec un code-barres différent = produits distincts) ; fusion `mergeObfIntoExisting` qui ne remplace jamais les champs listés dans `manual_fields` ni un produit `data_status='manual'`, une valeur OBF vide n'efface pas le local, une catégorie `other` ne dégrade pas une catégorie établie, provenance et date de synchronisation toujours mises à jour. Résultat `imported | updated | skipped`.
- Fiches incomplètes (sans INCI) : importées en `missing_inci` pour consultation et signalement, jamais notées ni ajoutées à la routine (422).
- Signalements (`product_feedback`) : 6 types, 1000 caractères maximum, visibles uniquement par leur auteur, exportés dans l'export RGPD, supprimés avec le compte (`ON DELETE CASCADE`).

### 14.4 IA contextualisée

- L'assistant reçoit un contexte produits réel (`src/lib/ai-context.ts`) : profil, routine active, produits ajoutés, analyses réelles, allergies / ingrédients à éviter, ainsi que des règles renforcées (`AI_PRODUCT_RULES`) : ne jamais inventer composition, propriété ou résultat clinique, signaler les informations insuffisantes, ne jamais recommander un allergène déclaré ni contredire le moteur de règles, distinguer les faits vérifiés des suggestions (badge « Recommandation vérifiée » et `aiNote` du moteur `reco-rules-v1` ; `grounding: { products, recommendations, routineSteps }` dans la réponse API indique les données réellement transmises au modèle ; `notice` est réservé au repli de sécurité). Voir `BELLA_AI_MODELS.md`.

### 14.5 Visuels et scan 3D

- Photos fournies par la fondatrice (`1.jpeg`, `2.jpeg`) optimisées (Sharp, 720×1280, JPEG qualité 82) dans `public/images/bella-portrait-1.jpg` et `bella-portrait-2.jpg`.
- Composant `ScanPortrait` (CSS/SVG, aucun JS client) : surcouche de « scannage 3D » (grille, maillage de repères, faisceau animé, coins de visée), désactivée avec `prefers-reduced-motion`. Utilisé sur la page d'accueil (hero + section `#catalogue`), le tableau de bord et le scan visage (états sans résultat). Purement illustratif : aucune mesure n'est calculée sur ces photos, ce qui est indiqué dans les textes et les pages légales. Les anciens visages SVG et métriques factices ont été retirés.
- Textes de la page d'accueil actualisés (méthode, fonctionnalités, FAQ, catalogue, tarifs, confidentialité) sans modifier les sections ancrées attendues par les tests (`#methode`, `#fonctionnalites`, `#confidentialite`, `#tarifs`, `#faq`).

## 15. Connexion et inscription avec Google OAuth 2.0 (27/12/2026)

- **Parcours utilisateur** : sur `/login` et `/register`, bouton « Continuer avec Google » (logo G, style BELLA) au-dessus d'un séparateur « ou avec une adresse e-mail », avec mention des CGU et de la politique de confidentialité (et du fait que BELLA ne fournit pas de diagnostic médical à l'inscription). Le bouton est un lien serveur vers `/api/auth/google/start` : aucun script Google n'est chargé dans le navigateur.
- **Connexion** : si l'e-mail Google vérifié correspond à un compte BELLA existant, la session de ce compte est ouverte (mot de passe inchangé, nom conservé) et la liaison Google est enregistrée (`oauth_accounts`). Si le compte est déjà relié (même identifiant Google `sub`), la connexion est directe, même si l'e-mail a changé côté Google (l'e-mail du compte BELLA n'est pas modifié).
- **Inscription** : au premier consentement avec un e-mail inconnu, BELLA crée un compte `email_verified=true`, sans mot de passe BELLA utilisable (marqueur `!google-oauth`), avec l'abonnement Découverte gratuit, puis redirige vers `/profile?bienvenue=1` pour compléter le profil de peau. La destination `next` (chemin interne uniquement) est respectée pour une connexion à un compte existant.
- **Déconnexion** : identique au parcours classique (`POST /api/auth/logout`, suppression de la session et du cookie) ; les pages privées redirigent vers `/login` sans session.
- **Erreurs** : redirection vers `/login?oauth=…` avec message clair : `indisponible` (Google non configuré : identifiants absents ou placeholder), `refus` (consentement annulé), `state` (état absent/altéré/expiré), `desactive` (compte désactivé), `email_non_verifie` (e-mail Google non vérifié), `erreur` (échange, jeton ou erreur interne). Aucun détail technique n'est exposé.
- **Configuration** : `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_URL`, `AUTH_SECRET` (déjà généré) ; migration additive `003_google_oauth.sql` (`oauth_accounts`). Procédure Google Cloud Console et variables Vercel : `BELLA_DEPLOYMENT.md` §6.
- **Limites** : pas de vrai consentement Google testé (faux fournisseur local uniquement) ; pas de mot de passe BELLA pour un compte Google-only (ni d'écran pour en définir un) ; pas de dissociation Google ; voir `BELLA_SECURITY.md` §8-§9.

## 16. Corrections du 29/12/2026 : caméra visage, scan cosmétique 404, réponses standard de l'assistant

- **Scan visage — aperçu caméra** : la balise `<video>` n'est montée qu'après `setCameraOn(true)`. Auparavant `startCamera()` affectait `srcObject` avant ce montage (`videoRef.current` était `null`), la vidéo restait donc vide. Désormais un `useEffect` (dépendant de `cameraOn` et `previewUrl`) affecte le flux `getUserMedia` à la vidéo montée et appelle `play()` ; la balise porte `autoPlay`, `playsInline`, `muted` ; `cameraReady` (événements `loadeddata`/`playing`) conditionne le bouton « Capturer » ; `stopCamera()` détache `srcObject` et arrête les pistes ; la caméra avant reste demandée (`facingMode: 'user'`). `Permissions-Policy: camera=(self)` et CSP `media-src 'self' blob:` inchangés.
- **Scan cosmétique — 404 explicite et journalisé** : un 404 signifie « produit introuvable dans Open Beauty Facts » (code absent ou fiche sans INCI), jamais une erreur serveur ; une panne OBF renvoie 503. La recherche interroge la base PostgreSQL de l'instance (`products` local, puis `obf_cache`) puis l'API Open Beauty Facts ; la réponse `lookupCosmeticBarcodeOutcome` précise désormais `obfSource` et `fromCache` (absences/erreurs). La route `POST /api/scan/cosmetic` journalise le code-barres normalisé, la base (locale/distante), le type de réponse (`produit_introuvable`, `fiche_obf_sans_inci`, `produit_sans_inci`, `erreur_source`, `trouve`) et le message, sans exposer d'URL ni de secret. En cas de 404, l'interface propose deux boutons immédiats : « Saisir la liste INCI à la main » (onglet INCI, champ focalisé) et « Photographier la liste des ingrédients » (onglet INCI + OCR). La consommation de quota reste nulle sur un 404.
- **Assistant IA — réponses standard immédiates + fiabilité** : cinq questions fréquentes (`src/lib/assistant-faq.ts` : « Comment scanner un produit ? », « Produit introuvable, que faire ? », « Dans quel ordre appliquer ma routine ? », « Que mesure le scan visage ? », « Mes photos sont-elles envoyées à l'IA ? ») sont affichées en boutons dans l'écran vide et au-dessus du champ de saisie. Un clic ajoute localement la question et la réponse standard (badge « Réponse standard BELLA — sans appel à l'IA ») **sans aucun appel réseau à `/api/assistant/messages`** ; le flux IA reste inchangé pour les autres questions. Côté serveur : en mode `auto`, seuls les fournisseurs réellement configurés sont essayés (Ollama n'est plus tenté inutilement quand seule une clé Gemini/OpenAI est présente) ; délais bornés (Gemini 25 s, OpenAI 20 s) compatibles avec `maxDuration = 60` sur la route ; les jetons de réflexion Gemini (`thought: true`) sont exclus du texte ; les réponses/échecs sont journalisés (fournisseur, modèle, durée, nombre de caractères, sans secret).

## 17. Vérification de la recherche Open Beauty Facts (29/12/2026)

- Endpoint produit : `GET https://world.openbeautyfacts.org/api/v2/product/{barcode}.json?fields=…` (code-barres dans le chemin, conservé en texte). Un produit n'est retenu que si la réponse HTTP est OK **et** `data.status === 1` avec une fiche `product` ; `status: 0` (ou HTTP 404 avec `{ status: 0 }`) est une absence, mise en cache 24 h. Un HTTP 200 avec `status: 1` sans fiche est traité comme une réponse illisible (erreur), jamais comme un produit trouvé.
- En-tête `User-Agent: BELLA/1.0 (contact: …)` envoyé sur chaque requête (produit et recherche) ; le contact se règle via `OBF_CONTACT` (ou l'en-tête complet via `OBF_USER_AGENT`).
- **Introuvable ≠ erreur** : une panne réseau, un timeout, un HTTP 5xx/429 ou un JSON invalide renvoie `status: 'error'` avec `errorKind` (`network`, `timeout`, `http`, `rate_limited`, `invalid_json`) et n'est **jamais** écrit dans `obf_cache` (ni pour les produits ni pour la recherche) ; une entrée `error` déjà présente est ignorée et l'API est réinterrogée. Côté route, absence → 404, panne → 503 (repli sur la fiche locale si elle existe), quota non consommé.
- **Produit absent → photo/INCI vérifiée → enregistrement local** : l'interface propose « Saisir la liste INCI à la main » et « Photographier la liste des ingrédients » (OCR dans le navigateur) ; l'utilisateur relit/corrige la liste puis « Vérifier et enregistrer ce produit ». `POST /api/scan/cosmetic` reçoit `{ barcode, inciText, … }`, analyse la liste, l'enregistre dans `products` sous le code-barres scanné (`source='manual'`, `data_status='manual'`, `manual_fields` protégés) et lie l'analyse à cette fiche ; le scan suivant du code-barres est servi par le catalogue local.
- **Tests réels** : `3606000537750` (CeraVe Foaming Facial Cleanser) et `4005808925124` (Nivea crème) → HTTP 200, `status: 1`, INCI récupérée (respectivement 459 et 316 caractères) et importée côté serveur ; `3660005099675` → HTTP 404, `{ status: 0, status_verbose: "product not found" }`, message « Produit introuvable dans Open Beauty Facts » puis absence en cache (2ᵉ appel servi par le cache) ; panne réseau simulée → erreur `network`, aucune entrée de cache.

## 18. Correctifs du 30/12/2026 : assets MediaPipe (WASM + modèle) et bilan peau express

- **Cause du 404 `/mediapipe/wasm/vision_wasm_internal.js` en production** : `public/mediapipe/` et `public/models/` sont ignorés par Git (fichiers générés) et aucun script ne les recréait avant `next build` sur Vercel ; les deux assets répondaient 404 sur `https://bella-blue-one.vercel.app` (`/mediapipe/wasm/vision_wasm_internal.js` et `/models/face_landmarker.task`). Le scan visage échouait donc au chargement du modèle dans le navigateur.
- **Correctif** : `scripts/download-models.mjs` copie désormais uniquement les deux fichiers réellement chargés par `FilesetResolver.forVisionTasks('/mediapipe/wasm')` (`vision_wasm_internal.js` et `vision_wasm_internal.wasm`, soit ~14 Mo au lieu de 65 Mo) depuis `node_modules/@mediapipe/tasks-vision/wasm`, puis vérifie/télécharge `public/models/face_landmarker.task` (3 758 596 octets ; 3 essais, timeout 120 s, écriture atomique via fichier temporaire, taille minimale contrôlée). Le script est branché sur `predev` et `prebuild` dans `package.json` (en plus de `npm run models` / `npm run setup`). Aucun middleware n'existe dans l'application (Next 15, authentification dans les layouts et routes) ; la CSP `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:` + `connect-src 'self' blob:` + `worker-src 'self' blob:` autorise déjà WebAssembly et les workers locaux.
- **Scanner caméra — repli si l'API native est inutilisable** : si `window.BarcodeDetector` existe mais ne prend en charge aucun format requis (ou échoue 5 trames consécutives), `CameraScanner` bascule automatiquement sur le ponyfill ZXing WASM auto-hébergé au lieu d'afficher « détection indisponible ».
- **Bilan peau express** (`src/lib/skin-quiz.ts`, `src/components/SkinQuiz.tsx`, intégré à `/scan/cosmetic`) : questionnaire guidé en 6 étapes + revue, préremplissage depuis le profil existant, enregistrement via `PUT /api/profile` sans perte des champs hors bilan ; le résultat du scan affiche le profil réellement utilisé. Le code-barres introuvable en attente est aussi réinitialisé au début de chaque nouvelle recherche pour ne jamais rattacher une INCI au mauvais code.
- **Inspiration analysée avec REA** : parcours d'entretien Lovi (`https://interview.lovi.care` — « programme avec analyse par scan facial », recommandations de produits personnalisées) et présentation Perfect Corp AI Skin Analysis (`https://www.perfectcorp.com/business/showcase/skincare/home` — analyse de la peau à partir d'une photo/caméra puis conseils personnalisés). BELLA reprend le principe d'un entretien court avant l'analyse et d'un score d'adéquation au profil, sans inventer de produits ni de diagnostic.
- **Tests réels (30/12/2026)** : 154 tests unitaires / 13 fichiers (dont 7 nouveaux `skin-quiz.test.ts`) ; E2E `bilan-peau-cosmetic` 4,4 s, `scan-cosmetic` 6,9 s, `scanner-camera-barcode-detector` 9,6 s (mobile 390×844 sans débordement), `scan-face-mediapipe` 12,7 s (WASM et modèle servis depuis `public/`, analyse réelle dans Edge) ; `npm run build` exit 0 avec `prebuild`.

## 19. Enregistrement fiable des scans visage et plan de routine personnalisé

- **Cause du bug « Enregistrer » sans effet en production** : `DATA_ENCRYPTION_KEY` n'était pas définie dans Vercel (`/api/health` → `encryptionKeyConfigured: false`), `encryptBuffer` levait donc une erreur masquée en HTTP 500 générique ; de plus, les octets chiffrés étaient écrits sur le disque local (`data/uploads`), non persistant et en lecture seule hors `/tmp` sur Vercel. `face_scans` restait vide.
- **Chiffrement** (`src/lib/crypto.ts`) : `DATA_ENCRYPTION_KEY` (64 hex) reste la clé nominale recommandée ; à défaut, une clé est dérivée de `AUTH_SECRET` (HKDF-SHA256, sel et contexte dédiés) pour que le scan fonctionne dès lors que `AUTH_SECRET` est configuré. Le déchiffrement essaie la clé dédiée puis la clé dérivée (les fichiers restent lisibles si `DATA_ENCRYPTION_KEY` est ajoutée plus tard). Sans aucune clé exploitable, l'API répond **503** avec un message explicite (`code: 'encryption_not_configured'`) au lieu d'un 500 générique. `/api/health` expose `encryptionKeyConfigured`, `encryptionKeySource` et `encryptionAvailable` (jamais de valeur de clé). `errorResponse` (`src/lib/http.ts`) traduit cette erreur.
- **Stockage des photos** : migration additive `004_face_scans_single_scan.sql` ajoute `files.enc_data bytea` (nullable). `POST /api/scan/face` enregistre les octets chiffrés de la photo et de la vignette dans cette colonne ; `GET /api/files/[id]` lit `enc_data` en priorité et retombe sur le disque pour d'anciens fichiers. `DELETE /api/scan/face/[id]` supprime scan et fichiers dans une transaction, puis nettoie d'éventuels fichiers disque hérités.
- **Remplacement atomique** : la même migration déduplique d'éventuelles lignes `face_scans` existantes (conserve la plus récente par `user_id`) puis pose la contrainte unique `face_scans_user_id_unique (user_id)`. Le POST verrouille par utilisateur (`pg_advisory_xact_lock`), insère les nouveaux fichiers, fait l'upsert `ON CONFLICT (user_id) DO UPDATE` et ne supprime l'ancienne image (ligne `files` + éventuel fichier disque) qu'après le COMMIT ; un échec laisse l'ancien scan et son image intacts. Un compte ne voit plus qu'une seule ligne (`GET /api/scan/face` renvoie `scans` avec 0 ou 1 élément, interface « Ma photo de scan enregistrée »).
- **Quota** : le premier enregistrement consomme 1 `face_scan` (1/mois en Découverte, vérifié avant tout traitement) ; remplacer sa photo existante ne consomme pas de quota supplémentaire et reste possible une fois le quota atteint, pour ne pas bloquer la correction d'une photo.
- **Plan de routine** : références consultées avec REA (Edge headless / CDP) : AAD « 10 skin care secrets for healthier-looking skin » (SPF 30+ quotidien, nettoyage doux matin et soir, pas de gommage agressif, consulter un dermatologue), AAD « Face washing 101 » (nettoyant doux sans alcool, eau tiède, bout des doigts), AAD « Acné : diagnostic et traitement » et NHS « Acné » (6 à 8 semaines avant de juger, consulter si sévère, douloureux, soudain ou persistant), Lovi (routine matin/soir/semaine par type de peau et score d'adéquation) et Perfect Corp AI Skin Analysis (bilan de peau avant recommandations). Seules les recommandations générales de soin cosmétique sont reprises ; aucune marque ni aucun produit n'est recommandé.
- **Tests réels** : `npx tsc --noEmit` exit 0 ; **164 tests unitaires / 14 fichiers** (dont 8 nouveaux `routine-plan.test.ts` et 2 nouveaux `crypto.test.ts` : repli HKDF, déchiffrement croisé) ; `tests/integration/scans.test.ts` **5/5** (chiffrement en base sans disque, remplacement sur la même ligne, échec qui conserve l'ancien scan, contrainte unique, quota 429 sur première pose, suppression) ; E2E `scan-face-mediapipe` **12,2 s** (portrait réel `bella-portrait-1.jpg` puis `bella-portrait-2.jpg` : visage détecté, plan de routine complet avec bilan peau, enregistrement → 1 ligne, 2ᵉ enregistrement → remplacement, ancienne image 404, nouvelle 200, quota 1/1) ; `npm run build` exit 0.
