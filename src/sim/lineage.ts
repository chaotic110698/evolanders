/**
 * Les six lignées fondatrices portent la couleur des six premières teintes de la palette
 * catégorielle validée (mode sombre : écarts perceptibles, y compris en daltonisme).
 * La couleur suit la lignée, jamais son rang.
 */
const LINEAGES: readonly { name: string; color: string }[] = [
  { name: 'bleue', color: '#338ced' },
  { name: 'orange', color: '#e76624' },
  { name: 'turquoise', color: '#00a888' },
  { name: 'jaune', color: '#d28e05' },
  { name: 'rose', color: '#e24d8b' },
  { name: 'verte', color: '#0aac23' },
  { name: 'braise', color: '#eb6263' },
];

/** Lignée du survivant du Grand Silence. */
export const EMBER_LINEAGE = 6;

const FALLBACK = '#9c9c9c';

export function lineageColor(lineage: number): string {
  return LINEAGES[lineage]?.color ?? FALLBACK;
}

/** Adjectif de couleur, au féminin : « la lignée bleue ». */
export function lineageColorName(lineage: number): string {
  return LINEAGES[lineage]?.name ?? `n°${lineage + 1}`;
}

export function lineageLabel(lineage: number): string {
  return `la lignée ${lineageColorName(lineage)}`;
}
