import { describe, expect, it } from 'vitest';
import { catchUp } from '../src/sim/catchup';
import { PHOENIX_COOLDOWN_GENERATIONS, TALENTS, type TalentId } from '../src/sim/talents';
import { createWorld, step, type World } from '../src/sim/world';
import { migrateSave, restoreWorld, serializeWorld } from '../src/storage/save';

const H = 3600;

function withTalents(seed: number, talents: TalentId[]): World {
  const w = createWorld(seed);
  w.lastCatastropheGeneration = 10_000; // pas de catastrophe annoncée pendant ces tests
  for (const c of w.creatures) {
    c.talents = [...talents];
    c.talentAges = talents.map(() => 0);
  }
  return w;
}
const texts = (w: World, kind: string) => w.journal.filter((j) => j.kind === kind).map((j) => j.text);

describe('apparition des talents au fil des générations', () => {
  it('les fondateurs n\'ont aucun talent', () => {
    const w = createWorld(1);
    expect(w.creatures.every((c) => c.talents.length === 0 && c.talentAges.length === 0)).toBe(true);
    expect(w.codex).toEqual([]);
  });

  it('des talents apparaissent, rares, et jamais le Phénix d\'emblée', () => {
    let carriers = 0;
    let total = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const w = createWorld(seed);
      w.lastCatastropheGeneration = 10_000;
      for (let d = 0; d < 3; d++) catchUp(w, 24 * H);
      total += w.creatures.length;
      carriers += w.creatures.filter((c) => c.talents.length > 0).length;
      expect(w.creatures.every((c) => !c.talents.includes('phenix'))).toBe(true);
      expect(w.creatures.every((c) => c.talents.length === c.talentAges.length)).toBe(true);
    }
    const share = carriers / total;
    expect(share).toBeGreaterThan(0.05); // 72 générations de jeu : quelques porteurs
    expect(share).toBeLessThan(0.6); // mais les talents restent spéciaux
  });

  it('est déterministe à graine égale, talents compris', () => {
    const run = () => {
      const w = createWorld(12);
      w.lastCatastropheGeneration = 10_000;
      for (let d = 0; d < 4; d++) catchUp(w, 24 * H);
      return [w.creatures.map((c) => [c.talents, c.talentAges, c.genes]), w.codex, w.journal.map((j) => j.text)];
    };
    expect(run()).toEqual(run());
  });
});

describe('découverte et Codex', () => {
  it('un talent visible est repéré dès qu\'un descendant le porte', () => {
    const w = withTalents(2, ['glouton']);
    expect(w.codex).toEqual([]);
    catchUp(w, 1 * H);
    expect(w.codex).toContain('glouton');
    expect(texts(w, 'talent').some((t) => t.includes('repéré') && t.includes('Glouton'))).toBe(true);
  });

  it('un talent caché se révèle quand son effet joue, une seule fois', () => {
    const w = withTalents(3, ['resistant']);
    w.effects.epidemic = 0.4;
    w.effects.epidemicLeft = 3;
    expect(w.codex).not.toContain('resistant');
    catchUp(w, 1 * H);
    expect(w.codex).toContain('resistant');
    const first = texts(w, 'talent').filter((t) => t.includes('Résistant'));
    expect(first).toHaveLength(1);
    expect(first[0]).toContain('Talent découvert');
    catchUp(w, 1 * H);
    expect(texts(w, 'talent').filter((t) => t.includes('Résistant'))).toHaveLength(1);
  });

  it('un talent caché ne se révèle pas tant que sa situation ne se présente pas', () => {
    const w = withTalents(4, ['resistant']);
    catchUp(w, 3 * H);
    expect(w.codex).not.toContain('resistant');
  });

  it('chaque talent, une fois révélé, dit ce qu\'il fait', () => {
    const w = withTalents(5, ['hibernant']);
    w.effects.foodShockFactor = 0.5; // sécheresse : situation extrême
    w.effects.foodShockLeft = 3;
    catchUp(w, 1 * H);
    expect(w.codex).toContain('hibernant');
    expect(texts(w, 'talent')[0]).toContain(TALENTS.hibernant.effect);
  });
});

