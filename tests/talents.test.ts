import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { GENE_DEFS, founderGenes, geneCost } from '../src/sim/genes';
import { DEFAULT_ENV, PHOENIX_CHILDREN, resolveGeneration, type Individual, type ResolverOptions } from '../src/sim/generation';
import {
  DEFAULT_TALENT_OPTIONS, SURVIVAL_TALENTS, TALENTS, TALENT_IDS, drawNewTalent, inheritTalents, isEligible, visibleTalents,
  type TalentId,
} from '../src/sim/talents';

const NO_CHANGE: ResolverOptions = { talents: { ...DEFAULT_TALENT_OPTIONS, gain: 0, inherit: 1, phoenixInherit: 1, phoenixHatch: 0 } };

function ind(id: number, talents: TalentId[] = [], lineage = 0, seed = id): Individual {
  const rng = new Rng(seed);
  return { id, lineage, genes: founderGenes(rng), talents, talentAges: talents.map(() => 0) };
}
const crowd = (n: number, talents: TalentId[] = []): Individual[] => Array.from({ length: n }, (_, i) => ind(i, talents, i % 6));

describe('définition des talents', () => {
  it('compte 15 talents, tous cohérents', () => {
    expect(TALENT_IDS).toHaveLength(15);
    for (const id of TALENT_IDS) {
      const t = TALENTS[id];
      expect(t.id).toBe(id);
      expect(t.name.length).toBeGreaterThan(2);
      expect(t.effect.length).toBeGreaterThan(10);
      expect(Number.isFinite(t.upkeep)).toBe(true);
    }
  });

  it('seul le Phénix est mythique, et il est latent', () => {
    expect(TALENT_IDS.filter((t) => TALENTS[t].rarity === 'mythique')).toEqual(['phenix']);
    expect(TALENTS.phenix.visibility).toBe('latent');
  });

  it('les talents communs sont visibles, les rares cachés', () => {
    for (const id of TALENT_IDS) {
      if (TALENTS[id].rarity === 'commun') expect(TALENTS[id].visibility).toBe('visible');
      if (TALENTS[id].rarity === 'rare' && TALENTS[id].family === 'survie') expect(TALENTS[id].visibility).toBe('latent');
    }
  });

  it('les quatre talents de Survie sont ceux de la famille', () => {
    expect([...SURVIVAL_TALENTS].sort()).toEqual(TALENT_IDS.filter((t) => TALENTS[t].family === 'survie').sort());
  });
});

describe('éligibilité au Phénix', () => {
  it('exige 3 talents distincts dont 1 de Survie', () => {
    expect(isEligible([])).toBe(false);
    expect(isEligible(['resistant', 'tenace'])).toBe(false);
    expect(isEligible(['glouton', 'frugal', 'lynx'])).toBe(false); // pas de Survie
    expect(isEligible(['glouton', 'frugal', 'resistant'])).toBe(true);
    expect(isEligible(['tenace', 'hibernant', 'regenerant'])).toBe(true);
  });

  it('le Phénix lui-même ne compte pas dans le trio', () => {
    expect(isEligible(['resistant', 'glouton', 'phenix'])).toBe(false);
  });
});

