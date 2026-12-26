# BELLA — Sécurité, confidentialité et limites

## 1. Principes

- **Minimisation** : seules les données nécessaires au service sont collectées. Aucune donnée sensible n'est écrite dans les journaux applicatifs.
- **Contrôle d'accès systématique** : chaque route API vérifie la session, le rôle et la propriété des ressources.
- **Chiffrement adapté** : mots de passe hachés (scrypt), jetons de session hachés (SHA-256), photos chiffrées au repos (AES-256-GCM).
- **Consentement explicite** : CGU + confidentialité à l'inscription ; consentement IA et consentement photos de visage séparés, vérifiés côté serveur.
- **Droits des personnes** : export complet, suppression définitive, historique du profil.

## 2. Authentification et sessions

| Élément | Implémentation |
|---|---|
| Mots de passe | `crypto.scrypt` avec sel aléatoire par compte, format `scrypt$…`, comparaison à temps constant ; jamais renvoyés par l'API ni exportés |
| Sessions | Jeton aléatoire 32 octets, cookie `bella_session` `httpOnly`, `SameSite=Lax`, `Secure` en production, 14 jours ; seul le hash SHA-256 du jeton est en base |
| Révocation | Déconnexion supprime la session ; désactivation d'un compte supprime toutes ses sessions ; suppression de compte en cascade |
| Rôles | `user` / `admin` ; `requireAdmin()` sur `/api/admin/*` et contrôle d'accès à la page `/admin` |
| CSRF | Cookie SameSite=Lax + contrôle `Origin` sur les mutations (`assertSameOrigin`) |
| Limiteur de débit | En mémoire, par instance : inscription 8/h/IP, connexion 20/15 min/IP, puis limites par utilisateur sur les routes sensibles (visage 10/10 min, alimentaire 30/5 min, profil 60/15 min, assistant 30/5 min, suppression 5/h, checkout 10/15 min) |

Limites connues :

- Le limiteur est **en mémoire** : il se réinitialise au redémarrage et n'est pas partagé entre plusieurs instances.
- `clientIp()` accepte `X-Forwarded-For` tel quel. Exposée directement, l'application peut être contournée pour le rate limiting. **En production, placer BELLA derrière un reverse proxy de confiance qui réécrit `X-Forwarded-For`**, ou adapter `clientIp()` pour ne lire que l'en-tête posé par ce proxy.
- Pas encore de 2FA, pas de vérification d'e-mail, pas de réinitialisation de mot de passe en libre-service.

## 3. Confidentialité des photos

- **Consentement visage** : `skin_profiles.consent_face_at`. L'interface bloque sans consentement et `POST /api/scan/face` revérifie côté serveur (403 « Consentement requis… »).
- **Traitement local** : l'analyse MediaPipe et les mesures d'image s'exécutent dans le navigateur ; seuls les indicateurs et la photo (si l'utilisateur enregistre) sont envoyés.
- **Assainissement** : Sharp ré-encode l'image (rotation EXIF appliquée, EXIF/GPS supprimés) avant stockage ; MIME et dimensions vérifiés ; taille limitée par le schéma de validation ; image corrompue → 400.
- **Chiffrement au repos** : AES-256-GCM avec clé `DATA_ENCRYPTION_KEY` (32 octets hex), IV aléatoire par fichier, AAD `userId:fileId`. IV et tag stockés dans `files`, texte chiffré dans `data/uploads/<userId>/<storageKey>`. Seul le propriétaire peut télécharger via `GET /api/files/[id]` (`Cache-Control: private, no-store`), 404 pour tout autre utilisateur.
- **Suppression** : `DELETE /api/scan/face/[id]` efface les fichiers et la ligne (idempotent) ; la suppression du compte supprime tout le dossier `data/uploads/<userId>`.
- **Limite importante** : le serveur ne recalcule pas les indicateurs faciaux à partir de l'image ; il recalcule uniquement l'indice global (moyenne pondérée) à partir des indicateurs fournis par le client. Un client modifié pourrait donc fournir des indicateurs arbitraires. C'est un compromis assumé pour éviter une analyse serveur de la photo, à documenter dans toute promesse produit.

## 4. Données personnelles et RGPD

