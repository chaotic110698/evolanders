import { describe, expect, it } from 'vitest';
import { PROTECTION_COST, applyAction } from '../src/sim/actions';
import { catchUp } from '../src/sim/catchup';
import { PREPARE_COST, decideCatastrophe } from '../src/sim/catastrophe';
import { createWorld, livingCreatures, type World } from '../src/sim/world';

/**
 * Garde-fou : avec 6 actions de recharge par génération, aucune stratégie ne doit supprimer la
 * pression de sélection ni faire sauter les plafonds. Le budget est la contrainte : tout miser sur
 * un seul effet coûte presque tout, et laisse sans réserve pour les catastrophes.
 */
const SEEDS = [1, 2, 3, 4, 5, 6];
const GENERATIONS = 120;

function play(seed: number, policy: (w: World) => void): { meanPop: number; capShare: number; spentPerGen: number; lineages: number } {
  const w = createWorld(seed);
  let pops = 0;
  let cap = 0;
  let spent = 0;
  for (let g = 0; g < GENERATIONS; g++) {
    const before = w.player.charges;
    policy(w);
    spent += before - w.player.charges;
    catchUp(w, 3600);
    if (w.catastrophe) decideCatastrophe(w, w.player.charges >= PREPARE_COST ? 'prepare' : 'endure');
    const n = livingCreatures(w).length;
    pops += n;
    if (n >= 118) cap++;
  }
  return { meanPop: pops / GENERATIONS, capShare: cap / GENERATIONS, spentPerGen: spent / GENERATIONS, lineages: new Set(livingCreatures(w).map((c) => c.lineage)).size };
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const run = (policy: (w: World) => void) => SEEDS.map((s) => play(s, policy));

const passive = () => {};
const allFood = (w: World) => {
  while (w.player.charges >= 1 && applyAction(w, { type: 'food' }).ok);
};
const shield = (w: World) => {
  const lineages = [...new Set(livingCreatures(w).map((c) => c.lineage))];
  for (const l of lineages.slice(0, 2)) if (w.player.charges >= PROTECTION_COST) applyAction(w, { type: 'protect', lineage: l });
};

describe('équilibrage des actions (garde-fou)', () => {
  const base = run(passive);
  const food = run(allFood);

  it('tout miser sur la nourriture aide nettement, sans jamais saturer la mare', () => {
    const ratio = mean(food.map((r) => r.meanPop)) / mean(base.map((r) => r.meanPop));
    expect(ratio).toBeGreaterThan(1.2);
    expect(ratio).toBeLessThan(1.9);
    for (const r of food) expect(r.capShare).toBe(0);
  });

  it('y consacrer tout le budget en consomme la quasi-totalité', () => {
    const spent = mean(food.map((r) => r.spentPerGen));
    expect(spent).toBeGreaterThan(5); // sur 6 actions regagnées par génération
    expect(spent).toBeLessThanOrEqual(6.01 + 12 / GENERATIONS); // le stock initial de 12 en plus
  });

  it('protéger deux lignées en permanence maintient la diversité, à un prix soutenu', () => {
    const results = run(shield);
    const lineagesKept = mean(results.map((r) => r.lineages));
    expect(lineagesKept).toBeGreaterThanOrEqual(2);
    expect(lineagesKept).toBeGreaterThan(mean(base.map((r) => r.lineages)));
    // Deux lignées de 3 générations à 3 actions : de l'ordre de 2 actions par génération.
    expect(mean(results.map((r) => r.spentPerGen))).toBeGreaterThan(1.5);
  });

  it('le jeu passif reste vivant : population stable, jamais au plafond', () => {
    for (const r of base) {
      expect(r.meanPop).toBeGreaterThan(30);
      expect(r.meanPop).toBeLessThan(90);
      expect(r.capShare).toBe(0);
    }
  });
});
