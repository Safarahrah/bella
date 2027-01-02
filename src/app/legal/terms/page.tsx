import type { Metadata } from 'next';
import { LegalShell } from '@/components/PublicChrome';

export const metadata: Metadata = { title: 'Conditions d’utilisation' };

export default function TermsPage() {
  return (
    <LegalShell title="Conditions d’utilisation" subtitle="Dernière mise à jour : 25 décembre 2026. En créant un compte, vous acceptez les règles ci-dessous.">
      <h2>1. Objet du service</h2>
      <p>
        BELLA est une plateforme indépendante de bien-être cutané et de cosmétique. Elle propose un profil de peau, une routine personnalisée générée par règles, des analyses d’images et de produits, un assistant conversationnel et un suivi dans le temps. BELLA n’est ni un service médical, ni un dispositif médical, ni une pharmacie.
      </p>
      <h2>2. Compte et sécurité</h2>
      <ul>
        <li>Vous vous engagez à fournir une adresse e-mail exacte et à garder votre mot de passe confidentiel.</li>
        <li>Vous êtes responsable de l’activité réalisée depuis votre compte. Signalez-nous toute utilisation non autorisée.</li>
        <li>Nous pouvons désactiver un compte en cas d’abus, de tentative d’intrusion ou de non-respect de ces conditions.</li>
      </ul>
      <h2>3. Conseils, limites et absence de diagnostic</h2>
      <p>
        Les indices, scores, routines et réponses de l’assistant sont fournis à titre informatif et ne constituent pas un avis médical. Ne les utilisez pas pour diagnostiquer, traiter ou prévenir une maladie. En cas de lésion qui change, saigne, démange fortement, de douleur, d’infection ou de réaction allergique, consultez immédiatement un professionnel de santé.
      </p>
      <h2>4. Contenu généré par IA</h2>
      <p>
        L’assistant IA peut se tromper, omettre une information ou mal interpréter votre question. Vérifiez les informations importantes auprès de sources fiables ou d’un professionnel. N’utilisez jamais l’assistant pour une urgence médicale.
      </p>
      <h2>5. Prix et abonnements</h2>
      <p>
        BELLA propose une offre unique : l’abonnement mensuel BELLA Pro à 19,99 USD (US$19.99) par mois, sans essai gratuit. La création d’un compte et le renseignement du profil de peau sont gratuits ; l’accès aux fonctions d’analyse (routine, scans, assistant IA, suivi) nécessite un abonnement BELLA Pro actif. Lorsque Stripe est configuré, le paiement est traité par Stripe et l’abonnement est régi par les conditions de Stripe. Vous pouvez résilier à tout moment ; l’accès aux fonctionnalités payantes reste actif jusqu’à la fin de la période en cours. Aucun paiement réel n’est possible sur une installation dont Stripe n’est pas configuré.
      </p>
      <h2>6. Utilisation acceptable</h2>
      <ul>
        <li>Ne pas téléverser de contenu illégal, ni de photos de personnes sans leur consentement.</li>
        <li>Ne pas tenter de contourner les quotas, de perturber le service ou d’extraire massivement les données.</li>
        <li>Ne pas utiliser le service pour harceler, discriminer ou porter atteinte à autrui.</li>
      </ul>
      <h2>7. Propriété intellectuelle</h2>
      <p>
        La marque BELLA, ses textes, son interface et ses éléments graphiques originaux sont protégés. Les données ouvertes Open Beauty Facts et Open Food Facts restent soumises à leurs licences respectives (ODbL). Les polices Fraunces et Manrope sont distribuées sous licence SIL Open Font License.
      </p>
      <h2>8. Suppression du compte</h2>
      <p>Vous pouvez supprimer définitivement votre compte depuis les paramètres. La suppression entraîne l’effacement des données applicatives et des fichiers chiffrés associés, sans possibilité de récupération.</p>
      <h2>9. Évolution des conditions</h2>
      <p>Nous pouvons mettre à jour ces conditions pour refléter des évolutions légales ou fonctionnelles. La date de mise à jour figure en tête de page. En cas de modification substantielle, une information vous sera présentée dans l’application.</p>
      <h2>10. Contact</h2>
      <p>Pour toute question, utilisez le canal de support indiqué dans votre espace ou contactez l’éditeur de l’instance.</p>
    </LegalShell>
  );
}
