// Réponses standard BELLA : affichées immédiatement, sans appel à un fournisseur d'IA.
// Elles décrivent uniquement le fonctionnement réel de l'application et ne remplacent pas l'IA.

export interface AssistantFaqItem {
  id: string;
  question: string;
  answer: string;
}

export const ASSISTANT_FAQ: AssistantFaqItem[] = [
  {
    id: 'scanner-produit',
    question: 'Comment scanner un produit ?',
    answer:
      'Ouvrez « Scanner cosmétique » pour un soin ou « Scanner alimentaire » pour un aliment. Vous pouvez saisir le code-barres, le viser avec la caméra (code-barres ou QR code) ou, pour un cosmétique, passer à l’onglet « Liste INCI » pour recopier la liste d’ingrédients ou la photographier (OCR dans votre navigateur). La fiche est cherchée dans le catalogue local puis dans Open Beauty Facts ; l’analyse s’affiche avec le détail du score.',
  },
  {
    id: 'produit-introuvable',
    question: 'Produit introuvable, que faire ?',
    answer:
      'Un message « Produit introuvable » signifie que le code-barres n’est pas référencé dans Open Beauty Facts (ce n’est pas une panne) ou que sa fiche n’a pas de liste INCI. BELLA n’invente alors aucun produit ni aucune composition. Pour un cosmétique, passez à l’onglet « Liste INCI » : recopiez la liste au dos du produit ou photographiez-la, relisez le texte reconnu, puis lancez l’analyse. Vous pouvez aussi réessayer plus tard si la fiche est complétée dans Open Beauty Facts.',
  },
  {
    id: 'ordre-routine',
    question: 'Dans quel ordre appliquer ma routine ?',
    answer:
      'Le matin : nettoyant doux → lotion/soin ciblé si besoin → hydratant → protection solaire SPF (toujours en dernière étape). Le soir : nettoyant → soin ciblé (un seul actif fort à la fois) → hydratant. Laissez absorber quelques secondes entre deux couches, introduisez un produit à la fois et espacez les exfoliants. L’ordre exact de votre routine générée est disponible dans l’onglet « Routine ».',
  },
  {
    id: 'scan-visage',
    question: 'Que mesure le scan visage ?',
    answer:
      'Le scan visage analyse une photo dans votre navigateur avec MediaPipe Face Landmarker : luminosité, netteté, cadrage, éclat, uniformité, rougeur relative, texture et symétrie. Les indices sont indicatifs et relatifs à la photo, sans diagnostic médical. Pour des scans comparables, gardez la même lumière, la même distance et le même maquillage ; une photo de face, visage dégagé, est nécessaire.',
  },
  {
    id: 'confidentialite',
    question: 'Mes photos sont-elles envoyées à l’IA ?',
    answer:
      'Non. L’analyse d’image s’exécute dans votre navigateur ; aucune photo n’est transmise à l’assistant IA. Un scan enregistré est réencodé puis chiffré dans votre espace. L’assistant reçoit seulement un résumé texte de votre profil, l’historique de la conversation et, si disponibles, vos produits et recommandations vérifiées. Vous pouvez retirer votre consentement dans « Profil → Consentements ».',
  },
];

export function findAssistantFaq(id: string): AssistantFaqItem | undefined {
  return ASSISTANT_FAQ.find((item) => item.id === id);
}
