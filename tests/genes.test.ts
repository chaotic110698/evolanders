import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { GENE_DEFS, GENE_NAMES, clampGenes, founderGenes, geneCost, inheritGenes } from '../src/sim/genes';
import type { Genes } from '../src/sim/types';

const REF: Genes = { speed: 80, size: 10, vision: 150 };

describe('gènes', () => {
  it('le génome de référence coûte 1', () => {
    expect(geneCost(REF)).toBeCloseTo(1, 5);
  });

  it('chaque gène a un coût croissant', () => {
    for (const n of GENE_NAMES) {
      const lo = geneCost({ ...REF, [n]: GENE_DEFS[n].ref * 0.8 });
      const hi = geneCost({ ...REF, [n]: GENE_DEFS[n].ref * 1.2 });
      expect(hi).toBeGreaterThan(lo);
    }
  });

  it('les fondateurs et les enfants restent dans les bornes', () => {
    const rng = new Rng(11);
    let g = founderGenes(rng);
    for (let i = 0; i < 2000; i++) {
      g = inheritGenes(g, rng);
      for (const n of GENE_NAMES) {
        expect(g[n]).toBeGreaterThanOrEqual(GENE_DEFS[n].min);
        expect(g[n]).toBeLessThanOrEqual(GENE_DEFS[n].max);
      }
    }
  });

  it('l\'héritage est centré sur le parent, avec de petites mutations', () => {
    const rng = new Rng(2);
    const n = 5000;
    for (const gene of GENE_NAMES) {
      let sum = 0;
      let big = 0;
      const range = GENE_DEFS[gene].max - GENE_DEFS[gene].min;
      for (let i = 0; i < n; i++) {
        const d = inheritGenes(REF, rng)[gene] - REF[gene];
        sum += d;
        if (Math.abs(d) > 0.6 * range) big++;
      }
      expect(Math.abs(sum / n)).toBeLessThan(0.01 * range);
      expect(big).toBe(0);
    }
  });

  it('les mutations sont reproductibles à graine égale', () => {
    expect(inheritGenes(REF, new Rng(8))).toEqual(inheritGenes(REF, new Rng(8)));
  });

  it('clampGenes ramène dans les bornes', () => {
    const g = clampGenes({ speed: 9999, size: -5, vision: 150 });
    expect(g.speed).toBe(GENE_DEFS.speed.max);
    expect(g.size).toBe(GENE_DEFS.size.min);
  });
});
