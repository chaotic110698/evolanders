/** Graphiques SVG sans dépendance : lignes (indexées) et aires empilées, avec survol au clavier et au doigt. */

const NS = 'http://www.w3.org/2000/svg';
const SURFACE = '#0f2a35';

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
}

interface Base {
  generations: number[];
  series: ChartSeries[];
  /** Mise en forme d'une valeur (axe, étiquette, infobulle). */
  format: (v: number) => string;
  /** Texte alternatif décrivant le graphique. */
  title: string;
  height?: number;
}

export interface LineChartSpec extends Base {
  kind: 'line';
}
export interface StackedChartSpec extends Base {
  kind: 'stacked';
  /** Total affiché dans l'infobulle. */
  totals: number[];
}
export type ChartSpec = LineChartSpec | StackedChartSpec;

function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

function h(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Ordonnées d'étiquettes d'extrémité : écartées d'au moins `gap` pixels, sans sortir de [top, bottom]. */
export function spreadLabels(ys: number[], gap: number, top: number, bottom: number): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  const out = order.map((o) => Math.max(top, Math.min(bottom, o.y)));
  for (let k = 1; k < out.length; k++) out[k] = Math.max(out[k]!, out[k - 1]! + gap);
  // Si le bas déborde, on remonte la pile depuis la dernière étiquette.
  for (let k = out.length - 1; k >= 0; k--) out[k] = Math.min(out[k]!, bottom - (out.length - 1 - k) * gap);
  const result = new Array<number>(ys.length);
  order.forEach((o, k) => (result[o.i] = out[k]!));
  return result;
}

