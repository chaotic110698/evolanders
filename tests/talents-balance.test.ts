import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { founderGenes } from '../src/sim/genes';
import { DEFAULT_ENV, resolveGeneration, type Environment, type Individual, type ResolverOptions } from '../src/sim/generation';
import { DEFAULT_TALENT_OPTIONS, TALENT_IDS, type TalentId } from '../src/sim/talents';

/**
 * Garde-fou d'équilibrage : les talents ne doivent ni écraser le jeu, ni être inutiles.
 * Une population de 80 dont une moitié porte le talent évolue 12 générations (une demi-journée)
 * dans cinq situations ; « l'avantage » est la part finale du talent par rapport aux 50 % du départ.
 * Hérédité parfaite et sans nouveaux talents, pour isoler la sélection.
 */
const BASE = DEFAULT_ENV.foodSupply;
const CONTEXTS = {
  normal: { ...DEFAULT_ENV },
  disette: { ...DEFAULT_ENV, foodSupply: BASE * 0.55 },
  chaleur: { ...DEFAULT_ENV, temperature: 0.7 },
  froid: { ...DEFAULT_ENV, temperature: -0.7 },
  epidemie: { ...DEFAULT_ENV, epidemic: 0.35 },
} satisfies Record<string, Environment>;
type Context = keyof typeof CONTEXTS;

const ISOLATION: ResolverOptions = { talents: { ...DEFAULT_TALENT_OPTIONS, gain: 0, inherit: 1, phoenixInherit: 1, phoenixHatch: 0 } };
const REPS = 140;
const GENERATIONS = 12;

function advantage(talent: TalentId | null, ctx: Context): number {
  let sum = 0;
  for (let r = 0; r < REPS; r++) {
    const rng = new Rng(9000 + r);
    let pop: Individual[] = Array.from({ length: 80 }, (_, i) => ({
      id: i, lineage: i % 2, genes: founderGenes(rng), talents: talent && i % 2 === 0 ? [talent] : [], talentAges: talent && i % 2 === 0 ? [0] : [],
    }));
    let next = 1000;
    for (let g = 0; g < GENERATIONS; g++) {
      const res = resolveGeneration(pop, CONTEXTS[ctx], rng, ISOLATION);
      pop = res.offspring.map((o) => ({ id: next++, lineage: o.lineage, genes: o.genes, talents: o.talents, talentAges: o.talentAges }));
    }
    // Sans talent, le « porteur » est la lignée paire : cela mesure le bruit de la mesure.
    const carriers = pop.filter((p) => (talent ? p.talents.includes(talent) : p.lineage === 0)).length;
    sum += carriers / pop.length;
  }
  return ((sum / REPS - 0.5) / 0.5) * 100;
}

const results = new Map<string, Record<Context, number>>();
function measure(talent: TalentId | null): Record<Context, number> {
  const key = talent ?? 'témoin';
  let r = results.get(key);
  if (!r) {
    r = {} as Record<Context, number>;
    for (const ctx of Object.keys(CONTEXTS) as Context[]) r[ctx] = advantage(talent, ctx);
    results.set(key, r);
  }
  return r;
}

/** Situation où chaque talent de niche doit nettement gagner, et gain minimal exigé (en %). */
const NICHE: Partial<Record<TalentId, [Context[], number]>> = {
  resistant: [['epidemie'], 30],
  tenace: [['disette'], 40],
  hibernant: [['disette', 'chaleur', 'froid'], 20],
  regenerant: [['disette'], 5],
  flair: [['disette'], 20],
  pionnier: [['disette'], 15],
  thermophile: [['chaleur'], 12],
  cryophile: [['froid'], 10],
};

describe('équilibrage des talents (garde-fou)', () => {
  it('le témoin sans talent reste dans le bruit de mesure', () => {
    for (const v of Object.values(measure(null))) expect(Math.abs(v)).toBeLessThan(9);
  });

  const testable = TALENT_IDS.filter((t) => t !== 'phenix');

  it.each(testable)('%s : sans effet décisif en situation normale (pas de talent à subir ni à imposer)', (t) => {
    const normal = measure(t).normal;
    // Le Mutagène est un investissement : perdant à court terme, volontairement.
    if (t === 'mutagene') {
      expect(normal).toBeGreaterThan(-40);
      expect(normal).toBeLessThan(5);
    } else {
      expect(normal).toBeGreaterThan(-22);
      expect(normal).toBeLessThan(16);
    }
  });

  it.each(Object.entries(NICHE) as [TalentId, [Context[], number]][])('%s : a une vraie niche', (t, [contexts, min]) => {
    const r = measure(t);
    for (const c of contexts) expect(r[c]).toBeGreaterThan(min);
  });

  it.each(testable)('%s : son prix dans la pire situation reste borné', (t) => {
    const worst = Math.min(...Object.values(measure(t)));
    // Thermophile / Cryophile sont l'inverse l'un de l'autre : leur pire situation est plus dure.
    const floor = t === 'thermophile' || t === 'cryophile' ? -60 : -40;
    expect(worst).toBeGreaterThan(floor);
  });

  it('aucun talent ne domine : aucun n\'est favorable dans les cinq situations à la fois', () => {
    for (const t of testable) {
      const r = measure(t);
      const winsEverywhere = (Object.values(r) as number[]).every((v) => v > 8);
      expect(winsEverywhere, `${t} gagne partout : ${JSON.stringify(r)}`).toBe(false);
    }
  });

  it('aucun talent n\'est inutile : chacun gagne ou perd nettement quelque part (sauf Fécond, Réparation de l\'ADN et Mutagène, modestes ou à long terme par conception)', () => {
    for (const t of testable) {
      if (t === 'fecond' || t === 'adn' || t === 'mutagene') continue;
      const spread = Math.max(...Object.values(measure(t))) - Math.min(...Object.values(measure(t)));
      expect(spread, t).toBeGreaterThan(12);
    }
  });
});