- **Export** (`GET /api/account`) : format `bella-export-v1` ; compte, profil, historique, routine, journal, scans (snapshots et analyses), conversations, notifications, rappels, abonnement/paiements, usage. Exclut les secrets : hash de mot de passe, IV/tag/clés de stockage, clés API. Testé en intégration et en E2E (téléchargement réel de 1,6 Ko, aucun secret).
- **Suppression** (`DELETE /api/account`) : exige le mot de passe courant (« mauvais mot de passe » → 401) et la confirmation exacte `SUPPRIMER` (sinon 400) ; suppression en cascade de toutes les tables liées + dossier de fichiers ; redirection vers `/?compte=supprime`. Testée en intégration et en E2E (ligne absente, login 401).
- **Historique du profil** : chaque enregistrement crée un instantané dans `skin_profile_history`.
- **Journalisation** : `audit_logs` contient l'acteur, l'action, le type/ID d'entité, des métadonnées ciblées et un hash d'IP (jamais l'IP en clair). Les erreurs fournisseur IA sont journalisées sans contenu de message ni secret.
- **E-mails** : `email_outbox` conserve destinataire, modèle et charge utile ; sans `RESEND_API_KEY`, les lignes restent `skipped_not_configured`. Aucun e-mail réel n'a été envoyé.

## 5. Données tierces et contenu

- **Open Beauty Facts / Open Food Facts** : données publiques ouvertes (licence ODbL pour la base OFF/OBF) ; l'URL source est conservée avec chaque produit. BELLA n'invente aucune composition : un produit inconnu renvoie 404.
- **Assistant IA** : en mode `auto`, Ollama local est privilégié (aucune donnée envoyée à un tiers). Si Gemini/OpenAI est utilisé, le résumé du profil et les 12 derniers messages sont transmis au fournisseur — l'utilisateur en est informé dans l'interface et consent explicitement (`consent_ai_at`).
- **Aucune donnée de santé n'est revendue ni utilisée à des fins publicitaires.** Le projet n'intègre aucun traceur publicitaire ni analytics tiers.

## 6. En-têtes HTTP et durcissement (`next.config.ts`)

En production : `Content-Security-Policy` restrictive (scripts `self` + WASM + CDN jsDelivr autorisé pour MediaPipe/Tesseract, images limitées à `self`, `data:`, `blob:` et aux domaines Open Beauty/Open Food Facts), `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `poweredByHeader: false`. Vérifiés en E2E sur la landing servie par `next start`.

Recommandations de production : HTTPS obligatoire (HSTS), sauvegardes chiffrées, secrets aléatoires (générés par `npm run setup`), rotation de `DATA_ENCRYPTION_KEY` à planifier (pas d'outil de rotation fourni), `ALLOW_BILLING_DEMO=false`, révocation des comptes de démonstration.

## 7. Paiements

- Stripe est prévu pour le **mode test** : `stripeConfigured()` n'accepte que les clés `sk_test_`/`sk_live_` ; `stripeTestMode()` vérifie `sk_test_`. Le webhook vérifie la signature (`constructEvent`), enregistre les événements dans `stripe_events` (idempotence) et synchronise abonnements/paiements.
- État par défaut livré : `STRIPE_SECRET_KEY=""`, `STRIPE_WEBHOOK_SECRET=""`, prix vides, `ALLOW_BILLING_DEMO=false`. La facturation renvoie `configured:false`, la page l'indique honnêtement, checkout/portal/webhook répondent 503, aucun paiement ne peut être effectué.
- **Aucune transaction réelle n'a été effectuée ni testée.** Les chemins checkout/portail/webhook avec clés de test n'ont pas été validés faute de clés. Ne pas présenter les paiements comme opérationnels sans fournir des clés test, configurer webhook et prix, puis rejouer les tests.

## 8. Limites et dette de sécurité

1. `X-Forwarded-For` et rate limiting en mémoire (voir §2).
2. Indicateurs faciaux non revérifiés côté serveur (voir §3).
3. Pas de 2FA, vérification d'e-mail ni réinitialisation de mot de passe.
4. Chiffrement des photos au niveau applicatif avec une clé unique d'instance ; la sécurité dépend de la protection de `DATA_ENCRYPTION_KEY` et du système de fichiers. Pas de KMS ni de rotation automatisée.
5. Stockage local des fichiers : pour un déploiement multi-instances, prévoir un stockage partagé chiffré ou un stockage objet avec chiffrement applicatif.
6. La CSP autorise `'unsafe-inline'` pour les styles et scripts (nécessaire au fonctionnement actuel de Next.js) ; à resserrer avec des nonces si nécessaire.
7. Les captures de recherche publiques ne font pas partie du dépôt BELLA et ne doivent pas être exposées publiquement ni réutilisées graphiquement.
