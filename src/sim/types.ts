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
  /** Nombre de granules mangés (étape 1 : simple compteur). */
  eaten: number;
}

export interface Food {
  id: number;
  x: number;
  y: number;
}
