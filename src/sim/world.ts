import { Rng } from '../core/rng';
import { advancePlayer, decayEffects, environmentFor, initialEffects, initialPlayer, type Effects, type PlayerState } from './actions';
import { GENE_NAMES, founderGenes, geneCost } from './genes';
import { DEFAULT_ENV, resolveGeneration, type Environment, type GenerationResult, type Individual } from './generation';
import { maybeAnnounce, type PendingCatastrophe } from './catastrophe';
import { addJournal, narrateGeneration, type JournalEntry } from './journal';
import { lineageLabel } from './lineage';
import { TALENTS, TALENT_IDS, type TalentId } from './talents';
import type { Creature, Food, Genes } from './types';

export const WORLD_W = 1600;
export const WORLD_H = 1000;
export const MARGIN = 30;

export const FOOD_RADIUS = 4;
export const FOOD_MAX = 90;
/** Granules apparaissant par seconde. */
export const FOOD_RATE = 6;

/** Une génération dure environ une heure réelle. */
export const GENERATION_SECONDS = 3600;
const FADE_SECONDS = 2;
const FOUNDER_LINEAGES = 6;
/** Vigueur perdue par seconde, par unité de coût métabolique. */
const DRAIN_PER_COST = 1 / 900;
const FOOD_ENERGY = 0.08;

export interface LogEntry {
  generation: number;
  population: number;
  births: number;
  deaths: number;
  rescued: boolean;
  /** Gènes moyens de la nouvelle génération (absent des anciennes sauvegardes). */
  means?: Genes;
  /** Effectif par lignée (absent des anciennes sauvegardes). */
  lineages?: Record<number, number>;
}

export interface World {
  rng: Rng;
  time: number;
  generation: number;
  /** Temps écoulé dans la génération courante (secondes de simulation). */
  generationTime: number;
  /** Durée d'une génération (secondes de simulation). Raccourcie uniquement en développement. */
  generationSeconds: number;
  creatures: Creature[];
  food: Food[];
  nextId: number;
  foodAccumulator: number;
  env: Environment;
  history: LogEntry[];
  effects: Effects;
  player: PlayerState;
  journal: JournalEntry[];
  nextJournalId: number;
  /** Identifiant de la dernière entrée du journal vue par le joueur. */
  journalSeen: number;
  /** Catastrophe annoncée, qui attend la décision du joueur. */
  catastrophe: PendingCatastrophe | null;
  lastCatastropheGeneration: number;
  /** Talents découverts par le joueur (Codex). */
  codex: TalentId[];
  /** Génération de la dernière renaissance d'un Phénix, par lignée (délai entre deux renaissances). */
  phoenixLast: Record<number, number>;
  /** Grand Silence : un unique survivant en stase, qui suspend tout le jeu jusqu'au réveil. */
  stasis: Stasis | null;
  /** Retours après 48 h sans scène : augmente la chance du prochain Grand Silence. */
  silencePatience: number;
}

export interface Stasis {
  creatureId: number;
}

export function createWorld(seed: number, creatureCount = 60): World {
  const rng = new Rng(seed);
  const world: World = {
    rng,
    time: 0,
    generation: 0,
    generationTime: 0,
    generationSeconds: GENERATION_SECONDS,
    creatures: [],
    food: [],
    nextId: 1,
    foodAccumulator: 0,
    env: { ...DEFAULT_ENV },
    history: [],
    effects: initialEffects(),
    player: initialPlayer(),
    journal: [],
    nextJournalId: 1,
    journalSeen: 0,
    catastrophe: null,
    lastCatastropheGeneration: 0,
    codex: [],
    phoenixLast: {},
    stasis: null,
    silencePatience: 0,
  };
  for (let i = 0; i < creatureCount; i++) {
    world.creatures.push(
      newCreature(world, founderGenes(rng), i % FOUNDER_LINEAGES, rng.range(MARGIN, WORLD_W - MARGIN), rng.range(MARGIN, WORLD_H - MARGIN), 1),
    );
  }
  for (let i = 0; i < FOOD_MAX / 2; i++) spawnFood(world);
  return world;
}

export function newCreature(
  world: World,
  genes: Creature['genes'],
  lineage: number,
  x: number,
  y: number,
  appear: number,
  talents: TalentId[] = [],
  talentAges: number[] = [],
): Creature {
  return {
    id: world.nextId++,
    x,
    y,
    angle: world.rng.range(0, Math.PI * 2),
    wanderTimer: world.rng.range(0.5, 3),
    genes,
    lineage,
    talents,
    talentAges,
    energy: 0.6,
    eaten: 0,
    birthGeneration: world.generation,
    appear,
  };
}