describe('renaissance du Phénix', () => {
  function famineWorld(): World {
    const w = withTalents(6, ['phenix']);
    w.env.foodSupply = 0.1; // famine générale
    return w;
  }

  it('renaît au bord de la mort, est consigné, et entre au Codex', () => {
    const w = famineWorld();
    const lineages = new Set(w.creatures.map((c) => c.lineage));
    catchUp(w, 1 * H);
    expect(w.codex).toContain('phenix');
    const phoenix = texts(w, 'phoenix');
    expect(phoenix.length).toBe(lineages.size);
    expect(phoenix[0]).toContain('phénix renaît');
    for (const l of lineages) expect(w.phoenixLast[l]).toBe(1);
  });

  it('la même lignée ne renaît pas deux fois d\'affilée', () => {
    const w = famineWorld();
    catchUp(w, 1 * H);
    const before = texts(w, 'phoenix').length;
    // Les descendants sont encore porteurs (hérédité 80 %), la famine continue : délai de 24 générations.
    for (const c of w.creatures) {
      if (!c.talents.includes('phenix')) {
        c.talents.push('phenix');
        c.talentAges.push(0);
      }
    }
    catchUp(w, 1 * H);
    expect(texts(w, 'phoenix').length).toBe(before);
    expect(PHOENIX_COOLDOWN_GENERATIONS).toBe(24);
  });

  it('peut renaître de nouveau une fois le délai écoulé', () => {
    const w = famineWorld();
    catchUp(w, 1 * H);
    const before = texts(w, 'phoenix').length;
    for (const k of Object.keys(w.phoenixLast)) w.phoenixLast[Number(k)] = w.generation - PHOENIX_COOLDOWN_GENERATIONS;
    for (const c of w.creatures) {
      if (!c.talents.includes('phenix')) {
        c.talents.push('phenix');
        c.talentAges.push(0);
      }
    }
    catchUp(w, 1 * H);
    expect(texts(w, 'phoenix').length).toBeGreaterThan(before);
  });
});

describe('talents en direct', () => {
  it('les nouveau-nés d\'un passage de génération en direct portent les talents', () => {
    const w = withTalents(7, ['frugal']);
    w.generationSeconds = 5;
    for (let i = 0; i < 6 * 60; i++) step(w, 1 / 60);
    expect(w.generation).toBe(1);
    const born = w.creatures.filter((c) => c.dying === undefined);
    expect(born.length).toBeGreaterThan(0);
    const carriers = born.filter((c) => c.talents.includes('frugal'));
    expect(carriers.length / born.length).toBeGreaterThan(0.75); // hérédité de 92 %
    expect(carriers.every((c) => c.talentAges[c.talents.indexOf('frugal')] === 1)).toBe(true);
  });
});

describe('sauvegarde des talents', () => {
  it('fait l\'aller-retour : talents, âges, Codex, délais du Phénix', () => {
    const w = withTalents(8, ['resistant', 'glouton']);
    w.codex.push('glouton');
    w.phoenixLast = { 2: 5 };
    const res = migrateSave(JSON.parse(JSON.stringify(serializeWorld(w, 8, 1))));
    if (res.status !== 'ok') throw new Error('invalide');
    const w2 = restoreWorld(res.data);
    expect(w2.creatures.map((c) => [c.talents, c.talentAges])).toEqual(w.creatures.map((c) => [c.talents, c.talentAges]));
    expect(w2.codex).toEqual(['glouton']);
    expect(w2.phoenixLast).toEqual({ 2: 5 });
    expect(w2.stasis).toBeNull();
  });

  it('migre une sauvegarde v3 : pas de talent, stock d\'actions complet, effets convertis', () => {
    const w = createWorld(9);
    const v4 = serializeWorld(w, 9, 100) as any;
    const v3: any = JSON.parse(JSON.stringify({ ...v4, version: 3 }));
    for (const k of ['codex', 'phoenixLast', 'stasis', 'silencePatience']) delete v3[k];
    v3.creatures.forEach((c: any) => { delete c.talents; delete c.talentAges; });
    v3.player = { charges: 1, chargeTimer: 5 };
    v3.effects = { foodBoostLeft: 4, temperature: 0.4, protectedLineage: 2, protectionLeft: 5, foodShockFactor: 1, foodShockLeft: 0, epidemic: 0, epidemicLeft: 0 };
    const res = migrateSave(v3);
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    const w2 = restoreWorld(res.data);
    expect(w2.creatures.every((c) => c.talents.length === 0)).toBe(true);
    expect(w2.player.charges).toBe(12);
    expect(w2.effects.foodBoost).toBeGreaterThan(0);
    expect(w2.effects.temperature).toBe(0.4);
    expect(w2.effects.protections).toEqual([{ lineage: 2, left: 3 }]);
    expect(w2.codex).toEqual([]);
  });

  it('refuse une sauvegarde dont une créature n\'a pas de liste de talents', () => {
    const data = JSON.parse(JSON.stringify(serializeWorld(createWorld(1), 1, 1)));
    delete data.creatures[0].talents;
    expect(migrateSave(data).status).toBe('corrupt');
  });
});
