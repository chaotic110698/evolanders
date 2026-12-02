import { FrameClock } from './core/clock';
import { claimInstance } from './core/instance';
import { Renderer } from './render/renderer';
import { catchUp } from './sim/catchup';
import { createWorld, step, type World } from './sim/world';
import { IdbStore } from './storage/idb';
import { Autosaver } from './storage/autosave';
import { MemoryStore, loadSave, type LoadResult, restoreWorld, type SaveStore } from './storage/save';
import { applyAction } from './sim/actions';
import { announce, decideCatastrophe } from './sim/catastrophe';
import { awaken, eligibleCreatures, enterStasis } from './sim/silence';
import { absenceText } from './sim/journal';
import { experimentId } from './sim/temperature';
import { Hud } from './ui/hud';
import { showToast } from './ui/toast';

const params = new URLSearchParams(location.search);
// Mode accéléré et graine imposée : uniquement en développement.
const DEV = import.meta.env.DEV;
const speedFactor = DEV ? Number(params.get('vitesse')) || 1 : 1;
const devGeneration = DEV ? Number(params.get('generation')) : 0;
const devSeed = DEV ? Number(params.get('graine')) : 0;
const fresh = DEV && params.has('neuf');

const LOAD_TIMEOUT_MS = 3000;
const SAVE_EVERY_MS = 10_000;

async function start(): Promise<void> {
  // La fenêtre la plus récente enregistre ; les autres s'arrêtent pour ne pas s'écraser mutuellement.
  let halted = false;
  claimInstance(() => {
    halted = true;
    showToast('Evolanders s\'est ouvert dans une autre fenêtre : celle-ci est suspendue pour ne pas écraser la partie. Rechargez la page pour reprendre ici.', 3_600_000);
  });

  let store: SaveStore;
  try {
    store = new IdbStore();
  } catch {
    store = new MemoryStore();
  }

  const seed = devSeed || Math.floor(Math.random() * 2 ** 31);
  let world: World | undefined;
  let usedSeed = seed;
  let message = '';

  if (!fresh) {
    // IndexedDB peut ne jamais répondre (mode privé, Isolement sur iOS…) : on n'attend pas plus de 3 s.
    const timeout = new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), LOAD_TIMEOUT_MS));
    const raced = await Promise.race([loadSave(store), timeout]);
    const res: LoadResult = raced === 'timeout' ? { status: 'unavailable' } : raced;
    if (res.status === 'ok') {
      world = restoreWorld(res.data);
      usedSeed = res.data.seed;
      if (devGeneration > 0) world.generationSeconds = devGeneration;
      message = absenceText(catchUp(world, (Date.now() - res.data.savedAt) / 1000));
      if (world.catastrophe) message += ' Une catastrophe attend votre décision.';
    } else if (res.status === 'too-new') {
      // On ne touche pas à une sauvegarde d'une version plus récente.
      store = new MemoryStore();
      message = 'Sauvegarde créée par une version plus récente du jeu : elle est conservée, cette partie ne sera pas enregistrée.';
    } else if (res.status === 'corrupt') {
      message = 'Sauvegarde illisible : nouvelle partie.';
    } else if (res.status === 'unavailable') {
      // Le stockage ne répond pas : on joue sans enregistrer, sans toucher à une éventuelle sauvegarde.
      store = new MemoryStore();
      message = 'Sauvegarde locale indisponible sur ce navigateur : la partie ne sera pas conservée.';
    }
  }
  if (!world) {
    world = createWorld(seed);
    if (devGeneration > 0) world.generationSeconds = devGeneration;
  }
  const w = world;
  const loadedAt = Date.now();
  if (message) showToast(message);

  // L'horodatage d'une sauvegarde est celui de la dernière mise à jour réelle du monde (voir Autosaver).
  const saver = new Autosaver(store, w, usedSeed, loadedAt);
  const save = async () => {
    if (!halted) await saver.save();
  };

  const canvas = document.getElementById('mare') as HTMLCanvasElement;
  const renderer = new Renderer(canvas);

  const hud = new Hud(
    {
    deselect: () => renderer.setSelected(null),
    awaken: () => {
      if (halted) return;
      if (awaken(w)) void save();
    },
    act: (action) => {
      if (halted) return { ok: false, reason: 'Fenêtre suspendue : rechargez la page.' };
      const res = applyAction(w, action);
      if (res.ok) void save();
      return res;
    },
    decide: (option) => {
      if (halted) return { ok: false, reason: 'Fenêtre suspendue : rechargez la page.' };
      const res = decideCatastrophe(w, option);
      if (res.ok) void save();
      return res;
    },
    markJournalSeen: (id) => {
      w.journalSeen = id;
    },
    },
    { experimentId: experimentId(usedSeed) },
  );
  hud.update(w);
  setInterval(() => hud.update(w), 1000);

  // Toucher une créature affiche sa fiche ; toucher l'eau libre la referme.
  canvas.addEventListener('click', (ev) => {
    const c = renderer.pick(w, ev.clientX, ev.clientY);
    renderer.setSelected(c?.id ?? null);
    hud.setSelected(c?.id ?? null);
  });

  setInterval(save, SAVE_EVERY_MS);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && save());
  window.addEventListener('pagehide', save);
  void save();

  if (DEV) {
    // Outils de développement : absents du build public.
    (window as unknown as Record<string, unknown>).evolanders = {
      world: w,
      catchUp: (seconds: number) => catchUp(w, seconds),
      announce: (kind: Parameters<typeof announce>[1]) => announce(w, kind),
      /** Donne un trio de talents (dont 1 de Survie) à quelques créatures. */
      giveTrio: (count = 3) => {
        w.creatures.slice(0, count).forEach((c) => {
          c.talents = ['resistant', 'glouton', 'frugal'];
          c.talentAges = [0, 0, 0];
        });
      },
      /** Déclenche le Grand Silence tout de suite (si une créature est éligible). */
      silence: () => {
        const survivor = eligibleCreatures(w)[0];
        return survivor ? enterStasis(w, survivor.id) : false;
      },
    };
  }

  const FIXED_DT = 1 / 60;
  const clock = new FrameClock(performance.now(), Date.now());
  let acc = 0;

  function frame(now: number): void {
    if (!halted) {
      const tick = clock.tick(now, Date.now(), speedFactor);
      if (tick.kind === 'away') {
        // Onglet resté en arrière-plan ou machine en veille : même rattrapage qu'à l'ouverture.
        const text = absenceText(catchUp(w, tick.seconds));
        if (text) showToast(w.catastrophe ? `${text} Une catastrophe attend votre décision.` : text);
        hud.update(w);
        acc = 0;
      } else {
        acc += tick.seconds;
        while (acc >= FIXED_DT) {
          step(w, FIXED_DT);
          acc -= FIXED_DT;
        }
      }
      saver.markCurrent(Date.now());
    }
    renderer.draw(w, now);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// Jamais d'écran vide sans explication : toute erreur est affichée.
function showFatal(e: unknown): void {
  console.error(e);
  showToast(`Erreur : ${e instanceof Error ? e.message : String(e)}`, 600_000);
}
window.addEventListener('error', (ev) => showFatal(ev.error ?? ev.message));
window.addEventListener('unhandledrejection', (ev) => showFatal(ev.reason));
start().catch(showFatal);
