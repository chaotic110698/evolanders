import './hud.css';
import { MAX_CHARGES, PROTECTION_COST, environmentFor, rechargeSeconds, type PlayerAction, type ActionResult } from '../sim/actions';
import {
  CELSIUS_PER_UNIT, EXTREME_THRESHOLD, MAX_CELSIUS, MIN_CELSIUS, MILD_THRESHOLD, NEUTRAL_CELSIUS, ZONE_LABELS, formatCelsius,
  formatExperimentClock, temperatureZone, toCelsius,
} from '../sim/temperature';
import { lineagePreview } from '../render/creature-art';
import { CATASTROPHES, type OptionId } from '../sim/catastrophe';
import { GENE_DEFS, GENE_NAMES, geneCost, type GeneName } from '../sim/genes';
import { FAMILY_NAMES, TALENTS, TALENT_IDS, visibleTalents, type Family, type TalentId } from '../sim/talents';
import { renderChart } from './charts';
import { geneSeries, lineageSeries, windowOf, type DetailedEntry, type Range } from './chart-data';
import type { JournalEntry } from '../sim/journal';
import { lineageColor, lineageColorName, lineageLabel } from '../sim/lineage';
import { livingCreatures, type World } from '../sim/world';

/** Délai d'inactivité avant que les panneaux ne s'effacent. */
export const IDLE_MS = 4500;

export interface HudCallbacks {
  /** Exécute une action ; le résultat permet d'afficher un refus. */
  act(action: PlayerAction): ActionResult;
  /** La fiche d'une créature a été fermée par le joueur. */
  deselect(): void;
  /** Réveille le survivant du Grand Silence. */
  awaken(): void;
  /** Tranche la catastrophe en attente. */
  decide(option: OptionId): ActionResult;
  /** Marque le journal comme lu. */
  markJournalSeen(id: number): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  const { class: cls, ...rest } = props;
  if (cls) e.className = cls;
  Object.assign(e, rest);
  e.append(...children);
  return e;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')}`;
  if (m > 0) return `${m} min`;
  return `${s} s`;
}

export class Hud {
  private root = el('div', { id: 'hud' });
  private gen = el('div', { class: 'gen' });
  private effects = el('div', { class: 'effects' });
  private expId = el('span', { class: 'lab-id' });
  private clock = el('span', { class: 'lab-clock' });
  private readoutSample = el('dd');
  private readoutNext = el('dd');
  private readoutNutrients = el('dd');
  private thermo = createThermometer();
  private tempValue = el('div', { class: 'temp-value' });
  private tempZone = el('div', { class: 'temp-zone' });
  private tempHint = el('div', { class: 'temp-hint' });
  private lastTemp = Number.NaN;
  private charges = el('span', { class: 'charges' });
  private info = el('div', { class: 'info' });
  private message = el('div', { class: 'info' });
  private buttons: Record<string, HTMLButtonElement> = {};
  private picker = el('section', { id: 'lineage-picker' });
  private journal = el('section', { id: 'journal', class: 'sheet panel pinned' });
  private journalList = el('ol');
  private journalBadge = el('span', { class: 'badge' });
  private journalBtn = el('button', { id: 'journal-btn', class: 'chip', type: 'button' });
  private chartsBtn = el('button', { id: 'charts-btn', class: 'chip', type: 'button' }, 'Évolution');
  private charts = el('section', { id: 'charts', class: 'sheet panel pinned' });
  private chartsBody = el('div', { class: 'body' });
  private range: Range = 'day';
  private view: 'chart' | 'table' = 'chart';
  private chartsKey = '';
  private alert = el('section', { id: 'alert', class: 'panel pinned', role: 'alertdialog' });
  private alertKey = '';
  private codexBtn = el('button', { id: 'codex-btn', class: 'chip', type: 'button' });
  private codexCount = el('span', { class: 'badge soft' });
  private codex = el('section', { id: 'codex', class: 'sheet panel pinned' });
  private codexBody = el('div', { class: 'body' });
  private codexKey = '';
  private stasisPanel = el('section', { id: 'stasis', class: 'panel pinned', role: 'alertdialog' });
  private stasisOn = false;
  private card = el('section', { id: 'creature-card' });
  private selectedId: number | null = null;
  private cardKey = '';
  private hint = el('div', { class: 'info hint-touch' }, 'Touchez une créature pour la détailler.');
  private idleTimer = 0;
  private lastJournalId = -1;
  private seenAtOpen = 0;

