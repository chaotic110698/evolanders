import { Rng } from '../core/rng';
import { lineageColor } from '../sim/lineage';
import { appearanceFor } from './appearance';
import { drawCreatureShape } from './creature-art';
import type { Creature } from '../sim/types';
import { FOOD_RADIUS, WORLD_H, WORLD_W, type World } from '../sim/world';
import { computeView, effectiveDpr, pickCreature, type View } from './view';

interface Ripple {
  x: number;
  y: number;
  born: number;
  color: string;
  max: number;
  life: number;
}

const RIPPLE_LIFE = 1.1;
const PLANKTON = 46;
const CAUSTICS = 7;

/** Sprite d'un halo doux, dessiné une fois et réutilisé (bien moins cher qu'un dégradé par élément). */
function glowSprite(size: number, rgb: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, `rgba(${rgb},1)`);
  grad.addColorStop(0.35, `rgba(${rgb},0.35)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/**
 * Dessine la mare plein écran. Ne modifie jamais la simulation : les effets (ondulations,
 * naissances, plancton) sont déduits des changements d'état et n'utilisent qu'un PRNG
 * cosmétique à part.
 */
export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private view: View = { scale: 1, offX: 0, offY: 0, dpr: 1 };
  private selectedId: number | null = null;

  private ripples: Ripple[] = [];
  /** Dernier emplacement connu et dernière image où l'élément a été vu (suivi sans allocation par image). */
  private foodSeen = new Map<number, { x: number; y: number; frame: number }>();
  private creatureSeen = new Map<number, number>();
  private frame = 0;
  private firstFrame = true;
  /** Couches statiques, dessinées une fois à basse définition puis étirées. */
  private bgLayer: HTMLCanvasElement | null = null;
  /** Taches de lumière : basse définition, redessinées ~10 fois par seconde (elles dérivent très lentement). */
  private causticLayer: HTMLCanvasElement | null = null;
  private causticAt = -1;
  private foodGlow = glowSprite(48, '190,235,110');
  private light = glowSprite(256, '170,230,235');
  private ember = glowSprite(256, '255,140,110');
  private lightWarm = glowSprite(256, '255,185,120');
  private lightCold = glowSprite(256, '140,200,255');
  /** Température affichée, qui suit la vraie avec un peu d'inertie (l'eau ne change pas de couleur d'un coup). */
  private shownTemp = 0;
  private lastDrawT = 0;
  private plankton: { x: number; y: number; r: number; phase: number; speed: number }[];
  private reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponible');
    this.ctx = ctx;
    const rng = new Rng(20240601);
    this.plankton = Array.from({ length: PLANKTON }, () => ({
      x: rng.range(0, WORLD_W),
      y: rng.range(0, WORLD_H),
      r: rng.range(1, 2.6),
      phase: rng.range(0, Math.PI * 2),
      speed: rng.range(0.15, 0.5),
    }));
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = effectiveDpr(w, h, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.view = computeView(w, h, dpr);
    this.buildStaticLayers();
  }

  /** Fond et vignette : des dégradés lisses, donc inutile de les recalculer à chaque image en pleine définition. */
  private buildStaticLayers(): void {
    const lw = Math.max(2, Math.ceil(this.canvas.width / 4));
    const lh = Math.max(2, Math.ceil(this.canvas.height / 4));
    const layer = (paint: (g: CanvasRenderingContext2D, w: number, h: number) => void) => {
      const c = document.createElement('canvas');
      c.width = lw;
      c.height = lh;
      paint(c.getContext('2d')!, lw, lh);
      return c;
    };
    this.bgLayer = layer((g, w, h) => {
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#14495a');
      grad.addColorStop(0.55, '#0e3544');
      grad.addColorStop(1, '#091f29');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
      // Vignette : assombrit les bords pour ramener l'œil vers le centre.
      const v = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.6);
      v.addColorStop(0, 'rgba(3,12,18,0)');
      v.addColorStop(1, 'rgba(3,12,18,0.45)');
      g.fillStyle = v;
      g.fillRect(0, 0, w, h);
    });
    this.causticLayer = layer(() => {});
    this.causticAt = -1;
  }

  setSelected(id: number | null): void {
    this.selectedId = id;
  }

  /** Créature sous un point de l'écran (coordonnées de l'événement pointeur). */
  pick(world: World, clientX: number, clientY: number): Creature | null {
    const r = this.canvas.getBoundingClientRect();
    return pickCreature(world.creatures, this.view, clientX - r.left, clientY - r.top);
  }

  draw(world: World, nowMs: number): void {
    const t = nowMs / 1000;
    const { ctx, view } = this;
    const dt = Math.min(0.5, Math.max(0, t - this.lastDrawT));
    this.lastDrawT = t;
    this.shownTemp += (world.effects.temperature - this.shownTemp) * Math.min(1, dt * 1.5);
    this.trackChanges(world, t);

    // Fond : eau profonde, plus claire vers la surface.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.bgLayer!, 0, 0, this.canvas.width, this.canvas.height);

    ctx.setTransform(view.scale, 0, 0, view.scale, view.offX, view.offY);
    this.drawCaustics(t);
    this.drawPlankton(t);
    this.drawRipples(t);
    this.drawFood(world, t);
    const stasisId = world.stasis?.creatureId ?? null;
    for (const c of world.creatures) this.drawCreature(c, t, c.id === stasisId);
    this.drawSelection(world, t);
    this.drawGraticule();
  }

  /** Déduit les effets des changements d'état : nourriture disparue = mangée, id inconnu = naissance. */
  private trackChanges(world: World, t: number): void {
    const frame = ++this.frame;
    for (const f of world.food) {
      const known = this.foodSeen.get(f.id);
      if (known) known.frame = frame;
      else this.foodSeen.set(f.id, { x: f.x, y: f.y, frame });
    }
    let eaten = 0;
    for (const [id, p] of this.foodSeen) {
      if (p.frame === frame) continue;
      this.foodSeen.delete(id);
      if (!this.firstFrame && eaten++ < 12) this.ripples.push({ x: p.x, y: p.y, born: t, color: '190,235,110', max: 26, life: RIPPLE_LIFE });
    }
    for (const c of world.creatures) {
      // Un nouveau-né qui apparaît progressivement ; pas d'effet pour un monde recréé d'un coup.
      if (!this.creatureSeen.has(c.id) && !this.firstFrame && c.appear < 1 && c.dying === undefined) {
        this.ripples.push({ x: c.x, y: c.y, born: t, color: '255,255,255', max: c.genes.size * 4, life: RIPPLE_LIFE * 1.6 });
      }
      this.creatureSeen.set(c.id, frame);
    }
    for (const [id, f] of this.creatureSeen) if (f !== frame) this.creatureSeen.delete(id);
    this.firstFrame = false;
    if (this.ripples.length) this.ripples = this.ripples.filter((r) => t - r.born < r.life).slice(-60);
  }

  private drawCaustics(t: number): void {
    const layer = this.causticLayer;
    if (!layer) return;
    if (t - this.causticAt > 0.1) {
      this.causticAt = t;
      const g = layer.getContext('2d')!;
      const k = layer.width / this.canvas.width;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, layer.width, layer.height);
      g.setTransform(this.view.scale * k, 0, 0, this.view.scale * k, this.view.offX * k, this.view.offY * k);
      g.globalCompositeOperation = 'lighter';
      // Voile de couleur selon la température : ambre quand l'eau chauffe, bleuté quand elle refroidit.
      const heat = Math.abs(this.shownTemp);
      const warm = this.shownTemp > 0;
      if (heat > 0.03) {
        g.globalAlpha = 0.16 * heat;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = warm ? 'rgb(255,150,70)' : 'rgb(70,140,255)';
        g.fillRect(0, 0, layer.width, layer.height);
        g.setTransform(this.view.scale * k, 0, 0, this.view.scale * k, this.view.offX * k, this.view.offY * k);
      }
      const drift = this.reducedMotion ? 0 : 1;
      for (let i = 0; i < CAUSTICS; i++) {
        const x = ((i + 0.5) / CAUSTICS) * WORLD_W + Math.sin(t * 0.06 * drift + i * 1.9) * 160;
        const y = WORLD_H * (0.2 + 0.6 * ((i * 0.37) % 1)) + Math.cos(t * 0.045 * drift + i) * 90;
        const size = 520 + 120 * Math.sin(t * 0.08 * drift + i * 2.3);
        const a = 0.05 + 0.025 * Math.sin(t * 0.2 * drift + i);
        const mix = Math.min(1, heat * 1.4);
        g.globalAlpha = a * (1 - mix);
        g.drawImage(this.light, x - size / 2, y - size / 2, size, size);
        if (mix > 0.02) {
          g.globalAlpha = a * mix * 1.6;
          g.drawImage(warm ? this.lightWarm : this.lightCold, x - size / 2, y - size / 2, size, size);
        }
      }
    }
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(layer, 0, 0, this.canvas.width, this.canvas.height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.setTransform(this.view.scale, 0, 0, this.view.scale, this.view.offX, this.view.offY);
  }

  private drawPlankton(t: number): void {
    const { ctx } = this;
    ctx.fillStyle = '#cfeff2';
    const move = this.reducedMotion ? 0 : 1;
    for (const p of this.plankton) {
      const x = (p.x + Math.sin(t * p.speed * 0.4 * move + p.phase) * 30 + t * p.speed * 2 * move) % WORLD_W;
      const y = p.y + Math.cos(t * p.speed * 0.5 * move + p.phase) * 22;
      ctx.globalAlpha = 0.12 + 0.08 * Math.sin(t * 0.6 + p.phase);
      ctx.beginPath();
      ctx.arc(x, y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawRipples(t: number): void {
    const { ctx, view } = this;
    ctx.lineWidth = 1.5 * (view.dpr / view.scale) * 1.4;
    for (const r of this.ripples) {
      const k = (t - r.born) / r.life;
      ctx.globalAlpha = (1 - k) * 0.55;
      ctx.strokeStyle = `rgb(${r.color})`;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 4 + r.max * Math.sqrt(k), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private drawFood(world: World, t: number): void {
    const { ctx } = this;
    const bob = this.reducedMotion ? 0 : 1;
    for (const f of world.food) {
      const pulse = 1 + 0.18 * Math.sin(t * 2 + f.id) * bob;
      const gs = FOOD_RADIUS * 6 * pulse;
      ctx.globalAlpha = 0.55;
      ctx.drawImage(this.foodGlow, f.x - gs / 2, f.y - gs / 2, gs, gs);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#d7f59a';
      ctx.beginPath();
      ctx.arc(f.x, f.y, FOOD_RADIUS * 0.8 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawCreature(c: Creature, t: number, frozen: boolean): void {
    const { ctx } = this;
    const r = c.genes.size;
    // Opacité : apparition des nouveau-nés, fondu des morts, vigueur.
    const fade = c.dying !== undefined ? Math.max(0, c.dying / 2) : c.appear;
    const alpha = fade * (0.6 + 0.4 * c.energy);
    if (alpha <= 0.01) return;
    const wiggle = this.reducedMotion || frozen ? 0 : Math.sin(t * (5 + c.genes.speed / 18) + c.id * 1.7);
    const has = (id: string) => c.talents.includes(id as never);

    if (frozen) {
      // Grand Silence : lueur braise qui respire, et cocon autour du survivant.
      const pulse = 1 + 0.12 * Math.sin(t * 1.6);
      const size = r * 22 * pulse;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.55;
      ctx.drawImage(this.ember, c.x - size / 2, c.y - size / 2, size, size);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.5 + 0.2 * Math.sin(t * 1.6);
      ctx.strokeStyle = 'rgba(255,190,170,0.9)';
      ctx.lineWidth = (2 * this.view.dpr) / this.view.scale * 1.4;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, r * 2.7 * pulse, r * 2.2 * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.angle);

    // Ombre portée sur le fond.
    ctx.globalAlpha = alpha * 0.22;
    ctx.fillStyle = '#02080c';
    ctx.beginPath();
    ctx.ellipse(r * 0.25, r * 0.55, r * 1.45, r * 0.9, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = alpha;
    drawCreatureShape(ctx, {
      appearance: appearanceFor(c.lineage),
      r,
      color: lineageColor(c.lineage),
      wiggle,
      phase: frozen || this.reducedMotion ? 0 : t * (4 + c.genes.speed / 25) + c.id,
      glouton: has('glouton'),
      frugal: has('frugal'),
      lynx: has('lynx'),
      rim: has('thermophile') ? '#ff9a5a' : has('cryophile') ? '#8fd8ff' : undefined,
    });
    ctx.restore();

    // Étincelles autour d'un Fécond.
    if (has('fecond') && !frozen) {
      ctx.fillStyle = '#ffd0e6';
      for (let i = 0; i < 2; i++) {
        const a = t * 1.8 + c.id + i * Math.PI;
        ctx.globalAlpha = alpha * (0.5 + 0.4 * Math.sin(t * 3 + i));
        ctx.beginPath();
        ctx.arc(c.x + Math.cos(a) * r * 2.1, c.y + Math.sin(a) * r * 2.1, Math.max(1.2, r * 0.16), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Graduation de laboratoire sur les bords et échelle : donne la sensation d'observer un échantillon.
   * 1 mm = 200 unités de la mare ; les créatures mesurent donc de 0,04 à 0,2 mm.
   */
  private drawGraticule(): void {
    const { ctx, view } = this;
    const d = view.dpr;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.lineWidth = Math.max(1, d * 0.8);
    const step = 24 * d;
    for (const major of [false, true]) {
      ctx.strokeStyle = major ? 'rgba(200,235,240,0.22)' : 'rgba(200,235,240,0.11)';
      ctx.beginPath();
      const len = (major ? 9 : 4) * d;
      let i = 0;
      for (let x = step; x < W; x += step, i++) {
        if ((i + 1) % 5 === 0 !== major) continue;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, len);
        ctx.moveTo(x, H);
        ctx.lineTo(x, H - len);
      }
      i = 0;
      for (let y = step; y < H; y += step, i++) {
        if ((i + 1) % 5 === 0 !== major) continue;
        ctx.moveTo(0, y);
        ctx.lineTo(len, y);
        ctx.moveTo(W, y);
        ctx.lineTo(W - len, y);
      }
      ctx.stroke();
    }
    // Échelle : la plus grande barre qui tient dans 150 pixels CSS.
    const options: [number, string][] = [[200, '1 mm'], [100, '0,5 mm'], [40, '0,2 mm']];
    const pick = options.find(([units]) => (units * view.scale) / d <= 150) ?? options[options.length - 1]!;
    const len = pick[0] * view.scale;
    const x0 = 16 * d;
    const y0 = H - 22 * d;
    ctx.strokeStyle = 'rgba(220,240,245,0.55)';
    ctx.lineWidth = Math.max(1.2, d * 1.2);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + len, y0);
    ctx.moveTo(x0, y0 - 4 * d);
    ctx.lineTo(x0, y0 + 4 * d);
    ctx.moveTo(x0 + len, y0 - 4 * d);
    ctx.lineTo(x0 + len, y0 + 4 * d);
    ctx.stroke();
    ctx.fillStyle = 'rgba(220,240,245,0.6)';
    ctx.font = `${10 * d}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillText(pick[1], x0, y0 - 8 * d);
    ctx.setTransform(view.scale, 0, 0, view.scale, view.offX, view.offY);
  }

  private drawSelection(world: World, t: number): void {
    if (this.selectedId === null) return;
    const c = world.creatures.find((x) => x.id === this.selectedId);
    if (!c) return;
    const { ctx, view } = this;
    const px = view.dpr / view.scale;
    // Portée de vision.
    ctx.lineWidth = px;
    ctx.setLineDash([6 * px * 2, 8 * px * 2]);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.genes.vision, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // Anneau de sélection.
    ctx.lineWidth = 2 * px * 1.4;
    ctx.strokeStyle = `rgba(255,255,255,${0.7 + 0.2 * Math.sin(t * 4)})`;
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.genes.size * 1.9 + 4, 0, Math.PI * 2);
    ctx.stroke();
  }
}
