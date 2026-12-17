// The pieces every section draws with: parts (a card with a title, an optional note and a
// table view), stat tiles, ranked bar lists, funnels, heat grids, plain tables, and Chart.js
// line and bar charts over days. Colours follow the dataviz method: one hue for a single
// series, the validated pair or trio for two or three, an ordinal blue ramp for steps in
// order, a sequential blue ramp for heat, and the status colours only where a value means
// good or bad (always with its words beside it).

import { compact, fmt, fmtDay, fmtDayLong, h } from './lib.js';

export const C = {
  bg: '#0B1621',
  surface: '#132232',
  surface2: '#1A2D40',
  line: '#22364A',
  lineStrong: '#2C445C',
  ink: '#EEF3F7',
  muted: '#8FA2B5',
  faint: '#5E7389',
  // Categorical slots, checked with the dataviz validator against the card surface #132232
  // (dark mode, adjacent and all pairs): amber, blue, aqua.
  series: ['#d28e05', '#338ced', '#00a888'],
  // Status: only where the value means good or bad, always with words.
  good: '#0aac23',
  warning: '#fbb315',
  critical: '#dc3c3d',
  neutral: '#5E7389',
  // Ordinal (steps in order, light first), checked with --ordinal against #132232.
  ordinal: ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac'],
  // Sequential for heat: more is lighter on a dark page; zero sinks into the surface.
  heat: ['#1A2D40', '#1757ac', '#2370cd', '#338ced', '#6aabf1', '#9dc8f7', '#cce3fd'],
};

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let ready = false;
/** Chart.js's look for the whole page, once. */
export function setupCharts() {
  if (ready || !window.Chart) return;
  ready = true;
  const d = window.Chart.defaults;
  d.font.family = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  d.font.size = 12;
  d.color = C.muted;
  d.borderColor = C.line;
  d.animation = reduceMotion() ? false : { duration: 250 };
  d.maintainAspectRatio = false;
  const tip = d.plugins.tooltip;
  tip.backgroundColor = C.bg;
  tip.borderColor = C.lineStrong;
  tip.borderWidth = 1;
  tip.titleColor = C.muted;
  tip.titleFont = { weight: '600', size: 12 };
  tip.bodyColor = C.ink;
  tip.bodyFont = { weight: '700', size: 13 };
  tip.padding = 10;
  tip.boxWidth = 12;
  tip.boxHeight = 2;
  tip.boxPadding = 6;
  tip.cornerRadius = 10;
  d.plugins.legend.labels.boxWidth = 12;
  d.plugins.legend.labels.boxHeight = 12;
  d.plugins.legend.labels.color = C.muted;
}

// A hairline that follows the pointer to the nearest day on a line chart.
const crosshair = {
  id: 'ltCrosshair',
  afterDatasetsDraw(chart) {
    const active = chart.tooltip?.getActiveElements?.() ?? [];
    if (!active.length) return;
    const x = active[0].element.x;
    const { top, bottom } = chart.chartArea;
    const g = chart.ctx;
    g.save();
    g.strokeStyle = C.faint;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, top);
    g.lineTo(x, bottom);
    g.stroke();
    g.restore();
  },
};

/** A part of a section: a card with a title, a note line and a body. */
export function part(title, { note, wide, sub } = {}) {
  const body = h('div', { class: 'part-body' });
  const root = h(
    'article',
    { class: `part${wide ? ' wide' : ''}` },
    h('h4', { text: title }),
    sub ? h('p', { class: 'sub', text: sub }) : null,
    note ? h('p', { class: 'note', text: note }) : null,
    body,
  );
  return { root, body };
}

/** A table, with numbers lined up. Columns: [{ key, label, num, format }]. */
export function dataTable(columns, rows, { caption, empty = 'Nothing yet.' } = {}) {
  if (!rows.length) return h('p', { class: 'empty', text: empty });
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'tbl' },
      caption ? h('caption', { class: 'sr', text: caption }) : null,
      h('thead', null, h('tr', null, columns.map((c) => h('th', { class: c.num ? 'num' : null, scope: 'col', text: c.label })))),
      h(
        'tbody',
        null,
        rows.map((r) =>
          h(
            'tr',
            null,
            columns.map((c) => {
              const v = c.format ? c.format(r[c.key], r) : r[c.key];
              return h('td', { class: c.num ? 'num' : null }, v instanceof Node ? v : v == null ? '-' : String(v));
            }),
          ),
        ),
      ),
    ),
  );
}

/** The table twin of a chart, folded away under its chart. */
export function tableView(columns, rows) {
  return h('details', { class: 'tv' }, h('summary', { text: 'Table view' }), dataTable(columns, rows));
}

/** A row of stat tiles: [{ label, value, sub }]. */
export function tiles(items) {
  return h(
    'div',
    { class: 'tiles' },
    items.map((t) =>
      h('div', { class: 'tile' }, h('p', { class: 'tile-label', text: t.label }), h('p', { class: 'tile-value', text: t.value }), t.sub ? h('p', { class: 'tile-sub', text: t.sub }) : null),
    ),
  );
}

