import type { Rng } from '../core/rng';
import { GENE_DEFS, geneCost, mutateGenes, type MutationOptions } from './genes';
import { DEFAULT_TALENT_OPTIONS, TALENTS, hasTalent, inheritTalents, type TalentId, type TalentOptions } from './talents';
import type { Genes } from './types';

/** Un individu tel que vu par le résolveur : de la donnée pure, sans position. */
export interface Individual {
  id: number;
  lineage: number;
  genes: Genes;
  talents: readonly TalentId[];
  /** Générations portées dans la lignée, pour chaque talent (même ordre). */
  talentAges: readonly number[];
}

export interface Environment {
  /** Énergie de nourriture disponible pour toute la population sur une génération (effets compris). */
  foodSupply: number;
  /** Énergie de nourriture « normale » : sert à reconnaître une disette. */
  baseFoodSupply: number;
  maxPopulation: number;
  /** Plancher anti-extinction : en dessous, les meilleurs sont clonés. */
  minPopulation: number;
  /** -1 (froid) … +1 (chaud) ; 0 = neutre. */
  temperature: number;
  /** Lignées protégées par le joueur. */
  protectedLineages: readonly number[];
  /** Mortalité de base des nouveau-nés (0 = aucune), atténuée par la taille. */
  epidemic: number;
  /** Lignées qui ne peuvent pas voir de Phénix renaître (délai entre deux renaissances). */
  phoenixBlocked: readonly number[];
}

export const DEFAULT_ENV: Environment = {
  foodSupply: 130,
  baseFoodSupply: 130,
  maxPopulation: 120,
  minPopulation: 8,
  temperature: 0,
  protectedLineages: [],
  epidemic: 0,
  phoenixBlocked: [],
};

/** Surplus minimal garanti à un individu d'une lignée protégée (≈ 0,7 descendant attendu). */
export const PROTECTION_SURPLUS = 0.7;

/** Énergie nécessaire pour produire un descendant. */
export const BIRTH_COST = 1;
export const MAX_CHILDREN = 3;
/** Part de hasard (chance) sur la récolte d'un individu. */
export const INTAKE_NOISE = 0.15;
/** Seuils de situation pour les talents d'opportunité. */
export const SCARCE_RATIO = 0.7;
export const EXTREME_TEMPERATURE = 0.5;
export const CRISIS_POPULATION = 25;
export const SPARSE_POPULATION = 30;
export const PHOENIX_CHILDREN = 2;

export interface Outcome {
  id: number;
  intake: number;
  cost: number;
  children: number;
  /** Talents dont l'effet a joué pour cet individu (sert à les révéler). */
  triggered: TalentId[];
  /** Vrai si le Phénix de cet individu vient de renaître. */
  reborn: boolean;
}

export interface Offspring {
  parentId: number;
  lineage: number;
  genes: Genes;
  talents: TalentId[];
  talentAges: number[];
}

export interface GenerationResult {
  outcomes: Outcome[];
  offspring: Offspring[];
  /** Vrai si le plancher anti-extinction a dû intervenir. */
  rescued: boolean;
}

export interface ResolverOptions {
  talents: TalentOptions;
}
export const DEFAULT_RESOLVER_OPTIONS: ResolverOptions = { talents: DEFAULT_TALENT_OPTIONS };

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

function mutationOptions(p: Individual): MutationOptions {
  if (hasTalent(p, 'adn')) return { sigmaFactor: 0.75 };
  if (hasTalent(p, 'mutagene')) return { sigmaFactor: 1.1, bigChance: 0.08 };
  return {};
}

/**
 * Résout une génération de façon statistique : chacun récolte sa part de nourriture,
 * paie son coût, puis se reproduit proportionnellement à son surplus. Les parents ne
 * survivent pas à la génération. Pure et déterministe étant donné le PRNG.
 *
 * Les talents modifient l'entretien, la part de nourriture, le surplus, la mortalité
 * d'épidémie et les mutations (voir `TALENTS`).
 */
