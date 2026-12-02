import type { Rng } from '../core/rng';
import type { Genes } from './types';

export type GeneName = keyof Genes;

export interface GeneDef {
  min: number;
  max: number;
  /** Valeur « moyenne » de référence pour la normalisation des coûts. */
  ref: number;
  /** Écart-type de mutation, en fraction de l'étendue (max - min). */
  sigma: number;
}

export const GENE_DEFS: Record<GeneName, GeneDef> = {
  speed: { min: 20, max: 160, ref: 80, sigma: 0.04 },
  size: { min: 4, max: 20, ref: 10, sigma: 0.04 },
  vision: { min: 40, max: 300, ref: 150, sigma: 0.04 },
};

export const GENE_NAMES = Object.keys(GENE_DEFS) as GeneName[];

/** Probabilité qu'une mutation soit « grosse » (x3), qui ouvre la voie aux formes nouvelles. */
export const BIG_MUTATION_CHANCE = 0.05;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function clampGenes(g: Genes): Genes {
  const out = { ...g };
  for (const n of GENE_NAMES) out[n] = clamp(g[n], GENE_DEFS[n].min, GENE_DEFS[n].max);
  return out;
}

/** Gènes d'un fondateur : autour de la valeur de référence. */
export function founderGenes(rng: Rng): Genes {
  const g = {} as Genes;
  for (const n of GENE_NAMES) {
    const d = GENE_DEFS[n];
    g[n] = d.ref * (1 + 0.25 * rng.gaussian());
  }
  return clampGenes(g);
}

export interface MutationOptions {
  /** Multiplicateur de l'amplitude des mutations (talents Réparation de l'ADN / Mutagène). */
  sigmaFactor?: number;
  /** Probabilité d'une grosse mutation (×3) ; 5 % par défaut. */
  bigChance?: number;
}

/**
 * Héritage : gènes du parent + petite mutation gaussienne, bornés.
 * `big` indique qu'au moins un gène a subi une grosse mutation.
 */
export function mutateGenes(parent: Genes, rng: Rng, opts: MutationOptions = {}): { genes: Genes; big: boolean } {
  const sigmaFactor = opts.sigmaFactor ?? 1;
  const bigChance = opts.bigChance ?? BIG_MUTATION_CHANCE;
  const child = {} as Genes;
  let anyBig = false;
  for (const n of GENE_NAMES) {
    const d = GENE_DEFS[n];
    const big = rng.next() < bigChance ? 3 : 1;
    if (big === 3) anyBig = true;
    child[n] = parent[n] + rng.gaussian() * d.sigma * sigmaFactor * (d.max - d.min) * big;
  }
  return { genes: clampGenes(child), big: anyBig };
}

export function inheritGenes(parent: Genes, rng: Rng, opts: MutationOptions = {}): Genes {
  return mutateGenes(parent, rng, opts).genes;
}

/**
 * Coût métabolique d'un génome (énergie par génération).
 * Vitesse au carré, taille au cube, vision au carré ; vaut 1 pour le génome de référence
 * à température neutre.
 */
export function geneCost(g: Genes, temperature = 0): number {
  const s = g.speed / GENE_DEFS.speed.ref;
  const z = g.size / GENE_DEFS.size.ref;
  const v = g.vision / GENE_DEFS.vision.ref;
  // Température (-1 froid … +1 chaud) : la chaleur pénalise les grands corps,
  // le froid pénalise la vitesse (se déplacer coûte plus cher).
  const sizeFactor = 1 + 0.5 * temperature;
  const speedFactor = 1 - 0.5 * temperature;
  return 0.3 * speedFactor * s * s + 0.3 * sizeFactor * z * z * z + 0.4 * v * v;
}
