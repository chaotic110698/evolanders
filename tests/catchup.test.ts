import { describe, expect, it } from 'vitest';
import { MAX_CATCHUP_SECONDS, catchUp } from '../src/sim/catchup';
import { GENERATION_SECONDS, createWorld, step } from '../src/sim/world';

const H = 3600;

describe('rattrapage', () => {
  it('rattrape exactement N générations pour N heures', () => {
    const w = createWorld(1);
    const r = catchUp(w, 5 * H);
    expect(r.generations).toBe(5);
    expect(w.generation).toBe(5);
    expect(r.entries.map((e) => e.generation)).toEqual([1, 2, 3, 4, 5]);
    expect(w.history).toHaveLength(5);
  });

  it('conserve le reste de la génération en cours', () => {
    const w = createWorld(1);
    catchUp(w, 2.5 * H);
    expect(w.generation).toBe(2);
    expect(w.generationTime).toBeCloseTo(0.5 * H, 5);
    // Une demi-heure de plus finit la génération 3.
    const r = catchUp(w, 0.5 * H);
    expect(r.generations).toBe(1);
    expect(w.generation).toBe(3);
  });

  it('additionne le temps déjà écoulé dans la génération', () => {
    const w = createWorld(1);
    w.generationTime = 0.9 * H;
    expect(catchUp(w, 0.2 * H).generations).toBe(1);
  });

  it('plafonne à 24 h', () => {
    const w = createWorld(1);
    const r = catchUp(w, 10 * 24 * H);
    expect(r.capped).toBe(true);
    expect(r.appliedSeconds).toBe(MAX_CATCHUP_SECONDS);
    expect(r.generations).toBe(24);
    expect(r.elapsedSeconds).toBe(10 * 24 * H);
  });

  it('ne plafonne pas pile 24 h', () => {
    const r = catchUp(createWorld(1), MAX_CATCHUP_SECONDS);
    expect(r.capped).toBe(false);
    expect(r.generations).toBe(24);
  });

  it('ignore un temps négatif ou invalide (horloge déréglée)', () => {
    for (const bad of [-5000, NaN, Infinity * 0]) {
      const w = createWorld(1);
      const r = catchUp(w, bad);
      expect(r.generations).toBe(0);
      expect(w.generation).toBe(0);
    }
  });

  it('ne fait rien en dessous d\'une génération', () => {
    const w = createWorld(1);
    const ids = w.creatures.map((c) => c.id);
    const r = catchUp(w, 0.4 * H);
    expect(r.generations).toBe(0);
    expect(w.creatures.map((c) => c.id)).toEqual(ids);
  });

  it('est déterministe à graine égale', () => {
    const a = createWorld(8);
    const b = createWorld(8);
    catchUp(a, 20 * H);
    catchUp(b, 20 * H);
    expect(a.creatures.map((c) => [c.genes, c.lineage])).toEqual(b.creatures.map((c) => [c.genes, c.lineage]));
    expect(a.history).toEqual(b.history);
  });

  it('la mare est repeuplée après le rattrapage, avec des ids uniques', () => {
    const w = createWorld(3);
    const r = catchUp(w, 12 * H);
    expect(w.creatures).toHaveLength(r.populationAfter);
    expect(new Set(w.creatures.map((c) => c.id)).size).toBe(w.creatures.length);
    expect(w.creatures.every((c) => c.dying === undefined && c.birthGeneration === w.generation)).toBe(true);
    // La simulation continue sans encombre.
    for (let i = 0; i < 120; i++) step(w, 1 / 60);
  });

  it('suit le même rythme que la simulation en direct', () => {
    const live = createWorld(5);
    live.generationSeconds = 30;
    // Marge de quelques pas : la somme de 1/60 en flottant arrive un poil sous 30 s.
    for (let i = 0; i < 30 * 8 * 60 + 5; i++) step(live, 1 / 60);
    const off = createWorld(5);
    off.generationSeconds = 30;
    catchUp(off, 30 * 8);
    expect(off.generation).toBe(live.generation);
    expect(off.history.length).toBe(live.history.length);
    // Même ordre de grandeur de population (même résolveur, aléa différent).
    const a = off.creatures.length;
    const b = live.creatures.filter((c) => c.dying === undefined).length;
    expect(Math.abs(a - b)).toBeLessThan(0.5 * Math.max(a, b));
  });

  it('une génération vaut GENERATION_SECONDS par défaut (1 h)', () => {
    expect(GENERATION_SECONDS).toBe(3600);
  });
});
