/**
 * Apparence d'une créature : trois parties (tête, corps, queue), chacune avec trois formes,
 * soit 27 combinaisons. Chaque lignée reçoit sa combinaison, ce qui la rend reconnaissable
 * d'un coup d'œil, indépendamment de sa couleur.
 */
export const HEADS = ['ronde', 'museau', 'crête'] as const;
export const BODIES = ['ovale', 'fuselé', 'rond'] as const;
export const TAILS = ['simple', 'fourchue', 'ruban'] as const;

export type HeadShape = (typeof HEADS)[number];
export type BodyShape = (typeof BODIES)[number];
export type TailShape = (typeof TAILS)[number];

export interface Appearance {
  head: 0 | 1 | 2;
  body: 0 | 1 | 2;
  tail: 0 | 1 | 2;
}

/** Les sept lignées connues, choisies pour être aussi différentes que possible les unes des autres. */
const KNOWN: readonly Appearance[] = [
  { head: 0, body: 0, tail: 0 }, // bleue : sobre
  { head: 1, body: 1, tail: 1 }, // orange : effilée
  { head: 2, body: 2, tail: 2 }, // turquoise : ornée
  { head: 0, body: 1, tail: 2 }, // jaune
  { head: 1, body: 2, tail: 0 }, // rose
  { head: 2, body: 0, tail: 1 }, // verte
  { head: 2, body: 1, tail: 2 }, // braise (Phénix) : crête, corps fuselé, queue en ruban
];

const key = (a: Appearance) => `${a.head}${a.body}${a.tail}`;

/** Les combinaisons restantes, dans un ordre fixe, pour les lignées futures. */
const SPARE: readonly Appearance[] = (() => {
  const taken = new Set(KNOWN.map(key));
  const out: Appearance[] = [];
  for (let t = 0; t < 3; t++) {
    for (let b = 0; b < 3; b++) {
      for (let h = 0; h < 3; h++) {
        const a = { head: h, body: b, tail: t } as Appearance;
        if (!taken.has(key(a))) out.push(a);
      }
    }
  }
  return out;
})();

export const APPEARANCE_COUNT = KNOWN.length + SPARE.length;

export function appearanceFor(lineage: number): Appearance {
  const id = Number.isInteger(lineage) && lineage >= 0 ? lineage : 0;
  if (id < KNOWN.length) return KNOWN[id]!;
  return SPARE[(id - KNOWN.length) % SPARE.length]!;
}

export function describeAppearance(a: Appearance): string {
  return `tête ${HEADS[a.head]}, corps ${BODIES[a.body]}, queue ${TAILS[a.tail]}`;
}
