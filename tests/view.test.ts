import { describe, expect, it } from 'vitest';
import { computeView, pickCreature, screenToWorld } from '../src/render/view';
import { WORLD_H, WORLD_W, createWorld } from '../src/sim/world';

describe('vue de la mare', () => {
  it('couvre tout l\'écran sans déformer, sur ordinateur comme sur téléphone', () => {
    for (const [w, h] of [[1280, 720], [390, 844], [1024, 1024]] as const) {
      const v = computeView(w, h, 2);
      // Le monde dépasse ou égale l'écran dans les deux directions.
      expect(WORLD_W * v.scale).toBeGreaterThanOrEqual(w * 2 - 1);
      expect(WORLD_H * v.scale).toBeGreaterThanOrEqual(h * 2 - 1);
      // Le centre de l'écran tombe au centre de la mare.
      const c = screenToWorld(v, w / 2, h / 2);
      expect(c.x).toBeCloseTo(WORLD_W / 2, 3);
      expect(c.y).toBeCloseTo(WORLD_H / 2, 3);
    }
  });

  it('retrouve la créature touchée, même un peu à côté', () => {
    const world = createWorld(1);
    const v = computeView(1280, 720, 1);
    const target = world.creatures[5]!;
    const sx = (target.x * v.scale + v.offX) / v.dpr;
    const sy = (target.y * v.scale + v.offY) / v.dpr;
    expect(pickCreature(world.creatures, v, sx, sy)?.id).toBe(target.id);
    expect(pickCreature(world.creatures, v, sx + 10, sy - 8)).not.toBeNull();
  });

  it('ne choisit rien dans une zone vide, ni une créature qui s\'efface', () => {
    const world = createWorld(1);
    const v = computeView(1280, 720, 1);
    const target = world.creatures[0]!;
    world.creatures = [target];
    const sx = (target.x * v.scale + v.offX) / v.dpr;
    const sy = (target.y * v.scale + v.offY) / v.dpr;
    expect(pickCreature(world.creatures, v, sx + 300, sy + 300)).toBeNull();
    target.dying = 1;
    expect(pickCreature(world.creatures, v, sx, sy)).toBeNull();
  });

  it('choisit la plus proche quand deux créatures se chevauchent', () => {
    const world = createWorld(1);
    const [a, b] = world.creatures as [any, any];
    a.x = 500; a.y = 500; b.x = 512; b.y = 500;
    world.creatures = [a, b];
    const v = computeView(1600, 1000, 1);
    expect(pickCreature(world.creatures, v, 511, 500)?.id).toBe(b.id);
    expect(pickCreature(world.creatures, v, 501, 500)?.id).toBe(a.id);
  });
});
