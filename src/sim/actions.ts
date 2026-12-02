import { addJournal } from './journal';
import { lineageLabel } from './lineage';
import type { World } from './world';

/** Le joueur dispose de 3 actions, qui se rechargent d'une toutes les 8 générations (≈ 3 par jour). */
export const MAX_CHARGES = 3;
export const RECHARGE_GENERATIONS = 8;

export const FOOD_BOOST_FACTOR = 1.5;
export const FOOD_BOOST_GENERATIONS = 6;
export const TEMPERATURE_STEP = 0.8;
/** Part de l'écart à la neutralité qui subsiste d'une génération à l'autre. */
export const TEMPERATURE_RETENTION = 0.8;
export const PROTECTION_GENERATIONS = 4;

export interface Effects {
  /** Générations restantes de nourriture abondante. */
  foodBoostLeft: number;
  temperature: number;
  protectedLineage: number | null;
  protectionLeft: number;
  /** Catastrophe : facteur appliqué à la nourriture, et générations restantes. */
  foodShockFactor: number;
  foodShockLeft: number;
  /** Catastrophe : mortalité des nouveau-nés (0…1), et générations restantes. */
  epidemic: number;
  epidemicLeft: number;
}

export interface PlayerState {
  charges: number;
  /** Secondes de simulation écoulées vers la prochaine charge. */
  chargeTimer: number;
}

export type PlayerAction =
  | { type: 'food' }
  | { type: 'warm' }
  | { type: 'cool' }
  | { type: 'protect'; lineage: number };

export type ActionResult = { ok: true } | { ok: false; reason: string };

export const initialEffects = (): Effects => ({
  foodBoostLeft: 0,
  temperature: 0,
  protectedLineage: null,
  protectionLeft: 0,
  foodShockFactor: 1,
  foodShockLeft: 0,
  epidemic: 0,
  epidemicLeft: 0,
});
export const initialPlayer = (): PlayerState => ({ charges: MAX_CHARGES, chargeTimer: 0 });

export const clampTemperature = (t: number): number => Math.max(-1, Math.min(1, t));

export function rechargeSeconds(world: World): number {
  return RECHARGE_GENERATIONS * world.generationSeconds;
}

/** Fait avancer la recharge des actions de `seconds` secondes de simulation (direct comme rattrapage). */
export function advancePlayer(world: World, seconds: number): void {
  const p = world.player;
  if (p.charges >= MAX_CHARGES) {
    p.chargeTimer = 0;
    return;
  }
  const interval = rechargeSeconds(world);
  p.chargeTimer += seconds;
  const gained = Math.floor(p.chargeTimer / interval);
  p.charges = Math.min(MAX_CHARGES, p.charges + gained);
  p.chargeTimer = p.charges >= MAX_CHARGES ? 0 : p.chargeTimer - gained * interval;
}

/** Environnement effectif de la génération qui se termine, effets du joueur compris. */
export function environmentFor(world: World) {
  const e = world.effects;
  return {
    ...world.env,
    foodSupply: world.env.foodSupply * (e.foodBoostLeft > 0 ? FOOD_BOOST_FACTOR : 1) * (e.foodShockLeft > 0 ? e.foodShockFactor : 1),
    epidemic: e.epidemicLeft > 0 ? e.epidemic : 0,
    temperature: e.temperature,
    protectedLineage: e.protectionLeft > 0 ? e.protectedLineage : null,
  };
}

/** À appeler une fois par génération résolue : les effets s'usent. */
export function decayEffects(world: World): void {
  const e = world.effects;
  if (e.foodBoostLeft > 0) e.foodBoostLeft--;
  if (e.foodShockLeft > 0) e.foodShockLeft--;
  if (e.epidemicLeft > 0) e.epidemicLeft--;
  e.temperature *= TEMPERATURE_RETENTION;
  if (Math.abs(e.temperature) < 0.05) e.temperature = 0;
  if (e.protectionLeft > 0) {
    e.protectionLeft--;
    if (e.protectionLeft === 0) e.protectedLineage = null;
  }
}

export function applyAction(world: World, action: PlayerAction): ActionResult {
  if (world.player.charges < 1) return { ok: false, reason: 'Plus d\'action disponible pour le moment.' };
  const e = world.effects;
  let text: string;

  switch (action.type) {
    case 'food':
      e.foodBoostLeft = FOOD_BOOST_GENERATIONS;
      text = `Vous avez nourri la mare : nourriture abondante (+${Math.round((FOOD_BOOST_FACTOR - 1) * 100)} %) pendant ${FOOD_BOOST_GENERATIONS} générations.`;
      break;
    case 'warm':
      e.temperature = clampTemperature(e.temperature + TEMPERATURE_STEP);
      text = 'Vous avez réchauffé la mare : les grands corps souffrent, les rapides s\'en sortent mieux.';
      break;
    case 'cool':
      e.temperature = clampTemperature(e.temperature - TEMPERATURE_STEP);
      text = 'Vous avez refroidi la mare : se déplacer coûte plus cher, les grands corps résistent mieux.';
      break;
    case 'protect': {
      const alive = world.creatures.some((c) => c.dying === undefined && c.lineage === action.lineage);
      if (!alive) return { ok: false, reason: 'Cette lignée n\'a plus de représentant vivant.' };
      e.protectedLineage = action.lineage;
      e.protectionLeft = PROTECTION_GENERATIONS;
      text = `Vous protégez ${lineageLabel(action.lineage)} pendant ${PROTECTION_GENERATIONS} générations.`;
      break;
    }
  }

  // La recharge ne démarre qu'à la première charge dépensée.
  world.player.charges--;
  addJournal(world, { kind: 'action', text });
  return { ok: true };
}
