import { Rng, type RngState } from '../core/rng';
import { initialEffects, initialPlayer, type Effects, type PlayerState } from '../sim/actions';
import { DEFAULT_ENV, type Environment } from '../sim/generation';
import type { PendingCatastrophe } from '../sim/catastrophe';
import type { JournalEntry } from '../sim/journal';
import type { TalentId } from '../sim/talents';
import type { Creature } from '../sim/types';
import { GENERATION_SECONDS, spawnFood, FOOD_MAX, type LogEntry, type Stasis, type World } from '../sim/world';

/** Version courante du format de sauvegarde. À incrémenter avec une migration. */
export const SAVE_VERSION = 4;

export interface SavedCreature {
  id: number;
  x: number;
  y: number;
  angle: number;
  genes: Creature['genes'];
  lineage: number;
  talents: TalentId[];
  talentAges: number[];
  energy: number;
  eaten: number;
  birthGeneration: number;
}

export interface SaveData {
  version: number;
  /** Horodatage de la sauvegarde (ms depuis l'époque Unix). */
  savedAt: number;
  seed: number;
  rng: RngState;
  time: number;
  generation: number;
  generationTime: number;
  nextId: number;
  env: Environment;
  creatures: SavedCreature[];
  history: LogEntry[];
  effects: Effects;
  player: PlayerState;
  journal: JournalEntry[];
  nextJournalId: number;
  journalSeen: number;
  catastrophe: PendingCatastrophe | null;
  lastCatastropheGeneration: number;
  codex: TalentId[];
  phoenixLast: Record<number, number>;
  stasis: Stasis | null;
  silencePatience: number;
}

/** Un emplacement de sauvegarde (IndexedDB en production, mémoire en test). */
export interface SaveStore {
  load(): Promise<unknown | undefined>;
  save(data: SaveData): Promise<void>;
  clear(): Promise<void>;
}

export function serializeWorld(world: World, seed: number, now: number): SaveData {
  return {
    version: SAVE_VERSION,
    savedAt: now,
    seed,
    rng: world.rng.getState(),
    time: world.time,
    generation: world.generation,
    generationTime: world.generationTime,
    nextId: world.nextId,
    env: { ...world.env },
    creatures: world.creatures
      .filter((c) => c.dying === undefined)
      .map((c) => ({
        id: c.id,
        x: c.x,
        y: c.y,
        angle: c.angle,
        genes: { ...c.genes },
        lineage: c.lineage,
        talents: [...c.talents],
        talentAges: [...c.talentAges],
        energy: c.energy,
        eaten: c.eaten,
        birthGeneration: c.birthGeneration,
      })),
    history: world.history.map((h) => ({ ...h })),
    effects: { ...world.effects, protections: world.effects.protections.map((p) => ({ ...p })) },
    player: { ...world.player },
    journal: world.journal.map((j) => ({ ...j })),
    nextJournalId: world.nextJournalId,
    journalSeen: world.journalSeen,
    catastrophe: world.catastrophe ? { ...world.catastrophe } : null,
    lastCatastropheGeneration: world.lastCatastropheGeneration,
    codex: [...world.codex],
    phoenixLast: { ...world.phoenixLast },
    stasis: world.stasis ? { ...world.stasis } : null,
    silencePatience: world.silencePatience,
  };
}

export function restoreWorld(data: SaveData): World {
  const world: World = {
    rng: new Rng(data.rng),
    time: data.time,
    generation: data.generation,
    generationTime: data.generationTime,
    generationSeconds: GENERATION_SECONDS,
    creatures: data.creatures.map((c) => ({ ...c, talents: [...c.talents], talentAges: [...c.talentAges], wanderTimer: 1, appear: 1 })),
    food: [],
    nextId: data.nextId,
    foodAccumulator: 0,
    env: { ...DEFAULT_ENV, foodSupply: data.env.foodSupply ?? DEFAULT_ENV.foodSupply, maxPopulation: data.env.maxPopulation ?? DEFAULT_ENV.maxPopulation, minPopulation: data.env.minPopulation ?? DEFAULT_ENV.minPopulation },
    history: data.history.map((h) => ({ ...h })),
    effects: { ...initialEffects(), ...data.effects, protections: (data.effects.protections ?? []).map((p) => ({ ...p })) },
    player: { ...initialPlayer(), ...data.player },
    journal: data.journal.map((j) => ({ ...j })),
    nextJournalId: data.nextJournalId,
    journalSeen: data.journalSeen,
    catastrophe: data.catastrophe ? { ...data.catastrophe } : null,
    lastCatastropheGeneration: data.lastCatastropheGeneration,
    codex: [...data.codex],
    phoenixLast: { ...data.phoenixLast },
    stasis: data.stasis ? { ...data.stasis } : null,
    silencePatience: data.silencePatience,
  };
  // La nourriture est éphémère : on regarnit la mare à l'ouverture.
  // (avec un PRNG à part, pour que la suite aléatoire sauvegardée reste intacte).
  const saved = world.rng;
  world.rng = new Rng(data.seed ^ 0x9e3779b9);
  for (let i = 0; i < FOOD_MAX / 2; i++) spawnFood(world);
  world.rng = saved;
  return world;
}

