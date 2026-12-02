import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { GENE_DEFS, GENE_NAMES, founderGenes, geneCost } from '../src/sim/genes';
import { DEFAULT_ENV, MAX_CHILDREN, resolveGeneration, type Individual } from '../src/sim/generation';

function founders(rng: Rng, n: number): Individual[] {
  return Array.from({ length: n }, (_, i) => ({ id: i, lineage: i % 6, genes: founderGenes(rng), talents: [], talentAges: [] }));
}

function evolve(seed: number, generations: number, env = DEFAULT_ENV) {
  const rng = new Rng(seed);
  let pop = founders(rng, 60);
  let id = 1000;
  const sizes: number[] = [];
  let rescues = 0;
  for (let g = 0; g < generations; g++) {
    const r = resolveGeneration(pop, env, rng);
    if (r.rescued) rescues++;
    pop = r.offspring.map((o) => ({ id: id++, lineage: o.lineage, genes: o.genes, talents: o.talents, talentAges: o.talentAges }));
    sizes.push(pop.length);
  }
  return { pop, sizes, rescues };
}

describe('résolveur de génération', () => {
  it('est déterministe à graine égale', () => {
    const a = evolve(3, 40);
    const b = evolve(3, 40);
    expect(a.sizes).toEqual(b.sizes);
    expect(a.pop.map((p) => p.genes)).toEqual(b.pop.map((p) => p.genes));
  });

  it('respecte le plafond et le plancher de population', () => {
    for (const seed of [1, 2, 3]) {
      const { sizes } = evolve(seed, 150);
      for (const s of sizes) {
        expect(s).toBeLessThanOrEqual(DEFAULT_ENV.maxPopulation);
        expect(s).toBeGreaterThanOrEqual(DEFAULT_ENV.minPopulation);
      }
    }
  });

  it('ne donne jamais plus que le maximum d\'enfants par individu', () => {
    const rng = new Rng(4);
    const pop = founders(rng, 30);
    const r = resolveGeneration(pop, { ...DEFAULT_ENV, foodSupply: 10000 }, rng);
    for (const o of r.outcomes) expect(o.children).toBeLessThanOrEqual(MAX_CHILDREN);
  });

  it('sans nourriture, le plancher anti-extinction intervient', () => {
    const rng = new Rng(5);
    const r = resolveGeneration(founders(rng, 40), { ...DEFAULT_ENV, foodSupply: 0 }, rng);
    expect(r.rescued).toBe(true);
    expect(r.offspring.length).toBe(DEFAULT_ENV.minPopulation);
  });

  it('un individu trop coûteux ne se reproduit pas', () => {
    const rng = new Rng(6);
    const costly: Individual = { id: 1, lineage: 0, talents: [], talentAges: [], genes: { speed: GENE_DEFS.speed.max, size: GENE_DEFS.size.max, vision: GENE_DEFS.vision.max } };
    expect(geneCost(costly.genes)).toBeGreaterThan(5);
    const r = resolveGeneration([costly], { ...DEFAULT_ENV, foodSupply: 3, minPopulation: 0 }, rng);
    expect(r.outcomes[0]!.children).toBe(0);
  });

  it('les gènes évoluent sans sortir des bornes ni s\'effondrer sur une valeur extrême', () => {
    const { pop } = evolve(7, 300);
    for (const n of GENE_NAMES) {
      const mean = pop.reduce((s, p) => s + p.genes[n], 0) / pop.length;
      const d = GENE_DEFS[n];
      expect(mean).toBeGreaterThan(d.min + 0.05 * (d.max - d.min));
      expect(mean).toBeLessThan(d.max - 0.05 * (d.max - d.min));
    }
  });

  it('la sélection joue : un coût moyen plus bas quand la nourriture se raréfie', () => {
    const rich = evolve(9, 80, { ...DEFAULT_ENV, foodSupply: 200 });
    const poor = evolve(9, 80, { ...DEFAULT_ENV, foodSupply: 70 });
    const meanCost = (p: Individual[]) => p.reduce((s, i) => s + geneCost(i.genes), 0) / p.length;
    expect(meanCost(poor.pop)).toBeLessThan(meanCost(rich.pop));
  });
});
