/**
 * Température de la mare, exprimée en degrés Celsius pour le joueur.
 * La simulation travaille sur une échelle de -1 (froid) à +1 (chaud), avec 0 pour la température neutre.
 */
export const NEUTRAL_CELSIUS = 20;
/** Écart en °C pour une unité de température : -1 → 12 °C, +1 → 28 °C. */
export const CELSIUS_PER_UNIT = 8;
export const MIN_CELSIUS = NEUTRAL_CELSIUS - CELSIUS_PER_UNIT;
export const MAX_CELSIUS = NEUTRAL_CELSIUS + CELSIUS_PER_UNIT;

/** Seuils de la simulation : au-delà de 0,2 les talents thermiques agissent, au-delà de 0,5 la situation est extrême. */
export const MILD_THRESHOLD = 0.2;
export const EXTREME_THRESHOLD = 0.5;

export type TemperatureZone = 'froid-intense' | 'frais' | 'tempere' | 'chaud' | 'chaleur-intense';

export function toCelsius(temperature: number): number {
  const t = Math.max(-1, Math.min(1, Number.isFinite(temperature) ? temperature : 0));
  return NEUTRAL_CELSIUS + CELSIUS_PER_UNIT * t;
}

export function fromCelsius(celsius: number): number {
  return Math.max(-1, Math.min(1, (celsius - NEUTRAL_CELSIUS) / CELSIUS_PER_UNIT));
}

export function temperatureZone(temperature: number): TemperatureZone {
  if (temperature <= -EXTREME_THRESHOLD) return 'froid-intense';
  if (temperature < -MILD_THRESHOLD) return 'frais';
  if (temperature <= MILD_THRESHOLD) return 'tempere';
  if (temperature < EXTREME_THRESHOLD) return 'chaud';
  return 'chaleur-intense';
}

export const ZONE_LABELS: Record<TemperatureZone, { name: string; effect: string }> = {
  'froid-intense': { name: 'Froid intense', effect: 'Se déplacer coûte très cher ; les grands corps résistent.' },
  frais: { name: 'Frais', effect: 'Se déplacer coûte plus cher ; les grands corps résistent mieux.' },
  tempere: { name: 'Tempérée', effect: 'Aucun effet : la mare est à sa température de confort.' },
  chaud: { name: 'Chaude', effect: 'Les grands corps souffrent ; les rapides s\'en sortent mieux.' },
  'chaleur-intense': { name: 'Chaleur intense', effect: 'Les grands corps souffrent beaucoup ; seuls les rapides tiennent.' },
};

/** Affichage français : « 20,0 °C ». */
export function formatCelsius(celsius: number): string {
  return `${celsius.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} °C`;
}

/** Tendance : la température revient vers la normale (« se normalise »), s'éloigne, ou est stable. */
export function temperatureTrend(current: number, next: number): 'stable' | 'monte' | 'descend' {
  const d = next - current;
  if (Math.abs(d) < 0.01) return 'stable';
  return d > 0 ? 'monte' : 'descend';
}

/** Index d'identification d'une expérience (4 caractères), tiré de la graine de la partie. */
export function experimentId(seed: number): string {
  let h = (Math.floor(Math.abs(seed)) ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 4);
}

/** « Jour 3 · 14 h 22 » pour un temps écoulé en secondes de simulation (le jour 1 commence à 0). */
export function formatExperimentClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const day = Math.floor(s / 86400) + 1;
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `Jour ${day} · ${String(h).padStart(2, '0')} h ${String(m).padStart(2, '0')}`;
}
