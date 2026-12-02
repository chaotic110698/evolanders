import type { Creature } from '../sim/types';
import { WORLD_H, WORLD_W } from '../sim/world';

/** Passage entre pixels CSS de l'écran et coordonnées de la mare (mise à l'échelle « couvrir »). */
export interface View {
  /** Pixels (appareil) par unité de mare. */
  scale: number;
  offX: number;
  offY: number;
  dpr: number;
}

/** Budget de pixels du canvas : au-delà, on dessine en plus basse définition (l'écran adoucit l'image). */
export const PIXEL_BUDGET = 3_500_000;
export const MAX_DPR = 2;

/**
 * Densité de pixels réellement utilisée : plafonnée à 2 et par le budget total.
 * Un iPhone en 3x ou un écran 4K coûtent sinon 2 à 5 fois plus de remplissage, sans gain visible
 * sur une scène aux formes douces.
 */
export function effectiveDpr(cssWidth: number, cssHeight: number, deviceDpr: number): number {
  const byBudget = Math.sqrt(PIXEL_BUDGET / Math.max(1, cssWidth * cssHeight));
  return Math.max(0.5, Math.min(deviceDpr || 1, MAX_DPR, byBudget));
}

export function computeView(cssWidth: number, cssHeight: number, dpr: number): View {
  const scale = Math.max(cssWidth / WORLD_W, cssHeight / WORLD_H) * dpr;
  return {
    scale,
    dpr,
    offX: (Math.round(cssWidth * dpr) - WORLD_W * scale) / 2,
    offY: (Math.round(cssHeight * dpr) - WORLD_H * scale) / 2,
  };
}

export function screenToWorld(view: View, cssX: number, cssY: number): { x: number; y: number } {
  return { x: (cssX * view.dpr - view.offX) / view.scale, y: (cssY * view.dpr - view.offY) / view.scale };
}

/** Rayon de sélection au doigt : confortable, en pixels CSS. */
export const PICK_RADIUS_CSS = 30;

/**
 * Créature vivante la plus proche du point touché (pixels CSS), ou null.
 * Tolérance en pixels CSS, pour être aussi facile à viser sur mobile que sur ordinateur.
 */
export function pickCreature(creatures: readonly Creature[], view: View, cssX: number, cssY: number): Creature | null {
  const p = screenToWorld(view, cssX, cssY);
  let best: Creature | null = null;
  let bestD = Infinity;
  for (const c of creatures) {
    if (c.dying !== undefined) continue;
    const reach = (PICK_RADIUS_CSS * view.dpr) / view.scale + c.genes.size * 0.5;
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (d <= reach && d < bestD) {
      best = c;
      bestD = d;
    }
  }
  return best;
}
