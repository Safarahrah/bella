// Parsing de listes INCI (ingrédients cosmétiques).

const PREFIX = /^(ingredients?|ingr[ée]dients?|composition|formula|formule)\s*[:\-]\s*/i;

/** Découpe une liste INCI brute en noms d'ingrédients normalisés pour l'affichage. */
export function parseInciList(raw: string): string[] {
  if (!raw) return [];
  let text = raw.replace(/\r/g, '\n').normalize('NFC').trim();
  text = text.replace(PREFIX, '');
  // Puce / séparateurs fréquents
  text = text.replace(/[•·●▪▪️]/g, ',');
  // "Aqua. Glycerin." -> "Aqua, Glycerin" (sans casser les nombres décimaux)
  text = text.replace(/(?<=[A-Za-z\)\]])\s*\.\s+(?=[A-Z(])/g, ', ');
  // Puces numérotées en début de ligne
  text = text.replace(/^\s*\d+[\).\-\s]+/gm, '');
  const parts = text
    .split(/[,;\n]+/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .map((p) => p.replace(/^[-–—*]\s*/, '').trim())
    .map((p) => p.replace(/\.+$/, '').trim())
    .filter((p) => p.length > 1 && p.length < 160);

  // Retire les doublons exacts (insensibles à la casse) en conservant l'ordre
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const k = p.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
  }
  return out;
}

/** Retire un pourcentage final ("Salicylic Acid 2%" -> "Salicylic Acid") pour améliorer le matching. */
export function stripPercentage(name: string): string {
  return name.replace(/\s+\d+(?:[.,]\d+)?\s*%\s*$/,'').trim();
}

/** Normalise pour comparer deux noms INCI. */
export function normalizeInciName(name: string): string {
  return stripPercentage(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9%+/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
