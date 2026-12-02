import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { environmentFor } from '../src/sim/actions';
import { catchUp } from '../src/sim/catchup';
import {
  CATASTROPHE_MIN_GAP, DROUGHT_GENERATIONS, PREPARE_COST, announce, decideCatastrophe, type CatastropheKind,
} from '../src/sim/catastrophe';
import { founderGenes } from '../src/sim/genes';
import { DEFAULT_ENV, resolveGeneration, type Individual } from '../src/sim/generation';
import { createWorld, type World } from '../src/sim/world';
import { migrateSave, restoreWorld, serializeWorld } from '../src/storage/save';

const H = 3600;

/** Fait avancer le monde heure par heure en décidant « laisser faire » à chaque annonce. */
function playAuto(w: World, gens: number): number {
  let announced = 0;
  for (let i = 0; i < gens; i++) {
    catchUp(w, H);
    if (w.catastrophe) {
      announced++;
      decideCatastrophe(w, 'endure');
    }
  }
  return announced;
}

describe('catastrophes : annonce', () => {
  it('jamais avant la génération minimale', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const w = createWorld(seed);
      for (let i = 0; i < CATASTROPHE_MIN_GAP - 1; i++) {
        catchUp(w, H);
        expect(w.catastrophe).toBeNull();
      }
    }
  });

  it('arrive de temps en temps, environ une par 1,5 jour', () => {
    const w = createWorld(3);
    const n = playAuto(w, 3000);
    expect(n).toBeGreaterThan(40);
    expect(n).toBeLessThan(150);
  });

  it('laisse un écart minimal entre deux catastrophes', () => {
    const w = createWorld(4);
    const gens: number[] = [];
    for (let i = 0; i < 1500; i++) {
      catchUp(w, H);
      if (w.catastrophe) {
        gens.push(w.generation);
        decideCatastrophe(w, 'endure');
      }
    }
    for (let i = 1; i < gens.length; i++) expect(gens[i]! - gens[i - 1]!).toBeGreaterThanOrEqual(CATASTROPHE_MIN_GAP);
  });

  it('est déterministe à graine égale', () => {
    const a = createWorld(9);
    const b = createWorld(9);
    expect(playAuto(a, 400)).toBe(playAuto(b, 400));
    expect(a.journal.map((j) => j.text)).toEqual(b.journal.map((j) => j.text));
  });
});

describe('catastrophes : attente de la décision', () => {
  function pendingWorld(kind: CatastropheKind = 'drought') {
    const w = createWorld(5);
    catchUp(w, 2 * H);
    announce(w, kind);
    return w;
  }

  it('reste en attente indéfiniment, même après des jours d\'absence', () => {
    const w = pendingWorld();
    const before = JSON.stringify(w.effects);
    for (let i = 0; i < 6; i++) catchUp(w, 24 * H);
    expect(w.catastrophe?.kind).toBe('drought');
    expect(w.catastrophe?.announcedGeneration).toBe(2);
    expect(JSON.stringify(w.effects)).toBe(before);
    expect(environmentFor(w).foodSupply).toBe(DEFAULT_ENV.foodSupply);
  });

  it('ne s\'en ajoute pas d\'autre tant que la première attend', () => {
    const w = pendingWorld('epidemic');
    for (let i = 0; i < 3; i++) catchUp(w, 24 * H);
    expect(w.catastrophe?.kind).toBe('epidemic');
    expect(w.journal.filter((j) => j.kind === 'catastrophe')).toHaveLength(1);
  });

  it('survit à la sauvegarde et au rechargement', () => {
    const w = pendingWorld('heatwave');
    const res = migrateSave(JSON.parse(JSON.stringify(serializeWorld(w, 5, 1))));
    if (res.status !== 'ok') throw new Error('invalide');
    const w2 = restoreWorld(res.data);
    expect(w2.catastrophe).toEqual(w.catastrophe);
    expect(w2.lastCatastropheGeneration).toBe(w.lastCatastropheGeneration);
  });

  it('migre une sauvegarde v2 sans catastrophe', () => {
    const w = createWorld(1);
    catchUp(w, 5 * H);
    const v3 = serializeWorld(w, 1, 5) as any;
    const v2: any = { ...v3, version: 2 };
    delete v2.catastrophe;
    delete v2.lastCatastropheGeneration;
    const res = migrateSave(v2);
    expect(res.status).toBe('ok');
    if (res.status === 'ok') {
      const w2 = restoreWorld(res.data);
      expect(w2.catastrophe).toBeNull();
      expect(w2.lastCatastropheGeneration).toBe(5);
    }
  });
});

