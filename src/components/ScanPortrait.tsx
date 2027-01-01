import { ScanFace, Sparkles } from 'lucide-react';

/**
 * Visuel photo haute définition avec surcouche de « scannage 3D » (grille, maillage de repères,
 * faisceau lumineux animé). Illustratif uniquement : aucun indice n'est calculé sur ces photos.
 * Effets en CSS/SVG (aucun JS client), désactivés si l'utilisateur préfère réduire les animations.
 */

export type ScanPortraitLabels = {
  alt: string;
  chipTop: string;
  chipZones: string;
  chipPreview: string;
  floatTitle: string;
  floatText: string;
};

const DEFAULT_LABELS: ScanPortraitLabels = {
  alt: 'Portrait d’une femme à la peau claire et aux taches de rousseur, illustration du scan visage BELLA',
  chipTop: 'Scan visage 3D · illustratif',
  chipZones: 'Zones : front · joues · contour des yeux',
  chipPreview: 'Aperçu du maillage',
  floatTitle: 'Repères & zones expliqués',
  floatText: 'Illustration — vos photos restent dans votre navigateur',
};

function ScanOverlay() {
  return (
    <>
      <div className="scan-grid" aria-hidden="true" />
      <svg className="scan-mesh" viewBox="0 0 720 1280" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
        {/* Contour du visage */}
        <ellipse cx="365" cy="640" rx="212" ry="318" className="scan-ring" />
        <ellipse cx="365" cy="640" rx="168" ry="262" className="scan-ring scan-ring-2" />
        {/* Arc front + pommettes + mâchoire */}
        <path d="M 235 420 Q 365 340 495 420" className="scan-path" />
        <path d="M 192 625 Q 215 725 292 758" className="scan-path" />
        <path d="M 538 625 Q 515 725 438 758" className="scan-path" />
        <path d="M 248 800 Q 365 965 482 800" className="scan-path scan-path-soft" />
        {/* Yeux */}
        <ellipse cx="245" cy="528" rx="64" ry="27" className="scan-eye" />
        <ellipse cx="495" cy="528" rx="64" ry="27" className="scan-eye" />
        {/* Nez & bouche */}
        <path d="M 365 560 L 365 672 M 343 690 Q 365 702 387 690" className="scan-path" />
        <path d="M 305 786 Q 365 812 425 786" className="scan-path" />
        {/* Points de repère */}
        {[
          [245, 528], [495, 528], [365, 600], [365, 686], [305, 786], [425, 786],
          [365, 392], [200, 610], [530, 610], [290, 740], [440, 740], [365, 912],
        ].map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r={i < 2 ? 7 : 5} className="scan-dot" style={{ animationDelay: `${(i % 6) * 0.35}s` }} />
        ))}
        {/* Liaisons */}
        <path d="M 245 528 L 365 600 L 495 528 M 365 600 L 365 686 L 305 786 M 365 686 L 425 786" className="scan-link" />
      </svg>
      <span className="scan-corner scan-corner-tl" aria-hidden="true" />
      <span className="scan-corner scan-corner-tr" aria-hidden="true" />
      <span className="scan-corner scan-corner-bl" aria-hidden="true" />
      <span className="scan-corner scan-corner-br" aria-hidden="true" />
      <div className="scan-beam" aria-hidden="true"><span className="scan-line" /></div>
      <div className="scan-shade" aria-hidden="true" />
    </>
  );
}

export function ScanPortrait({
  variant = 'hero',
  className = '',
  labels = DEFAULT_LABELS,
}: {
  variant?: 'hero' | 'inline';
  className?: string;
  labels?: ScanPortraitLabels;
}) {
  return (
    <div className={`scan-hero ${variant === 'inline' ? 'scan-hero-inline' : ''} ${className}`.trim()}>
      <div className="scan-frame scan-frame-main">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/bella-portrait-1.jpg"
          alt={labels.alt}
          width={720}
          height={1280}
          decoding="async"
          fetchPriority="high"
        />
        <ScanOverlay />
        <div className="scan-chip scan-chip-tl"><ScanFace size={13} aria-hidden="true" /> {labels.chipTop}</div>
        <div className="scan-chip scan-chip-br scan-chip-soft">{labels.chipZones}</div>
      </div>

      <div className="scan-frame scan-frame-side" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/bella-portrait-2.jpg" alt="" width={720} height={1280} decoding="async" />
        <ScanOverlay />
        <div className="scan-chip scan-chip-tl scan-chip-mini">{labels.chipPreview}</div>
      </div>

      <div className="scan-float">
        <span className="scan-float-icon"><Sparkles size={15} aria-hidden="true" /></span>
        <div>
          <div style={{ fontWeight: 800, fontSize: 13 }}>{labels.floatTitle}</div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{labels.floatText}</div>
        </div>
      </div>
    </div>
  );
}
