import { GENE_NAMES, type GeneName } from './genes';
import { lineageLabel } from './lineage';
import type { CatchUpReport } from './catchup';
import type { LogEntry, World } from './world';

export type JournalKind = 'generation' | 'lineage' | 'trend' | 'action' | 'rescue' | 'absence' | 'catastrophe' | 'talent' | 'phoenix' | 'silence';

export interface JournalEntry {
  id: number;
  /** Génération en cours quand l'événement s'est produit. */
  generation: number;
  kind: JournalKind;
  text: string;
  gene?: GeneName;
  /** Pour fusionner des actions répétées dans une même génération. */
  key?: string;
  count?: number;
}

export const JOURNAL_LIMIT = 300;
/** Fenêtre (en générations) sur laquelle on mesure une tendance, et écart minimal pour la signaler. */
export const TREND_WINDOW = 5;
export const TREND_THRESHOLD = 0.08;

export function addJournal(world: World, entry: Omit<JournalEntry, 'id' | 'generation'>): void {
  world.journal.push({ id: world.nextJournalId++, generation: world.generation, ...entry });
  if (world.journal.length > JOURNAL_LIMIT) world.journal.splice(0, world.journal.length - JOURNAL_LIMIT);
}

const TREND_WORDS: Record<GeneName, [up: string, down: string]> = {
  speed: ['plus rapides', 'plus lentes'],
  size: ['plus grosses', 'plus petites'],
  vision: ['voient plus loin', 'voient moins loin'],
};

function dominant(counts: Record<number, number> | undefined): number | null {
  if (!counts) return null;
  let best: number | null = null;
  let max = 0;
  for (const [k, v] of Object.entries(counts)) {
    if (v > max) {
      max = v;
      best = Number(k);
    }
  }
  return best;
}

/**
 * Raconte une génération qui vient de se terminer. `history` contient déjà `entry` en dernier.
 * Pure vis-à-vis de la simulation : n'écrit que dans le journal.
 */
export function narrateGeneration(world: World, entry: LogEntry, previous: LogEntry | undefined): void {
  addJournal(world, {
    kind: 'generation',
    text: `Génération ${entry.generation} : ${entry.births} naissances${previous ? ` (précédente : ${entry.deaths})` : ''}. Population : ${entry.population}.`,
  });

  if (entry.rescued) {
    addJournal(world, { kind: 'rescue', text: 'La mare a frôlé l\'extinction : les mieux nourries ont repeuplé de justesse.' });
  }

  // Lignées éteintes / nouvelle lignée dominante.
  if (previous?.lineages && entry.lineages) {
    for (const k of Object.keys(previous.lineages)) {
      const l = Number(k);
      if ((previous.lineages[l] ?? 0) > 0 && (entry.lineages[l] ?? 0) === 0) {
        addJournal(world, { kind: 'lineage', text: `${capitalize(lineageLabel(l))} s'est éteinte.` });
      }
    }
    const before = dominant(previous.lineages);
    const after = dominant(entry.lineages);
    if (after !== null && before !== null && after !== before) {
      const share = Math.round(((entry.lineages[after] ?? 0) / Math.max(1, entry.population)) * 100);
      addJournal(world, { kind: 'lineage', text: `${capitalize(lineageLabel(after))} devient dominante (${share} % de la population).` });
    }
  }

  // Tendances : un gène moyen qui a bougé nettement depuis TREND_WINDOW générations.
  const base = world.history[world.history.length - 1 - TREND_WINDOW];
  if (base?.means && entry.means) {
    for (const g of GENE_NAMES) {
      const change = entry.means[g] / base.means[g] - 1;
      if (Math.abs(change) < TREND_THRESHOLD) continue;
      const lastTrend = [...world.journal].reverse().find((j) => j.kind === 'trend' && j.gene === g);
      if (lastTrend && entry.generation - lastTrend.generation < TREND_WINDOW) continue;
      const words = TREND_WORDS[g][change > 0 ? 0 : 1];
      const pct = Math.round(Math.abs(change) * 100);
      addJournal(world, {
        kind: 'trend',
        gene: g,
        text: `Les créatures sont devenues ${words} (${change > 0 ? '+' : '−'}${pct} % en ${TREND_WINDOW} générations).`,
      });
    }
  }
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}

/** Bilan d'une absence, pour le journal et le message d'accueil. Chaîne vide si rien ne s'est passé. */
export function absenceText(r: CatchUpReport): string {
  if (r.generations === 0) return '';
  const base = r.silence
    ? `Pendant votre absence : ${plural(r.generations, 'génération', 'générations')}… puis le silence. Une seule créature a survécu.`
    : `Pendant votre absence : ${plural(r.generations, 'génération', 'générations')}, population ${r.populationBefore} → ${r.populationAfter}.`;
  return r.capped ? `${base} L'absence dépasse 24 h : seules les 24 dernières heures sont comptées.` : base;
}