export function renderChart(host: HTMLElement, spec: ChartSpec): void {
  host.replaceChildren();
  const n = spec.generations.length;
  if (n < 2 || spec.series.length === 0) {
    host.append(h('p', 'chart-empty', 'Pas encore assez de générations pour tracer une courbe.'));
    return;
  }

  // Légende : toujours présente dès deux séries.
  if (spec.series.length > 1 || spec.kind === 'stacked') {
    const legend = h('ul', 'legend');
    for (const ser of spec.series) {
      const li = h('li');
      const key = h('span', spec.kind === 'line' ? 'key-line' : 'key-box');
      key.style.background = ser.color;
      li.append(key, ser.label);
      legend.append(li);
    }
    host.append(legend);
  }

  const W = Math.max(240, host.clientWidth || 320);
  const H = spec.height ?? 150;
  const m = { l: 40, r: spec.kind === 'line' ? 52 : 8, t: 8, b: 20 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  const x = (i: number) => m.l + (i * pw) / (n - 1);

  // Échelle verticale.
  let lo: number;
  let hi: number;
  let ticks: number[];
  if (spec.kind === 'line') {
    const all = spec.series.flatMap((q) => q.values);
    hi = Math.max(...all, 0);
    lo = Math.min(...all, 0);
    const pad = Math.max(2, (hi - lo) * 0.12);
    hi += pad;
    lo -= pad;
    ticks = [Math.round(hi), 0, Math.round(lo)].filter((t, i, a) => a.indexOf(t) === i);
  } else {
    lo = 0;
    hi = Math.max(10, Math.ceil(Math.max(...spec.totals) / 10) * 10);
    ticks = [0, hi / 2, hi];
  }
  const y = (v: number) => m.t + ph - ((v - lo) / (hi - lo)) * ph;

  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': spec.title });
  svg.classList.add('chart-svg');

  for (const t of ticks) {
    svg.append(s('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), class: t === 0 && spec.kind === 'line' ? 'grid zero' : 'grid' }));
    const label = s('text', { x: m.l - 6, y: y(t) + 4, class: 'axis', 'text-anchor': 'end' });
    label.textContent = spec.format(t);
    svg.append(label);
  }
  const g0 = s('text', { x: m.l, y: H - 5, class: 'axis' });
  g0.textContent = `Gén. ${spec.generations[0]}`;
  const g1 = s('text', { x: W - m.r, y: H - 5, class: 'axis', 'text-anchor': 'end' });
  g1.textContent = `Gén. ${spec.generations[n - 1]}`;
  svg.append(g0, g1);

  if (spec.kind === 'line') {
    for (const ser of spec.series) {
      const d = ser.values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
      svg.append(s('path', { d, fill: 'none', stroke: ser.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    }
    // Étiquettes d'extrémité (valeur seulement ; l'identité vient de la légende et du point coloré).
    const ends = spec.series.map((q) => y(q.values[n - 1]!));
    const placed = spreadLabels(ends, 14, m.t + 8, H - m.b - 2);
    spec.series.forEach((ser, k) => {
      svg.append(s('circle', { cx: x(n - 1), cy: ends[k]!, r: 4, fill: ser.color, stroke: SURFACE, 'stroke-width': 2 }));
      const t = s('text', { x: x(n - 1) + 9, y: placed[k]! + 4, class: 'endlabel' });
      t.textContent = spec.format(ser.values[n - 1]!);
      svg.append(t);
    });
  } else {
    const cum = new Array<number>(n).fill(0);
    for (const ser of spec.series) {
      const below = cum.slice();
      for (let i = 0; i < n; i++) cum[i] = cum[i]! + ser.values[i]!;
      const top = cum.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
      const bottom = below.map((_, i) => `L${x(n - 1 - i).toFixed(1)} ${y(below[n - 1 - i]!).toFixed(1)}`).join(' ');
      svg.append(s('path', { d: `${top} ${bottom} Z`, fill: ser.color, 'fill-opacity': 0.9, stroke: SURFACE, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    }
  }

  // Survol : réticule vertical qui s'accroche à la génération la plus proche, infobulle unique.
  const cross = s('line', { y1: m.t, y2: m.t + ph, class: 'cross', visibility: 'hidden' });
  svg.append(cross);
  const dots = spec.kind === 'line' ? spec.series.map((ser) => svg.appendChild(s('circle', { r: 4, fill: ser.color, stroke: SURFACE, 'stroke-width': 2, visibility: 'hidden' }))) : [];
  const hit = s('rect', { x: m.l - 6, y: 0, width: pw + 12, height: H, fill: 'transparent' });
  svg.append(hit);

  const wrap = h('div', 'chart-wrap');
  wrap.tabIndex = 0;
  const tip = h('div', 'tip');
  tip.hidden = true;
  wrap.append(svg, tip);
  host.append(wrap);

  let current = n - 1;
  const show = (i: number) => {
    current = Math.max(0, Math.min(n - 1, i));
    const cx = x(current);
    cross.setAttribute('x1', String(cx));
    cross.setAttribute('x2', String(cx));
    cross.setAttribute('visibility', 'visible');
    if (spec.kind === 'line') {
      spec.series.forEach((ser, k) => {
        const d = dots[k]!;
        d.setAttribute('cx', String(cx));
        d.setAttribute('cy', String(y(ser.values[current]!)));
        d.setAttribute('visibility', 'visible');
      });
    }
    tip.replaceChildren(h('div', 'tip-title', `Génération ${spec.generations[current]}`));
    const rows = spec.kind === 'stacked' ? [...spec.series].reverse() : spec.series;
    for (const ser of rows) {
      const row = h('div', 'tip-row');
      const key = h('span', spec.kind === 'line' ? 'key-line' : 'key-box');
      key.style.background = ser.color;
      row.append(key, h('strong', undefined, spec.format(ser.values[current]!)), h('span', 'tip-name', ser.label));
      tip.append(row);
    }
    if (spec.kind === 'stacked') tip.append(h('div', 'tip-total', `Total : ${spec.totals[current]}`));
    tip.hidden = false;
    // Infobulle à gauche ou à droite du réticule selon la place.
    const right = cx < W / 2;
    tip.style.left = right ? `${Math.min(cx + 10, W - 150)}px` : `${Math.max(cx - 10 - tip.offsetWidth, 0)}px`;
    tip.style.top = `${m.t}px`;
  };
  const hide = () => {
    cross.setAttribute('visibility', 'hidden');
    dots.forEach((d) => d.setAttribute('visibility', 'hidden'));
    tip.hidden = true;
  };
  const fromPointer = (ev: PointerEvent) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    show(Math.round(((px - m.l) / pw) * (n - 1)));
  };
  hit.addEventListener('pointermove', fromPointer);
  hit.addEventListener('pointerdown', fromPointer);
  hit.addEventListener('pointerleave', hide);
  wrap.addEventListener('focus', () => show(current));
  wrap.addEventListener('blur', hide);
  wrap.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowLeft') show(current - 1);
    else if (ev.key === 'ArrowRight') show(current + 1);
    else return;
    ev.preventDefault();
  });
}
