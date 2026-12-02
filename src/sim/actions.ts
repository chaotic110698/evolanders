import { addJournal } from './journal';
import { lineageLabel } from './lineage';
import { PHOENIX_COOLDOWN_GENERATIONS } from './talents';
import type { World } from './world';

/**
 * Le joueur dispose d'un stock de 12 actions, qui se recharge d'une toutes les 10 minutes
 * (soit 6 par génération). Les effets sont proportionnels au nombre d'actions dépensées
 * et s'estompent vite : maintenir un avantage coûte en continu, il faut arbitrer.
 */
export const MAX_CHARGES = 12;
export const RECHARGES_PER_GENERATION = 6;

/** Nourrir : +4 % de nourriture par action, plafonné à +50 %, divisé par deux à chaque génération. */
export const FOOD_ACTION_GAIN = 0.04;
export const FOOD_BOOST_CAP = 0.5;
export const FOOD_BOOST_RETENTION = 0.5;
/** Température : ±0,12 par action, bornée à ±1, 70 % subsistent d'une génération à l'autre. */
export const TEMPERATURE_STEP = 0.12;
export const TEMPERATURE_RETENTION = 0.7;
/** Protéger une lignée : 3 actions, 3 générations, deux lignées au plus en même temps. */
export const PROTECTION_COST = 3;
export const PROTECTION_GENERATIONS = 3;
export const MAX_PROTECTED_LINEAGES = 2;

export interface Protection {
  lineage: number;
  left: number;
}

export interface Effects {
  /** Bonus de nourriture accordé par le joueur (0 … 0,5). */
  foodBoost: number;
  temperature: number;
  protections: Protection[];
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
  foodBoost: 0,
  temperature: 0,
  protections: [],
  foodShockFactor: 1,
  foodShockLeft: 0,
  epidemic: 0,
  epidemicLeft: 0,
});
export const initialPlayer = (): PlayerState => ({ charges: MAX_CHARGES, chargeTimer: 0 });

export const clampTemperature = (t: number): number => Math.max(-1, Math.min(1, t));

/** Nombre d'actions que coûte une action donnée. */
export function actionCost(action: PlayerAction): number {
  return action.type === 'protect' ? PROTECTION_COST : 1;
}

/** Durée (en secondes de simulation) pour regagner une action : 10 minutes quand une génération dure 1 h. */
export function rechargeSeconds(world: World): number {
  return world.generationSeconds / RECHARGES_PER_GENERATION;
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
  const base = world.env.foodSupply;
  return {
    ...world.env,
    baseFoodSupply: base,
    foodSupply: base * (1 + e.foodBoost) * (e.foodShockLeft > 0 ? e.foodShockFactor : 1),
    temperature: e.temperature,
    protectedLineages: e.protections.filter((p) => p.left > 0).map((p) => p.lineage),
    epidemic: e.epidemicLeft > 0 ? e.epidemic : 0,
    phoenixBlocked: Object.entries(world.phoenixLast)
      .filter(([, gen]) => world.generation - gen < PHOENIX_COOLDOWN_GENERATIONS)
      .map(([lineage]) => Number(lineage)),
  };
}

/** À appeler une fois par génération résolue : les effets s'usent. */
export function decayEffects(world: World): void {
  const e = world.effects;
  e.foodBoost *= FOOD_BOOST_RETENTION;
  if (e.foodBoost < 0.01) e.foodBoost = 0;
  if (e.foodShockLeft > 0) e.foodShockLeft--;
  if (e.epidemicLeft > 0) e.epidemicLeft--;
  e.temperature *= TEMPERATURE_RETENTION;
  if (Math.abs(e.temperature) < 0.05) e.temperature = 0;
  for (const p of e.protections) p.left--;
  e.protections = e.protections.filter((p) => p.left > 0);
}

/** Ajoute (ou fusionne avec la ligne précédente) une action au journal : dix clics ne font pas dix lignes. */
function logAction(world: World, key: string, text: (count: number) => string): void {
  const last = world.journal[world.journal.length - 1];
  if (last && last.kind === 'action' && last.key === key && last.generation === world.generation) {
    last.count = (last.count ?? 1) + 1;
    last.text = text(last.count);
    return;
  }
  addJournal(world, { kind: 'action', key, count: 1, text: text(1) });
}

export function applyAction(world: World, action: PlayerAction): ActionResult {
  const cost = actionCost(action);
  if (world.stasis) return { ok: false, reason: 'La mare est en stase : réveillez-la d\'abord.' };
  if (world.player.charges < cost) {
    return { ok: false, reason: cost > 1 ? `Il faut ${cost} actions (vous en avez ${world.player.charges}).` : 'Plus d\'action disponible pour le moment.' };
  }
  const e = world.effects;

  switch (action.type) {
    case 'food':
      e.foodBoost = Math.min(FOOD_BOOST_CAP, e.foodBoost + FOOD_ACTION_GAIN);
      world.player.charges -= cost;
      logAction(world, 'food', (n) => `Vous avez nourri la mare${n > 1 ? ` (×${n})` : ''} : nourriture +${Math.round(e.foodBoost * 100)} % ; l'effet diminue de moitié à chaque génération.`);
      break;
    case 'warm':
      e.temperature = clampTemperature(e.temperature + TEMPERATURE_STEP);
      world.player.charges -= cost;
      logAction(world, 'warm', (n) => `Vous avez réchauffé la mare${n > 1 ? ` (×${n})` : ''} : les grands corps souffrent, les rapides s'en sortent mieux.`);
      break;
    case 'cool':
      e.temperature = clampTemperature(e.temperature - TEMPERATURE_STEP);
      world.player.charges -= cost;
      logAction(world, 'cool', (n) => `Vous avez refroidi la mare${n > 1 ? ` (×${n})` : ''} : se déplacer coûte plus cher, les grands corps résistent mieux.`);
      break;
    case 'protect': {
      const alive = world.creatures.some((c) => c.dying === undefined && c.lineage === action.lineage);
      if (!alive) return { ok: false, reason: 'Cette lignée n\'a plus de représentant vivant.' };
      const existing = e.protections.find((p) => p.lineage === action.lineage);
      if (!existing && e.protections.length >= MAX_PROTECTED_LINEAGES) {
        return { ok: false, reason: `Deux lignées au plus peuvent être protégées en même temps.` };
      }
      if (existing) existing.left = PROTECTION_GENERATIONS;
      else e.protections.push({ lineage: action.lineage, left: PROTECTION_GENERATIONS });
      world.player.charges -= cost;
      addJournal(world, { kind: 'action', text: `Vous protégez ${lineageLabel(action.lineage)} pendant ${PROTECTION_GENERATIONS} générations.` });
      break;
    }
  }
  return { ok: true };
}
