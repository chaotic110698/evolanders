import { resolveGeneration, type Individual } from './generation';
import { MARGIN, WORLD_H, WORLD_W, newCreature, pushHistory, type LogEntry, type World } from './world';

/** Le rattrapage ne couvre jamais plus de 24 h d'absence. */
export const MAX_CATCHUP_SECONDS = 24 * 3600;

export interface CatchUpReport {
  /** Absence réelle (secondes), avant plafonnement. */
  elapsedSeconds: number;
  /** Durée effectivement rattrapée. */
  appliedSeconds: number;
  /** Vrai si l'absence dépassait le plafond. */
  capped: boolean;
  generations: number;
  populationBefore: number;
  populationAfter: number;
  entries: LogEntry[];
}

/**
 * Rattrape le temps écoulé hors ligne, génération par génération, avec le même
 * résolveur statistique que le jeu en direct. Pas d'agents ni de positions
 * pendant le rattrapage : seule la dernière génération est matérialisée dans la mare.
 */
export function catchUp(world: World, elapsedSeconds: number): CatchUpReport {
  const elapsed = Number.isFinite(elapsedSeconds) ? Math.max(0, elapsedSeconds) : 0;
  const applied = Math.min(elapsed, MAX_CATCHUP_SECONDS);

  const living = world.creatures.filter((c) => c.dying === undefined);
  const report: CatchUpReport = {
    elapsedSeconds: elapsed,
    appliedSeconds: applied,
    capped: elapsed > MAX_CATCHUP_SECONDS,
    generations: 0,
    populationBefore: living.length,
    populationAfter: living.length,
    entries: [],
  };

  const total = world.generationTime + applied;
  const gens = Math.floor(total / world.generationSeconds);
  world.time += applied;
  world.generationTime = total - gens * world.generationSeconds;
  if (gens === 0) return report;

  let pop: Individual[] = living.map((c) => ({ id: c.id, lineage: c.lineage, genes: c.genes }));
  for (let g = 0; g < gens; g++) {
    const result = resolveGeneration(pop, world.env, world.rng);
    world.generation++;
    const entry: LogEntry = {
      generation: world.generation,
      population: result.offspring.length,
      births: result.offspring.length,
      deaths: pop.length,
      rescued: result.rescued,
    };
    pushHistory(world, entry);
    report.entries.push(entry);
    pop = result.offspring.map((o) => ({ id: world.nextId++, lineage: o.lineage, genes: o.genes }));
  }

  // Matérialise la dernière génération dans la mare.
  const { rng } = world;
  world.creatures = pop.map((p) =>
    ({
      ...newCreature(world, p.genes, p.lineage, rng.range(MARGIN, WORLD_W - MARGIN), rng.range(MARGIN, WORLD_H - MARGIN), 1),
      id: p.id,
    }),
  );
  // `newCreature` consomme un id : on le rend pour garder un compteur propre.
  world.nextId -= pop.length;

  report.generations = gens;
  report.populationAfter = pop.length;
  return report;
}