/**
 * Ranked bars, one per row, the value at the tip. rows: [{ label, n, text?, title?, color? }].
 * One hue for nominal rows; rows that mean good or bad pass their own status colour.
 */
export function barList(rows, { empty = 'Nothing yet.', max, color = C.series[0], limit } = {}) {
  const shown = limit ? rows.slice(0, limit) : rows;
  if (!shown.length) return h('p', { class: 'empty', text: empty });
  const top = max ?? Math.max(1, ...shown.map((r) => Number(r.n) || 0));
  return h(
    'ul',
    { class: 'bars' },
    shown.map((r) => {
      const pct = Math.max(0, Math.min(100, ((Number(r.n) || 0) / top) * 100));
      return h(
        'li',
        { title: r.title ?? `${r.label}: ${r.text ?? fmt(r.n)}` },
        h('span', { class: 'bar-label', text: r.label }),
        h('span', { class: 'bar-track' }, h('span', { class: 'bar-fill', style: { width: `${pct}%`, background: r.color ?? color } })),
        h('span', { class: 'bar-value', text: r.text ?? fmt(r.n) }),
      );
    }),
  );
}

/**
 * Steps in order, each with how many reached it, its share of the first step and the drop from
 * the step before. rows: [{ label, n }].
 */
export function funnel(rows) {
  if (!rows.length || !rows[0].n) return h('p', { class: 'empty', text: 'Nobody started yet.' });
  const first = Number(rows[0].n) || 0;
  const ramp = rows.length <= 3 ? [C.ordinal[1], C.ordinal[3], C.ordinal[5]] : C.ordinal;
  return h(
    'ol',
    { class: 'funnel' },
    rows.map((r, i) => {
      const n = Number(r.n) || 0;
      const ofFirst = first ? (n / first) * 100 : 0;
      const prev = i ? Number(rows[i - 1].n) || 0 : 0;
      const drop = i && prev ? Math.round(((prev - n) / prev) * 100) : null;
      return h(
        'li',
        { title: `${r.label}: ${fmt(n)} (${Math.round(ofFirst)}% of the first step)` },
        h('span', { class: 'bar-label', text: r.label }),
        h('span', { class: 'bar-track' }, h('span', { class: 'bar-fill', style: { width: `${ofFirst}%`, background: ramp[Math.min(i, ramp.length - 1)] } })),
        h('span', { class: 'bar-value' }, fmt(n), h('small', { text: i ? `${Math.round(ofFirst)}%${drop == null ? '' : drop >= 0 ? `, -${drop}% from last` : `, +${-drop}% from last`}` : '100%' })),
      );
    }),
  );
}

/** A heat colour for a value from 0 to max: zero sinks into the surface. */
export function heatColour(n, max) {
  if (!n || !max) return C.heat[0];
  const steps = C.heat.length - 1;
  return C.heat[Math.max(1, Math.min(steps, Math.ceil((n / max) * steps)))];
}

/** A small scale under a heat grid: from nothing to the most. */
export function heatScale(max, unit = '') {
  return h(
    'div',
    { class: 'scale', 'aria-hidden': 'true' },
    h('span', { text: '0' }),
    C.heat.map((c) => h('i', { style: { background: c } })),
    h('span', { text: `${compact(max)}${unit}` }),
  );
}

/** Text on a heat cell: near-black on the light steps, white on the dark ones. */
export function heatInk(colour) {
  return C.heat.indexOf(colour) >= 4 ? C.bg : C.ink;
}

function lineKeyLegend(series, kind) {
  // A legend for 2 or more series; none for one (the title names it).
  if (series.length < 2) return { display: false };
  return { display: true, position: 'top', align: 'start', labels: kind === 'line' ? { usePointStyle: true, pointStyle: 'line' } : {} };
}

function axisNumber(v) {
  return Number.isInteger(v) ? compact(v) : '';
}

/**
 * A chart over days. series: [{ name, data: [{ day, n }], color? }]. kind 'line' (one series
 * gets a soft wash under it) or 'bar' (grouped). Returns { el, chart }.
 */
