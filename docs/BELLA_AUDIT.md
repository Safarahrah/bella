# BELLA — Audit initial et décisions d'originalité

Date : 26 décembre 2026 · Périmètre : **pages publiques uniquement**

## 1. Objectif et méthode

BELLA a été conçu comme une plateforme **indépendante** de suivi et de compréhension de la peau. La phase d'audit initiale a porté uniquement sur des pages publiques de sites concurrents, afin de comprendre le positionnement, les parcours et le ton du marché sans jamais copier d'actifs propriétaires ni prétendre accéder à des parties privées.

Méthode et limites :

- Seules des pages **publiques** ont été consultées.
- **Aucune page privée, aucun back-office, aucune API interne** n'ont été consultés. Aucune authentification n'a été contournée.
- Aucun élément n'a été téléchargé pour être réutilisé dans BELLA : ni logo, ni image, ni police, ni texte.
- Les captures de recherche de cette phase ne font pas partie du dépôt BELLA.
- L'outil REA/Ghidra/IDA n'a pas été utilisé pour analyser du HTML/CSS/JS : ces technologies ne sont pas des binaires compilés. Aucune analyse binaire n'a été lancée sur ce projet.

## 2. Ce qui a guidé la conception

| Dimension | Constat général du marché | Traduction dans BELLA |
|---|---|---|
| Positionnement | Plateformes de soin de la peau personnalisé, orientées compréhension de la peau et routine | Promesse générique reformulée : « Votre peau a une histoire. Apprenons à la lire. » |
| Onboarding | Questionnaires de profil (type de peau, préoccupations, habitudes) | Profil de peau structuré et versionné (`skin_profiles`, `skin_profile_history`) |
| Analyse produit | Notation d'adéquation de produits cosmétiques | Moteur original `cosmetic-rules-v1` sur base INCI curatée + Open Beauty Facts, avec sous-scores explicités |
| Routine | Recommandations de routine matin/soir | Moteur original `routine-rules-v1` sur catalogue interne et profil |
| Scans | Analyse de la peau, des produits et de l'alimentation | Scans **visage** (MediaPipe local), **cosmétique** (INCI + code-barres) et **alimentaire** (Open Food Facts) |
| Contenu | Pages FAQ, ingrédients, marques, produits, insights, offres | Pages légales originales, catalogue interne, assistant IA prudent, suivi |
| Facturation | Abonnements et offres | Stripe test uniquement, désactivé par défaut, aucun paiement réel effectué |
| Identité visuelle | Palettes et typographies propres à chaque marque | Design system original BELLA : crème/forêt/argile/or, polices libres OFL Fraunces + Manrope auto-hébergées |

## 3. Décisions d'originalité et de conformité

1. **Marque et contenus originaux.** Le nom « BELLA », les textes, la landing, les pages légales et le design system ont été rédigés et conçus pour ce projet.
2. **Aucune ressource propriétaire.** Les seules polices sont Fraunces et Manrope (licence SIL OFL), auto-hébergées dans `public/fonts/`. Les icônes viennent de `lucide-react` (licence ISC). Les photos sont fournies par l'utilisateur ou issues d'Open Beauty Facts / Open Food Facts.
3. **Pas de diagnostic médical.** L'interface répète que BELLA est un outil de bien-être cutané. Les scores sont des estimations explicables, pas des diagnostics. Les signes d'alerte renvoient vers un professionnel de santé (page `/legal/medical`).
4. **Pas de fausse IA ni de faux scores.** L'assistant n'affiche jamais de réponse prédéfinie comme une réponse d'IA : le repli de sécurité est étiqueté « Réponse de sécurité prédéfinie ». Le scan visage exécute un vrai modèle (MediaPipe FaceLandmarker) et ne produit jamais de note aléatoire ; une liste INCI inconnue donne « Analyse impossible » plutôt qu'un score inventé.
5. **Données réelles et sourcées.** Les compositions cosmétiques proviennent d'une base interne curatée (70 ingrédients, sourcée) et d'Open Beauty Facts ; les produits alimentaires d'Open Food Facts avec cache de 30 jours.
6. **Séparation des environnements.** Stripe est en mode test uniquement et désactivé par défaut. Aucune transaction réelle n'a été effectuée. Aucun déploiement en production n'a été fait.

## 4. Périmètre fonctionnel assumé

- BELLA ne propose pas de scan maquillage/cheveux ni de boutique : seuls les scans visage, cosmétique et alimentaire sont implémentés et testés.
- Le catalogue de produits est un jeu de 19 produits seed issus d'Open Beauty Facts, destiné à démontrer le moteur ; il n'a pas la couverture d'un catalogue commercial.
- Les fondations sont posées pour un usage privé ou une démonstration technique ; voir `docs/BELLA_DEPLOYMENT.md` pour les prérequis avant toute mise en ligne publique.

## 5. Renommage en BELLA

Le projet a été renommé intégralement en **BELLA** : identité visuelle et textuelle, métadonnées, interface, e-mails et notifications, documentation, comptes de démonstration et base locale dédiée. Les règles métier, algorithmes, quotas, API, authentification, scans et parcours utilisateurs sont restés inchangés (voir `BELLA_JOURNAL.md`).

## 6. Évolution du 27 décembre 2026 — catalogue ouvert, recommandations et visuels

- **Open Beauty Facts** : base ouverte sous licence **ODbL 1.0**. BELLA conserve et affiche l'attribution « Open Beauty Facts », l'URL source, l'identifiant source et la date de synchronisation ; la licence est rappelée dans `/legal/sources`, le catalogue et la fiche produit. Toute redistribution d'une base dérivée doit respecter le partage à l'identique. Aucun import massif : seules des fiches ciblées (scan d'un code-barres absent ou action explicite « Importer la fiche ») rejoignent la base locale.
- **Visuels** : les deux portraits (`public/images/bella-portrait-1.jpg`, `bella-portrait-2.jpg`) ont été fournis par la fondatrice pour illustrer le site ; ils ne proviennent ni d'une banque d'images ni d'un site tiers. Ils sont servis localement, sans EXIF, et présentés comme illustrations du principe de scan 3D (aucune mesure n'est calculée dessus). Les anciennes illustrations SVG et métriques factices de la page d'accueil ont été retirées.
- **Recommandations et IA** : les propositions du moteur `reco-rules-v1` sont déterministes et badgées « Recommandation vérifiée » ; les réponses de l'assistant sont distinguées des données vérifiées et ne doivent pas inventer de composition, de propriété ou de résultat clinique. Aucun contenu propriétaire n'a été repris.
