import { GENE_NAMES, type GeneName } from '../sim/genes';
import type { LogEntry } from '../sim/world';

export type Range = 'day' | 'week' | 'all';

/** Nombre de générations affichées : 1 jour, 1 semaine, ou tout l'historique conservé. */
export const RANGE_GENERATIONS: Record<Range, number> = { day: 24, week: 168, all: Number.POSITIVE_INFINITY };

export interface DetailedEntry extends LogEntry {
  means: NonNullable<LogEntry['means']>;
  lineages: NonNullable<LogEntry['lineages']>;
}

/** Entrées exploitables (les anciennes sauvegardes n'ont ni gènes moyens ni lignées), sur la plage demandée. */
export function windowOf(history: readonly LogEntry[], range: Range): DetailedEntry[] {
  const usable = history.filter((h): h is DetailedEntry => h.means !== undefined && h.lineages !== undefined);
  const n = RANGE_GENERATIONS[range];
  return Number.isFinite(n) ? usable.slice(-n) : usable;
}

export interface GeneSeries {
  generations: number[];
  /** Évolution de chaque gène moyen, en % par rapport à la première génération de la plage. */
  series: { gene: GeneName; values: number[] }[];
}

export function geneSeries(entries: readonly DetailedEntry[]): GeneSeries {
  const first = entries[0];
  return {
    generations: entries.map((e) => e.generation),
    series: GENE_NAMES.map((gene) => ({
      gene,
      values: entries.map((e) => (first ? (e.means[gene] / first.means[gene] - 1) * 100 : 0)),
    })),
  };
}

export interface LineageSeries {
  generations: number[];
  /** Effectif de chaque lignée, dans l'ordre croissant des identifiants (ordre de couleur fixe). */
  series: { lineage: number; values: number[] }[];
  totals: number[];
}

export function lineageSeries(entries: readonly DetailedEntry[]): LineageSeries {
  const ids = new Set<number>();
  for (const e of entries) for (const k of Object.keys(e.lineages)) ids.add(Number(k));
  const sorted = [...ids].sort((a, b) => a - b);
  return {
    generations: entries.map((e) => e.generation),
    series: sorted.map((lineage) => ({ lineage, values: entries.map((e) => e.lineages[lineage] ?? 0) })),
    totals: entries.map((e) => e.population),
  };
}