export function resolveGeneration(
  pop: readonly Individual[],
  env: Environment,
  rng: Rng,
  options: ResolverOptions = DEFAULT_RESOLVER_OPTIONS,
): GenerationResult {
  const n = pop.length;
  const lowFood = env.foodSupply < env.baseFoodSupply;
  const scarce = env.foodSupply < env.baseFoodSupply * SCARCE_RATIO;
  const extreme = Math.abs(env.temperature) >= EXTREME_TEMPERATURE || scarce;

  const weights = pop.map((p) => harvestWeight(p.genes) * (hasTalent(p, 'lynx') ? 1.03 : 1) * (hasTalent(p, 'flair') && lowFood ? 1.1 : 1));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;

  const outcomes: Outcome[] = [];
  let offspring: Offspring[] = [];
  /** Pour chaque descendant : le parent a-t-il Résistant ? (la mortalité d'épidémie s'applique à la naissance.) */
  let parentResistant: boolean[] = [];
  const rebornLineages = new Set<number>();

  pop.forEach((p, i) => {
    const triggered = new Set<TalentId>();
    let cost = geneCost(p.genes, env.temperature);
    for (const t of p.talents) cost *= 1 + TALENTS[t].upkeep;
    if (hasTalent(p, 'thermophile')) cost *= env.temperature > 0.2 ? 0.95 : env.temperature < -0.2 ? 1.05 : 1;
    if (hasTalent(p, 'cryophile')) cost *= env.temperature < -0.2 ? 0.95 : env.temperature > 0.2 ? 1.05 : 1;
    if (hasTalent(p, 'hibernant') && extreme) {
      cost *= 0.88;
      triggered.add('hibernant');
    }
    if (hasTalent(p, 'flair') && lowFood) triggered.add('flair');

    const share = (env.foodSupply * (weights[i] ?? 0)) / totalWeight;
    const cap = intakeCap(p.genes) * (hasTalent(p, 'glouton') ? 1.25 : 1) * (hasTalent(p, 'frugal') ? 0.9 : 1);
    const luck = Math.max(0, 1 + INTAKE_NOISE * rng.gaussian());
    let intake = Math.min(share, cap) * luck;
    if (env.protectedLineages.includes(p.lineage)) intake = Math.max(intake, cost + PROTECTION_SURPLUS * BIRTH_COST);

    let surplus = intake - cost;
    if (hasTalent(p, 'regenerant') && n < CRISIS_POPULATION) {
      surplus += 0.3;
      triggered.add('regenerant');
    }
    if (hasTalent(p, 'pionnier') && n < SPARSE_POPULATION) {
      surplus += 0.4;
      triggered.add('pionnier');
    }

    let children = 0;
    let reborn = false;
    if (surplus > 0) {
      const expected = Math.min(MAX_CHILDREN, surplus / BIRTH_COST + (hasTalent(p, 'fecond') ? 0.07 : 0));
      children = Math.floor(expected) + (rng.next() < expected - Math.floor(expected) ? 1 : 0);
    } else {
      // Au bord de la mort : Tenace d'abord, puis le Phénix en dernier recours.
      if (hasTalent(p, 'tenace') && rng.next() < 0.2) {
        children = 1;
        triggered.add('tenace');
      }
      if (children === 0 && hasTalent(p, 'phenix') && !env.phoenixBlocked.includes(p.lineage) && !rebornLineages.has(p.lineage)) {
        children = PHOENIX_CHILDREN;
        reborn = true;
        rebornLineages.add(p.lineage);
        triggered.add('phenix');
      }
    }

    if (children > 0 && env.epidemic > 0 && hasTalent(p, 'resistant')) triggered.add('resistant');
    const mut = mutationOptions(p);
    for (let k = 0; k < children; k++) {
      const { genes, big } = mutateGenes(p.genes, rng, mut);
      if (big && hasTalent(p, 'mutagene')) triggered.add('mutagene');
      const inherited = inheritTalents(p, rng, options.talents);
      offspring.push({ parentId: p.id, lineage: p.lineage, genes, ...inherited });
      parentResistant.push(hasTalent(p, 'resistant'));
    }
    if (children > 0 && hasTalent(p, 'adn') && (p.talentAges[p.talents.indexOf('adn')] ?? 0) >= 2) triggered.add('adn');
    outcomes.push({ id: p.id, intake, cost, children, triggered: [...triggered], reborn });
  });

  // Épidémie : les nouveau-nés meurent, les plus gros résistent mieux, Résistant encore davantage.
  if (env.epidemic > 0) {
    const keep: Offspring[] = [];
    const keepResistant: boolean[] = [];
    offspring.forEach((o, i) => {
      const sizeNorm = (o.genes.size - GENE_DEFS.size.min) / (GENE_DEFS.size.max - GENE_DEFS.size.min);
      const mortality = env.epidemic * (1 - 0.6 * sizeNorm) * (parentResistant[i] ? 0.6 : 1);
      if (rng.next() >= mortality) {
        keep.push(o);
        keepResistant.push(parentResistant[i]!);
      }
    });
    offspring = keep;
    parentResistant = keepResistant;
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

  const cloneOf = (parent: Individual): Offspring => ({
    parentId: parent.id,
    lineage: parent.lineage,
    genes: mutateGenes(parent.genes, rng, mutationOptions(parent)).genes,
    ...inheritTalents(parent, rng, options.talents),
  });

  // Une lignée protégée ne s'éteint pas pendant la protection : au moins un descendant.
  for (const lineage of env.protectedLineages) {
    if (offspring.some((o) => o.lineage === lineage)) continue;
    const members = pop.filter((p) => p.lineage === lineage);
    if (members.length > 0) offspring.push(cloneOf(members[rng.int(members.length)]!));
  }

  // Plancher : on clone les mieux nourris (par surplus) avec mutation.
  let rescued = false;
  if (offspring.length < env.minPopulation && pop.length > 0) {
    rescued = true;
    const byIndex = pop.map((p, i) => ({ p, surplus: (outcomes[i]?.intake ?? 0) - (outcomes[i]?.cost ?? 0) }));
    byIndex.sort((x, y) => y.surplus - x.surplus);
    for (let k = 0; offspring.length < env.minPopulation; k++) offspring.push(cloneOf(byIndex[k % byIndex.length]!.p));
  }

  return { outcomes, offspring, rescued };
}
