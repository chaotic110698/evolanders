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