/** Migrations : `MIGRATIONS[n]` transforme une sauvegarde de version n en version n+1. */
export type Migrations = Record<number, (data: any) => any>;
export const MIGRATIONS: Migrations = {
  // v1 → v2 : actions du joueur, effets, journal.
  1: (d) => ({
    ...d,
    effects: initialEffects(),
    player: initialPlayer(),
    journal: [],
    nextJournalId: 1,
    journalSeen: 0,
    env: { ...d.env, temperature: 0, protectedLineage: null },
  }),
  // v2 → v3 : catastrophes.
  2: (d) => ({ ...d, catastrophe: null, lastCatastropheGeneration: d.generation ?? 0, env: { ...d.env, epidemic: 0 } }),
  // v3 → v4 : talents, Codex, Grand Silence ; actions rééquilibrées (stock de 12, effets en jauges).
  3: (d) => {
    const old = d.effects ?? {};
    return {
      ...d,
      creatures: (d.creatures ?? []).map((c: any) => ({ ...c, talents: [], talentAges: [] })),
      codex: [],
      phoenixLast: {},
      stasis: null,
      silencePatience: 0,
      // Les anciennes jauges sont converties : une nourriture abondante en cours devient un bonus moyen.
      effects: {
        foodBoost: old.foodBoostLeft > 0 ? 0.3 : 0,
        temperature: old.temperature ?? 0,
        protections: old.protectionLeft > 0 && old.protectedLineage !== null && old.protectedLineage !== undefined
          ? [{ lineage: old.protectedLineage, left: Math.min(3, old.protectionLeft) }] : [],
        foodShockFactor: old.foodShockFactor ?? 1,
        foodShockLeft: old.foodShockLeft ?? 0,
        epidemic: old.epidemic ?? 0,
        epidemicLeft: old.epidemicLeft ?? 0,
      },
      // Nouveau rythme : stock complet au passage.
      player: { charges: 12, chargeTimer: 0 },
    };
  },
};

export type LoadResult =
  | { status: 'ok'; data: SaveData }
  | { status: 'empty' }
  | { status: 'too-new'; version: number }
  | { status: 'corrupt'; reason: string }
  /** Le stockage n'a pas répondu à temps (géré par l'appelant). */
  | { status: 'unavailable' };

export function migrateSave(raw: unknown, migrations: Migrations = MIGRATIONS, target = SAVE_VERSION): LoadResult {
  if (raw === undefined || raw === null) return { status: 'empty' };
  if (typeof raw !== 'object') return { status: 'corrupt', reason: 'format inattendu' };
  let data: any = raw;
  let version = data.version;
  if (!Number.isInteger(version) || version < 0) return { status: 'corrupt', reason: 'version absente' };
  if (version > target) return { status: 'too-new', version };
  while (version < target) {
    const m = migrations[version];
    if (!m) return { status: 'corrupt', reason: `migration manquante depuis la v${version}` };
    data = m(data);
    version++;
    data.version = version;
  }
  return validate(data);
}

function validate(d: any): LoadResult {
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  const ok =
    num(d.savedAt) && num(d.seed) && num(d.generation) && num(d.generationTime) && num(d.nextId) && num(d.time) &&
    Array.isArray(d.rng) && d.rng.length === 4 && d.rng.every(num) &&
    Array.isArray(d.creatures) && d.creatures.length > 0 && Array.isArray(d.history) && Array.isArray(d.journal) && d.effects && d.player && num(d.nextJournalId) && num(d.lastCatastropheGeneration) && Array.isArray(d.codex) && d.phoenixLast && typeof d.phoenixLast === 'object' && num(d.silencePatience) && d.env && typeof d.env === 'object' &&
    d.creatures.every((c: any) => c && Array.isArray(c.talents) && Array.isArray(c.talentAges) && num(c.id) && num(c.x) && num(c.y) && c.genes && num(c.genes.speed) && num(c.genes.size) && num(c.genes.vision));
  return ok ? { status: 'ok', data: d as SaveData } : { status: 'corrupt', reason: 'données invalides' };
}

export async function loadSave(store: SaveStore): Promise<LoadResult> {
  try {
    return migrateSave(await store.load());
  } catch (e) {
    return { status: 'corrupt', reason: String(e) };
  }
}

/** Store en mémoire (tests, ou repli si IndexedDB est indisponible). */
export class MemoryStore implements SaveStore {
  private value: unknown;
  async load() { return this.value === undefined ? undefined : structuredClone(this.value); }
  async save(data: SaveData) { this.value = structuredClone(data); }
  async clear() { this.value = undefined; }
}
