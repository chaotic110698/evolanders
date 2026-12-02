import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import {
  FOOD_BOOST_GENERATIONS, MAX_CHARGES, PROTECTION_GENERATIONS, RECHARGE_GENERATIONS,
  advancePlayer, applyAction, environmentFor,
} from '../src/sim/actions';
import { catchUp } from '../src/sim/catchup';
import { founderGenes, geneCost } from '../src/sim/genes';
import { DEFAULT_ENV, resolveGeneration, type Individual } from '../src/sim/generation';
import { createWorld, step } from '../src/sim/world';

const H = 3600;

function pop(seed: number, n = 60): Individual[] {
  const rng = new Rng(seed);
  return Array.from({ length: n }, (_, i) => ({ id: i, lineage: i % 6, genes: founderGenes(rng) }));
}

describe('actions du joueur', () => {
  it('démarre avec 3 actions et refuse la quatrième', () => {
    const w = createWorld(1);
    expect(w.player.charges).toBe(MAX_CHARGES);
    for (let i = 0; i < MAX_CHARGES; i++) expect(applyAction(w, { type: 'food' }).ok).toBe(true);
    const r = applyAction(w, { type: 'warm' });
    expect(r.ok).toBe(false);
    expect(w.player.charges).toBe(0);
  });

  it('recharge une action toutes les 8 générations, jusqu\'à 3', () => {
    const w = createWorld(1);
    for (let i = 0; i < 3; i++) applyAction(w, { type: 'food' });
    advancePlayer(w, RECHARGE_GENERATIONS * H - 1);
    expect(w.player.charges).toBe(0);
    advancePlayer(w, 1);
    expect(w.player.charges).toBe(1);
    advancePlayer(w, 100 * 24 * H);
    expect(w.player.charges).toBe(MAX_CHARGES);
    expect(w.player.chargeTimer).toBe(0);
  });

  it('le rattrapage recharge les actions comme le direct', () => {
    const live = createWorld(2);
    const off = createWorld(2);
    for (const w of [live, off]) for (let i = 0; i < 3; i++) applyAction(w, { type: 'food' });
    live.generationSeconds = 30;
    off.generationSeconds = 30;
    for (let i = 0; i < 30 * 17 * 60; i++) step(live, 1 / 60);
    catchUp(off, 30 * 17);
    expect(off.player.charges).toBe(2);
    expect(live.player.charges).toBe(2);
  });

  it('~3 actions par jour : 24 h après avoir tout dépensé, on en a retrouvé 3', () => {
    const w = createWorld(3);
    for (let i = 0; i < 3; i++) applyAction(w, { type: 'food' });
    catchUp(w, 24 * H);
    expect(w.player.charges).toBe(3);
  });

  it('la nourriture abondante dure N générations puis cesse', () => {
    const w = createWorld(4);
    applyAction(w, { type: 'food' });
    expect(environmentFor(w).foodSupply).toBeGreaterThan(DEFAULT_ENV.foodSupply);
    catchUp(w, FOOD_BOOST_GENERATIONS * H);
    expect(w.effects.foodBoostLeft).toBe(0);
    expect(environmentFor(w).foodSupply).toBe(DEFAULT_ENV.foodSupply);
  });

  it('la nourriture abondante augmente les naissances', () => {
    const base = resolveGeneration(pop(5), DEFAULT_ENV, new Rng(1)).offspring.length;
    const rich = resolveGeneration(pop(5), { ...DEFAULT_ENV, foodSupply: DEFAULT_ENV.foodSupply * 1.5 }, new Rng(1)).offspring.length;
    expect(rich).toBeGreaterThan(base);
  });

  it('la température s\'estompe vers la neutralité', () => {
    const w = createWorld(6);
    applyAction(w, { type: 'warm' });
    const t0 = w.effects.temperature;
    expect(t0).toBeGreaterThan(0);
    catchUp(w, 3 * H);
    expect(w.effects.temperature).toBeLessThan(t0);
    catchUp(w, 24 * H);
    expect(w.effects.temperature).toBe(0);
  });

  it('chaud pénalise la taille, froid pénalise la vitesse', () => {
    const big = { speed: 80, size: 16, vision: 150 };
    const fast = { speed: 130, size: 10, vision: 150 };
    expect(geneCost(big, 0.8)).toBeGreaterThan(geneCost(big, 0));
    expect(geneCost(big, -0.8)).toBeLessThan(geneCost(big, 0));
    expect(geneCost(fast, -0.8)).toBeGreaterThan(geneCost(fast, 0));
    expect(geneCost(fast, 0.8)).toBeLessThan(geneCost(fast, 0));
    expect(geneCost({ speed: 80, size: 10, vision: 150 }, 0)).toBeCloseTo(1, 5);
  });

  it('chaud puis froid ne se cumulent pas au-delà des bornes', () => {
    const w = createWorld(7);
    applyAction(w, { type: 'warm' });
    applyAction(w, { type: 'warm' });
    expect(w.effects.temperature).toBe(1);
    applyAction(w, { type: 'cool' });
    expect(w.effects.temperature).toBeCloseTo(0.2, 5);
  });

  it('une lignée protégée a toujours des descendants', () => {
    const env = { ...DEFAULT_ENV, foodSupply: 20, protectedLineage: 3, minPopulation: 0 };
    for (let seed = 1; seed <= 40; seed++) {
      const r = resolveGeneration(pop(seed, 40), env, new Rng(seed));
      expect(r.offspring.some((o) => o.lineage === 3)).toBe(true);
    }
  });

  it('sans protection, la même disette peut éteindre une lignée', () => {
    const env = { ...DEFAULT_ENV, foodSupply: 20, protectedLineage: null, minPopulation: 0 };
    let extinct = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = resolveGeneration(pop(seed, 40), env, new Rng(seed));
      if (!r.offspring.some((o) => o.lineage === 3)) extinct++;
    }
    expect(extinct).toBeGreaterThan(0);
  });

  it('protéger une lignée disparue est refusé et ne coûte rien', () => {
    const w = createWorld(8);
    const r = applyAction(w, { type: 'protect', lineage: 42 });
    expect(r.ok).toBe(false);
    expect(w.player.charges).toBe(MAX_CHARGES);
  });

  it('la protection expire', () => {
    const w = createWorld(9);
    expect(applyAction(w, { type: 'protect', lineage: 1 }).ok).toBe(true);
    expect(environmentFor(w).protectedLineage).toBe(1);
    catchUp(w, PROTECTION_GENERATIONS * H);
    expect(environmentFor(w).protectedLineage).toBeNull();
  });

  it('chaque action est inscrite au journal', () => {
    const w = createWorld(10);
    applyAction(w, { type: 'food' });
    applyAction(w, { type: 'protect', lineage: 2 });
    const texts = w.journal.filter((j) => j.kind === 'action').map((j) => j.text);
    expect(texts[0]).toContain('nourri');
    expect(texts[1]).toContain('lignée turquoise');
  });
});
