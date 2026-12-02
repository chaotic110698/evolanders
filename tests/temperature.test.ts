import { describe, expect, it } from 'vitest';
import {
  EXTREME_THRESHOLD, MAX_CELSIUS, MILD_THRESHOLD, MIN_CELSIUS, NEUTRAL_CELSIUS, ZONE_LABELS, experimentId, formatCelsius,
  formatExperimentClock, fromCelsius, temperatureTrend, temperatureZone, toCelsius,
} from '../src/sim/temperature';

describe('température en degrés', () => {
  it('0 vaut 20 °C, les extrêmes 12 et 28 °C', () => {
    expect(toCelsius(0)).toBe(NEUTRAL_CELSIUS);
    expect(toCelsius(-1)).toBe(MIN_CELSIUS);
    expect(toCelsius(1)).toBe(MAX_CELSIUS);
    expect(MIN_CELSIUS).toBe(12);
    expect(MAX_CELSIUS).toBe(28);
  });

  it('est bornée et tolère les valeurs invalides', () => {
    expect(toCelsius(5)).toBe(28);
    expect(toCelsius(-9)).toBe(12);
    expect(toCelsius(Number.NaN)).toBe(20);
  });

  it('la conversion inverse retrouve la valeur', () => {
    for (const t of [-1, -0.6, -0.2, 0, 0.3, 0.75, 1]) expect(fromCelsius(toCelsius(t))).toBeCloseTo(t, 10);
  });

  it('les zones suivent les seuils de la simulation (talents thermiques à 0,2, extrême à 0,5)', () => {
    expect(temperatureZone(0)).toBe('tempere');
    expect(temperatureZone(MILD_THRESHOLD)).toBe('tempere');
    expect(temperatureZone(MILD_THRESHOLD + 0.01)).toBe('chaud');
    expect(temperatureZone(-MILD_THRESHOLD - 0.01)).toBe('frais');
    expect(temperatureZone(EXTREME_THRESHOLD)).toBe('chaleur-intense');
    expect(temperatureZone(-EXTREME_THRESHOLD)).toBe('froid-intense');
    expect(temperatureZone(0.4)).toBe('chaud');
    expect(temperatureZone(-0.4)).toBe('frais');
  });

  it('chaque zone a un nom et un effet', () => {
    for (const z of Object.values(ZONE_LABELS)) {
      expect(z.name.length).toBeGreaterThan(3);
      expect(z.effect.length).toBeGreaterThan(10);
    }
  });

  it('affiche en français avec une décimale', () => {
    expect(formatCelsius(20)).toBe('20,0 °C');
    expect(formatCelsius(23.46)).toBe('23,5 °C');
  });

  it('indique la tendance', () => {
    expect(temperatureTrend(0.5, 0.35)).toBe('descend');
    expect(temperatureTrend(-0.5, -0.35)).toBe('monte');
    expect(temperatureTrend(0.3, 0.305)).toBe('stable');
  });
});

describe('expérience', () => {
  it('un identifiant de 4 caractères, stable et différent selon la graine', () => {
    expect(experimentId(42)).toMatch(/^[0-9A-F]{4}$/);
    expect(experimentId(42)).toBe(experimentId(42));
    const ids = new Set(Array.from({ length: 200 }, (_, i) => experimentId(i + 1)));
    expect(ids.size).toBeGreaterThan(190);
  });

  it('formate l\'horloge de l\'expérience', () => {
    expect(formatExperimentClock(0)).toBe('Jour 1 · 00 h 00');
    expect(formatExperimentClock(3600 * 14 + 60 * 22)).toBe('Jour 1 · 14 h 22');
    expect(formatExperimentClock(86400 * 2 + 3600 * 6 + 5)).toBe('Jour 3 · 06 h 00');
    expect(formatExperimentClock(-50)).toBe('Jour 1 · 00 h 00');
  });
});
