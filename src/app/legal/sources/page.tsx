import type { Metadata } from 'next';
import { LegalShell } from '@/components/PublicChrome';

export const metadata: Metadata = { title: 'Sources & licences' };

export default function SourcesPage() {
  return (
    <LegalShell title="Sources & licences" subtitle="BELLA s’appuie sur des bases ouvertes, des modèles publiés et des sources réglementaires générales. Voici la transparence complète.">
      <h2>Données produits</h2>
      <ul>
        <li><strong>Open Beauty Facts</strong> — base collaborative de cosmétiques, licence ODbL 1.0 (attribution obligatoire et partage à l’identique des bases dérivées). BELLA interroge son API officielle (<a href="https://world.openbeautyfacts.org/" target="_blank" rel="noopener noreferrer">world.openbeautyfacts.org</a>) avec mise en cache, import contrôlé et priorisation des soins peau, visage, corps et hygiène. Un catalogue initial de 19 produits sourcés est fourni, puis les fiches sont ajoutées à la demande (scan code-barres, recherche ou import explicite). Les données peuvent être incomplètes ou erronées : la source, la date de synchronisation, la complétude et les informations manquantes sont affichées, et chaque fiche permet un signalement.</li>
        <li><strong>UPCitemdb</strong> — service tiers d’identification de produits par code-barres, utilisé uniquement en dernier recours côté serveur lorsque le catalogue local et Open Beauty Facts ne connaissent pas le code-barres. Seuls le <em>titre</em> et la <em>marque</em> sont lus et affichés comme « Produit identifié » avec la source ; la description, les images et les offres ne sont jamais analysées ni enregistrées. La liste INCI est ensuite demandée par photo ou saisie, vérifiée par l’utilisateur, puis enregistrée dans le catalogue local. Aucune donnée de profil n’est transmise.</li>
        <li><strong>Open Food Facts</strong> — base collaborative alimentaire, licence ODbL. Nutri-Score, groupe NOVA, additifs, nutriments et allergènes sont repris tels quels, sans extrapolation.</li>
      </ul>
      <h2>Recommandations & assistant IA</h2>
      <p>Les recommandations personnalisées sont calculées par des règles déterministes (profil, routine active, produits ajoutés, listes INCI). Elles sont indicatives, ne constituent pas un avis médical et ne garantissent aucune tolérance individuelle. L’assistant IA reçoit un contexte issu de la base locale (routine, INCI, recommandations vérifiées, derniers scans) et des consignes strictes anti-invention ; ses propres pistes sont étiquetées « Suggestion IA — à vérifier ».</p>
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
        <li><strong>BarcodeDetector / barcode-detector (ZXing-C++)</strong> — API native du navigateur pour lire les codes-barres et les QR codes depuis la caméra (téléphone ou ordinateur) lorsqu’elle est disponible ; sinon, le paquet open source <em>barcode-detector</em> (moteur ZXing-C++ compilé en WebAssembly, licence Apache 2.0, servi depuis le domaine de BELLA) exécute la détection localement dans le navigateur. Aucune image n’est envoyée ; la saisie manuelle du code-barres reste accessible si la caméra est refusée ou absente.</li>
      </ul>
      <h2>Assistant IA</h2>
      <ul>
        <li><strong>Ollama</strong> local avec le modèle qwen2.5:3b (licence Apache 2.0 pour la famille Qwen2.5) — fournisseur par défaut, aucune donnée n’est envoyée hors du serveur de l’instance.</li>
        <li><strong>Gemini</strong> (Google) ou <strong>OpenAI</strong> — uniquement si l’administrateur fournit une clé. Le fournisseur réellement utilisé est affiché avec chaque conversation.</li>
      </ul>
      <h2>Polices</h2>
      <p>Fraunces et Manrope sont distribuées sous licence SIL Open Font License 1.1 et auto-hébergées. Aucune police propriétaire n’est reprise d’un site tiers.</p>
      <h2>Marque et éléments visuels</h2>
      <p>Le nom BELLA, le logotype, les textes et la palette sont originaux. Les portraits affichés sur la page d’accueil et dans l’application sont des photos fournies pour BELLA, utilisées avec des effets de scannage illustratifs (grille, repères, faisceau lumineux) : aucun indice n’est calculé sur ces images. Aucun logo, texte, témoignage ou élément graphique d’un site tiers n’est réutilisé.</p>
    </LegalShell>
  );
}
