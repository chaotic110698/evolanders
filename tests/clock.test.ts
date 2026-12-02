import { describe, expect, it } from 'vitest';
import { FrameClock } from '../src/core/clock';
import { claimInstance } from '../src/core/instance';

describe('horloge de jeu', () => {
  it('avance par pas pour des images normales', () => {
    const c = new FrameClock(0, 1_000_000);
    expect(c.tick(16.7, 1_000_016.7)).toEqual({ kind: 'steps', seconds: 0.0167 });
  });

  it('applique la vitesse de développement aux pas', () => {
    const c = new FrameClock(0, 0);
    const t = c.tick(100, 100, 10);
    expect(t).toEqual({ kind: 'steps', seconds: 1 });
  });

  it('rattrape exactement un onglet resté en arrière-plan quelques secondes', () => {
    const c = new FrameClock(0, 0);
    c.tick(16, 16);
    // 12 s plus tard, le navigateur reprend l'animation (avant : ces 12 s étaient perdues).
    const t = c.tick(16 + 12_000, 16 + 12_000);
    expect(t).toEqual({ kind: 'away', seconds: 12 });
  });

  it('ne perd aucun temps au fil de nombreux allers-retours', () => {
    const c = new FrameClock(0, 0);
    let wall = 0;
    let simulated = 0;
    for (let i = 0; i < 200; i++) {
      wall += i % 2 === 0 ? 16 : 5_000; // une image, puis 5 s d'absence
      const t = c.tick(wall, wall);
      simulated += t.seconds;
    }
    expect(simulated).toBeCloseTo(wall / 1000, 6);
  });

  it('suit l\'heure réelle quand l\'horloge de performance s\'arrête (veille)', () => {
    const c = new FrameClock(0, 0);
    // La mise en veille gèle performance.now() mais pas l'heure murale.
    const t = c.tick(20, 60_000);
    expect(t).toEqual({ kind: 'away', seconds: 60 });
  });

  it('ignore une heure murale reculée (réglage de l\'horloge)', () => {
    const c = new FrameClock(0, 1_000_000);
    const t = c.tick(16, 500_000);
    expect(t.kind).toBe('steps');
    expect(t.seconds).toBeGreaterThanOrEqual(0);
    expect(t.seconds).toBeLessThan(0.1);
  });

  it('ne produit jamais de durée négative', () => {
    const c = new FrameClock(100, 100);
    const t = c.tick(50, 50);
    expect(t.seconds).toBeGreaterThanOrEqual(0);
  });
});

describe('instance unique', () => {
  const tick = () => new Promise((r) => setTimeout(r, 30));

  it('la fenêtre la plus récente prend la main, l\'ancienne est prévenue', async () => {
    let lostA = 0;
    let lostB = 0;
    const a = claimInstance(() => lostA++);
    await tick();
    const b = claimInstance(() => lostB++);
    await tick();
    expect(lostA).toBe(1);
    expect(lostB).toBe(0);
    a.close();
    b.close();
  });

  it('une fenêtre seule n\'est jamais prévenue', async () => {
    let lost = 0;
    const a = claimInstance(() => lost++);
    await tick();
    expect(lost).toBe(0);
    a.close();
  });
});
