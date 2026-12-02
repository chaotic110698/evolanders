/**
 * Découpe le temps réel en « pas de simulation » ou en « absence ».
 *
 * Avant : tout écart inférieur à 30 s entre deux images était perdu (onglet passé en
 * arrière-plan quelques secondes, image bloquée…), donc le jeu prenait du retard sur
 * l'heure réelle. Désormais, dès qu'un écart dépasse `awayMs`, on le rattrape exactement.
 */
export const AWAY_MS = 1000;

export type Tick =
  /** Avancer la simulation de ce nombre de secondes (déjà multiplié par la vitesse de dev). */
  | { kind: 'steps'; seconds: number }
  /** L'écran n'a pas été rafraîchi pendant ce temps : on le rattrape statistiquement. */
  | { kind: 'away'; seconds: number };

export class FrameClock {
  private lastPerf: number;
  private lastWall: number;

  constructor(perfNow: number, wallNow: number, private awayMs = AWAY_MS) {
    this.lastPerf = perfNow;
    this.lastWall = wallNow;
  }

  tick(perfNow: number, wallNow: number, speed = 1): Tick {
    const perfGap = Math.max(0, perfNow - this.lastPerf);
    const wallGap = wallNow - this.lastWall;
    this.lastPerf = perfNow;
    this.lastWall = wallNow;
    // Les horloges peuvent diverger (veille, réglage de l'heure) : on retient le plus grand écart plausible,
    // sans jamais reculer si l'heure a été déréglée vers le passé.
    const gap = wallGap > 0 ? Math.max(perfGap, wallGap) : perfGap;
    if (gap > this.awayMs) return { kind: 'away', seconds: gap / 1000 };
    return { kind: 'steps', seconds: (perfGap / 1000) * speed };
  }
}
