import { Renderer } from './render/renderer';
import { catchUp, type CatchUpReport } from './sim/catchup';
import { createWorld, step, type World } from './sim/world';
import { IdbStore } from './storage/idb';
import { MemoryStore, loadSave, type LoadResult, restoreWorld, serializeWorld, type SaveStore } from './storage/save';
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
/** Au-delà de cet écart entre deux images, on considère que le joueur était absent. */
const ABSENCE_MS = 30_000;

function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}

function describeAbsence(r: CatchUpReport): string {
  if (r.generations === 0) return '';
  const base = `Pendant votre absence : ${plural(r.generations, 'génération', 'générations')}, population ${r.populationBefore} → ${r.populationAfter}.`;
  return r.capped ? `${base} L'absence dépasse 24 h : seules les 24 dernières heures sont comptées.` : base;
}

async function start(): Promise<void> {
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
      message = describeAbsence(catchUp(world, (Date.now() - res.data.savedAt) / 1000));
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
  if (message) showToast(message);

  const renderer = new Renderer(document.getElementById('mare') as HTMLCanvasElement);

  let saving = false;
  const save = async () => {
    if (saving) return;
    saving = true;
    try {
      await store.save(serializeWorld(w, usedSeed, Date.now()));
    } catch (e) {
      console.warn('Sauvegarde impossible', e);
    } finally {
      saving = false;
    }
  };
  setInterval(save, SAVE_EVERY_MS);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && save());
  window.addEventListener('pagehide', save);
  void save();

  if (DEV) (window as unknown as Record<string, unknown>).evolanders = { world: w, catchUp: (s: number) => catchUp(w, s) };

  const FIXED_DT = 1 / 60;
  let lastFrame = performance.now();
  let lastWall = Date.now();
  let acc = 0;

  function frame(now: number): void {
    const wall = Date.now();
    const gapMs = wall - lastWall;
    lastWall = wall;
    if (gapMs > ABSENCE_MS) {
      // Onglet resté en arrière-plan ou machine en veille : même rattrapage qu'à l'ouverture.
      const text = describeAbsence(catchUp(w, gapMs / 1000));
      if (text) showToast(text);
      acc = 0;
    } else {
      acc += Math.min((now - lastFrame) / 1000, 0.25) * speedFactor;
      while (acc >= FIXED_DT) {
        step(w, FIXED_DT);
        acc -= FIXED_DT;
      }
    }
    lastFrame = now;
    renderer.draw(w);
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