export function spawnFood(world: World): void {
  world.food.push({
    id: world.nextId++,
    x: world.rng.range(MARGIN, WORLD_W - MARGIN),
    y: world.rng.range(MARGIN, WORLD_H - MARGIN),
  });
}

export const toIndividuals = (creatures: readonly Creature[]): Individual[] =>
  creatures.map((c) => ({ id: c.id, lineage: c.lineage, genes: c.genes, talents: c.talents, talentAges: c.talentAges }));

export function livingCreatures(world: World): Creature[] {
  return world.creatures.filter((c) => c.dying === undefined);
}

/**
 * Termine la génération : le résolveur statistique décide qui meurt et qui se
 * reproduit. Les morts s'effacent progressivement, les nouveau-nés apparaissent
 * près de leur parent.
 */
export function advanceWorldGeneration(world: World): LogEntry {
  const parents = livingCreatures(world);
  const pop = toIndividuals(parents);
  const result = resolveGeneration(pop, environmentFor(world), world.rng);

  const byId = new Map(parents.map((c) => [c.id, c]));
  for (const c of parents) c.dying = FADE_SECONDS;
  const entry = finishGeneration(world, pop, result);
  for (const o of result.offspring) {
    const parent = byId.get(o.parentId)!;
    const a = world.rng.range(0, Math.PI * 2);
    const r = parent.genes.size * 2.5;
    world.creatures.push(newCreature(world, o.genes, o.lineage, clampX(parent.x + Math.cos(a) * r), clampY(parent.y + Math.sin(a) * r), 0, o.talents, o.talentAges));
  }
  // On reporte le reliquat pour ne pas perdre de temps (cohérent avec le rattrapage).
  world.generationTime = Math.max(0, world.generationTime - world.generationSeconds);
  return entry;
}

/**
 * Étape commune au direct et au rattrapage, une fois la génération résolue :
 * numéro, historique, journal, usure des effets du joueur.
 */
export function finishGeneration(world: World, parents: readonly Individual[], result: GenerationResult): LogEntry {
  world.generation++;
  const kids = result.offspring;
  const means = {} as Genes;
  for (const g of GENE_NAMES) means[g] = kids.reduce((sum, o) => sum + o.genes[g], 0) / Math.max(1, kids.length);
  const lineages: Record<number, number> = {};
  for (const o of kids) lineages[o.lineage] = (lineages[o.lineage] ?? 0) + 1;
  const entry: LogEntry = {
    generation: world.generation,
    population: kids.length,
    births: kids.length,
    deaths: parents.length,
    rescued: result.rescued,
    means,
    lineages,
  };
  const previous = world.history[world.history.length - 1];
  pushHistory(world, entry);
  narrateGeneration(world, entry, previous);
  revealTalents(world, parents, result);
  decayEffects(world);
  maybeAnnounce(world);
  return entry;
}

/** Ajoute un talent au Codex ; renvoie vrai s'il était inconnu. */
export function discoverTalent(world: World, id: TalentId): boolean {
  if (world.codex.includes(id)) return false;
  world.codex.push(id);
  return true;
}

/**
 * Talents dont l'effet a joué pendant la génération : on les découvre (et on consigne la
 * renaissance d'un Phénix). Les talents visibles sont repérés dès qu'un descendant en porte un.
 */
function revealTalents(world: World, parents: readonly Individual[], result: GenerationResult): void {
  const byId = new Map(parents.map((p) => [p.id, p]));
  for (const o of result.outcomes) {
    const parent = byId.get(o.id);
    if (o.reborn && parent) {
      world.phoenixLast[parent.lineage] = world.generation;
      discoverTalent(world, 'phenix');
      addJournal(world, {
        kind: 'phoenix',
        text: `Un phénix renaît de ses cendres : ${lineageLabel(parent.lineage)} échappe à l'extinction (créature n° ${o.id}).`,
      });
    }
    for (const t of o.triggered) {
      if (t === 'phenix') continue;
      if (discoverTalent(world, t)) {
        addJournal(world, { kind: 'talent', text: `Talent découvert : ${TALENTS[t].name}. ${TALENTS[t].effect} ${TALENTS[t].drawback}` });
      }
    }
  }
  for (const t of TALENT_IDS) {
    if (TALENTS[t].visibility !== 'visible' || world.codex.includes(t)) continue;
    if (result.offspring.some((o) => o.talents.includes(t))) {
      discoverTalent(world, t);
      addJournal(world, { kind: 'talent', text: `Talent repéré dans la mare : ${TALENTS[t].name}. ${TALENTS[t].effect} ${TALENTS[t].drawback}` });
    }
  }
}

