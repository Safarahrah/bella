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
| Export RGPD | `GET /api/account` : format `bella-export-v1`, téléchargement depuis les réglages, sans hash ni secret | Testé (intégration + E2E) |
| Suppression définitive | Mot de passe + « SUPPRIMER », cascade base + suppression des fichiers, redirection `/?compte=supprime` | Testé (intégration + E2E) |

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
- Deux entrées : code-barres (catalogue local puis Open Beauty Facts) ou liste INCI (saisie manuelle ou OCR Tesseract.js dans le navigateur).
- Moteur `cosmetic-rules-v1` sur 70 ingrédients : score global = sécurité 40 % + efficacité 35 % + adéquation au profil 25 %, avec détail de chaque delta et taux de reconnaissance.
- INCI inconnue (aucun ingrédient reconnu) → « Analyse impossible : aucun ingrédient n'a été reconnu dans la liste. », sécurité = 0, adéquation = 0, mention « partiellement reconnue ».
- Quota plan Découverte : 3 analyses/jour ; un code-barres introuvable (404) ne consomme pas de quota.
- **État** : Testé (unitaire + intégration + E2E : code-barres local, INCI à 86 % avec 6/7 reconnus, INCI inconnue, 4ᵉ analyse bloquée par quota). **OCR : non testé en E2E** ( voir `BELLA_TESTS.md`).

### 5.2 Scan alimentaire (`/scan/food`)
- Recherche par code-barres via Open Food Facts, cache local `food_products` de 30 jours.
- Moteur `food-rules-v1` : score « repère alimentaire » (base 68, Nutri-Score, NOVA, additifs, sucres, graisses saturées, sel, fibres, protéines, alcool pendant grossesse, allergènes déclarés, profil imperfections).
- Alertes allergènes et grossesse ; distinction explicite entre repère de bien-être et diagnostic.
- **État** : Testé (unitaire + intégration + E2E : Nutella réel, code inconnu → erreur explicite, second scan servi par le cache).

### 5.3 Scan visage (`/scan/face`)
- Consentement explicite obligatoire : l'interface bloque sans `consentFaceAt` et le serveur revérifie (403).
- Analyse locale dans le navigateur : MediaPipe FaceLandmarker (WASM, CPU) + calculs couleur Lab, texture, symétrie, qualité photo.
- Sans visage détecté : avertissement « Aucun visage détecté », notice « Photo non exploitable en l'état », enregistrement désactivé.
- Enregistrement : ré-encodage Sharp sans EXIF/GPS, miniature, chiffrement AES-256-GCM (AAD `userId:fileId`), indice global recalculé serveur, quota mensuel (1/mois en Découverte), téléchargement propriétaire uniquement, suppression avec effacement des fichiers.
- **État** : Testé (intégration : consentement, image corrompue, EXIF retiré, chiffrement disque, propriété, quota, suppression ; E2E : chargement réel du modèle et « Aucun visage détecté » sur image unie). **Précision sur de vrais visages : non validée** (voir limites).

## 6. Assistant IA (`/assistant`)

- Conversation persistée (`conversations`, `messages`) avec historique, reprise et suppression.
- Requiert un profil complet et le consentement IA (`consentAiAt`), sinon 400/403.
- Fournisseur réel uniquement : Ollama local (`qwen2.5:3b` par défaut), Gemini (`gemini-flash-latest`), ou API OpenAI-compatible.
- Prompt système prudent : français, 150–250 mots, pas de diagnostic, orientation médicale en cas de signes d'alerte, prudence grossesse, pas de mélange d'actifs, SPF, pas d'images.
- Détection heuristique de sujets sensibles (urgence psychologique, urgence allergique, orientation médicale, grossesse) enregistrée dans `messages.safety_flag`.
- Repli de sécurité en cas d'indisponibilité totale : message explicitement étiqueté « Réponse de sécurité prédéfinie », `fallback: true`, non compté dans le quota.
- **État** : Testé (intégration + E2E : réponse réelle Ollama enregistrée, persistance et réouverture). Gemini/OpenAI : implémentés, non validés faute de clé/503.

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

## 9. Catalogue (`/catalog`)

- Liste des produits internes avec filtres par catégorie et recherche.
- **État** : Implémenté ; la route `GET /api/products` est couverte indirectement ; pas de scénario E2E dédié.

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

- Compte (e-mail, plan, ancienneté), état des consentements avec lien vers le profil pour les modifier, historique des versions du profil, export RGPD téléchargeable, suppression définitive avec confirmation renforcée. Il n'existe pas de changement de mot de passe en libre-service (non implémenté).
- **État** : Export et suppression testés (intégration + E2E) ; l'historique de profil et les consentements sont couverts par les tests d'intégration du profil. Voir `BELLA_SECURITY.md` pour les limites.

## 13. Limites fonctionnelles connues

- Pas de vérification d'e-mail ni de réinitialisation de mot de passe par e-mail (l'outbox est prête mais Resend n'est pas configuré).
- Pas de paiements réels testés.
- Pas de scan maquillage/cheveux ni de boutique.
- L'analyse de visage n'a pas été validée sur un panel de vraies photos.
- Le limiteur de débit est en mémoire, par instance, et fait confiance à `X-Forwarded-For` (à corriger avant exposition publique).
