import type { Rng } from '../core/rng';

export type TalentId =
  | 'resistant' | 'tenace' | 'hibernant' | 'regenerant'
  | 'glouton' | 'frugal' | 'thermophile' | 'cryophile'
  | 'lynx' | 'flair'
  | 'fecond' | 'pionnier'
  | 'adn' | 'mutagene'
  | 'phenix';

export type Family = 'survie' | 'metabolisme' | 'perception' | 'reproduction' | 'genetique' | 'mythique';
export type Rarity = 'commun' | 'peu commun' | 'rare' | 'mythique';
/** Visible : toujours affiché. Discret : on sait qu'il existe. Latent : aucun indice avant son déclenchement. */
export type Visibility = 'visible' | 'discret' | 'latent';

export interface TalentDef {
  id: TalentId;
  name: string;
  family: Family;
  rarity: Rarity;
  visibility: Visibility;
  /** Texte d'effet affiché une fois le talent découvert. */
  effect: string;
  drawback: string;
  /** Ce qui le révèle (discret / latent). */
  reveal: string;
  /** Surcoût d'entretien permanent (fraction ; négatif = économie). */
  upkeep: number;
}

export const FAMILY_NAMES: Record<Family, string> = {
  survie: 'Survie',
  metabolisme: 'Métabolisme',
  perception: 'Perception',
  reproduction: 'Reproduction',
  genetique: 'Génétique',
  mythique: 'Mythique',
};

/**
 * Valeurs calibrées par simulation (voir tests/talents-balance.test.ts) : 1 % d'entretien pèse
 * environ 5 % de part de population en 12 générations, ce moteur est très sensible.
 */
export const TALENTS: Record<TalentId, TalentDef> = {
  resistant: {
    id: 'resistant', name: 'Résistant', family: 'survie', rarity: 'peu commun', visibility: 'discret',
    effect: 'Mortalité des nouveau-nés en épidémie réduite de 40 %.', drawback: 'Entretien +1 %.',
    reveal: 'À la première épidémie traversée.', upkeep: 0.01,
  },
  tenace: {
    id: 'tenace', name: 'Tenace', family: 'survie', rarity: 'peu commun', visibility: 'latent',
    effect: 'En cas de famine, 20 % de chance de laisser quand même un descendant.', drawback: 'Entretien +1 %.',
    reveal: 'La première fois qu\'il sauve sa lignée.', upkeep: 0.01,
  },
  hibernant: {
    id: 'hibernant', name: 'Hibernant', family: 'survie', rarity: 'rare', visibility: 'latent',
    effect: 'Pendant une catastrophe (disette ou température extrême), entretien réduit de 12 %.', drawback: 'Entretien +2 % en permanence.',
    reveal: 'À la première catastrophe.', upkeep: 0.02,
  },
  regenerant: {
    id: 'regenerant', name: 'Régénérant', family: 'survie', rarity: 'rare', visibility: 'latent',
    effect: 'Quand la mare compte moins de 25 créatures : +0,3 descendant attendu.', drawback: 'Entretien +1 %.',
    reveal: 'À la première crise démographique.', upkeep: 0.01,
  },
  glouton: {
    id: 'glouton', name: 'Glouton', family: 'metabolisme', rarity: 'commun', visibility: 'visible',
    effect: 'Plafond d\'absorption de nourriture +25 %.', drawback: 'Entretien +8 %.',
    reveal: 'Visible.', upkeep: 0.08,
  },
  frugal: {
    id: 'frugal', name: 'Frugal', family: 'metabolisme', rarity: 'commun', visibility: 'visible',
    effect: 'Entretien réduit de 5 %.', drawback: 'Plafond d\'absorption −10 %.',
    reveal: 'Visible.', upkeep: -0.05,
  },
  thermophile: {
    id: 'thermophile', name: 'Thermophile', family: 'metabolisme', rarity: 'peu commun', visibility: 'visible',
    effect: 'Eau chaude : entretien réduit de 5 %.', drawback: 'Eau froide : entretien +5 % ; +1 % en permanence.',
    reveal: 'Visible.', upkeep: 0.01,
  },
  cryophile: {
    id: 'cryophile', name: 'Cryophile', family: 'metabolisme', rarity: 'peu commun', visibility: 'visible',
    effect: 'Eau froide : entretien réduit de 5 %.', drawback: 'Eau chaude : entretien +5 % ; +1 % en permanence.',
    reveal: 'Visible.', upkeep: 0.01,
  },
  lynx: {
    id: 'lynx', name: 'Œil de lynx', family: 'perception', rarity: 'commun', visibility: 'visible',
    effect: 'Un peu plus efficace dans la compétition pour la nourriture (+3 %).', drawback: 'Entretien +3 %.',
    reveal: 'Visible.', upkeep: 0.03,
  },
  flair: {
    id: 'flair', name: 'Flair', family: 'perception', rarity: 'peu commun', visibility: 'discret',
    effect: 'Quand la nourriture se raréfie : +10 % d\'efficacité dans la compétition.', drawback: 'Entretien +1 %.',
    reveal: 'À la première disette.', upkeep: 0.01,
  },
  fecond: {
    id: 'fecond', name: 'Fécond', family: 'reproduction', rarity: 'peu commun', visibility: 'visible',
    effect: '+0,07 descendant attendu quand la créature a un surplus.', drawback: 'Entretien +6 %.',
    reveal: 'Visible.', upkeep: 0.06,
  },
  pionnier: {
    id: 'pionnier', name: 'Pionnier', family: 'reproduction', rarity: 'rare', visibility: 'discret',
    effect: 'Quand la mare compte moins de 30 créatures : +0,4 descendant attendu.', drawback: 'Entretien +1 %.',
    reveal: 'La première fois que la mare est clairsemée.', upkeep: 0.01,
  },
  adn: {
    id: 'adn', name: 'Réparation de l\'ADN', family: 'genetique', rarity: 'rare', visibility: 'discret',
    effect: 'Mutations réduites de 25 % : des descendants plus fidèles au parent.', drawback: 'Entretien +2 % ; l\'évolution est plus lente.',
    reveal: 'À la troisième génération porteuse.', upkeep: 0.02,
  },
  mutagene: {
    id: 'mutagene', name: 'Mutagène', family: 'genetique', rarity: 'rare', visibility: 'discret',
    effect: 'Mutations accrues de 10 % ; grosses mutations plus fréquentes (8 % au lieu de 5 %).', drawback: 'Entretien +2 % ; perdant à court terme, c\'est un pari sur la nouveauté.',
    reveal: 'À sa première grosse mutation.', upkeep: 0.02,
  },
  phenix: {
    id: 'phenix', name: 'Phénix', family: 'mythique', rarity: 'mythique', visibility: 'latent',
    effect: 'Au bord de la mort, il renaît et laisse 2 descendants. Une fois par créature ; délai de 24 générations par lignée.',
    drawback: 'Entretien +5 % en permanence, même endormi.',
    reveal: 'Au moment de renaître.', upkeep: 0.05,
  },
};

