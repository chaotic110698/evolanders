import { describe, expect, it } from 'vitest';
import { createWorld, step, WORLD_H, WORLD_W } from '../src/sim/world';

function run(seed: number, seconds: number) {
  const w = createWorld(seed);
  for (let i = 0; i < seconds * 60; i++) step(w, 1 / 60);
  return w;
}

describe('mare', () => {
  it('est déterministe à graine égale', () => {
    const a = run(5, 20);
    const b = run(5, 20);
    expect(a.creatures.map((c) => [c.x, c.y, c.eaten])).toEqual(b.creatures.map((c) => [c.x, c.y, c.eaten]));
  });

  it('garde les créatures dans la mare', () => {
    const w = run(9, 60);
    for (const c of w.creatures) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThanOrEqual(WORLD_W);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeLessThanOrEqual(WORLD_H);
    }
  });

  it('les créatures mangent', () => {
    const w = run(1, 30);
    expect(w.creatures.reduce((s, c) => s + c.eaten, 0)).toBeGreaterThan(0);
  });
});

describe('générations dans la mare', () => {
  it('passe de génération : les parents s\'effacent, les enfants apparaissent', () => {
    const w = createWorld(2);
    w.generationSeconds = 5;
    for (let i = 0; i < 6 * 60; i++) step(w, 1 / 60);
    expect(w.generation).toBe(1);
    const living = w.creatures.filter((c) => c.dying === undefined);
    expect(living.length).toBe(w.history[0]!.births);
    expect(living.every((c) => c.birthGeneration === 1)).toBe(true);
    // Après le fondu, plus aucun parent.
    for (let i = 0; i < 3 * 60; i++) step(w, 1 / 60);
    expect(w.creatures.every((c) => c.birthGeneration === 1)).toBe(true);
  });

  it('reste déterministe sur plusieurs générations', () => {
    const run = () => {
      const w = createWorld(4);
      w.generationSeconds = 4;
      for (let i = 0; i < 30 * 60; i++) step(w, 1 / 60);
      return [w.generation, w.history.map((h) => h.population), w.creatures.length];
    };
    expect(run()).toEqual(run());
  });
});