describe('tirage et hérédité', () => {
  it('ne tire jamais le Phénix ni un talent déjà porté', () => {
    const rng = new Rng(1);
    for (let i = 0; i < 2000; i++) {
      const t = drawNewTalent(rng, ['resistant', 'glouton']);
      expect(t).not.toBeNull();
      expect(t).not.toBe('phenix');
      expect(['resistant', 'glouton']).not.toContain(t);
    }
  });

  it('les talents communs sortent plus souvent que les rares', () => {
    const rng = new Rng(2);
    const count: Record<string, number> = {};
    for (let i = 0; i < 20_000; i++) {
      const t = drawNewTalent(rng, [])!;
      count[TALENTS[t].rarity] = (count[TALENTS[t].rarity] ?? 0) + 1;
    }
    // 3 communs (poids 6), 6 peu communs (poids 3), 5 rares (poids 1,2).
    const perTalent = (r: string, n: number) => (count[r] ?? 0) / n;
    expect(perTalent('commun', 3)).toBeGreaterThan(perTalent('peu commun', 6) * 1.5);
    expect(perTalent('peu commun', 6)).toBeGreaterThan(perTalent('rare', 5) * 1.8);
  });

  it('transmet un talent ordinaire dans 92 % des cas, et vieillit d\'une génération', () => {
    const rng = new Rng(3);
    let kept = 0;
    const n = 20_000;
    for (let i = 0; i < n; i++) {
      const c = inheritTalents({ talents: ['glouton'], talentAges: [4] }, rng, { ...DEFAULT_TALENT_OPTIONS, gain: 0, phoenixHatch: 0 });
      if (c.talents.includes('glouton')) {
        kept++;
        expect(c.talentAges[0]).toBe(5);
      }
    }
    expect(kept / n).toBeGreaterThan(0.9);
    expect(kept / n).toBeLessThan(0.94);
  });

  it('n\'a jamais plus de 4 talents ordinaires, Phénix en plus', () => {
    const rng = new Rng(4);
    let parent = { talents: ['resistant', 'tenace', 'glouton', 'frugal'] as TalentId[], talentAges: [0, 0, 0, 0] };
    const opts = { ...DEFAULT_TALENT_OPTIONS, gain: 1, inherit: 1, phoenixHatch: 1 };
    for (let i = 0; i < 300; i++) {
      parent = inheritTalents(parent, rng, opts);
      expect(parent.talents.filter((t) => t !== 'phenix').length).toBeLessThanOrEqual(4);
      expect(new Set(parent.talents).size).toBe(parent.talents.length);
      expect(parent.talentAges).toHaveLength(parent.talents.length);
    }
  });

  it('le Phénix n\'éclot que chez un descendant éligible', () => {
    const rng = new Rng(5);
    const opts = { ...DEFAULT_TALENT_OPTIONS, gain: 0, inherit: 1, phoenixHatch: 1 };
    expect(inheritTalents({ talents: ['glouton', 'frugal', 'lynx'], talentAges: [0, 0, 0] }, rng, opts).talents).not.toContain('phenix');
    expect(inheritTalents({ talents: ['resistant'], talentAges: [0] }, rng, opts).talents).not.toContain('phenix');
    expect(inheritTalents({ talents: ['resistant', 'glouton', 'frugal'], talentAges: [0, 0, 0] }, rng, opts).talents).toContain('phenix');
  });

  it('l\'éclosion du Phénix est rare : 1 chance sur 2 000 par défaut', () => {
    expect(DEFAULT_TALENT_OPTIONS.phoenixHatch).toBe(1 / 2000);
    const rng = new Rng(6);
    let hatched = 0;
    const n = 100_000;
    for (let i = 0; i < n; i++) {
      if (inheritTalents({ talents: ['resistant', 'glouton', 'frugal'], talentAges: [0, 0, 0] }, rng, { ...DEFAULT_TALENT_OPTIONS, gain: 0, inherit: 1 }).talents.includes('phenix')) hatched++;
    }
    expect(hatched / n).toBeGreaterThan(0.0002);
    expect(hatched / n).toBeLessThan(0.001);
  });

  it('est reproductible à graine égale', () => {
    const p = { talents: ['resistant', 'glouton'] as TalentId[], talentAges: [1, 2] };
    expect(inheritTalents(p, new Rng(9), { ...DEFAULT_TALENT_OPTIONS, gain: 0.5 })).toEqual(inheritTalents(p, new Rng(9), { ...DEFAULT_TALENT_OPTIONS, gain: 0.5 }));
  });
});

describe('visibilité', () => {
  it('montre les visibles, signale les discrets, tait les latents', () => {
    const v = visibleTalents(['glouton', 'flair', 'tenace'], []);
    expect(v.known).toEqual(['glouton']);
    expect(v.hiddenCount).toBe(1); // Flair (discret) ; Tenace (latent) ne laisse aucun indice
  });

  it('un talent découvert devient visible pour toutes les créatures qui le portent', () => {
    const v = visibleTalents(['glouton', 'flair', 'tenace'], ['flair', 'tenace']);
    expect(v.known.sort()).toEqual(['flair', 'glouton', 'tenace']);
    expect(v.hiddenCount).toBe(0);
  });

  it('une créature sans talent ne montre rien', () => {
    expect(visibleTalents([], [])).toEqual({ known: [], hiddenCount: 0 });
  });
});

