import type { Metadata } from 'next';
import { LegalShell } from '@/components/PublicChrome';

export const metadata: Metadata = { title: 'Limites médicales & IA' };

export default function MedicalPage() {
  return (
    <LegalShell title="Limites médicales & IA" subtitle="Ce que BELLA fait, ce qu’elle ne fait pas, et comment lire ses indices avec discernement.">
      <h2>BELLA n’est pas un outil de diagnostic</h2>
      <p>
        BELLA ne diagnostique aucune maladie de la peau, ne détecte pas le cancer cutané, ne remplace pas un examen clinique et ne prescrit aucun médicament. Nos indices sont des repères de bien-être et d’apparence, destinés à vous aider à mieux connaître vos habitudes et à dialoguer avec un professionnel si besoin.
      </p>
      <h2>Quand consulter sans attendre</h2>
      <ul>
        <li>Une lésion qui change de taille, de forme, de couleur, saigne ou ne guérit pas.</li>
        <li>Une douleur importante, une infection suspectée (chaleur, pus, fièvre) ou un gonflement du visage.</li>
        <li>Une réaction allergique avec difficulté à respirer, gonflement des lèvres ou des paupières : appelez le 15 ou le 112.</li>
        <li>Une détresse psychologique ou des idées suicidaires : contactez le 3114 (France, gratuit, 24h/24) ou les urgences.</li>
      </ul>
      <h2>Comment fonctionne le scan visage</h2>
      <p>
        Le navigateur détecte des points de repère du visage avec MediaPipe Face Landmarker (modèle public Google, exécuté localement). Il mesure ensuite, dans des zones anatomiques (front, joues, nez, contour des yeux, menton), la luminosité et les composantes chromatiques en espace Lab, la variation locale de texture (fréquence spatiale) et les reflets. Les indices affichés (0 à 100) sont orientés de sorte qu’un score plus élevé corresponde à un aspect généralement jugé favorable.
      </p>
      <ul>
        <li><strong>Mesuré :</strong> éclat (luminosité), uniformité (écart colorimétrique et de luminance), rougeur relative, contraste du contour des yeux, texture, micro-reliefs, brillance, symétrie.</li>
        <li><strong>Estimé par combinaison :</strong> « confort hydratant » et « barrière » sont des composites d’éclat, d’uniformité, de texture et de rougeur. Ils ne mesurent pas l’eau de la peau.</li>
        <li><strong>Non évalué :</strong> rides dynamiques, relâchement, lésions, cancers, acné inflammatoire profonde, pathologies. Une photo ne le permet pas.</li>
      </ul>
      <h2>Qualité et biais de la photo</h2>
      <p>La lumière, la balance des blancs, la résolution, l’angle, le maquillage, la pilosité, la couleur de peau, l’âge et l’objectif de l’appareil influencent les mesures. Nous calculons un indice de qualité (luminosité, netteté, cadrage, pose) et refusons les photos trop mauvaises. Un indice plus bas d’un scan à l’autre peut refléter un changement de lumière plutôt qu’un changement de peau. Utilisez le même cadre et une lumière du jour indirecte pour comparer.</p>
      <h2>Analyse des cosmétiques</h2>
      <p>L’analyse croise la liste INCI avec une base interne d’ingrédients (plus de 70 entrées couvrant les familles fréquentes) et des règles explicites : sécurité (irritation, parfum, comédogénicité, grossesse, ingrédients interdits), efficacité (actifs alignés avec vos objectifs et catégorie) et adéquation (type de peau, sensibilité, préférences). Limites : la concentration, le pH, la formulation finale, les allergènes non déclarés et les ingrédients inconnus ne sont pas évalués. Le taux de reconnaissance est toujours affiché.</p>
      <h2>Analyse alimentaire</h2>
      <p>Les données proviennent d’Open Food Facts (Nutri-Score, groupe NOVA, additifs, nutriments, allergènes). Le score est un repère de bien-être explicable, pas une prescription nutritionnelle. Le lien entre alimentation et acné est individuel et multifactoriel : nous formulons des prudences, jamais des interdits.</p>
      <h2>Assistant IA</h2>
      <p>
        L’assistant utilise un modèle de langage réel derrière une API (Ollama local, Gemini ou OpenAI selon la configuration de l’instance). Il reçoit votre profil résumé et les derniers messages. Il ne voit pas vos photos. Il applique des consignes de prudence (pas de diagnostic, prudence grossesse, orientation vers les urgences) et ses réponses peuvent comporter des erreurs. Une détection par mots-clés oriente les sujets urgents vers un message de sécurité ; elle n’est pas exhaustive. En cas d’indisponibilité totale des fournisseurs, seules les réponses de sécurité prédéfinies peuvent être affichées, et elles sont clairement signalées.
      </p>
      <h2>Grossesse, allaitement et traitements</h2>
      <p>Les rétinoïdes sont exclus des routines et signalés en analyse pendant la grossesse et l’allaitement. Cette règle ne remplace pas l’avis de votre médecin ou sage-femme, notamment pour l’acide azélaïque, l’acide salicylique, les huiles essentielles, le peroxyde de benzoyle ou tout traitement en cours.</p>
    </LegalShell>
  );
}
