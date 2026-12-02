import type { World } from '../sim/world';
import { serializeWorld, type SaveStore } from './save';

/**
 * Enregistre la partie en horodatant l'état au moment où il était réellement à jour.
 *
 * Piège évité : un onglet caché n'anime plus rien, mais ses minuteries continuent. Horodater
 * une sauvegarde « maintenant » alors que le monde est figé depuis des heures ferait perdre
 * tout ce temps au rechargement (rattrapage calculé depuis un horodatage trop récent).
 */
export class Autosaver {
  private currentAt: number;
  private saving = false;

  constructor(private store: SaveStore, private world: World, private seed: number, startAt: number) {
    this.currentAt = startAt;
  }

  /** À appeler quand le monde vient d'être mis à jour jusqu'à `wallMs`. */
  markCurrent(wallMs: number): void {
    this.currentAt = wallMs;
  }

  get lastCurrentAt(): number {
    return this.currentAt;
  }

  async save(): Promise<boolean> {
    if (this.saving) return false;
    this.saving = true;
    try {
      await this.store.save(serializeWorld(this.world, this.seed, this.currentAt));
      return true;
    } catch (e) {
      console.warn('Sauvegarde impossible', e);
      return false;
    } finally {
      this.saving = false;
    }
  }
}