describe('effets dans le résolveur', () => {
  it('chaque talent ajoute son entretien permanent', () => {
    for (const id of ['resistant', 'tenace', 'glouton', 'frugal', 'lynx', 'fecond'] as TalentId[]) {
      const base = [ind(1, [], 0, 5)];
      const withT = [{ ...ind(1, [id], 0, 5) }];
      const a = resolveGeneration(base, { ...DEFAULT_ENV, minPopulation: 0 }, new Rng(1), NO_CHANGE).outcomes[0]!.cost;
      const b = resolveGeneration(withT, { ...DEFAULT_ENV, minPopulation: 0 }, new Rng(1), NO_CHANGE).outcomes[0]!.cost;
      expect(b / a).toBeCloseTo(1 + TALENTS[id].upkeep, 6);
    }
  });

  it('Thermophile profite de la chaleur, souffre du froid ; Cryophile l\'inverse', () => {
    const cost = (id: TalentId, temperature: number) =>
      resolveGeneration([ind(1, [id], 0, 7)], { ...DEFAULT_ENV, temperature, minPopulation: 0 }, new Rng(1), NO_CHANGE).outcomes[0]!.cost;
    const plain = (temperature: number) => geneCost(ind(1, [], 0, 7).genes, temperature);
    expect(cost('thermophile', 0.8) / plain(0.8)).toBeCloseTo(1.01 * 0.95, 6);
    expect(cost('thermophile', -0.8) / plain(-0.8)).toBeCloseTo(1.01 * 1.05, 6);
    expect(cost('cryophile', -0.8) / plain(-0.8)).toBeCloseTo(1.01 * 0.95, 6);
    expect(cost('cryophile', 0.8) / plain(0.8)).toBeCloseTo(1.01 * 1.05, 6);
    expect(cost('thermophile', 0) / plain(0)).toBeCloseTo(1.01, 6);
  });

  it('Hibernant réduit l\'entretien seulement pendant une catastrophe', () => {
    const cost = (env: Partial<typeof DEFAULT_ENV>) => resolveGeneration([ind(1, ['hibernant'], 0, 7)], { ...DEFAULT_ENV, minPopulation: 0, ...env }, new Rng(1), NO_CHANGE).outcomes[0]!.cost;
    const calm = cost({});
    expect(cost({ temperature: 0.8 })).toBeLessThan(calm * 0.95 * 1); // chaleur : température extrême
    expect(cost({ foodSupply: DEFAULT_ENV.foodSupply * 0.5 })).toBeCloseTo(calm * 0.88, 6);
    expect(cost({ temperature: 0.3 })).toBeGreaterThan(calm * 0.9); // simple tiédeur : pas de bonus
  });

  it('Résistant protège les nouveau-nés d\'une épidémie', () => {
    const env = { ...DEFAULT_ENV, foodSupply: 400, epidemic: 0.5, minPopulation: 0, maxPopulation: 10_000 };
    const born = (talents: TalentId[]) => {
      const pop = Array.from({ length: 200 }, (_, i) => ind(i, talents, i % 6, 100 + (i % 20)));
      return resolveGeneration(pop, env, new Rng(3), NO_CHANGE).offspring.length;
    };
    expect(born(['resistant'])).toBeGreaterThan(born([]) * 1.15);
  });

  it('Tenace laisse parfois un descendant malgré la famine', () => {
    const env = { ...DEFAULT_ENV, foodSupply: 1, minPopulation: 0 };
    const kids = (talents: TalentId[]) => resolveGeneration(crowd(200, talents), env, new Rng(3), NO_CHANGE).offspring.length;
    expect(kids([])).toBe(0);
    const k = kids(['tenace']);
    expect(k).toBeGreaterThan(20);
    expect(k).toBeLessThan(70); // ≈ 20 % de 200
  });

  it('Pionnier et Régénérant n\'agissent que quand la mare est vide', () => {
    const env = { ...DEFAULT_ENV, minPopulation: 0 };
    const spare = (t: TalentId, n: number) => {
      const pop = crowd(n).map((p, i) => (i === 0 ? { ...p, talents: [t], talentAges: [0] } : p));
      return resolveGeneration(pop, env, new Rng(2), NO_CHANGE).outcomes[0]!.triggered.includes(t);
    };
    expect(spare('pionnier', 20)).toBe(true);
    expect(spare('pionnier', 60)).toBe(false);
    expect(spare('regenerant', 10)).toBe(true);
    expect(spare('regenerant', 40)).toBe(false);
  });

  it('Flair n\'agit qu\'en cas de disette', () => {
    const trig = (supply: number) =>
      resolveGeneration([{ ...ind(1, ['flair'], 0, 7) }, ind(2, [], 0, 8)], { ...DEFAULT_ENV, foodSupply: supply, minPopulation: 0 }, new Rng(1), NO_CHANGE).outcomes[0]!.triggered;
    expect(trig(DEFAULT_ENV.foodSupply * 0.5)).toContain('flair');
    expect(trig(DEFAULT_ENV.foodSupply * 1.2)).not.toContain('flair');
  });

  it('Réparation de l\'ADN réduit les mutations, Mutagène les amplifie', () => {
    const spread = (talents: TalentId[]) => {
      const pop = Array.from({ length: 300 }, (_, i) => ({ ...ind(i, talents, 0, 55), genes: { speed: 80, size: 10, vision: 150 } }));
      const res = resolveGeneration(pop, { ...DEFAULT_ENV, foodSupply: 2000, minPopulation: 0, maxPopulation: 100_000 }, new Rng(4), NO_CHANGE);
      const dev = res.offspring.map((o) => Math.abs(o.genes.speed - 80) / (GENE_DEFS.speed.max - GENE_DEFS.speed.min));
      return dev.reduce((a, b) => a + b, 0) / dev.length;
    };
    const none = spread([]);
    expect(spread(['adn'])).toBeLessThan(none * 0.9);
    expect(spread(['mutagene'])).toBeGreaterThan(none * 1.05);
  });

  it('Mutagène se révèle lors d\'une grosse mutation', () => {
    const pop = Array.from({ length: 400 }, (_, i) => ind(i, ['mutagene'], 0, 60));
    const res = resolveGeneration(pop, { ...DEFAULT_ENV, foodSupply: 2000, minPopulation: 0, maxPopulation: 100_000 }, new Rng(4), NO_CHANGE);
    expect(res.outcomes.some((o) => o.triggered.includes('mutagene'))).toBe(true);
  });

  it('Réparation de l\'ADN ne se révèle qu\'à la troisième génération porteuse', () => {
    const run = (age: number) => {
      const p = { ...ind(1, ['adn'], 0, 9), talentAges: [age] };
      return resolveGeneration([p, ind(2, [], 0, 10)], { ...DEFAULT_ENV, foodSupply: 500, minPopulation: 0 }, new Rng(1), NO_CHANGE).outcomes[0]!.triggered;
    };
    expect(run(0)).not.toContain('adn');
    expect(run(1)).not.toContain('adn');
    expect(run(2)).toContain('adn');
  });

  it('les descendants héritent des talents du parent, et les clones de secours aussi', () => {
    const pop = crowd(40, ['glouton']);
    const res = resolveGeneration(pop, DEFAULT_ENV, new Rng(2), NO_CHANGE);
    expect(res.offspring.length).toBeGreaterThan(0);
    expect(res.offspring.every((o) => o.talents.includes('glouton'))).toBe(true);
    const famine = resolveGeneration(pop, { ...DEFAULT_ENV, foodSupply: 0 }, new Rng(2), NO_CHANGE);
    expect(famine.rescued).toBe(true);
    expect(famine.offspring.every((o) => o.talents.includes('glouton'))).toBe(true);
  });
});

