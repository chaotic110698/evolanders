import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import {
  FOOD_ACTION_GAIN, FOOD_BOOST_CAP, MAX_CHARGES, MAX_PROTECTED_LINEAGES, PROTECTION_COST, PROTECTION_GENERATIONS,
  RECHARGES_PER_GENERATION, TEMPERATURE_STEP, actionCost, advancePlayer, applyAction, environmentFor, rechargeSeconds,
} from '../src/sim/actions';
import { catchUp } from '../src/sim/catchup';
import { founderGenes, geneCost } from '../src/sim/genes';
import { DEFAULT_ENV, resolveGeneration, type Individual } from '../src/sim/generation';
import { createWorld, step } from '../src/sim/world';

const H = 3600;
const TEN_MIN = 600;

function pop(seed: number, n = 60): Individual[] {
  const rng = new Rng(seed);
  return Array.from({ length: n }, (_, i) => ({ id: i, lineage: i % 6, genes: founderGenes(rng), talents: [], talentAges: [] }));
}

describe('rythme des actions', () => {
  it('un stock de 12 actions, une de plus toutes les 10 minutes', () => {
    const w = createWorld(1);
    expect(MAX_CHARGES).toBe(12);
    expect(w.player.charges).toBe(12);
    expect(rechargeSeconds(w)).toBe(TEN_MIN);
    expect(RECHARGES_PER_GENERATION).toBe(6);
  });

  it('se recharge exactement toutes les 10 minutes, jusqu\'au plafond', () => {
    const w = createWorld(1);
    w.player.charges = 0;
    advancePlayer(w, TEN_MIN - 1);
    expect(w.player.charges).toBe(0);
    advancePlayer(w, 1);
    expect(w.player.charges).toBe(1);
    advancePlayer(w, 5 * TEN_MIN);
    expect(w.player.charges).toBe(6);
    advancePlayer(w, 100 * H);
    expect(w.player.charges).toBe(MAX_CHARGES);
    expect(w.player.chargeTimer).toBe(0);
  });

  it('2 h suffisent à refaire le stock complet', () => {
    const w = createWorld(1);
    w.player.charges = 0;
    catchUp(w, 2 * H);
    expect(w.player.charges).toBe(12);
  });

  it('le rattrapage recharge comme le direct', () => {
    const live = createWorld(2);
    const off = createWorld(2);
    for (const w of [live, off]) {
      w.player.charges = 0;
      w.generationSeconds = 30; // une action toutes les 5 s
    }
    for (let i = 0; i < 60 * 41; i++) step(live, 1 / 60);
    catchUp(off, 41);
    expect(off.player.charges).toBe(live.player.charges);
    expect(off.player.charges).toBe(8);
  });

  it('refuse une action sans charge, sans rien consommer', () => {
    const w = createWorld(1);
    w.player.charges = 0;
    expect(applyAction(w, { type: 'food' }).ok).toBe(false);
    expect(w.effects.foodBoost).toBe(0);
    expect(w.player.charges).toBe(0);
  });

  it('protéger coûte plus cher que les autres actions', () => {
    expect(actionCost({ type: 'food' })).toBe(1);
    expect(actionCost({ type: 'protect', lineage: 0 })).toBe(PROTECTION_COST);
    const w = createWorld(1);
    w.player.charges = PROTECTION_COST - 1;
    expect(applyAction(w, { type: 'protect', lineage: 0 }).ok).toBe(false);
    expect(w.player.charges).toBe(PROTECTION_COST - 1);
  });
});

