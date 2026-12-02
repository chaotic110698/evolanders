import { clampTemperature } from './actions';
import type { ActionResult } from './actions';
import { addJournal } from './journal';
import type { World } from './world';

export type CatastropheKind = 'drought' | 'heatwave' | 'coldsnap' | 'epidemic';
export type OptionId = 'endure' | 'prepare';

export interface PendingCatastrophe {
  kind: CatastropheKind;
  /** Génération à laquelle elle a été annoncée. */
  announcedGeneration: number;
}

export interface CatastropheOption {
  id: OptionId;
  label: string;
  hint: string;
  /** Nombre d'actions dépensées. */
  cost: number;
}

export interface CatastropheDef {
  name: string;
  announce: string;
  options: readonly [CatastropheOption, CatastropheOption];
}

/** Aucune catastrophe avant cette génération, ni moins de N générations après la précédente. */
export const CATASTROPHE_MIN_GAP = 12;
/** Chance par génération (une fois l'écart minimal écoulé) : environ une tous les 1,5 jour. */
export const CATASTROPHE_CHANCE = 1 / 20;

/** Se préparer à une catastrophe coûte une génération entière de recharge (la moitié du stock). */
export const PREPARE_COST = 6;
export const DROUGHT_GENERATIONS = 3;
export const EPIDEMIC_GENERATIONS = 2;

export const CATASTROPHES: Record<CatastropheKind, CatastropheDef> = {
  drought: {
    name: 'Sécheresse',
    announce: 'La mare commence à s\'assécher : la nourriture va se raréfier.',
    options: [
      { id: 'endure', label: 'Laisser faire', hint: 'Nourriture réduite de 60 % pendant 3 générations.', cost: 0 },
      { id: 'prepare', label: 'Creuser des réserves', hint: 'Nourriture réduite de 30 % seulement.', cost: PREPARE_COST },
    ],
  },
  heatwave: {
    name: 'Vague de chaleur',
    announce: 'Une chaleur écrasante s\'annonce : les grands corps vont souffrir.',
    options: [
      { id: 'endure', label: 'Laisser faire', hint: 'Chaleur extrême.', cost: 0 },
      { id: 'prepare', label: 'Ombrager la mare', hint: 'Chaleur atténuée de moitié.', cost: PREPARE_COST },
    ],
  },
  coldsnap: {
    name: 'Coup de froid',
    announce: 'Un froid vif s\'annonce : se déplacer va coûter bien plus cher.',
    options: [
      { id: 'endure', label: 'Laisser faire', hint: 'Froid extrême.', cost: 0 },
      { id: 'prepare', label: 'Abriter la mare', hint: 'Froid atténué de moitié.', cost: PREPARE_COST },
    ],
  },
  epidemic: {
    name: 'Épidémie',
    announce: 'Une maladie circule : de nombreux nouveau-nés sont menacés, les plus gros résistent mieux.',
    options: [
      { id: 'endure', label: 'Laisser faire', hint: 'Forte mortalité des nouveau-nés pendant 2 générations.', cost: 0 },
      { id: 'prepare', label: 'Mettre en quarantaine', hint: 'Mortalité divisée par 2,5.', cost: PREPARE_COST },
    ],
  },
};

const KINDS = Object.keys(CATASTROPHES) as CatastropheKind[];

export function announce(world: World, kind: CatastropheKind): void {
  world.catastrophe = { kind, announcedGeneration: world.generation };
  addJournal(world, {
    kind: 'catastrophe',
    text: `Annonce : ${CATASTROPHES[kind].name.toLowerCase()}. ${CATASTROPHES[kind].announce} Rien ne se passera tant que vous n'aurez pas décidé.`,
  });
}

/**
 * Appelée à chaque génération résolue (direct comme rattrapage). La catastrophe
 * est seulement annoncée ; elle attend ensuite la décision du joueur, même absent.
 */
export function maybeAnnounce(world: World): void {
  if (world.catastrophe) return;
  if (world.generation < CATASTROPHE_MIN_GAP || world.generation - world.lastCatastropheGeneration < CATASTROPHE_MIN_GAP) return;
  if (world.rng.next() >= CATASTROPHE_CHANCE) return;
  announce(world, KINDS[world.rng.int(KINDS.length)]!);
}

/** Le joueur tranche : la catastrophe frappe, plus ou moins atténuée selon son choix. */
export function decideCatastrophe(world: World, option: OptionId): ActionResult {
  const pending = world.catastrophe;
  if (world.stasis) return { ok: false, reason: 'La mare est en stase : réveillez-la d\'abord.' };
  if (!pending) return { ok: false, reason: 'Aucune catastrophe en attente.' };
  const def = CATASTROPHES[pending.kind];
  const chosen = def.options.find((o) => o.id === option);
  if (!chosen) return { ok: false, reason: 'Choix inconnu.' };
  if (chosen.cost > 0 && world.player.charges < chosen.cost) {
    return { ok: false, reason: `Il vous faut ${chosen.cost} actions pour cette option (vous en avez ${world.player.charges}).` };
  }

  const e = world.effects;
  const soft = option === 'prepare';
  switch (pending.kind) {
    case 'drought':
      e.foodShockFactor = soft ? 0.7 : 0.4;
      e.foodShockLeft = DROUGHT_GENERATIONS;
      break;
    case 'heatwave':
      e.temperature = clampTemperature(e.temperature + (soft ? 0.5 : 1));
      break;
    case 'coldsnap':
      e.temperature = clampTemperature(e.temperature - (soft ? 0.5 : 1));
      break;
    case 'epidemic':
      e.epidemic = soft ? 0.2 : 0.5;
      e.epidemicLeft = EPIDEMIC_GENERATIONS;
      break;
  }

  world.player.charges -= chosen.cost;
  world.catastrophe = null;
  world.lastCatastropheGeneration = world.generation;
  addJournal(world, {
    kind: 'catastrophe',
    text: `${def.name} : vous avez choisi « ${chosen.label.toLowerCase()} ». ${chosen.hint}`,
  });
  return { ok: true };
}
