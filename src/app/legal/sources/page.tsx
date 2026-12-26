import type { Metadata } from 'next';
import { LegalShell } from '@/components/PublicChrome';

export const metadata: Metadata = { title: 'Sources & licences' };

export default function SourcesPage() {
  return (
    <LegalShell title="Sources & licences" subtitle="BELLA s’appuie sur des bases ouvertes, des modèles publiés et des sources réglementaires générales. Voici la transparence complète.">
      <h2>Données produits</h2>
      <ul>
        <li><strong>Open Beauty Facts</strong> — base collaborative de cosmétiques, licence ODbL. Les fiches sont importées à la demande par code-barres ou via un catalogue de 19 produits sourcés. Les données peuvent être incomplètes ou erronées ; la source est affichée sur chaque analyse.</li>
        <li><strong>Open Food Facts</strong> — base collaborative alimentaire, licence ODbL. Nutri-Score, groupe NOVA, additifs, nutriments et allergènes sont repris tels quels, sans extrapolation.</li>
      </ul>
      <h2>Base d’ingrédients</h2>
      <p>La base interne a été rédigée pour BELLA. Chaque fiche cite ses sources générales :</p>
      <ul>
        <li>CosIng — base réglementaire des ingrédients cosmétiques de la Commission européenne.</li>
        <li>Cosmetic Ingredient Review (CIR) — évaluations de sécurité publiées.</li>
        <li>Règlement (UE) 2023/1545 sur l’étiquetage des allergènes parfumants.</li>
        <li>Règlement (UE) 2022/1531 interdisant le Lilial (butylphényl méthylpropional).</li>
        <li>Recommandations générales de prudence sur la vitamine A topique pendant la grossesse et l’allaitement.</li>
        <li>Littérature dermatologique générale sur la niacinamide, la vitamine C, les rétinoïdes, les acides, l’acide azélaïque, l’acide tranexamique, la caféine et les peptides.</li>
      </ul>
      <p>Ces fiches sont des synthèses vulgarisées : elles ne constituent pas une évaluation réglementaire ni un avis médical et ne remplacent pas la lecture de l’étiquette ou l’avis d’un professionnel.</p>
      <h2>Analyse visage</h2>
      <ul>
        <li><strong>MediaPipe Face Landmarker</strong> (Google, paquet @mediapipe/tasks-vision, licence Apache 2.0) — détection de 478 points de repère, exécutée dans le navigateur avec WebAssembly/WebGL.</li>
        <li><strong>Modèle face_landmarker.task</strong> — distribué publiquement par Google via storage.googleapis.com/mediapipe-models ; licence associée Apache 2.0.</li>
        <li><strong>Mesures</strong> — formules originales de BELLA (espace colorimétrique CIE Lab, écart-type, gradient de Sobel, comptage de reflets) documentées dans le code source et dans la page « Limites médicales & IA ».</li>
      </ul>
      <h2>OCR et codes-barres</h2>
      <ul>
        <li><strong>Tesseract.js</strong> (licence Apache 2.0) pour la reconnaissance de texte des étiquettes INCI, dans le navigateur. Les modèles de langue sont chargés depuis le CDN public tessdata.</li>
        <li><strong>BarcodeDetector</strong> — API native du navigateur lorsqu’elle est disponible ; sinon la saisie manuelle du code-barres reste accessible.</li>
      </ul>
      <h2>Assistant IA</h2>
      <ul>
        <li><strong>Ollama</strong> local avec le modèle qwen2.5:3b (licence Apache 2.0 pour la famille Qwen2.5) — fournisseur par défaut, aucune donnée n’est envoyée hors du serveur de l’instance.</li>
        <li><strong>Gemini</strong> (Google) ou <strong>OpenAI</strong> — uniquement si l’administrateur fournit une clé. Le fournisseur réellement utilisé est affiché avec chaque conversation.</li>
      </ul>
      <h2>Polices</h2>
      <p>Fraunces et Manrope sont distribuées sous licence SIL Open Font License 1.1 et auto-hébergées. Aucune police propriétaire n’est reprise d’un site tiers.</p>
      <h2>Marque et éléments visuels</h2>
      <p>Le nom BELLA, le logotype, les illustrations CSS/SVG, les textes et la palette sont originaux. Aucun logo, texte, témoignage, photo, police ou élément graphique d’un site tiers n’est réutilisé.</p>
    </LegalShell>
  );
}