export const TALENT_IDS = Object.keys(TALENTS) as TalentId[];
export const SURVIVAL_TALENTS: readonly TalentId[] = ['resistant', 'tenace', 'hibernant', 'regenerant'];

/** Réglages de l'apparition et de l'hérédité (voir le document de conception). */
export interface TalentOptions {
  /** Emplacements, Phénix non compté. */
  slots: number;
  /** Probabilité qu'un descendant gagne un talent nouveau. */
  gain: number;
  /** Probabilité de transmettre un talent ordinaire. */
  inherit: number;
  phoenixInherit: number;
  /** Probabilité d'éclosion du Phénix chez un descendant éligible. */
  phoenixHatch: number;
}

export const DEFAULT_TALENT_OPTIONS: TalentOptions = {
  slots: 4,
  gain: 0.04,
  inherit: 0.92,
  phoenixInherit: 0.8,
  phoenixHatch: 1 / 2000,
};

/** Tirage pondéré des talents nouveaux : les communs dominent, les rares sont des événements. */
const DRAW_WEIGHT: Record<Rarity, number> = { commun: 6, 'peu commun': 3, rare: 1.2, mythique: 0 };

/** Générations pendant lesquelles une lignée ne peut pas renaître deux fois. */
export const PHOENIX_COOLDOWN_GENERATIONS = 24;

export interface Carrier {
  talents: readonly TalentId[];
  /** Générations pendant lesquelles chaque talent a été porté dans la lignée (même ordre que `talents`). */
  talentAges: readonly number[];
}

export const hasTalent = (c: { talents: readonly TalentId[] }, id: TalentId): boolean => c.talents.includes(id);

/** Éligible au Phénix : au moins 3 talents distincts, dont au moins 1 de Survie. */
export function isEligible(talents: readonly TalentId[]): boolean {
  const base = talents.filter((t) => t !== 'phenix');
  return base.length >= 3 && base.some((t) => SURVIVAL_TALENTS.includes(t));
}

export function drawNewTalent(rng: Rng, have: readonly TalentId[]): TalentId | null {
  const pool = TALENT_IDS.filter((t) => t !== 'phenix' && !have.includes(t));
  if (pool.length === 0) return null;
  const weights = pool.map((t) => DRAW_WEIGHT[TALENTS[t].rarity]);
  let r = rng.next() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return pool[i]!;
  }
  return pool[pool.length - 1]!;
}

/** Talents d'un descendant : hérités (avec perte possible), gain éventuel, éclosion éventuelle du Phénix. */
export function inheritTalents(parent: Carrier, rng: Rng, opts: TalentOptions = DEFAULT_TALENT_OPTIONS): { talents: TalentId[]; talentAges: number[] } {
  const talents: TalentId[] = [];
  const talentAges: number[] = [];
  parent.talents.forEach((t, i) => {
    const keep = t === 'phenix' ? opts.phoenixInherit : opts.inherit;
    if (rng.next() < keep) {
      talents.push(t);
      talentAges.push((parent.talentAges[i] ?? 0) + 1);
    }
  });
  if (opts.gain > 0 && rng.next() < opts.gain) {
    const pick = drawNewTalent(rng, talents);
    if (pick) {
      const ordinary = talents.map((t, i) => ({ t, i })).filter((x) => x.t !== 'phenix');
      if (ordinary.length >= opts.slots) {
        const out = ordinary[rng.int(ordinary.length)]!;
        talents.splice(out.i, 1);
        talentAges.splice(out.i, 1);
      }
      talents.push(pick);
      talentAges.push(0);
    }
  }
  if (opts.phoenixHatch > 0 && !talents.includes('phenix') && isEligible(talents) && rng.next() < opts.phoenixHatch) {
    talents.push('phenix');
    talentAges.push(0);
  }
  return { talents, talentAges };
}

/** Ce que le joueur voit d'une créature, étant donné les talents déjà découverts. */
export function visibleTalents(talents: readonly TalentId[], codex: readonly TalentId[]): { known: TalentId[]; hiddenCount: number } {
  const known: TalentId[] = [];
  let hiddenCount = 0;
  for (const t of talents) {
    const vis = TALENTS[t].visibility;
    if (vis === 'visible' || codex.includes(t)) known.push(t);
    else if (vis === 'discret') hiddenCount++;
    // Les talents latents non découverts ne laissent aucun indice.
  }
  return { known, hiddenCount };
}
