import { describe, expect, it } from 'vitest';
import { catchUp } from '../src/sim/catchup';
import { createWorld, type LogEntry } from '../src/sim/world';
import { geneSeries, lineageSeries, windowOf } from '../src/ui/chart-data';

const base = { speed: 100, size: 10, vision: 200 };
const e = (n: number, o: Partial<LogEntry> = {}): LogEntry => ({
  generation: n, population: 10, births: 10, deaths: 10, rescued: false, means: base, lineages: { 0: 6, 2: 4 }, ...o,
});

describe('données des graphiques', () => {
  it('ignore les anciennes entrées sans gènes ni lignées', () => {
    const h = [{ generation: 1, population: 5, births: 5, deaths: 5, rescued: false }, e(2), e(3)];
    expect(windowOf(h, 'all').map((x) => x.generation)).toEqual([2, 3]);
  });

  it('découpe la plage : 24 h = 24 générations, 7 j = 168', () => {
    const h = Array.from({ length: 300 }, (_, i) => e(i + 1));
    expect(windowOf(h, 'day')).toHaveLength(24);
    expect(windowOf(h, 'day')[23]!.generation).toBe(300);
    expect(windowOf(h, 'week')).toHaveLength(168);
    expect(windowOf(h, 'all')).toHaveLength(300);
    expect(windowOf(h.slice(0, 5), 'day')).toHaveLength(5);
  });

  it('exprime les gènes en % par rapport à la première génération de la plage', () => {
    const h = [e(1), e(2, { means: { speed: 110, size: 9, vision: 200 } })];
    const s = geneSeries(windowOf(h, 'all'));
    const val = (g: string) => s.series.find((x) => x.gene === g)!.values;
    expect(val('speed')).toEqual([0, 10.000000000000009]);
    expect(val('size')[1]).toBeCloseTo(-10, 5);
    expect(val('vision')).toEqual([0, 0]);
    expect(s.generations).toEqual([1, 2]);
  });

  it('gère une plage vide', () => {
    const s = geneSeries([]);
    expect(s.generations).toEqual([]);
    expect(lineageSeries([]).series).toEqual([]);
  });

  it('empile les lignées dans un ordre fixe, avec des zéros pour les absentes', () => {
    const h = [e(1), e(2, { lineages: { 2: 10 } }), e(3, { lineages: { 1: 3, 2: 7 } })];
    const s = lineageSeries(windowOf(h, 'all'));
    expect(s.series.map((x) => x.lineage)).toEqual([0, 1, 2]);
    expect(s.series[0]!.values).toEqual([6, 0, 0]);
    expect(s.series[1]!.values).toEqual([0, 0, 3]);
    expect(s.series[2]!.values).toEqual([4, 10, 7]);
  });

  it('fonctionne sur l\'historique réel d\'une partie', () => {
    const w = createWorld(2);
    catchUp(w, 20 * 3600);
    const entries = windowOf(w.history, 'all');
    expect(entries).toHaveLength(20);
    const l = lineageSeries(entries);
    for (let i = 0; i < entries.length; i++) {
      expect(l.series.reduce((sum, s) => sum + s.values[i]!, 0)).toBe(l.totals[i]);
    }
  });
});

import { spreadLabels } from '../src/ui/charts';

describe('étiquettes d\'extrémité', () => {
  it('écarte les étiquettes qui se chevauchent', () => {
    const out = spreadLabels([50, 51, 52], 14, 0, 200);
    const sorted = [...out].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]! - sorted[i - 1]!).toBeGreaterThanOrEqual(14 - 1e-9);
  });

  it('garde l\'ordre et reste dans les bornes', () => {
    const out = spreadLabels([199, 200, 198], 14, 10, 200);
    for (const v of out) {
      expect(v).toBeGreaterThanOrEqual(10);
      expect(v).toBeLessThanOrEqual(200);
    }
    expect(out[2]!).toBeLessThan(out[0]!);
    expect(out[0]!).toBeLessThan(out[1]!);
  });

  it('ne bouge pas des étiquettes déjà espacées', () => {
    expect(spreadLabels([20, 60, 100], 14, 0, 200)).toEqual([20, 60, 100]);
  });
});
