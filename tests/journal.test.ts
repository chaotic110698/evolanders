import { describe, expect, it } from 'vitest';
import { catchUp } from '../src/sim/catchup';
import { absenceText, addJournal, JOURNAL_LIMIT, narrateGeneration } from '../src/sim/journal';
import { createWorld, type LogEntry } from '../src/sim/world';

const H = 3600;
const g = { speed: 80, size: 10, vision: 150 };

function entry(n: number, extra: Partial<LogEntry> = {}): LogEntry {
  return { generation: n, population: 50, births: 50, deaths: 50, rescued: false, means: g, lineages: { 0: 25, 1: 25 }, ...extra };
}

describe('journal', () => {
  it('écrit une ligne par génération rattrapée, plus un bilan d\'absence', () => {
    const w = createWorld(1);
    catchUp(w, 4 * H);
    expect(w.journal.filter((j) => j.kind === 'generation')).toHaveLength(4);
    const absence = w.journal.filter((j) => j.kind === 'absence');
    expect(absence).toHaveLength(1);
    expect(absence[0]!.text).toContain('4 générations');
  });

  it('numérote les entrées de façon strictement croissante', () => {
    const w = createWorld(1);
    catchUp(w, 10 * H);
    const ids = w.journal.map((j) => j.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('plafonne la taille du journal', () => {
    const w = createWorld(1);
    for (let i = 0; i < JOURNAL_LIMIT + 50; i++) addJournal(w, { kind: 'action', text: 'x' });
    expect(w.journal).toHaveLength(JOURNAL_LIMIT);
  });

  it('signale l\'extinction d\'une lignée', () => {
    const w = createWorld(1);
    const prev = entry(1);
    const cur = entry(2, { lineages: { 1: 50 } });
    w.history.push(prev, cur);
    narrateGeneration(w, cur, prev);
    expect(w.journal.some((j) => j.kind === 'lineage' && j.text.includes('lignée bleue') && j.text.includes('éteinte'))).toBe(true);
  });

  it('signale un changement de lignée dominante', () => {
    const w = createWorld(1);
    const prev = entry(1, { lineages: { 0: 30, 1: 20 } });
    const cur = entry(2, { lineages: { 0: 20, 1: 30 } });
    w.history.push(prev, cur);
    narrateGeneration(w, cur, prev);
    expect(w.journal.some((j) => j.text.includes('lignée orange') && j.text.includes('dominante'))).toBe(true);
  });

  it('signale une tendance de gène, sans la répéter à chaque génération', () => {
    const w = createWorld(1);
    for (let i = 1; i <= 6; i++) w.history.push(entry(i));
    const fast = entry(7, { means: { ...g, speed: g.speed * 1.15 } });
    w.history.push(fast);
    w.generation = 7;
    narrateGeneration(w, fast, w.history[5]);
    const trends = () => w.journal.filter((j) => j.kind === 'trend');
    expect(trends()).toHaveLength(1);
    expect(trends()[0]!.text).toContain('plus rapides');
    expect(trends()[0]!.text).toContain('+15 %');
    const next = entry(8, { means: { ...g, speed: g.speed * 1.16 } });
    w.history.push(next);
    w.generation = 8;
    narrateGeneration(w, next, fast);
    expect(trends()).toHaveLength(1);
  });

  it('ne signale pas une dérive minime', () => {
    const w = createWorld(1);
    for (let i = 1; i <= 6; i++) w.history.push(entry(i));
    const cur = entry(7, { means: { ...g, speed: g.speed * 1.03 } });
    w.history.push(cur);
    narrateGeneration(w, cur, w.history[5]);
    expect(w.journal.filter((j) => j.kind === 'trend')).toHaveLength(0);
  });

  it('mentionne le plafond de 24 h dans le bilan d\'absence', () => {
    const w = createWorld(1);
    const r = catchUp(w, 5 * 24 * H);
    expect(absenceText(r)).toContain('24');
    expect(absenceText(r)).toContain('seules les 24 dernières heures');
  });

  it('pas de bilan quand rien ne s\'est passé', () => {
    const w = createWorld(1);
    expect(absenceText(catchUp(w, 10))).toBe('');
    expect(w.journal).toHaveLength(0);
  });
});
