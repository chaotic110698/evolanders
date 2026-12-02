import { appearanceFor, type Appearance } from './appearance';
import { lineageColor } from '../sim/lineage';

/** Éclaircit (k > 0) ou assombrit (k < 0) une couleur hexadécimale. */
const tintCache = new Map<string, string>();
export function tint(hex: string, k: number): string {
  const id = `${hex}|${k}`;
  const cached = tintCache.get(id);
  if (cached) return cached;
  const n = parseInt(hex.slice(1), 16);
  const target = k >= 0 ? 255 : 0;
  const f = Math.abs(k);
  const mix = (c: number) => Math.round(c + (target - c) * f);
  const out = `rgb(${mix((n >> 16) & 255)},${mix((n >> 8) & 255)},${mix(n & 255)})`;
  tintCache.set(id, out);
  return out;
}

export interface ArtOptions {
  appearance: Appearance;
  /** Rayon de base (gène de taille). */
  r: number;
  color: string;
  /** Ondulation de la queue, de -1 à 1. */
  wiggle: number;
  /** Phase de la queue en ruban (secondes × vitesse). */
  phase: number;
  /** Talents visibles qui modifient la silhouette. */
  glouton?: boolean;
  frugal?: boolean;
  lynx?: boolean;
  /** Liseré chaud ou froid (Thermophile, Cryophile). */
  rim?: string;
}

interface Anatomy {
  /** Demi-longueur du corps et position du bord avant et arrière. */
  frontX: number;
  backX: number;
  ry: number;
}

/**
 * Dessine une créature de profil/dessus, tournée vers +x, centrée sur l'origine du contexte.
 * Trois parties indépendantes : le corps, la tête et la queue, chacune avec trois formes.
 */
export function drawCreatureShape(ctx: CanvasRenderingContext2D, o: ArtOptions): void {
  const { r, appearance: a } = o;
  const bh = o.glouton ? 1.14 : o.frugal ? 0.88 : 1;
  const base = o.color;
  const anatomy = bodyAnatomy(a.body, r, bh);

  drawTail(ctx, a.tail, r, anatomy, tint(base, -0.18), o.wiggle, o.phase);
  drawBody(ctx, a.body, r, bh, anatomy, base, o.rim);
  const eyes = drawHead(ctx, a.head, r, anatomy, tint(base, 0.1), base);
  drawEyes(ctx, eyes, r, o.lynx === true);
}

function bodyAnatomy(body: Appearance['body'], r: number, bh: number): Anatomy {
  switch (body) {
    case 1:
      return { frontX: 1.55 * r, backX: -1.7 * r, ry: 0.72 * r * bh };
    case 2:
      return { frontX: 1.1 * r, backX: -1.1 * r, ry: 1.12 * r * bh };
    default:
      return { frontX: 1.3 * r, backX: -1.3 * r, ry: r * bh };
  }
}

