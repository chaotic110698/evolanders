import { describe, expect, it } from 'vitest';
import { APPEARANCE_COUNT, BODIES, HEADS, TAILS, appearanceFor, describeAppearance } from '../src/render/appearance';

const KNOWN_LINEAGES = [0, 1, 2, 3, 4, 5, 6];
const key = (l: number) => {
  const a = appearanceFor(l);
  return `${a.head}${a.body}${a.tail}`;
};

describe('apparence des lignées', () => {
  it('chaque partie a au moins trois formes', () => {
    expect(HEADS.length).toBeGreaterThanOrEqual(3);
    expect(BODIES.length).toBeGreaterThanOrEqual(3);
    expect(TAILS.length).toBeGreaterThanOrEqual(3);
    expect(APPEARANCE_COUNT).toBe(HEADS.length * BODIES.length * TAILS.length);
  });

  it('les sept lignées connues ont chacune une combinaison unique', () => {
    expect(new Set(KNOWN_LINEAGES.map(key)).size).toBe(KNOWN_LINEAGES.length);
  });

  it('toutes les formes de chaque partie sont utilisées par les lignées connues', () => {
    const apps = KNOWN_LINEAGES.map(appearanceFor);
    expect(new Set(apps.map((a) => a.head)).size).toBe(3);
    expect(new Set(apps.map((a) => a.body)).size).toBe(3);
    expect(new Set(apps.map((a) => a.tail)).size).toBe(3);
  });

  it('deux lignées voisines diffèrent par au moins deux parties', () => {
    for (let l = 0; l < 6; l++) {
      const a = appearanceFor(l);
      const b = appearanceFor(l + 1);
      const diff = Number(a.head !== b.head) + Number(a.body !== b.body) + Number(a.tail !== b.tail);
      expect(diff, `${l} / ${l + 1}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('les 27 premières lignées ont chacune une combinaison unique', () => {
    expect(new Set(Array.from({ length: APPEARANCE_COUNT }, (_, l) => key(l))).size).toBe(APPEARANCE_COUNT);
  });

  it('est déterministe et tolère une lignée invalide', () => {
    expect(appearanceFor(5)).toEqual(appearanceFor(5));
    expect(appearanceFor(-3)).toEqual(appearanceFor(0));
    expect(appearanceFor(Number.NaN)).toEqual(appearanceFor(0));
    expect(appearanceFor(1000)).toBeDefined();
  });

  it('se décrit en français', () => {
    expect(describeAppearance(appearanceFor(0))).toBe('tête ronde, corps ovale, queue simple');
  });
});
