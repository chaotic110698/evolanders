import { describe, expect, it } from 'vitest';
import { applyAction } from '../src/sim/actions';
import { catchUp } from '../src/sim/catchup';
import { announce, decideCatastrophe } from '../src/sim/catastrophe';
import { EMBER_LINEAGE } from '../src/sim/lineage';
import {
  PATIENCE_MAX_POINTS, SILENCE_CAP, SILENCE_MIN_ABSENCE_SECONDS, awaken, eligibleCreatures, enterStasis, maybeSilence, silenceChance,
} from '../src/sim/silence';
import type { TalentId } from '../src/sim/talents';
import { WORLD_H, WORLD_W, createWorld, livingCreatures, step, type World } from '../src/sim/world';
import { migrateSave, restoreWorld, serializeWorld } from '../src/storage/save';

const H = 3600;
const DAY = 24 * H;

/** Un monde où quelques créatures sont éligibles au Phénix. */
function eligibleWorld(seed: number, eligibleCount = 3): World {
  const w = createWorld(seed);
  w.lastCatastropheGeneration = 10_000;
  const trio: TalentId[] = ['resistant', 'glouton', 'frugal'];
  w.creatures.slice(0, eligibleCount).forEach((c) => {
    c.talents = [...trio];
    c.talentAges = [0, 0, 0];
  });
  return w;
}

describe('chance du Grand Silence', () => {
  it('est nulle avant 48 h', () => {
    expect(silenceChance(0, 0)).toBe(0);
    expect(silenceChance(SILENCE_MIN_ABSENCE_SECONDS - 1, 5)).toBe(0);
    expect(silenceChance(Number.NaN, 0)).toBe(0);
  });

  it('vaut 4 % à 48 h puis +1 % par jour, plafonné à 10 %', () => {
    expect(silenceChance(2 * DAY, 0)).toBeCloseTo(0.04, 10);
    expect(silenceChance(3 * DAY, 0)).toBeCloseTo(0.05, 10);
    expect(silenceChance(4 * DAY, 0)).toBeCloseTo(0.06, 10);
    expect(silenceChance(7 * DAY, 0)).toBeCloseTo(0.09, 10);
    expect(silenceChance(8 * DAY, 0)).toBeCloseTo(SILENCE_CAP, 10);
    expect(silenceChance(60 * DAY, 0)).toBeCloseTo(SILENCE_CAP, 10);
  });

  it('le compteur de patience ajoute 1 point par retour, borné', () => {
    expect(silenceChance(2 * DAY, 3)).toBeCloseTo(0.07, 10);
    expect(silenceChance(2 * DAY, 100)).toBeCloseTo(0.04 + PATIENCE_MAX_POINTS * 0.01, 10);
    expect(silenceChance(2 * DAY, -4)).toBeCloseTo(0.04, 10);
  });
});

describe('déclenchement', () => {
  it('n\'a jamais lieu sous 48 h, ni ne consomme de hasard', () => {
    const a = eligibleWorld(1);
    const b = eligibleWorld(1);
    expect(maybeSilence(a, 47 * H)).toBe(false);
    expect(a.rng.getState()).toEqual(b.rng.getState());
    expect(a.silencePatience).toBe(0);
  });

  it('exige une créature éligible : sans elle, pas de scène', () => {
    let scenes = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const w = createWorld(seed); // aucun talent
      w.silencePatience = PATIENCE_MAX_POINTS;
      if (maybeSilence(w, 10 * DAY)) scenes++;
    }
    expect(scenes).toBe(0);
  });

  it('se déclenche à peu près à la fréquence annoncée', () => {
    let scenes = 0;
    const n = 4000;
    for (let seed = 1; seed <= n; seed++) {
      const w = eligibleWorld(seed);
      if (maybeSilence(w, 2 * DAY)) scenes++;
    }
    expect(scenes / n).toBeGreaterThan(0.03);
    expect(scenes / n).toBeLessThan(0.055);
  });

  it('le compteur de patience monte à chaque retour manqué et retombe à zéro après la scène', () => {
    const w = eligibleWorld(3);
    let misses = 0;
    let scene = false;
    for (let i = 0; i < 400 && !scene; i++) {
      const before = w.silencePatience;
      scene = maybeSilence(w, 2 * DAY);
      if (!scene) {
        misses++;
        expect(w.silencePatience).toBe(Math.min(PATIENCE_MAX_POINTS, before + 1));
      }
    }
    expect(scene).toBe(true);
    expect(w.silencePatience).toBe(0);
    expect(misses).toBeGreaterThanOrEqual(0);
  });

  it('est déterministe à graine égale', () => {
    const run = () => {
      const w = eligibleWorld(9);
      const out: boolean[] = [];
      for (let i = 0; i < 60; i++) {
        out.push(maybeSilence(w, 3 * DAY));
        if (w.stasis) awaken(w);
      }
      return out;
    };
    expect(run()).toEqual(run());
  });

  it('le rattrapage tire le Silence avec la durée réelle, pas la durée plafonnée à 24 h', () => {
    let scenes = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const w = eligibleWorld(seed, 40); // beaucoup d'éligibles : il en reste après 24 générations
      const r = catchUp(w, 10 * DAY);
      expect(r.generations).toBe(24); // plafond inchangé
      if (r.silence) scenes++;
    }
    expect(scenes).toBeGreaterThan(0);
  });

  it('une absence de moins de 48 h ne déclenche jamais le Silence', () => {
    for (let seed = 1; seed <= 200; seed++) {
      expect(catchUp(eligibleWorld(seed, 40), 40 * H).silence).toBe(false);
    }
  });
});

