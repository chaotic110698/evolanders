import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { applyAction } from '../src/sim/actions';
import { catchUp } from '../src/sim/catchup';
import { createWorld, step } from '../src/sim/world';
import { IdbStore } from '../src/storage/idb';
import { MemoryStore, SAVE_VERSION, loadSave, migrateSave, restoreWorld, serializeWorld } from '../src/storage/save';

describe('sauvegarde', () => {
  it('fait l\'aller-retour sans perte', () => {
    const w = createWorld(4);
    catchUp(w, 3 * 3600);
    for (let i = 0; i < 200; i++) step(w, 1 / 60);
    const data = serializeWorld(w, 4, 123456);
    const res = migrateSave(JSON.parse(JSON.stringify(data)));
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.data.savedAt).toBe(123456);
    const w2 = restoreWorld(res.data);
    expect(w2.generation).toBe(w.generation);
    expect(w2.generationTime).toBe(w.generationTime);
    expect(w2.creatures.map((c) => c.genes)).toEqual(w.creatures.map((c) => c.genes));
    expect(w2.history).toEqual(w.history);
  });

  it('reprend la suite aléatoire exactement où elle s\'était arrêtée', () => {
    const w = createWorld(6);
    const w2 = restoreWorld(serializeWorld(w, 6, 0));
    catchUp(w, 6 * 3600);
    catchUp(w2, 6 * 3600);
    expect(w2.creatures.map((c) => c.genes)).toEqual(w.creatures.map((c) => c.genes));
  });

  it('ne sauvegarde pas les créatures condamnées', () => {
    const w = createWorld(2);
    w.creatures[0]!.dying = 1;
    expect(serializeWorld(w, 2, 0).creatures).toHaveLength(w.creatures.length - 1);
  });

  it('applique les migrations dans l\'ordre', () => {
    const w = createWorld(1);
    const v1 = serializeWorld(w, 1, 5);
    const old: any = { ...v1, version: 0, hist: v1.history };
    delete old.history;
    const res = migrateSave(old, { 0: (d) => ({ ...d, history: d.hist }) }, 1);
    expect(res.status).toBe('ok');
  });

  it('refuse une sauvegarde plus récente que le jeu', () => {
    expect(migrateSave({ version: SAVE_VERSION + 1 })).toEqual({ status: 'too-new', version: SAVE_VERSION + 1 });
  });

  it('détecte les sauvegardes corrompues', () => {
    expect(migrateSave({ version: SAVE_VERSION }).status).toBe('corrupt');
    expect(migrateSave('abc').status).toBe('corrupt');
    expect(migrateSave({}).status).toBe('corrupt');
    expect(migrateSave(undefined).status).toBe('empty');
    expect(migrateSave({ version: -1 }, {}, 1).status).toBe('corrupt');
  });

  it('IndexedDB : écriture, lecture, effacement', async () => {
    const store = new IdbStore();
    expect((await loadSave(store)).status).toBe('empty');
    const w = createWorld(9);
    await store.save(serializeWorld(w, 9, 42));
    const res = await loadSave(store);
    expect(res.status).toBe('ok');
    if (res.status === 'ok') expect(res.data.savedAt).toBe(42);
    await store.clear();
    expect((await loadSave(store)).status).toBe('empty');
  });

  it('le store mémoire isole les copies', async () => {
    const s = new MemoryStore();
    const data = serializeWorld(createWorld(1), 1, 1);
    await s.save(data);
    data.generation = 99;
    expect(((await s.load()) as any).generation).toBe(0);
  });
});

describe('sauvegarde v2', () => {
  it('migre une sauvegarde v1 : effets, joueur et journal par défaut', () => {
    const w = createWorld(1);
    const v2 = serializeWorld(w, 1, 5) as any;
    const v1: any = { ...v2, version: 1 };
    for (const k of ['effects', 'player', 'journal', 'nextJournalId', 'journalSeen']) delete v1[k];
    const res = migrateSave(v1);
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.data.version).toBe(SAVE_VERSION);
    const w2 = restoreWorld(res.data);
    expect(w2.player.charges).toBe(3);
    expect(w2.effects.foodBoostLeft).toBe(0);
    expect(w2.journal).toEqual([]);
  });

  it('conserve actions, effets et journal', async () => {
    const w = createWorld(2);
    applyAction(w, { type: 'food' });
    applyAction(w, { type: 'warm' });
    catchUp(w, 2 * 3600);
    w.journalSeen = 3;
    const res = migrateSave(JSON.parse(JSON.stringify(serializeWorld(w, 2, 1))));
    if (res.status !== 'ok') throw new Error('invalide');
    const w2 = restoreWorld(res.data);
    expect(w2.player).toEqual(w.player);
    expect(w2.effects).toEqual(w.effects);
    expect(w2.journal).toEqual(w.journal);
    expect(w2.journalSeen).toBe(3);
    expect(w2.nextJournalId).toBe(w.nextJournalId);
  });
});

describe('validation', () => {
  it('refuse une sauvegarde sans aucune créature (monde mort à jamais)', () => {
    const data = serializeWorld(createWorld(1), 1, 1);
    data.creatures = [];
    expect(migrateSave(JSON.parse(JSON.stringify(data))).status).toBe('corrupt');
  });
});