describe('effets proportionnels à l\'effort', () => {
  it('chaque action de nourriture ajoute un bonus, plafonné', () => {
    const w = createWorld(3);
    applyAction(w, { type: 'food' });
    expect(w.effects.foodBoost).toBeCloseTo(FOOD_ACTION_GAIN, 10);
    for (let i = 0; i < 20; i++) {
      w.player.charges = 12;
      applyAction(w, { type: 'food' });
    }
    expect(w.effects.foodBoost).toBeCloseTo(FOOD_BOOST_CAP, 10);
    expect(environmentFor(w).foodSupply).toBeCloseTo(DEFAULT_ENV.foodSupply * (1 + FOOD_BOOST_CAP), 5);
  });

  it('le bonus de nourriture diminue de moitié à chaque génération', () => {
    const w = createWorld(4);
    for (let i = 0; i < 5; i++) applyAction(w, { type: 'food' });
    const b0 = w.effects.foodBoost;
    w.lastCatastropheGeneration = 10_000; // pas de catastrophe pendant ce test
    catchUp(w, 1 * H);
    expect(w.effects.foodBoost).toBeCloseTo(b0 / 2, 6);
    catchUp(w, 10 * H);
    expect(w.effects.foodBoost).toBe(0);
  });

  it('maintenir un avantage coûte en continu : 1 action par génération ne tient qu\'un faible bonus', () => {
    const w = createWorld(5);
    w.lastCatastropheGeneration = 10_000;
    for (let g = 0; g < 12; g++) {
      w.player.charges = MAX_CHARGES;
      applyAction(w, { type: 'food' });
      catchUp(w, 1 * H);
    }
    // 4 % par génération avec rétention 1/2 -> palier à 4 % / (1 - 1/2) = 8 % avant décroissance : bien sous le plafond.
    expect(w.effects.foodBoost).toBeLessThan(0.1);
    expect(w.effects.foodBoost).toBeGreaterThan(0.02);
  });

  it('même en dépensant tout le stock chaque génération, le plafond tient', () => {
    const w = createWorld(6);
    w.lastCatastropheGeneration = 10_000;
    for (let g = 0; g < 12; g++) {
      w.player.charges = MAX_CHARGES;
      for (let i = 0; i < 12; i++) applyAction(w, { type: 'food' });
      catchUp(w, 1 * H);
      expect(w.effects.foodBoost).toBeLessThanOrEqual(FOOD_BOOST_CAP);
    }
  });

  it('la nourriture supplémentaire augmente les naissances', () => {
    const base = resolveGeneration(pop(5), DEFAULT_ENV, new Rng(1)).offspring.length;
    const rich = resolveGeneration(pop(5), { ...DEFAULT_ENV, foodSupply: DEFAULT_ENV.foodSupply * 1.5 }, new Rng(1)).offspring.length;
    expect(rich).toBeGreaterThan(base);
  });

  it('la température monte par petits pas, bornée à ±1, et s\'estompe', () => {
    const w = createWorld(6);
    applyAction(w, { type: 'warm' });
    expect(w.effects.temperature).toBeCloseTo(TEMPERATURE_STEP, 10);
    for (let i = 0; i < 11; i++) applyAction(w, { type: 'warm' });
    expect(w.effects.temperature).toBeCloseTo(12 * TEMPERATURE_STEP > 1 ? 1 : 12 * TEMPERATURE_STEP, 10);
    w.lastCatastropheGeneration = 10_000;
    const t0 = w.effects.temperature;
    catchUp(w, 3 * H);
    expect(w.effects.temperature).toBeLessThan(t0);
    catchUp(w, 24 * H);
    expect(w.effects.temperature).toBe(0);
  });

  it('chaud puis froid se compensent', () => {
    const w = createWorld(7);
    applyAction(w, { type: 'warm' });
    applyAction(w, { type: 'warm' });
    applyAction(w, { type: 'cool' });
    expect(w.effects.temperature).toBeCloseTo(TEMPERATURE_STEP, 10);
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
});

describe('protection des lignées', () => {
  it('une lignée protégée a toujours des descendants', () => {
    const env = { ...DEFAULT_ENV, foodSupply: 20, protectedLineages: [3], minPopulation: 0 };
    for (let seed = 1; seed <= 40; seed++) {
      const r = resolveGeneration(pop(seed, 40), env, new Rng(seed));
      expect(r.offspring.some((o) => o.lineage === 3)).toBe(true);
    }
  });

  it('sans protection, la même disette peut éteindre une lignée', () => {
    const env = { ...DEFAULT_ENV, foodSupply: 20, minPopulation: 0 };
    let extinct = 0;
    for (let seed = 1; seed <= 40; seed++) {
      if (!resolveGeneration(pop(seed, 40), env, new Rng(seed)).offspring.some((o) => o.lineage === 3)) extinct++;
    }
    expect(extinct).toBeGreaterThan(0);
  });

  it('deux lignées peuvent être protégées en même temps, pas trois', () => {
    const w = createWorld(8);
    expect(applyAction(w, { type: 'protect', lineage: 0 }).ok).toBe(true);
    expect(applyAction(w, { type: 'protect', lineage: 1 }).ok).toBe(true);
    expect(MAX_PROTECTED_LINEAGES).toBe(2);
    const r = applyAction(w, { type: 'protect', lineage: 2 });
    expect(r.ok).toBe(false);
    expect(w.player.charges).toBe(MAX_CHARGES - 2 * PROTECTION_COST);
    expect(environmentFor(w).protectedLineages.sort()).toEqual([0, 1]);
  });

  it('reprotéger une lignée déjà protégée rafraîchit la durée', () => {
    const w = createWorld(8);
    applyAction(w, { type: 'protect', lineage: 1 });
    w.effects.protections[0]!.left = 1;
    applyAction(w, { type: 'protect', lineage: 1 });
    expect(w.effects.protections).toHaveLength(1);
    expect(w.effects.protections[0]!.left).toBe(PROTECTION_GENERATIONS);
  });

  it('protéger une lignée disparue est refusé et ne coûte rien', () => {
    const w = createWorld(8);
    const r = applyAction(w, { type: 'protect', lineage: 42 });
    expect(r.ok).toBe(false);
    expect(w.player.charges).toBe(MAX_CHARGES);
  });

  it('la protection expire', () => {
    const w = createWorld(9);
    w.lastCatastropheGeneration = 10_000;
    applyAction(w, { type: 'protect', lineage: 1 });
    expect(environmentFor(w).protectedLineages).toEqual([1]);
    catchUp(w, PROTECTION_GENERATIONS * H);
    expect(environmentFor(w).protectedLineages).toEqual([]);
  });
});

describe('journal des actions', () => {
  it('chaque action est inscrite au journal', () => {
    const w = createWorld(10);
    applyAction(w, { type: 'food' });
    applyAction(w, { type: 'protect', lineage: 2 });
    const texts = w.journal.filter((j) => j.kind === 'action').map((j) => j.text);
    expect(texts[0]).toContain('nourri');
    expect(texts[1]).toContain('lignée turquoise');
  });

  it('des actions répétées dans une génération ne font qu\'une ligne', () => {
    const w = createWorld(10);
    for (let i = 0; i < 6; i++) applyAction(w, { type: 'food' });
    const lines = w.journal.filter((j) => j.kind === 'action');
    expect(lines).toHaveLength(1);
    expect(lines[0]!.text).toContain('×6');
    expect(lines[0]!.text).toContain('24 %');
  });

  it('une action différente ouvre une nouvelle ligne', () => {
    const w = createWorld(10);
    applyAction(w, { type: 'food' });
    applyAction(w, { type: 'warm' });
    applyAction(w, { type: 'food' });
    expect(w.journal.filter((j) => j.kind === 'action')).toHaveLength(3);
  });
});
