import type { Metadata } from 'next';
import { LegalShell } from '@/components/PublicChrome';

export const metadata: Metadata = { title: 'Confidentialité et données' };

export default function PrivacyPage() {
  return (
    <LegalShell title="Confidentialité & données" subtitle="Dernière mise à jour : 30 décembre 2026. Une approche lisible : ce que nous stockons, pourquoi, où, combien de temps et comment vous gardez la main.">
      <h2>1. Données que vous nous confiez</h2>
      <ul>
        <li><strong>Compte :</strong> adresse e-mail, nom, mot de passe haché (scrypt) si vous vous connectez par e-mail, rôle, dates de connexion.</li>
        <li><strong>Connexion Google (facultative) :</strong> si vous utilisez « Continuer avec Google », Google nous confirme votre identité vérifiée : identifiant de compte Google (sub), adresse e-mail vérifiée, nom et, le cas échéant, URL de photo de profil publique. Ces informations sont conservées avec votre compte pour permettre la connexion. BELLA ne reçoit et ne stocke aucun jeton d’accès ou de rafraîchissement Google et n’accède à aucune autre donnée Google (Gmail, contacts, fichiers, etc.). Vous pouvez continuer à supprimer votre compte à tout moment.</li>
        <li><strong>Profil de peau :</strong> type de peau, sensibilité, préoccupations, objectifs, habitudes, préférences, allergies déclarées, grossesse/allaitement, ingrédients à éviter, notes libres.</li>
        <li><strong>Photos et scans :</strong> photos de visage que vous choisissez de scanner, indicateurs calculés, qualité de photo, résumé, métadonnées du modèle. Les photos sont réencodées (suppression EXIF/GPS), chiffrées au repos et ne quittent pas votre navigateur pour l’analyse.</li>
        <li><strong>Analyses produits :</strong> codes-barres, listes INCI, fiches Open Beauty Facts / Open Food Facts, identifications UPCitemdb (titre et marque uniquement, sans composition), scores et explications.</li>
        <li><strong>Suivi :</strong> journal cutané, habitudes cochées, rappels, notifications, conversations avec l’assistant IA.</li>
        <li><strong>Facturation :</strong> identifiants Stripe, plan, statut, historique de paiements. Les données de carte ne transitent jamais par BELLA.</li>
      </ul>
      <h2>2. Pourquoi ces données sont traitées</h2>
      <p>Pour fournir le service que vous demandez (profil, routine, scans, suivi, assistant), pour la sécurité (prévention des abus, journal d’audit) et pour la facturation lorsque vous souscrivez un abonnement. Les données de peau et de santé que vous saisissez sont utilisées uniquement pour personnaliser vos analyses. Vous pouvez utiliser BELLA sans renseigner de donnée de santé, mais certaines fonctionnalités seront moins précises.</p>
      <h2>3. Consentements séparés</h2>
      <ul>
        <li><strong>Scan visage :</strong> vous devez autoriser explicitement l’analyse de photo dans votre profil. Vous pouvez retirer ce consentement à tout moment ; les scans déjà enregistrés restent supprimables.</li>
        <li><strong>Assistant IA :</strong> vous devez autoriser explicitement l’assistant dans votre profil. Le fournisseur d’IA reçoit un résumé textuel de votre profil et l’historique de la conversation, jamais vos photos.</li>
      </ul>
      <h2>4. Qui traite vos données</h2>
      <ul>
        <li><strong>Hébergement de l’instance :</strong> l’éditeur de l’instance sur laquelle vous êtes inscrit (base PostgreSQL, stockage des fichiers chiffrés).</li>
        <li><strong>Google (Google Identity Services / OAuth 2.0) :</strong> uniquement si vous choisissez « Continuer avec Google », pour vérifier votre identité et votre adresse e-mail. Aucune donnée de profil, de santé ou de scan ne lui est transmise.</li>
        <li><strong>Open Beauty Facts / Open Food Facts :</strong> lors d’une recherche par code-barres, le code-barres est envoyé à ces bases ouvertes. Aucune donnée de profil n’est envoyée.</li>
        <li><strong>UPCitemdb :</strong> si le code-barres n’est connu ni du catalogue local ni d’Open Beauty Facts, il est envoyé côté serveur à UPCitemdb (essai gratuit, 100 recherches par jour au maximum) pour obtenir uniquement un titre et une marque. La description, les images et les offres ne sont pas utilisées. Aucune donnée de profil, de santé ou de scan n’est transmise ; les erreurs et limites de requêtes ne sont jamais mises en cache.</li>
        <li><strong>Fournisseur d’IA :</strong> Ollama local (par défaut, aucune donnée ne quitte le serveur de l’instance) ou, si l’administrateur le configure, Gemini ou OpenAI. Dans ce dernier cas, le résumé du profil et les messages de la conversation sont transmis au fournisseur.</li>
        <li><strong>Stripe :</strong> lorsque les paiements sont activés, Stripe reçoit votre e-mail et les informations de facturation nécessaires.</li>
        <li><strong>Resend :</strong> si configuré, pour l’envoi d’e-mails transactionnels et de rappels.</li>
      </ul>
      <h2>5. Sécurité</h2>
      <ul>
        <li>Mots de passe hachés avec scrypt et sel aléatoire par compte.</li>
        <li>Connexion Google OAuth 2.0 : PKCE, cookie d’état signé et à durée limitée, jeton d’identité vérifié (signature, émetteur, audience, expiration, nonce) ; aucun jeton Google stocké.</li>
        <li>Sessions par cookie HttpOnly, SameSite=Lax, Secure en production ; jeton stocké haché en base.</li>
        <li>Fichiers chiffrés au repos en AES-256-GCM, avec authentification liée au fichier et à son propriétaire.</li>
        <li>Contrôle d’accès propriétaire sur chaque ressource ; les administrateurs ne peuvent pas lire le contenu des fichiers des utilisateurs via l’interface d’administration.</li>
        <li>Limitation de débit, validation stricte des entrées, en-têtes de sécurité HTTP (CSP, HSTS en production, X-Frame-Options, etc.).</li>
        <li>Journaux d’audit sans contenu sensible ; adresses IP hachées avec un secret serveur.</li>
      </ul>
      <h2>6. Durée de conservation</h2>
      <p>Vos données sont conservées tant que votre compte est actif. Les sessions expirent après 14 jours. Les caches de recherche (Open Food Facts, Open Beauty Facts, UPCitemdb) sont rafraîchis selon leur durée de validité (30 jours pour les fiches produits, 24 heures pour les absences). La suppression du compte efface immédiatement les données applicatives et les fichiers chiffrés ; les journaux d’audit peuvent être conservés sous forme pseudonymisée (identifiant utilisateur mis à NULL) à des fins de sécurité.</p>
      <h2>7. Vos droits</h2>
      <ul>
        <li><strong>Accès et portabilité :</strong> export JSON complet depuis Paramètres → Données (ou via l’API).</li>
        <li><strong>Rectification :</strong> modification directe de votre profil, de votre journal et de vos rappels.</li>
        <li><strong>Effacement :</strong> suppression du compte et des fichiers. Vous pouvez aussi supprimer un scan visage individuellement et une conversation IA.</li>
        <li><strong>Retrait du consentement :</strong> désactivation de l’assistant IA ou du scan visage dans votre profil.</li>
        <li><strong>Opposition / réclamation :</strong> contactez l’éditeur de l’instance et, le cas échéant, votre autorité de protection des données.</li>
      </ul>
      <h2>8. Cookies</h2>
      <p>BELLA n’utilise aucun cookie publicitaire ni traceur tiers. Un cookie de session strictement nécessaire est déposé après connexion. Pendant une connexion Google, un cookie technique `bella_oauth_state` (HttpOnly, SameSite=Lax, 10 minutes) sécurise le retour depuis Google, puis il est effacé. Les polices et scripts sont servis par l’application ; le bouton Google est un simple lien, sans script Google intégré aux pages BELLA.</p>
      <h2>9. Mineurs</h2>
      <p>BELLA n’est pas destinée aux personnes de moins de 16 ans sans accompagnement d’un représentant légal. Certaines fonctionnalités (grossesse, actifs forts) nécessitent l’avis d’un professionnel de santé.</p>
    </LegalShell>
  );
}
