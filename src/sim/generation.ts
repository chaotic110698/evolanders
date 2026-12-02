import type { Rng } from '../core/rng';
import { GENE_DEFS, geneCost, inheritGenes } from './genes';
import type { Genes } from './types';

/** Un individu tel que vu par le résolveur : de la donnée pure, sans position. */
export interface Individual {
  id: number;
  lineage: number;
  genes: Genes;
}

export interface Environment {
  /** Énergie de nourriture disponible pour toute la population sur une génération. */
  foodSupply: number;
  maxPopulation: number;
  /** Plancher anti-extinction : en dessous, les meilleurs sont clonés. */
  minPopulation: number;
  /** -1 (froid) … +1 (chaud) ; 0 = neutre. */
  temperature: number;
  /** Lignée protégée par le joueur, ou null. */
  protectedLineage: number | null;
  /** Mortalité de base des nouveau-nés (0 = aucune), atténuée par la taille. */
  epidemic: number;
}

export const DEFAULT_ENV: Environment = {
  foodSupply: 130,
  maxPopulation: 120,
  minPopulation: 8,
  temperature: 0,
  protectedLineage: null,
  epidemic: 0,
};

/** Surplus minimal garanti à un individu d'une lignée protégée (≈ 0,7 descendant attendu). */
export const PROTECTION_SURPLUS = 0.7;

/** Énergie nécessaire pour produire un descendant. */
export const BIRTH_COST = 1;
export const MAX_CHILDREN = 3;
/** Part de hasard (chance) sur la récolte d'un individu. */
export const INTAKE_NOISE = 0.15;

export interface Outcome {
  id: number;
  intake: number;
  cost: number;
  children: number;
}

export interface Offspring {
  parentId: number;
  lineage: number;
  genes: Genes;
}

export interface GenerationResult {
  outcomes: Outcome[];
  offspring: Offspring[];
  /** Vrai si le plancher anti-extinction a dû intervenir. */
  rescued: boolean;
}

/** Poids dans la compétition pour la nourriture : voir loin et vite aide, être gros aussi. */
export function harvestWeight(g: Genes): number {
  const v = g.vision / GENE_DEFS.vision.ref;
  const s = g.speed / GENE_DEFS.speed.ref;
  const z = g.size / GENE_DEFS.size.ref;
  return Math.pow(v, 0.45) * Math.pow(s, 0.35) * Math.pow(z, 0.3);
}

/** Plafond d'absorption : un grand corps mange davantage. */
export function intakeCap(g: Genes): number {
  const z = g.size / GENE_DEFS.size.ref;
  return 2.4 * Math.pow(z, 1.5);
}

/**
 * Résout une génération de façon statistique : chacun récolte sa part de nourriture,
 * paie son coût, puis se reproduit proportionnellement à son surplus. Les parents ne
 * survivent pas à la génération. Pure et déterministe étant donné le PRNG.
 */
export function resolveGeneration(pop: readonly Individual[], env: Environment, rng: Rng): GenerationResult {
  const weights = pop.map((p) => harvestWeight(p.genes));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;

  const outcomes: Outcome[] = [];
  let offspring: Offspring[] = [];

  pop.forEach((p, i) => {
    const share = (env.foodSupply * (weights[i] ?? 0)) / totalWeight;
    const luck = Math.max(0, 1 + INTAKE_NOISE * rng.gaussian());
    const cost = geneCost(p.genes, env.temperature);
    let intake = Math.min(share, intakeCap(p.genes)) * luck;
    if (p.lineage === env.protectedLineage) intake = Math.max(intake, cost + PROTECTION_SURPLUS * BIRTH_COST);
    const surplus = intake - cost;
    let children = 0;
    if (surplus > 0) {
      const expected = Math.min(MAX_CHILDREN, surplus / BIRTH_COST);
      children = Math.floor(expected) + (rng.next() < expected - Math.floor(expected) ? 1 : 0);
    }
    outcomes.push({ id: p.id, intake, cost, children });
    for (let k = 0; k < children; k++) {
      offspring.push({ parentId: p.id, lineage: p.lineage, genes: inheritGenes(p.genes, rng) });
    }
  });

  // Épidémie : les nouveau-nés meurent, les plus gros résistent mieux.
  if (env.epidemic > 0) {
    offspring = offspring.filter((o) => {
      const sizeNorm = (o.genes.size - GENE_DEFS.size.min) / (GENE_DEFS.size.max - GENE_DEFS.size.min);
      return rng.next() >= env.epidemic * (1 - 0.6 * sizeNorm);
    });
  }

  // Plafond : tirage sans remise (Fisher-Yates partiel), pour ne favoriser personne.
  if (offspring.length > env.maxPopulation) {
    const a = offspring.slice();
    for (let i = 0; i < env.maxPopulation; i++) {
      const j = i + rng.int(a.length - i);
      [a[i], a[j]] = [a[j]!, a[i]!];
    }
    offspring = a.slice(0, env.maxPopulation);
  }

  // Une lignée protégée ne s'éteint pas pendant la protection : au moins un descendant.
  if (env.protectedLineage !== null && !offspring.some((o) => o.lineage === env.protectedLineage)) {
    const members = pop.filter((p) => p.lineage === env.protectedLineage);
    if (members.length > 0) {
      const parent = members[rng.int(members.length)]!;
      offspring.push({ parentId: parent.id, lineage: parent.lineage, genes: inheritGenes(parent.genes, rng) });
    }
  }

  // Plancher : on clone les mieux nourris (par surplus) avec mutation.
  let rescued = false;
  if (offspring.length < env.minPopulation && pop.length > 0) {
    rescued = true;
    const byIndex = pop.map((p, i) => ({ p, surplus: (outcomes[i]?.intake ?? 0) - (outcomes[i]?.cost ?? 0) }));
    byIndex.sort((x, y) => y.surplus - x.surplus);
    for (let k = 0; offspring.length < env.minPopulation; k++) {
      const parent = byIndex[k % byIndex.length]!.p;
      offspring.push({ parentId: parent.id, lineage: parent.lineage, genes: inheritGenes(parent.genes, rng) });
    }
  }

  return { outcomes, offspring, rescued };
}