  constructor(private cb: HudCallbacks, options: { experimentId?: string } = {}) {
    this.expId.textContent = `Expérience n° ${options.experimentId ?? '----'}`;
    const readouts = el(
      'dl',
      { class: 'readouts' },
      el('dt', {}, 'Échantillon'), this.readoutSample,
      el('dt', {}, 'Prochaine gén.'), this.readoutNext,
      el('dt', {}, 'Nutriments'), this.readoutNutrients,
    );
    const left = el('div', { class: 'lab-left' }, this.gen, readouts, this.effects);
    const right = el('div', { class: 'lab-right', title: 'Température de la mare' }, this.thermo.svg, this.tempValue, this.tempZone);
    const stats = el(
      'section',
      { id: 'stats', class: 'panel' },
      el('div', { class: 'lab-head' }, this.expId, this.clock),
      el('div', { class: 'lab-body' }, left, right),
      this.tempHint,
    );

    this.journalBtn.append('Journal', this.journalBadge);
    this.journalBtn.addEventListener('click', () => this.toggleJournal());
    this.chartsBtn.addEventListener('click', () => this.toggleCharts());
    this.codexBtn.append('Talents', this.codexCount);
    this.codexBtn.addEventListener('click', () => this.toggleCodex());
    this.buildCodex();
    const topbar = el('div', { id: 'topbar' }, this.codexBtn, this.chartsBtn, this.journalBtn);
    this.buildCharts();

    const mk = (key: string, label: string, title: string, action: () => void) => {
      const b = el('button', { class: 'btn', type: 'button', title }, label);
      b.addEventListener('click', action);
      this.buttons[key] = b;
      return b;
    };
    const row = el(
      'div',
      { class: 'row' },
      mk('food', 'Nourrir', '+4 % de nourriture, l\'effet diminue de moitié à chaque génération', () => this.run({ type: 'food' })),
      mk('warm', 'Réchauffer', 'Chauffe l\'eau un peu : avantage aux petits et aux rapides', () => this.run({ type: 'warm' })),
      mk('cool', 'Refroidir', 'Refroidit l\'eau un peu : avantage aux grands et aux lents', () => this.run({ type: 'cool' })),
      mk('protect', `Protéger une lignée · ${PROTECTION_COST}`, `Une lignée ne s'éteint pas pendant 3 générations (${PROTECTION_COST} actions, deux lignées au plus)`, () => this.togglePicker()),
    );
    const actions = el('section', { id: 'actions', class: 'panel' }, this.card, this.picker, row, this.info, this.hint, this.message);

    const close = el('button', { class: 'btn', type: 'button', title: 'Fermer le journal' }, 'Fermer');
    close.addEventListener('click', () => this.toggleJournal(false));
    this.journal.append(el('header', {}, el('h2', {}, 'Journal de la mare'), close), this.journalList);

    this.root.append(stats, topbar, actions, this.alert, this.stasisPanel, this.journal, this.charts, this.codex);
    document.body.append(this.root);

    // Les panneaux s'effacent après un moment sans activité ; n'importe quel geste les rappelle.
    for (const ev of ['pointermove', 'pointerdown', 'keydown', 'touchstart', 'wheel'] as const) {
      window.addEventListener(ev, () => this.wake(), { passive: true });
    }
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.toggleJournal(false);
        this.toggleCharts(false);
        this.toggleCodex(false);
        this.togglePicker(false);
      }
    });
    this.wake();
  }

  private world!: World;

  /** Sélectionne (ou désélectionne) une créature ; sa fiche s'affiche dans le panneau du bas. */
  setSelected(id: number | null): void {
    this.selectedId = id;
    this.cardKey = '';
    if (this.world) this.renderCard(this.world);
    this.wake();
  }

  private renderCard(world: World): void {
    const c = this.selectedId === null ? undefined : world.creatures.find((x) => x.id === this.selectedId);
    if (!c) {
      if (this.selectedId !== null) {
        this.selectedId = null;
        this.cb.deselect();
      }
      this.card.classList.remove('open');
      this.card.replaceChildren();
      this.hint.style.display = '';
      this.cardKey = '';
      return;
    }
    this.hint.style.display = 'none';
    const gone = c.dying !== undefined;
    const living = livingCreatures(world);
    const key = `${c.id}|${gone}|${Math.round(c.energy * 20)}|${c.eaten}|${world.generation}|${world.codex.length}|${c.talents.join(',')}|${world.stasis?.creatureId === c.id}`;
    if (key === this.cardKey) return;
    this.cardKey = key;

    const nf = (v: number, d = 1) => v.toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d });
    const close = el('button', { class: 'btn small', type: 'button', title: 'Fermer la fiche' }, 'Fermer');
    close.addEventListener('click', () => {
      this.selectedId = null;
      this.cb.deselect();
      this.renderCard(this.world);
    });
    const head = el('header', {}, lineagePreview(c.lineage, 54, 30), el('strong', {}, `Créature n° ${c.id}`), el('span', { class: 'sub' }, capitalize(lineageLabel(c.lineage))), close);
    this.card.replaceChildren(head);
    if (gone) this.card.append(el('p', { class: 'sub' }, 'Cette créature s\'est éteinte : sa descendance prend le relais.'));

    const labels: Record<GeneName, [string, string]> = { speed: ['Vitesse', ''], size: ['Taille', ''], vision: ['Vision', ''] };
    for (const g of GENE_NAMES) {
      const d = GENE_DEFS[g];
      const mean = living.length ? living.reduce((sum, x) => sum + x.genes[g], 0) / living.length : c.genes[g];
      const pos = (v: number) => `${Math.max(0, Math.min(100, ((v - d.min) / (d.max - d.min)) * 100))}%`;
      const fill = el('span', { class: 'fill' });
      fill.style.width = pos(c.genes[g]);
      const tick = el('span', { class: 'tick' });
      tick.style.left = pos(mean);
      tick.title = `Moyenne de la mare : ${nf(mean, 0)}`;
      this.card.append(
        el('div', { class: 'gene' }, el('span', { class: 'gname' }, labels[g][0]), el('span', { class: 'bar' }, fill, tick), el('span', { class: 'gval' }, `${nf(c.genes[g], 0)}`)),
      );
    }
    const { known, hiddenCount } = visibleTalents(c.talents, world.codex);
    if (known.length > 0 || hiddenCount > 0) {
      const chips = el('div', { class: 'talents' });
      for (const id of known) chips.append(talentChip(id));
      if (hiddenCount > 0) chips.append(el('span', { class: 'chip-t hidden-t', title: 'Un talent discret : il se révélera quand il agira.' }, `${hiddenCount} talent${hiddenCount > 1 ? 's' : ''} caché${hiddenCount > 1 ? 's' : ''}`));
      this.card.append(chips);
    }
    if (world.stasis?.creatureId === c.id) this.card.append(el('p', { class: 'sub' }, 'En stase : le temps est suspendu jusqu\'à son réveil.'));
    const cost = geneCost(c.genes);
    this.card.append(
      el('p', { class: 'facts' }, `Née à la génération ${c.birthGeneration} · vigueur ${Math.round(c.energy * 100)} % · ${c.eaten} ${c.eaten > 1 ? 'granules mangés' : 'granule mangé'} · coût d'entretien ${nf(cost, 2)} (référence 1,00)`),
      el('p', { class: 'sub' }, 'Le trait sur chaque barre marque la moyenne de la mare.'),
    );
    this.card.classList.add('open');
  }

  private wake(): void {
    this.root.classList.remove('idle');
    window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => {
      // Pas d'effacement tant qu'un panneau interactif est ouvert.
      if (!this.anyOpen()) this.root.classList.add('idle');
    }, IDLE_MS);
  }

  private run(action: PlayerAction): void {
    const res = this.cb.act(action);
    this.message.textContent = res.ok ? '' : res.reason;
    this.togglePicker(false);
    this.update(this.world);
  }

  private togglePicker(force?: boolean): void {
    const open = force ?? !this.picker.classList.contains('open');
    if (open) this.fillPicker();
    this.picker.classList.toggle('open', open);
  }

  private fillPicker(): void {
    const counts = new Map<number, number>();
    for (const c of livingCreatures(this.world)) counts.set(c.lineage, (counts.get(c.lineage) ?? 0) + 1);
    this.picker.replaceChildren(el('h3', {}, 'Quelle lignée protéger ?'));
    for (const [lineage, n] of [...counts].sort((a, b) => b[1] - a[1])) {
      const b = el(
        'button',
        { class: 'btn', type: 'button' },
        lineagePreview(lineage, 46, 26),
        `Lignée ${lineageColorName(lineage)}`,
        el('span', { class: 'count' }, `${n}`),
      );
      b.addEventListener('click', () => this.run({ type: 'protect', lineage }));
      this.picker.append(b);
    }
  }

  private anyOpen(): boolean {
    return [this.journal, this.charts, this.codex, this.picker].some((p) => p.classList.contains('open'));
  }

  private toggleJournal(force?: boolean): void {
    const open = force ?? !this.journal.classList.contains('open');
    if (open) {
      this.charts.classList.remove('open');
      this.codex.classList.remove('open');
    }
    this.journal.classList.toggle('open', open);
    if (open) {
      this.seenAtOpen = this.world.journalSeen;
      this.renderJournal();
      const last = this.world.journal[this.world.journal.length - 1];
      if (last) this.cb.markJournalSeen(last.id);
    }
    this.wake();
    this.update(this.world);
  }

  private toggleCharts(force?: boolean): void {
    const open = force ?? !this.charts.classList.contains('open');
    if (open) {
      this.journal.classList.remove('open');
      this.codex.classList.remove('open');
    }
    this.charts.classList.toggle('open', open);
    if (open) this.renderCharts();
    this.wake();
  }

  private buildCharts(): void {
    const close = el('button', { class: 'btn', type: 'button', title: 'Fermer' }, 'Fermer');
    close.addEventListener('click', () => this.toggleCharts(false));
    const seg = (items: [string, string][], current: () => string, set: (v: string) => void) => {
      const wrap = el('div', { class: 'seg', role: 'group' });
      for (const [value, label] of items) {
        const b = el('button', { class: 'btn', type: 'button' }, label);
        b.addEventListener('click', () => {
          set(value);
          for (const x of wrap.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
          this.renderCharts();
        });
        b.setAttribute('aria-pressed', String(value === current()));
        wrap.append(b);
      }
      return wrap;
    };
    const controls = el(
      'div',
      { class: 'controls' },
      seg([['day', '24 h'], ['week', '7 jours'], ['all', 'Tout']], () => this.range, (v) => (this.range = v as Range)),
      seg([['chart', 'Graphiques'], ['table', 'Tableau']], () => this.view, (v) => (this.view = v as 'chart' | 'table')),
    );
    this.charts.append(el('header', {}, el('h2', {}, 'Évolution de la mare'), close), controls, this.chartsBody);
    window.addEventListener('resize', () => this.charts.classList.contains('open') && this.renderCharts());
  }

  private renderCharts(): void {
    const w = this.world;
    const entries = windowOf(w.history, this.range);
    this.chartsKey = `${w.generation}|${this.range}|${this.view}`;
    this.chartsBody.replaceChildren();
    if (this.view === 'table') {
      this.chartsBody.append(renderTable(entries));
      return;
    }
    const gHost = el('div');
    const lHost = el('div');
    this.chartsBody.append(
      el('section', { class: 'chart' }, el('h3', {}, 'Gènes moyens'), el('p', { class: 'sub' }, 'Variation en % depuis le début de la période'), gHost),
      el('section', { class: 'chart' }, el('h3', {}, 'Population par lignée'), el('p', { class: 'sub' }, 'Nombre de créatures à chaque génération'), lHost),
    );
    const g = geneSeries(entries);
    const colors = ['#338ced', '#e76624', '#00a888'];
    const names: Record<string, string> = { speed: 'Vitesse', size: 'Taille', vision: 'Vision' };
    renderChart(gHost, {
      kind: 'line',
      title: 'Évolution des gènes moyens : vitesse, taille et vision, en pourcentage depuis le début de la période',
      generations: g.generations,
      series: g.series.map((q, i) => ({ key: q.gene, label: names[q.gene] ?? q.gene, color: colors[GENE_NAMES.indexOf(q.gene) % colors.length] ?? colors[i]!, values: q.values })),
      format: (v) => (Math.round(v) === 0 ? '0 %' : `${v > 0 ? '+' : '−'}${Math.abs(Math.round(v))} %`),
    });
    const l = lineageSeries(entries);
    renderChart(lHost, {
      kind: 'stacked',
      title: 'Population de chaque lignée au fil des générations',
      generations: l.generations,
      series: l.series.map((q) => ({ key: String(q.lineage), label: `Lignée ${lineageColorName(q.lineage)}`, color: lineageColor(q.lineage), values: q.values })),
      totals: l.totals,
      format: (v) => String(Math.round(v)),
      height: 170,
    });
  }

  /** Thermomètre : le mercure suit la température ; la couleur et la zone aident à se repérer. */
  private updateThermometer(temperature: number): void {
    if (temperature === this.lastTemp) return;
    const trend = Number.isNaN(this.lastTemp) ? 0 : temperature - this.lastTemp;
    this.lastTemp = temperature;
    const c = toCelsius(temperature);
    const k = Math.max(0.03, (c - MIN_CELSIUS) / (MAX_CELSIUS - MIN_CELSIUS));
    this.thermo.mercury.style.transform = `scaleY(${k})`;
    const color = mercuryColor(k);
    this.thermo.mercury.style.fill = color;
    this.thermo.bulb.style.fill = color;
    this.tempValue.textContent = formatCelsius(c);
    const zone = temperatureZone(temperature);
    const info = ZONE_LABELS[zone];
    this.tempZone.textContent = info.name;
    this.tempZone.dataset.zone = zone;
    this.tempHint.textContent = zone === 'tempere' ? '' : `${info.effect}${trend !== 0 ? (trend > 0 ? ' La température monte.' : ' La température baisse.') : ''}`;
    this.tempHint.style.display = zone === 'tempere' ? 'none' : '';
  }

  private toggleCodex(force?: boolean): void {
    const open = force ?? !this.codex.classList.contains('open');
    if (open) {
      this.journal.classList.remove('open');
      this.charts.classList.remove('open');
    }
    this.codex.classList.toggle('open', open);
    if (open) this.renderCodex();
    this.wake();
  }

  private buildCodex(): void {
    const close = el('button', { class: 'btn', type: 'button', title: 'Fermer' }, 'Fermer');
    close.addEventListener('click', () => this.toggleCodex(false));
    this.codex.append(
      el('header', {}, el('h2', {}, 'Talents découverts'), close),
      el('p', { class: 'sub' }, 'Un talent se découvre quand il est repéré dans la mare ou quand son effet joue. Les autres restent des silhouettes.'),
      this.codexBody,
    );
  }

  private renderCodex(): void {
    const w = this.world;
    this.codexKey = w.codex.join(',');
    this.codexBody.replaceChildren();
    const order: Family[] = ['survie', 'metabolisme', 'perception', 'reproduction', 'genetique', 'mythique'];
    for (const family of order) {
      const ids = TALENT_IDS.filter((t) => TALENTS[t].family === family);
      const section = el('section', { class: 'codex-family' }, el('h3', {}, FAMILY_NAMES[family]));
      for (const id of ids) {
        const t = TALENTS[id];
        const found = w.codex.includes(id);
        const row = el('div', { class: `codex-row${found ? '' : ' unknown'}` });
        row.append(
          familyDot(t.family),
          el('div', { class: 'codex-text' },
            el('strong', {}, found ? t.name : '???'),
            el('span', { class: 'sub' }, ` · ${t.rarity}${found ? ` · ${t.visibility === 'visible' ? 'visible' : t.visibility === 'discret' ? 'discret' : 'latent'}` : ''}`),
            found
              ? el('p', {}, `${t.effect} ${t.drawback}${t.visibility === 'visible' ? '' : ` Se révèle : ${t.reveal.charAt(0).toLowerCase()}${t.reveal.slice(1)}`}`)
              : el('p', { class: 'sub' }, 'Pas encore découvert.'),
          ),
        );
        section.append(row);
      }
      this.codexBody.append(section);
    }
  }

  private renderStasis(world: World): void {
    const on = world.stasis !== null;
    if (on === this.stasisOn) return;
    this.stasisOn = on;
    this.stasisPanel.classList.toggle('open', on);
    this.stasisPanel.replaceChildren();
    if (!on) return;
    const btn = el('button', { class: 'btn primary', type: 'button' }, 'Réveiller');
    btn.addEventListener('click', () => {
      this.cb.awaken();
      this.update(this.world);
    });
    this.stasisPanel.append(
      el('span', { class: 'status ember' }, 'Grand Silence'),
      el('h3', {}, 'Une seule créature a survécu'),
      el('p', {}, 'Elle dort, immobile, au centre de la mare. Le temps est suspendu : rien ne bouge, rien ne se perd, tant que vous ne l\'avez pas réveillée.'),
      btn,
    );
    this.wake();
  }

  private renderAlert(world: World): void {
    const pending = world.stasis ? null : world.catastrophe;
    const key = pending ? `${pending.kind}|${world.player.charges}` : '';
    if (key === this.alertKey) return;
    this.alertKey = key;
    this.alert.classList.toggle('open', !!pending);
    this.alert.replaceChildren();
    if (!pending) return;
    const def = CATASTROPHES[pending.kind];
    const err = el('div', { class: 'err', role: 'status' });
    const status = el('span', { class: 'status' });
    status.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 1 21h22L12 2z" fill="currentColor"/><path d="M12 9v5m0 3v.5" stroke="#0b1d26" stroke-width="2" stroke-linecap="round"/></svg>';
    status.append('Catastrophe annoncée');
    this.alert.append(status, el('h3', {}, def.name), el('p', {}, `${def.announce} Elle ne frappera qu'après votre décision.`));
    for (const o of def.options) {
      const b = el('button', { class: 'btn', type: 'button' }, o.cost > 0 ? `${o.label} · ${o.cost} actions` : o.label);
      b.disabled = o.cost > world.player.charges;
      b.addEventListener('click', () => {
        const res = this.cb.decide(o.id);
        if (!res.ok) err.textContent = res.reason;
        this.update(this.world);
      });
      this.alert.append(el('div', { class: 'opt' }, b, el('span', { class: 'hint' }, o.cost > world.player.charges ? 'Aucune action disponible pour le moment.' : o.hint)));
    }
    this.alert.append(err);
    // Une décision attendue doit se voir : on rappelle l'interface.
    this.wake();
  }

  private renderJournal(): void {
    const w = this.world;
    this.journalList.replaceChildren();
    if (w.journal.length === 0) {
      this.journalList.append(el('li', { class: 'empty' }, 'Rien à signaler pour l\'instant. La première génération arrive dans un moment.'));
      return;
    }
    const items: JournalEntry[] = [...w.journal].reverse();
    for (const j of items) {
      this.journalList.append(
        el('li', { class: `k-${j.kind}${j.id > this.seenAtOpen ? ' fresh' : ''}` }, el('span', { class: 'meta' }, `Génération ${j.generation}`), j.text),
      );
    }
  }

  /** Met à jour les textes ; à appeler environ une fois par seconde et après chaque action. */
  update(world: World): void {
    this.world = world;
    const living = livingCreatures(world).length;
    this.gen.textContent = `Génération ${world.generation}`;
    this.clock.textContent = formatExperimentClock(world.time);
    this.readoutSample.textContent = `${living} ${living > 1 ? 'individus' : 'individu'}`;
    this.readoutNext.textContent = world.stasis ? 'suspendue' : formatDuration(world.generationSeconds - world.generationTime);
    const nutrients = environmentFor(world).foodSupply / world.env.foodSupply;
    this.readoutNutrients.textContent = `${Math.round(nutrients * 100)} %`;
    this.readoutNutrients.className = nutrients > 1.005 ? 'up' : nutrients < 0.995 ? 'down' : '';
    this.updateThermometer(world.effects.temperature);

    const e = world.effects;
    const lines: string[] = [];
    if (e.foodBoost > 0) lines.push(`Nourriture +${Math.round(e.foodBoost * 100)} %`);
    if (e.foodShockLeft > 0) lines.push(`Sécheresse · ${e.foodShockLeft} gén.`);
    if (e.epidemicLeft > 0) lines.push(`Épidémie · ${e.epidemicLeft} gén.`);
    if (Math.abs(e.temperature) >= 0.05) lines.push(e.temperature > 0 ? 'Eau réchauffée' : 'Eau refroidie');
    for (const p of e.protections) lines.push(`${capitalize(lineageLabel(p.lineage))} protégée · ${p.left} gén.`);
    this.effects.replaceChildren(...lines.map((l) => el('div', {}, l)));

    const p = world.player;
    this.charges.textContent = `${p.charges} / ${MAX_CHARGES}`;
    this.info.replaceChildren('Actions ', this.charges);
    if (world.stasis) this.info.append(' · suspendues pendant la stase');
    if (p.charges < MAX_CHARGES) {
      this.info.append(` · prochaine dans ${formatDuration(rechargeSeconds(world) - p.chargeTimer)}`);
    }
    for (const [key, b] of Object.entries(this.buttons)) b.disabled = world.stasis !== null || p.charges < (key === 'protect' ? PROTECTION_COST : 1);

    this.renderStasis(world);
    this.renderAlert(world);
    this.renderCard(world);
    this.codexCount.textContent = `${world.codex.length}/${TALENT_IDS.length}`;
    if (this.codex.classList.contains('open') && this.codexKey !== world.codex.join(',')) this.renderCodex();
    if (this.charts.classList.contains('open') && this.chartsKey !== `${world.generation}|${this.range}|${this.view}`) this.renderCharts();

    const unread = world.journal.filter((j) => j.id > world.journalSeen).length;
    this.journalBadge.textContent = String(unread);
    this.journalBadge.style.display = unread > 0 ? '' : 'none';

    const last = world.journal[world.journal.length - 1]?.id ?? 0;
    if (last !== this.lastJournalId) {
      this.lastJournalId = last;
      if (this.journal.classList.contains('open')) {
        this.renderJournal();
        if (last) this.cb.markJournalSeen(last);
      }
    }
  }
}