export function dayChart(series, { kind = 'line', height = 220, label } = {}) {
  const days = series[0]?.data.map((p) => p.day) ?? [];
  const canvas = h('canvas', { role: 'img', 'aria-label': label ?? series.map((s) => s.name).join(', ') });
  const box = h('div', { class: 'chart', style: { height: `${height}px` } }, canvas);
  const datasets = series.map((s, i) => {
    const colour = s.color ?? C.series[i % C.series.length];
    const base = { label: s.name, data: s.data.map((p) => Number(p.n) || 0), backgroundColor: colour, borderColor: colour };
    if (kind === 'line') {
      return {
        ...base,
        borderWidth: 2,
        tension: 0.25,
        pointRadius: s.data.length > 45 ? 0 : 2.5,
        pointHoverRadius: 5,
        pointHoverBorderColor: C.surface,
        pointHoverBorderWidth: 2,
        pointBorderColor: C.surface,
        fill: series.length === 1 ? { target: 'origin', above: `${colour}1A` } : false,
        borderCapStyle: 'round',
        borderJoinStyle: 'round',
      };
    }
    return { ...base, maxBarThickness: 16, borderRadius: 4, borderSkipped: 'start', categoryPercentage: 0.7, barPercentage: 0.9 };
  });
  const chart = new window.Chart(canvas, {
    type: kind,
    data: { labels: days.map(fmtDay), datasets },
    plugins: kind === 'line' ? [crosshair] : [],
    options: {
      responsive: true,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: lineKeyLegend(series, kind),
        tooltip: {
          callbacks: {
            title: (items) => (items.length ? fmtDayLong(days[items[0].dataIndex]) : ''),
            label: (c) => ` ${fmt(c.parsed.y)}  ${c.dataset.label}`,
          },
        },
      },
      scales: {
        x: { grid: { display: false }, border: { color: C.lineStrong }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 7 } },
        y: { beginAtZero: true, grid: { color: C.line }, border: { display: false }, ticks: { precision: 0, maxTicksLimit: 5, callback: axisNumber } },
      },
    },
  });
  return { el: box, chart };
}

/**
 * Horizontal bars by name, one or more series side by side or stacked. rows: [{ label, values:
 * [n, n, ...], tips?: [text, ...] }], series: [{ name, color }]. percent: the axis runs 0 to 100.
 */
export function rowChart(rows, series, { stacked = false, percent = false, label } = {}) {
  const height = Math.max(120, rows.length * (stacked || series.length === 1 ? 30 : 44) + (series.length > 1 ? 56 : 32));
  const canvas = h('canvas', { role: 'img', 'aria-label': label ?? series.map((s) => s.name).join(', ') });
  const box = h('div', { class: 'chart', style: { height: `${height}px` } }, canvas);
  const last = series.length - 1;
  const chart = new window.Chart(canvas, {
    type: 'bar',
    data: {
      labels: rows.map((r) => r.label),
      datasets: series.map((s, i) => ({
        label: s.name,
        data: rows.map((r) => (r.values[i] == null ? null : Number(r.values[i]))),
        backgroundColor: s.color ?? C.series[i],
        // Stacked segments: a 2px gap in the card's colour between them, the rounded end last.
        borderColor: C.surface,
        borderWidth: stacked && i < last ? { right: 2 } : 0,
        borderRadius: stacked && i < last ? 0 : 4,
        borderSkipped: 'start',
        maxBarThickness: stacked || series.length === 1 ? 18 : 14,
        categoryPercentage: 0.8,
        barPercentage: 0.9,
      })),
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      interaction: { mode: 'index', axis: 'y', intersect: false },
      plugins: {
        legend: lineKeyLegend(series, 'bar'),
        tooltip: {
          callbacks: {
            label: (c) => {
              const tip = rows[c.dataIndex].tips?.[c.datasetIndex];
              if (c.parsed.x == null) return ` Not yet  ${c.dataset.label}`;
              return ` ${tip ?? (percent ? `${Math.round(c.parsed.x)}%` : fmt(c.parsed.x))}  ${c.dataset.label}`;
            },
          },
        },
      },
      scales: {
        x: {
          stacked,
          beginAtZero: true,
          max: percent ? 100 : undefined,
          grid: { color: C.line },
          border: { display: false },
          ticks: { precision: 0, maxTicksLimit: 6, callback: (v) => (percent ? `${v}%` : axisNumber(v)) },
        },
        y: { stacked, grid: { display: false }, border: { color: C.lineStrong }, ticks: { color: C.ink, autoSkip: false } },
      },
    },
  });
  return { el: box, chart };
}

/** A month chart: one series of bars. months: [{ month, n }] with labels already made. */
export function monthChart(labels, values, { name, height = 200 } = {}) {
  const canvas = h('canvas', { role: 'img', 'aria-label': name });
  const box = h('div', { class: 'chart', style: { height: `${height}px` } }, canvas);
  const chart = new window.Chart(canvas, {
    type: 'bar',
    data: { labels, datasets: [{ label: name, data: values, backgroundColor: C.series[0], maxBarThickness: 24, borderRadius: 4, borderSkipped: 'start' }] },
    options: {
      responsive: true,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ` ${fmt(c.parsed.y)}  ${c.dataset.label}` } } },
      scales: {
        x: { grid: { display: false }, border: { color: C.lineStrong }, ticks: { maxRotation: 0 } },
        y: { beginAtZero: true, grid: { color: C.line }, border: { display: false }, ticks: { precision: 0, maxTicksLimit: 5, callback: axisNumber } },
      },
    },
  });
  return { el: box, chart };
}
