import { describe, expect, it } from 'vitest';
import { catchUp } from '../src/sim/catchup';
import { createWorld } from '../src/sim/world';
import { Autosaver } from '../src/storage/autosave';
import { MemoryStore, loadSave, restoreWorld } from '../src/storage/save';

const H = 3600 * 1000;

describe('sauvegarde automatique', () => {
  it('horodate l\'état au moment où il était à jour, pas au moment de l\'enregistrement', async () => {
    const store = new MemoryStore();
    const w = createWorld(1);
    const saver = new Autosaver(store, w, 1, 0);
    saver.markCurrent(10_000);
    // L'onglet est caché pendant 5 h : une minuterie enregistre quand même, plusieurs fois.
    await saver.save();
    await saver.save();
    const res = await loadSave(store);
    expect(res.status).toBe('ok');
    if (res.status === 'ok') expect(res.data.savedAt).toBe(10_000);
  });

  it('ne perd pas les heures passées en arrière-plan quand l\'app est fermée par le système', async () => {
    const store = new MemoryStore();
    const w = createWorld(2);
    const saver = new Autosaver(store, w, 2, 0);
    saver.markCurrent(0); // dernier affichage à t = 0
    await saver.save(); // enregistrements en arrière-plan, monde figé
    // Le joueur revient 5 h plus tard : l'app repart de la sauvegarde.
    const res = await loadSave(store);
    if (res.status !== 'ok') throw new Error('invalide');
    const reopened = restoreWorld(res.data);
    const report = catchUp(reopened, (5 * H - res.data.savedAt) / 1000);
    expect(report.generations).toBe(5);
  });

  it('suit le monde quand il est mis à jour', async () => {
    const store = new MemoryStore();
    const w = createWorld(3);
    const saver = new Autosaver(store, w, 3, 0);
    saver.markCurrent(1 * H);
    saver.markCurrent(2 * H);
    await saver.save();
    const res = await loadSave(store);
    if (res.status === 'ok') expect(res.data.savedAt).toBe(2 * H);
    expect(saver.lastCurrentAt).toBe(2 * H);
  });

  it('survit à une erreur du stockage', async () => {
    const failing = { load: async () => undefined, save: async () => { throw new Error('quota'); }, clear: async () => {} };
    const saver = new Autosaver(failing, createWorld(1), 1, 0);
    expect(await saver.save()).toBe(false);
    expect(await saver.save()).toBe(false); // le verrou est bien relâché
  });
});