/** Couleur du mercure : bleu quand il fait froid, vert à la température de confort, rouge quand il fait chaud. */
function mercuryColor(k: number): string {
  const hue = 215 - 215 * k * 0.97;
  return `hsl(${Math.round(hue)} 75% 55%)`;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** Thermomètre de laboratoire : tube gradué de 12 à 28 °C, zones de confort et d'extrême teintées. */
function createThermometer(): { svg: SVGSVGElement; mercury: SVGElement; bulb: SVGElement } {
  const top = 8;
  const bottom = 112;
  const y = (c: number) => bottom - ((c - MIN_CELSIUS) / (MAX_CELSIUS - MIN_CELSIUS)) * (bottom - top);
  const svg = svgEl('svg', { viewBox: '0 0 58 150', width: 58, height: 150, role: 'img', 'aria-label': 'Thermomètre de la mare' }) as SVGSVGElement;
  svg.classList.add('thermo');
  const band = (c1: number, c2: number, cls: string) =>
    svg.append(svgEl('rect', { x: 15, y: y(c2), width: 20, height: y(c1) - y(c2), class: `band ${cls}` }));
  const cold = NEUTRAL_CELSIUS - EXTREME_THRESHOLD * CELSIUS_PER_UNIT;
  const hot = NEUTRAL_CELSIUS + EXTREME_THRESHOLD * CELSIUS_PER_UNIT;
  const mildLow = NEUTRAL_CELSIUS - MILD_THRESHOLD * CELSIUS_PER_UNIT;
  const mildHigh = NEUTRAL_CELSIUS + MILD_THRESHOLD * CELSIUS_PER_UNIT;
  band(MIN_CELSIUS, cold, 'cold');
  band(mildLow, mildHigh, 'calm');
  band(hot, MAX_CELSIUS, 'hot');
  svg.append(svgEl('rect', { x: 20, y: top, width: 10, height: bottom - top + 6, rx: 5, class: 'tube' }));
  const mercury = svgEl('rect', { x: 22.5, y: top, width: 5, height: bottom - top + 12, rx: 2.5, class: 'mercury' });
  svg.append(mercury);
  const bulb = svgEl('circle', { cx: 25, cy: 124, r: 13, class: 'bulb' });
  svg.append(bulb);
  for (let c = MIN_CELSIUS; c <= MAX_CELSIUS; c += 2) {
    const major = (c - MIN_CELSIUS) % 4 === 0;
    svg.append(svgEl('line', { x1: 32, x2: major ? 39 : 36, y1: y(c), y2: y(c), class: major ? 'tick major' : 'tick' }));
    if (major) {
      const t = svgEl('text', { x: 42, y: y(c) + 3, class: 'tick-label' });
      t.textContent = String(c);
      svg.append(t);
    }
  }
  return { svg, mercury, bulb };
}

const FAMILY_COLORS: Record<Family, string> = {
  survie: '#0aac23',
  metabolisme: '#d28e05',
  perception: '#338ced',
  reproduction: '#e24d8b',
  genetique: '#9887ef',
  mythique: '#eb6263',
};

function familyDot(family: Family): HTMLSpanElement {
  const d = el('span', { class: 'dot' });
  d.style.background = FAMILY_COLORS[family];
  return d;
}

function talentChip(id: TalentId): HTMLSpanElement {
  const t = TALENTS[id];
  const chip = el('span', { class: 'chip-t', title: `${t.effect} ${t.drawback}` });
  chip.append(familyDot(t.family), t.name);
  return chip;
}

function renderTable(entries: readonly DetailedEntry[]): HTMLElement {
  const table = el('table');
  table.append(el('caption', {}, `Gènes moyens et population, de la plus récente à la plus ancienne (${Math.min(entries.length, 60)} lignes)`));
  const head = el('tr');
  for (const t of ['Gén.', 'Population', 'Vitesse', 'Taille', 'Vision']) head.append(el('th', { scope: 'col' }, t));
  table.append(el('thead', {}, head));
  const body = el('tbody');
  for (const e of [...entries].reverse().slice(0, 60)) {
    const r = el('tr');
    for (const v of [e.generation, e.population, e.means.speed.toFixed(1), e.means.size.toFixed(1), e.means.vision.toFixed(1)]) r.append(el('td', {}, String(v)));
    body.append(r);
  }
  table.append(body);
  if (entries.length === 0) return el('p', { class: 'chart-empty' }, 'Aucune génération enregistrée pour l\'instant.');
  return table;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