function drawBody(ctx: CanvasRenderingContext2D, body: Appearance['body'], r: number, bh: number, an: Anatomy, color: string, rim?: string): void {
  const cx = (an.frontX + an.backX) / 2;
  const rx = (an.frontX - an.backX) / 2;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(cx, 0, rx, an.ry, 0, 0, Math.PI * 2);
  ctx.fill();
  if (rim) {
    ctx.strokeStyle = rim;
    ctx.lineWidth = Math.max(1, r * 0.14);
    ctx.stroke();
  }
  const prev = ctx.globalAlpha;
  if (body === 1) {
    // Corps fuselé : bande sombre sur le dos.
    ctx.globalAlpha = prev * 0.3;
    ctx.strokeStyle = tint(color, -0.5);
    ctx.lineWidth = r * 0.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(an.backX * 0.7, 0);
    ctx.lineTo(an.frontX * 0.6, 0);
    ctx.stroke();
  } else if (body === 2) {
    // Corps rond : trois taches.
    ctx.globalAlpha = prev * 0.32;
    ctx.fillStyle = tint(color, -0.5);
    for (const [x, y, k] of [[-0.35, -0.4, 0.2], [0.1, 0.45, 0.16], [-0.55, 0.3, 0.13]] as const) {
      ctx.beginPath();
      ctx.arc(x * r, y * r * bh, k * r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Reflet.
  ctx.globalAlpha = prev * 0.2;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(cx + rx * 0.05, -an.ry * 0.38, rx * 0.65, an.ry * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = prev;
}

function drawTail(ctx: CanvasRenderingContext2D, tail: Appearance['tail'], r: number, an: Anatomy, color: string, wiggle: number, phase: number): void {
  const x0 = an.backX * 0.78;
  ctx.fillStyle = color;
  ctx.beginPath();
  if (tail === 0) {
    // Nageoire simple.
    ctx.moveTo(x0, 0);
    ctx.quadraticCurveTo(x0 - r * 0.9, wiggle * r * 0.55, x0 - r * 1.4, wiggle * r * 0.9 + r * 0.45);
    ctx.quadraticCurveTo(x0 - r * 1.0, wiggle * r * 0.4, x0 - r * 1.4, wiggle * r * 0.9 - r * 0.45);
    ctx.quadraticCurveTo(x0 - r * 0.9, wiggle * r * 0.35, x0, 0);
  } else if (tail === 1) {
    // Nageoire fourchue : deux lobes.
    const w = wiggle * r * 0.5;
    ctx.moveTo(x0, 0);
    ctx.quadraticCurveTo(x0 - r * 0.6, w + r * 0.2, x0 - r * 1.5, w + r * 0.95);
    ctx.quadraticCurveTo(x0 - r * 1.15, w * 0.6, x0 - r * 1.05, w * 0.5);
    ctx.quadraticCurveTo(x0 - r * 1.15, w * 0.4, x0 - r * 1.5, w - r * 0.95);
    ctx.quadraticCurveTo(x0 - r * 0.6, w - r * 0.2, x0, 0);
  } else {
    // Ruban ondulant, qui s'effile.
    const steps = 14;
    const len = r * 3.1;
    const up: [number, number][] = [];
    const down: [number, number][] = [];
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      const x = x0 - s * len;
      const y = Math.sin(s * 5 + phase) * r * 0.55 * s;
      const hw = r * 0.5 * (1 - s * 0.88);
      up.push([x, y - hw]);
      down.push([x, y + hw]);
    }
    ctx.moveTo(x0, 0);
    for (const [x, y] of up) ctx.lineTo(x, y);
    for (let i = down.length - 1; i >= 0; i--) ctx.lineTo(down[i]![0], down[i]![1]);
  }
  ctx.closePath();
  ctx.fill();
}

interface Eyes {
  x: number;
  spread: number;
}

function drawHead(ctx: CanvasRenderingContext2D, head: Appearance['head'], r: number, an: Anatomy, color: string, base: string): Eyes {
  ctx.fillStyle = color;
  if (head === 1) {
    // Museau allongé.
    const cx = an.frontX - 0.15 * r;
    ctx.beginPath();
    ctx.ellipse(cx, 0, 0.85 * r, 0.46 * r, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = tint(base, -0.45);
    ctx.beginPath();
    ctx.arc(cx + 0.78 * r, 0, 0.1 * r, 0, Math.PI * 2);
    ctx.fill();
    return { x: cx - 0.1 * r, spread: 0.27 * r };
  }
  const cx = an.frontX - 0.3 * r;
  const hr = head === 2 ? 0.58 * r : 0.64 * r;
  ctx.beginPath();
  ctx.arc(cx, 0, hr, 0, Math.PI * 2);
  ctx.fill();
  if (head === 2) {
    // Crête : deux antennes qui se terminent par un point.
    ctx.strokeStyle = tint(base, -0.3);
    ctx.fillStyle = tint(base, 0.35);
    ctx.lineWidth = Math.max(0.8, r * 0.09);
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + 0.2 * r, side * 0.35 * r);
      ctx.quadraticCurveTo(cx + 0.9 * r, side * 0.55 * r, cx + 1.25 * r, side * 0.95 * r);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + 1.25 * r, side * 0.95 * r, 0.14 * r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return { x: cx + 0.12 * r, spread: 0.3 * r };
}

function drawEyes(ctx: CanvasRenderingContext2D, eyes: Eyes, r: number, lynx: boolean): void {
  const scale = lynx ? 1.5 : 1;
  for (const side of [-1, 1]) {
    const er = Math.max(1.5, r * 0.2) * scale;
    ctx.fillStyle = '#f4fbfc';
    ctx.beginPath();
    ctx.arc(eyes.x, side * eyes.spread, er, 0, Math.PI * 2);
    ctx.fill();
    if (lynx) {
      ctx.strokeStyle = '#f2c94c';
      ctx.lineWidth = Math.max(0.8, r * 0.07);
      ctx.stroke();
    }
    ctx.fillStyle = '#0b1d26';
    ctx.beginPath();
    ctx.arc(eyes.x + er * 0.35, side * eyes.spread, Math.max(0.8, er * 0.5), 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Longueur totale approximative d'une créature, en rayons (de la queue en ruban à la crête). */
export const ART_SPAN_RADII = 6.6;

const previewCache = new Map<string, HTMLCanvasElement>();

/**
 * Petite vignette d'une lignée (fiche, liste de choix) : même dessin que dans la mare.
 * Mise en cache par lignée et par taille.
 */
export function lineagePreview(lineage: number, widthCss: number, heightCss: number): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const id = `${lineage}|${widthCss}|${heightCss}|${dpr}`;
  const hit = previewCache.get(id);
  if (hit) return copy(hit);
  const c = document.createElement('canvas');
  c.width = Math.round(widthCss * dpr);
  c.height = Math.round(heightCss * dpr);
  c.style.width = `${widthCss}px`;
  c.style.height = `${heightCss}px`;
  c.className = 'lineage-icon';
  const ctx = c.getContext('2d');
  if (ctx) {
    const r = Math.min(widthCss / ART_SPAN_RADII, heightCss / 2.6) * dpr;
    ctx.translate(c.width * 0.56, c.height / 2);
    drawCreatureShape(ctx, { appearance: appearanceFor(lineage), r, color: lineageColor(lineage), wiggle: 0.35, phase: 1.2 });
  }
  previewCache.set(id, c);
  return copy(c);
}

function copy(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.style.width = src.style.width;
  c.style.height = src.style.height;
  c.className = src.className;
  c.getContext('2d')?.drawImage(src, 0, 0);
  return c;
}
