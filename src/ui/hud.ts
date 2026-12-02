import './hud.css';
import { MAX_CHARGES, rechargeSeconds, type PlayerAction, type ActionResult } from '../sim/actions';
import type { JournalEntry } from '../sim/journal';
import { lineageColorName, lineageHue, lineageLabel } from '../sim/lineage';
import { livingCreatures, type World } from '../sim/world';

/** Délai d'inactivité avant que les panneaux ne s'effacent. */
export const IDLE_MS = 4500;

export interface HudCallbacks {
  /** Exécute une action ; le résultat permet d'afficher un refus. */
  act(action: PlayerAction): ActionResult;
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
  private sub = el('div', { class: 'sub' });
  private effects = el('div', { class: 'effects' });
  private charges = el('span', { class: 'charges' });
  private info = el('div', { class: 'info' });
  private message = el('div', { class: 'info' });
  private buttons: Record<string, HTMLButtonElement> = {};
  private picker = el('section', { id: 'lineage-picker' });
  private journal = el('section', { id: 'journal', class: 'panel pinned' });
  private journalList = el('ol');
  private journalBadge = el('span', { class: 'badge' });
  private journalBtn = el('button', { id: 'journal-btn', class: 'panel', type: 'button' });
  private idleTimer = 0;
  private lastJournalId = -1;
  private seenAtOpen = 0;

  constructor(private cb: HudCallbacks) {
    const stats = el('section', { id: 'stats', class: 'panel' }, this.gen, this.sub, this.effects);

    this.journalBtn.append('Journal', this.journalBadge);
    this.journalBtn.addEventListener('click', () => this.toggleJournal());

    const mk = (key: string, label: string, title: string, action: () => void) => {
      const b = el('button', { class: 'btn', type: 'button', title }, label);
      b.addEventListener('click', action);
      this.buttons[key] = b;
      return b;
    };
    const row = el(
      'div',
      { class: 'row' },
      mk('food', 'Nourrir', 'Nourriture abondante pendant quelques générations', () => this.run({ type: 'food' })),
      mk('warm', 'Réchauffer', 'Avantage aux petits et aux rapides, pénalise les grands', () => this.run({ type: 'warm' })),
      mk('cool', 'Refroidir', 'Avantage aux grands et aux lents, pénalise les rapides', () => this.run({ type: 'cool' })),
      mk('protect', 'Protéger une lignée', 'Une lignée ne s\'éteint pas pendant quelques générations', () => this.togglePicker()),
    );
    const actions = el('section', { id: 'actions', class: 'panel' }, this.picker, row, this.info, this.message);

    const close = el('button', { class: 'btn', type: 'button', title: 'Fermer le journal' }, 'Fermer');
    close.addEventListener('click', () => this.toggleJournal(false));
    this.journal.append(el('header', {}, el('h2', {}, 'Journal de la mare'), close), this.journalList);

    this.root.append(stats, this.journalBtn, actions, this.journal);
    document.body.append(this.root);

    // Les panneaux s'effacent après un moment sans activité ; n'importe quel geste les rappelle.
    for (const ev of ['pointermove', 'pointerdown', 'keydown', 'touchstart', 'wheel'] as const) {
      window.addEventListener(ev, () => this.wake(), { passive: true });
    }
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.toggleJournal(false);
        this.togglePicker(false);
      }
    });
    this.wake();
  }

  private world!: World;

  private wake(): void {
    this.root.classList.remove('idle');
    window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => {
      // Pas d'effacement tant qu'un panneau interactif est ouvert.
      if (!this.journal.classList.contains('open') && !this.picker.classList.contains('open')) this.root.classList.add('idle');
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
        dot(lineage),
        `Lignée ${lineageColorName(lineage)}`,
        el('span', { class: 'count' }, `${n}`),
      );
      b.addEventListener('click', () => this.run({ type: 'protect', lineage }));
      this.picker.append(b);
    }
  }

  private toggleJournal(force?: boolean): void {
    const open = force ?? !this.journal.classList.contains('open');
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
    this.sub.textContent = `${living} créatures · prochaine dans ${formatDuration(world.generationSeconds - world.generationTime)}`;

    const e = world.effects;
    const lines: string[] = [];
    if (e.foodBoostLeft > 0) lines.push(`Nourriture abondante · ${e.foodBoostLeft} gén.`);
    if (Math.abs(e.temperature) >= 0.05) lines.push(e.temperature > 0 ? 'Eau réchauffée' : 'Eau refroidie');
    if (e.protectionLeft > 0 && e.protectedLineage !== null) lines.push(`${capitalize(lineageLabel(e.protectedLineage))} protégée · ${e.protectionLeft} gén.`);
    this.effects.replaceChildren(...lines.map((l) => el('div', {}, l)));

    const p = world.player;
    this.charges.textContent = '●'.repeat(p.charges) + '○'.repeat(MAX_CHARGES - p.charges);
    this.info.replaceChildren('Actions ', this.charges);
    if (p.charges < MAX_CHARGES) {
      this.info.append(` · prochaine dans ${formatDuration(rechargeSeconds(world) - p.chargeTimer)}`);
    }
    for (const b of Object.values(this.buttons)) b.disabled = p.charges < 1;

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

function dot(lineage: number): HTMLSpanElement {
  const d = el('span', { class: 'dot' });
  d.style.background = `hsl(${lineageHue(lineage)} 70% 62%)`;
  return d;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