describe('la stase', () => {
  function stasisWorld(): World {
    const w = eligibleWorld(5);
    const survivor = eligibleCreatures(w)[0]!;
    expect(enterStasis(w, survivor.id)).toBe(true);
    return w;
  }

  it('ne laisse qu\'un survivant au centre, porteur du Phénix, de la lignée braise', () => {
    const w = stasisWorld();
    expect(w.creatures).toHaveLength(1);
    const s = w.creatures[0]!;
    expect(s.talents).toContain('phenix');
    expect(s.talents.length).toBe(s.talentAges.length);
    expect(s.lineage).toBe(EMBER_LINEAGE);
    expect(s.x).toBe(WORLD_W / 2);
    expect(s.y).toBe(WORLD_H / 2);
    expect(w.stasis).toEqual({ creatureId: s.id });
    expect(w.journal.some((j) => j.kind === 'silence')).toBe(true);
  });

  it('le Phénix reste caché dans le Codex tant que le survivant dort', () => {
    expect(stasisWorld().codex).not.toContain('phenix');
  });

  it('suspend tout : pas de pas de simulation, pas de rattrapage, pas de recharge', () => {
    const w = stasisWorld();
    w.player.charges = 2;
    const snapshot = JSON.stringify([w.time, w.generation, w.generationTime, w.player, w.creatures]);
    for (let i = 0; i < 600; i++) step(w, 1 / 60);
    const r = catchUp(w, 30 * DAY);
    expect(r.generations).toBe(0);
    expect(JSON.stringify([w.time, w.generation, w.generationTime, w.player, w.creatures])).toBe(snapshot);
    expect(w.stasis).not.toBeNull();
  });

  it('un temps d\'absence énorme en stase ne la fait pas expirer', () => {
    const w = stasisWorld();
    for (let i = 0; i < 50; i++) catchUp(w, 30 * DAY);
    expect(w.stasis).not.toBeNull();
    expect(w.creatures).toHaveLength(1);
  });

  it('refuse les actions et les décisions de catastrophe tant qu\'elle dure', () => {
    const w = stasisWorld();
    const charges = w.player.charges;
    const r = applyAction(w, { type: 'food' });
    expect(r.ok).toBe(false);
    expect(w.player.charges).toBe(charges);
    announce(w, 'drought');
    expect(decideCatastrophe(w, 'endure').ok).toBe(false);
    expect(w.catastrophe).not.toBeNull();
  });

  it('refuse une stase pour une créature inexistante', () => {
    const w = eligibleWorld(6);
    expect(enterStasis(w, 999_999)).toBe(false);
    expect(w.stasis).toBeNull();
  });

  it('survit à la sauvegarde et au rechargement', () => {
    const w = stasisWorld();
    const res = migrateSave(JSON.parse(JSON.stringify(serializeWorld(w, 5, 1))));
    if (res.status !== 'ok') throw new Error('invalide');
    const w2 = restoreWorld(res.data);
    expect(w2.stasis).toEqual(w.stasis);
    expect(w2.creatures).toHaveLength(1);
    expect(w2.creatures[0]!.talents).toContain('phenix');
  });
});

describe('le réveil', () => {
  it('révèle le Phénix, relance la mare et la repeuple', () => {
    const w = eligibleWorld(7);
    enterStasis(w, eligibleCreatures(w)[0]!.id);
    expect(awaken(w)).toBe(true);
    expect(w.stasis).toBeNull();
    expect(w.codex).toContain('phenix');
    expect(w.journal.some((j) => j.kind === 'phoenix' && j.text.includes('s\'éveille'))).toBe(true);
    // Une génération plus tard, au moins 8 descendants de la lignée braise.
    catchUp(w, 1 * H);
    const alive = livingCreatures(w);
    expect(alive.length).toBeGreaterThanOrEqual(8);
    expect(alive.every((c) => c.lineage === EMBER_LINEAGE)).toBe(true);
    expect(alive.some((c) => c.talents.includes('phenix'))).toBe(true);
  });

  it('ne fait rien s\'il n\'y a pas de stase', () => {
    const w = createWorld(8);
    expect(awaken(w)).toBe(false);
    expect(w.codex).toEqual([]);
  });

  it('une catastrophe ne tombe pas juste après le réveil', () => {
    const w = eligibleWorld(9);
    w.lastCatastropheGeneration = 0;
    enterStasis(w, eligibleCreatures(w)[0]!.id);
    awaken(w);
    expect(w.lastCatastropheGeneration).toBe(w.generation);
  });

  it('le jeu reprend normalement après le réveil (actions à nouveau possibles)', () => {
    const w = eligibleWorld(10);
    enterStasis(w, eligibleCreatures(w)[0]!.id);
    awaken(w);
    expect(applyAction(w, { type: 'food' }).ok).toBe(true);
  });
});