describe('catastrophes : décision', () => {
  it('« laisser faire » est gratuit, même sans action disponible', () => {
    const w = createWorld(1);
    w.player.charges = 0;
    announce(w, 'drought');
    expect(decideCatastrophe(w, 'endure').ok).toBe(true);
    expect(w.catastrophe).toBeNull();
    expect(w.player.charges).toBe(0);
  });

  it('« se préparer » coûte une génération de recharge, et est refusé sans assez d\'actions', () => {
    const w = createWorld(1);
    announce(w, 'drought');
    w.player.charges = PREPARE_COST - 1;
    const r = decideCatastrophe(w, 'prepare');
    expect(r.ok).toBe(false);
    expect(w.catastrophe).not.toBeNull();
    expect(w.player.charges).toBe(PREPARE_COST - 1);
    w.player.charges = PREPARE_COST + 2;
    expect(decideCatastrophe(w, 'prepare').ok).toBe(true);
    expect(w.player.charges).toBe(2);
  });

  it('refuse sans catastrophe en attente', () => {
    expect(decideCatastrophe(createWorld(1), 'endure').ok).toBe(false);
  });

  it('sécheresse : nourriture réduite 3 générations, moins si on se prépare', () => {
    const hard = createWorld(2);
    announce(hard, 'drought');
    decideCatastrophe(hard, 'endure');
    const soft = createWorld(2);
    announce(soft, 'drought');
    decideCatastrophe(soft, 'prepare');
    expect(environmentFor(hard).foodSupply).toBeCloseTo(DEFAULT_ENV.foodSupply * 0.4, 5);
    expect(environmentFor(soft).foodSupply).toBeCloseTo(DEFAULT_ENV.foodSupply * 0.7, 5);
    // Le journal de la sécheresse ne dure que N générations.
    hard.lastCatastropheGeneration = 10_000; // pas de nouvelle annonce pendant le test
    catchUp(hard, DROUGHT_GENERATIONS * H);
    expect(environmentFor(hard).foodSupply).toBe(DEFAULT_ENV.foodSupply);
  });

  it('chaleur et froid décalent la température, atténuée si on se prépare', () => {
    const cases: [CatastropheKind, 'endure' | 'prepare', number][] = [
      ['heatwave', 'endure', 1], ['heatwave', 'prepare', 0.5], ['coldsnap', 'endure', -1], ['coldsnap', 'prepare', -0.5],
    ];
    for (const [kind, opt, expected] of cases) {
      const w = createWorld(3);
      announce(w, kind);
      decideCatastrophe(w, opt);
      expect(w.effects.temperature).toBeCloseTo(expected, 5);
    }
  });

  it('épidémie : moins de naissances, et les gros résistent mieux', () => {
    const rng = new Rng(4);
    const mk = (size: number): Individual[] => Array.from({ length: 80 }, (_, i) => ({ id: i, lineage: 0, genes: { ...founderGenes(rng), size }, talents: [], talentAges: [] }));
    const env = { ...DEFAULT_ENV, foodSupply: 400, minPopulation: 0, maxPopulation: 1000 };
    const count = (pop: Individual[], epidemic: number) => resolveGeneration(pop, { ...env, epidemic }, new Rng(1)).offspring.length;
    const small = mk(6);
    const big = mk(18);
    expect(count(small, 0.5)).toBeLessThan(count(small, 0));
    const lossSmall = 1 - count(small, 0.5) / count(small, 0);
    const lossBig = 1 - count(big, 0.5) / count(big, 0);
    expect(lossBig).toBeLessThan(lossSmall);
  });

  it('chaque étape est inscrite au journal', () => {
    const w = createWorld(6);
    announce(w, 'epidemic');
    decideCatastrophe(w, 'prepare');
    const texts = w.journal.filter((j) => j.kind === 'catastrophe').map((j) => j.text);
    expect(texts[0]).toContain('Annonce');
    expect(texts[0]).toContain('épidémie');
    expect(texts[1]).toContain('quarantaine');
  });
});
