import { Rng } from '../core/rng';
import type { Creature, Food, Genes } from './types';

export const WORLD_W = 1600;
export const WORLD_H = 1000;
const MARGIN = 30;

export const FOOD_RADIUS = 4;
export const FOOD_MAX = 90;
/** Granules apparaissant par seconde. */
export const FOOD_RATE = 6;

export interface World {
  rng: Rng;
  time: number;
  creatures: Creature[];
  food: Food[];
  nextId: number;
  foodAccumulator: number;
}

export function randomGenes(rng: Rng): Genes {
  return {
    speed: rng.range(40, 110),
    size: rng.range(6, 14),
    vision: rng.range(80, 220),
  };
}

export function createWorld(seed: number, creatureCount = 24): World {
  const rng = new Rng(seed);
  const world: World = { rng, time: 0, creatures: [], food: [], nextId: 1, foodAccumulator: 0 };
  for (let i = 0; i < creatureCount; i++) {
    world.creatures.push({
      id: world.nextId++,
      x: rng.range(MARGIN, WORLD_W - MARGIN),
      y: rng.range(MARGIN, WORLD_H - MARGIN),
      angle: rng.range(0, Math.PI * 2),
      wanderTimer: rng.range(0.5, 3),
      genes: randomGenes(rng),
      eaten: 0,
    });
  }
  for (let i = 0; i < FOOD_MAX / 2; i++) spawnFood(world);
  return world;
}

function spawnFood(world: World): void {
  world.food.push({
    id: world.nextId++,
    x: world.rng.range(MARGIN, WORLD_W - MARGIN),
    y: world.rng.range(MARGIN, WORLD_H - MARGIN),
  });
}

/** Avance la simulation de `dt` secondes. Pure : ne touche ni au DOM ni à l'horloge. */
export function step(world: World, dt: number): void {
  world.time += dt;

  world.foodAccumulator += FOOD_RATE * dt;
  while (world.foodAccumulator >= 1) {
    world.foodAccumulator -= 1;
    if (world.food.length < FOOD_MAX) spawnFood(world);
  }

  for (const c of world.creatures) stepCreature(world, c, dt);
}

function stepCreature(world: World, c: Creature, dt: number): void {
  const { rng } = world;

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
    }
  }
}

function turnToward(current: number, desired: number, maxTurn: number): number {
  let diff = desired - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + Math.max(-maxTurn, Math.min(maxTurn, diff));
}
