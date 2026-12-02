import { Renderer } from './render/renderer';
import { createWorld, step } from './sim/world';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('graine')) || 1;
// Mode accéléré : uniquement en développement.
const speedFactor = import.meta.env.DEV ? Number(params.get('vitesse')) || 1 : 1;

const world = createWorld(seed);
// Dev : durée de génération raccourcie (en secondes) pour observer l'évolution.
if (import.meta.env.DEV) {
  const g = Number(params.get('generation'));
  if (g > 0) world.generationSeconds = g;
}
const renderer = new Renderer(document.getElementById('mare') as HTMLCanvasElement);

const FIXED_DT = 1 / 60;
let last = performance.now();
let acc = 0;

function frame(now: number): void {
  // Plafond pour éviter la spirale si l'onglet était en arrière-plan.
  acc += Math.min((now - last) / 1000, 0.25) * speedFactor;
  last = now;
  while (acc >= FIXED_DT) {
    step(world, FIXED_DT);
    acc -= FIXED_DT;
  }
  renderer.draw(world);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
