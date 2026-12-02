import type { TalentId } from './talents';

export interface Genes {
  /** Vitesse de déplacement (unités/s). */
  speed: number;
  /** Rayon du corps (unités). */
  size: number;
  /** Portée de détection de la nourriture (unités). */
  vision: number;
}

export interface Creature {
  id: number;
  x: number;
  y: number;
  /** Direction de déplacement, en radians. */
  angle: number;
  /** Temps restant avant de changer de cap quand rien n'est en vue. */
  wanderTimer: number;
  genes: Genes;
  lineage: number;
  /** Talents portés (voir `TALENTS`) et leur ancienneté dans la lignée. */
  talents: TalentId[];
  talentAges: number[];
  /** Vigueur affichée, entre 0 et 1 : baisse avec le métabolisme, remonte en mangeant. */
  energy: number;
  /** Granules mangés pendant la génération en cours. */
  eaten: number;
  /** Génération de naissance. */
  birthGeneration: number;
  /** Apparition progressive (0 → 1), pour l'affichage. */
  appear: number;
  /** Secondes restantes de fondu avant disparition ; défini = condamnée (morte). */
  dying?: number;
}

export interface Food {
  id: number;
  x: number;
  y: number;
}