describe('Phénix dans le résolveur', () => {
  const famine = { ...DEFAULT_ENV, foodSupply: 0.1, minPopulation: 0 };

  it('renaît au bord de la mort et laisse 2 descendants', () => {
    const res = resolveGeneration([ind(1, ['phenix'])], famine, new Rng(1), NO_CHANGE);
    expect(res.outcomes[0]!.reborn).toBe(true);
    expect(res.outcomes[0]!.children).toBe(PHOENIX_CHILDREN);
    expect(res.outcomes[0]!.triggered).toContain('phenix');
    expect(res.offspring).toHaveLength(PHOENIX_CHILDREN);
  });

  it('ne renaît pas quand tout va bien', () => {
    const res = resolveGeneration([ind(1, ['phenix'])], { ...DEFAULT_ENV, foodSupply: 500, minPopulation: 0 }, new Rng(1), NO_CHANGE);
    expect(res.outcomes[0]!.reborn).toBe(false);
  });

  it('respecte le délai entre deux renaissances d\'une lignée', () => {
    const res = resolveGeneration([ind(1, ['phenix'], 3)], { ...famine, phoenixBlocked: [3] }, new Rng(1), NO_CHANGE);
    expect(res.outcomes[0]!.reborn).toBe(false);
    expect(res.offspring).toHaveLength(0);
  });

  it('une seule renaissance par lignée et par génération', () => {
    const res = resolveGeneration([ind(1, ['phenix'], 2), ind(2, ['phenix'], 2), ind(3, ['phenix'], 4)], famine, new Rng(1), NO_CHANGE);
    expect(res.outcomes.filter((o) => o.reborn)).toHaveLength(2);
  });

  it('Tenace passe avant le Phénix', () => {
    let phoenix = 0;
    let tenace = 0;
    for (let s = 1; s <= 200; s++) {
      const res = resolveGeneration([ind(1, ['phenix', 'tenace'])], famine, new Rng(s), NO_CHANGE);
      if (res.outcomes[0]!.reborn) phoenix++;
      if (res.outcomes[0]!.triggered.includes('tenace')) tenace++;
    }
    expect(tenace).toBeGreaterThan(20);
    expect(phoenix).toBeGreaterThan(100);
    expect(phoenix + tenace).toBe(200);
  });

  it('le Phénix a un entretien de +5 % même endormi', () => {
    const a = resolveGeneration([ind(1, [], 0, 5)], { ...DEFAULT_ENV, foodSupply: 100, minPopulation: 0 }, new Rng(1), NO_CHANGE).outcomes[0]!.cost;
    const b = resolveGeneration([ind(1, ['phenix'], 0, 5)], { ...DEFAULT_ENV, foodSupply: 100, minPopulation: 0 }, new Rng(1), NO_CHANGE).outcomes[0]!.cost;
    expect(b / a).toBeCloseTo(1.05, 6);
  });
});
