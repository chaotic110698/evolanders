import { addJournal } from './journal';
import { EMBER_LINEAGE } from './lineage';
import { TALENTS, isEligible } from './talents';
import { WORLD_H, WORLD_W, discoverTalent, livingCreatures, type World } from './world';

/**
 * Le Grand Silence : après une longue absence, la mare peut s'être presque vidée. Un unique survivant
 * dort alors au centre, en stase, porteur du Phénix. La scène n'existe que si une créature éligible
 * (3 talents dont 1 de Survie) était vivante : le Phénix reste lié à sa condition.
 */
export const SILENCE_MIN_ABSENCE_SECONDS = 48 * 3600;
/** 4 % à 48 h, +1 % par jour d'absence supplémentaire, plafonné à 10 %. */
export const SILENCE_BASE_CHANCE = 0.04;
export const SILENCE_PER_EXTRA_DAY = 0.01;
export const SILENCE_CAP = 0.1;
/** Compteur de patience : +1 point par retour de 48 h ou plus sans scène, jusqu'à +10 points. */
export const PATIENCE_STEP = 0.01;
export const PATIENCE_MAX_POINTS = 10;

/** Chance de déclencher le tirage du Silence pour une absence donnée (secondes réelles, non plafonnées). */
export function silenceChance(absenceSeconds: number, patience: number): number {
  if (!(absenceSeconds >= SILENCE_MIN_ABSENCE_SECONDS)) return 0;
  const extraDays = Math.max(0, absenceSeconds / 86400 - 2);
  const base = Math.min(SILENCE_CAP, SILENCE_BASE_CHANCE + SILENCE_PER_EXTRA_DAY * extraDays);
  return base + Math.min(PATIENCE_MAX_POINTS, Math.max(0, patience)) * PATIENCE_STEP;
}

export function eligibleCreatures(world: World) {
  return livingCreatures(world).filter((c) => isEligible(c.talents));
}

/** Place le survivant en stase au centre : toute autre créature disparaît, le jeu est suspendu. */
export function enterStasis(world: World, survivorId: number): boolean {
  const survivor = world.creatures.find((c) => c.id === survivorId && c.dying === undefined);
  if (!survivor) return false;
  if (!survivor.talents.includes('phenix')) {
    survivor.talents.push('phenix');
    survivor.talentAges.push(0);
  }
  survivor.lineage = EMBER_LINEAGE;
  survivor.x = WORLD_W / 2;
  survivor.y = WORLD_H / 2;
  survivor.energy = 1;
  survivor.appear = 1;
  world.creatures = [survivor];
  world.stasis = { creatureId: survivor.id };
  addJournal(world, {
    kind: 'silence',
    text: 'Un grand silence est tombé sur la mare… Une seule créature a survécu : elle dort au centre, en stase. Réveillez-la quand vous le souhaitez.',
  });
  return true;
}

/**
 * Tirage du Grand Silence au retour du joueur (appelé en fin de rattrapage).
 * Renvoie vrai si la scène se déclenche. Ne consomme du hasard que pour une absence de 48 h ou plus.
 */
export function maybeSilence(world: World, absenceSeconds: number): boolean {
  if (world.stasis || absenceSeconds < SILENCE_MIN_ABSENCE_SECONDS) return false;
  const roll = world.rng.next() < silenceChance(absenceSeconds, world.silencePatience);
  const eligible = roll ? eligibleCreatures(world) : [];
  if (eligible.length === 0) {
    world.silencePatience = Math.min(PATIENCE_MAX_POINTS, world.silencePatience + 1);
    return false;
  }
  // Tirage pondéré par le nombre de talents : le mieux armé a le plus de chances de survivre.
  const total = eligible.reduce((s, c) => s + c.talents.length, 0);
  let r = world.rng.next() * total;
  let chosen = eligible[eligible.length - 1]!;
  for (const c of eligible) {
    r -= c.talents.length;
    if (r <= 0) {
      chosen = c;
      break;
    }
  }
  world.silencePatience = 0;
  return enterStasis(world, chosen.id);
}

/** Le joueur réveille le survivant : le Phénix se révèle et la mare reprend vie à la génération suivante. */
export function awaken(world: World): boolean {
  const stasis = world.stasis;
  if (!stasis) return false;
  const creature = world.creatures.find((c) => c.id === stasis.creatureId);
  world.stasis = null;
  // Une génération entière avant la suite, et pas de catastrophe immédiate.
  world.generationTime = 0;
  world.lastCatastropheGeneration = world.generation;
  discoverTalent(world, 'phenix');
  addJournal(world, {
    kind: 'phoenix',
    text: `Le ${TALENTS.phenix.name} s'éveille${creature ? ` (créature n° ${creature.id})` : ''} : à la prochaine génération, la mare renaîtra de ses cendres.`,
  });
  return true;
}
