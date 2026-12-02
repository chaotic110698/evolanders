/** Les six lignées fondatrices portent le nom de leur couleur (teinte = lignée × 57°). */
const NAMES = ['rouge', 'jaune', 'verte', 'turquoise', 'bleue', 'violette'];

export function lineageHue(lineage: number): number {
  return (lineage * 57) % 360;
}

/** Adjectif de couleur, au féminin : « la lignée rouge ». */
export function lineageColorName(lineage: number): string {
  return NAMES[lineage] ?? `n°${lineage + 1}`;
}

export function lineageLabel(lineage: number): string {
  return `la lignée ${lineageColorName(lineage)}`;
}