/** Nombre maximal d'entrées d'historique conservées (et sauvegardées). */
export const HISTORY_LIMIT = 500;

export function pushHistory(world: World, entry: LogEntry): void {
  world.history.push(entry);
  if (world.history.length > HISTORY_LIMIT) world.history.splice(0, world.history.length - HISTORY_LIMIT);
}

export const clampX = (x: number) => Math.max(MARGIN, Math.min(WORLD_W - MARGIN, x));
export const clampY = (y: number) => Math.max(MARGIN, Math.min(WORLD_H - MARGIN, y));

/** Avance la simulation de `dt` secondes. Pure : ne touche ni au DOM ni à l'horloge. */
export function step(world: World, dt: number): void {
  // Grand Silence : tout est suspendu jusqu'au réveil du survivant.
  if (world.stasis) return;
  world.time += dt;
  world.generationTime += dt;
  advancePlayer(world, dt);

  world.foodAccumulator += FOOD_RATE * dt;
  while (world.foodAccumulator >= 1) {
    world.foodAccumulator -= 1;
    if (world.food.length < FOOD_MAX) spawnFood(world);
  }

  for (const c of world.creatures) stepCreature(world, c, dt);

  // Retire les créatures dont le fondu est terminé.
  if (world.creatures.some((c) => c.dying !== undefined && c.dying <= 0)) {
    world.creatures = world.creatures.filter((c) => c.dying === undefined || c.dying > 0);
  }

  if (world.generationTime >= world.generationSeconds) advanceWorldGeneration(world);
}

function stepCreature(world: World, c: Creature, dt: number): void {
  const { rng } = world;

  if (c.dying !== undefined) {
    c.dying -= dt;
    return;
  }
  if (c.appear < 1) c.appear = Math.min(1, c.appear + dt / FADE_SECONDS);

  c.energy = Math.max(0.05, c.energy - geneCost(c.genes) * DRAIN_PER_COST * dt);

  // Cible : granule le plus proche dans le champ de vision.
  let target: Food | undefined;
  let best = c.genes.vision * c.genes.vision;
  for (const f of world.food) {
    const dx = f.x - c.x;
    const dy = f.y - c.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < best) {
      best = d2;
      target = f;
    }
  }

  if (target) {
    const desired = Math.atan2(target.y - c.y, target.x - c.x);
    c.angle = turnToward(c.angle, desired, 6 * dt);
  } else {
    c.wanderTimer -= dt;
    if (c.wanderTimer <= 0) {
      c.angle += rng.range(-1.2, 1.2);
      c.wanderTimer = rng.range(0.6, 2.5);
    }
  }

  c.x += Math.cos(c.angle) * c.genes.speed * dt;
  c.y += Math.sin(c.angle) * c.genes.speed * dt;

  // Rebond doux sur les rives.
  if (c.x < MARGIN) { c.x = MARGIN; c.angle = Math.PI - c.angle; }
  if (c.x > WORLD_W - MARGIN) { c.x = WORLD_W - MARGIN; c.angle = Math.PI - c.angle; }
  if (c.y < MARGIN) { c.y = MARGIN; c.angle = -c.angle; }
  if (c.y > WORLD_H - MARGIN) { c.y = WORLD_H - MARGIN; c.angle = -c.angle; }

  // Manger les granules au contact.
  const reach = c.genes.size + FOOD_RADIUS;
  for (let i = world.food.length - 1; i >= 0; i--) {
    const f = world.food[i]!;
    const dx = f.x - c.x;
    const dy = f.y - c.y;
    if (dx * dx + dy * dy <= reach * reach) {
      world.food.splice(i, 1);
      c.eaten++;
      c.energy = Math.min(1, c.energy + FOOD_ENERGY);
    }
  }
}

function turnToward(current: number, desired: number, maxTurn: number): number {
  let diff = desired - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + Math.max(-maxTurn, Math.min(maxTurn, diff));
}
