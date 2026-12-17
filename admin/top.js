// The top row of the admin page: the few numbers that matter most, each as a big number for the
// last 7 days, a small trend line of the last 28 days (the last week in amber) and the change
// against the week before. Then one ring: the fullest Capacity line, so a yellow or red one shows
// before anything else. It doesn't follow the range buttons (it's always this week against the
// last), only the "Include my own use and test updates" switch.
//
// The numbers come from the same admin_stats sections as the rest of the page (overview and
// engagement, 28 days), owner only on the server.

import { errorWords, fmt, fmtDay, h, isNotOwner } from './lib.js';
import { addDays, changeTone, changeWords, dailyValues, LEVEL_WORD, ringModel, sparkModel, weekChange, worstLine } from './viz.js';

const SVG = 'http://www.w3.org/2000/svg';
const RANGE_DAYS = 28;

/** svg('path', { d }) */
function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs ?? {})) if (v != null) el.setAttribute(k, String(v));
  for (const kid of kids.flat()) if (kid != null) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}

/** The counts on top, in order. `series` is the day-by-day list in that section's data. */
export const TOP = [
  { key: 'active', label: 'Active people', section: 'overview', series: 'users', average: true, upIsGood: true, jump: 's-overview', sub: 'Phones that opened the app in the last 7 days', value: (d) => d.active?.week },
  { key: 'signups', label: 'Sign-ups', section: 'overview', series: 'signups', upIsGood: true, jump: 's-overview', sub: 'New accounts in the last 7 days' },
  { key: 'logs', label: 'Catches logged', section: 'engagement', series: 'logs', upIsGood: true, jump: 's-engagement', sub: 'Saved with Log a Catch in the last 7 days' },
  { key: 'tally', label: 'Tally taps', section: 'engagement', series: 'tally', upIsGood: true, jump: 's-engagement', sub: 'Fish counted on Tally in the last 7 days' },
  { key: 'crashes', label: 'Crashes', section: 'overview', series: 'crashes', upIsGood: false, jump: 's-health', sub: 'Crash reports in the last 7 days' },
];

/** A sparkline with a native tooltip on every day. */
export function sparkline(values, days, label) {
  const m = sparkModel(values, { width: 120, height: 36 });
  const el = svg(
    'svg',
    { class: 'spark', viewBox: `0 0 ${m.width} ${m.height}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `${label}, the last ${values.length} days, from ${fmt(values[0])} to ${fmt(values[values.length - 1])} a day` },
    svg('path', { class: 'spark-area', d: m.area }),
    svg('path', { class: 'spark-line', d: m.line }),
    svg('path', { class: 'spark-recent', d: m.recentLine }),
  );
  // One invisible column a day, each with its own tooltip.
  const w = m.points.length > 1 ? m.points[1].x - m.points[0].x : m.width;
  m.points.forEach((p, i) => el.append(svg('rect', { class: 'spark-hit', x: Math.max(0, p.x - w / 2), y: 0, width: w, height: m.height }, svg('title', null, `${fmtDay(days[i])}: ${fmt(p.n)}`))));
  const dot = m.last ? h('span', { class: 'spark-dot', style: { left: `${(m.last.x / m.width) * 100}%`, top: `${(m.last.y / m.height) * 100}%` } }) : null;
  return h('div', { class: 'spark-box' }, el, dot);
}

/** One ring, used here and in Capacity (capacity-view.js). */
export function ring(pct, level, { size = 88, stroke = 9, used = 0, label = '' } = {}) {
  const m = ringModel(pct, level, { size, stroke, used });
  return h(
    'div',
    {
      class: `ring level-${m.level}`,
      role: 'meter',
      'aria-label': label,
      'aria-valuemin': '0',
      'aria-valuemax': '100',
      'aria-valuenow': String(Math.min(100, Math.round(Number(pct) || 0))),
      'aria-valuetext': `${m.text}, ${m.word}`,
      style: { width: `${size}px`, height: `${size}px` },
    },
    svg(
      'svg',
      { viewBox: `0 0 ${size} ${size}`, width: size, height: size, 'aria-hidden': 'true' },
      svg('circle', { class: 'ring-track', cx: m.centre, cy: m.centre, r: m.r, 'stroke-width': m.stroke }),
      svg('circle', {
        class: 'ring-arc',
        cx: m.centre,
        cy: m.centre,
        r: m.r,
        'stroke-width': m.stroke,
        stroke: m.colour,
        'stroke-dasharray': `${m.dash.toFixed(2)} ${m.gap.toFixed(2)}`,
        'stroke-linecap': m.full || m.dash === 0 ? 'butt' : 'round',
        transform: `rotate(-90 ${m.centre} ${m.centre})`,
      }),
    ),
    h('span', { class: 'ring-text', text: m.text }),
  );
}

function tile(spec, data, to) {
  const series = data?.[spec.series];
  const change = weekChange(series, to);
  const tone = changeTone(change.dir, spec.upIsGood);
  const big = spec.value ? spec.value(data) : change.now;
  const values = dailyValues(series, to, RANGE_DAYS);
  const days = values.map((_, i) => addDays(to, i - (RANGE_DAYS - 1)));
  const arrow = change.dir === 'up' ? '↑' : change.dir === 'down' ? '↓' : '→';
  return h(
    'a',
    { class: 'kpi', href: `#${spec.jump}`, 'aria-label': `${spec.label}: ${fmt(big)}. ${changeWords(change, { average: spec.average })}. Go to the numbers` },
    h('span', { class: 'kpi-label', text: spec.label }),
    h('span', { class: 'kpi-value', text: fmt(big) }),
    h('span', { class: 'kpi-sub', text: spec.sub }),
    sparkline(values, days, spec.label),
    h('span', { class: `kpi-change tone-${tone}` }, h('span', { class: 'kpi-arrow', 'aria-hidden': 'true', text: arrow }), changeWords(change, { average: spec.average })),
  );
}

/** The Capacity tile: the fullest line as a ring, or what's still loading. */
export function capacityTile(bars) {
  const box = document.getElementById('top-capacity');
  if (!box) return;
  const worst = worstLine(bars);
  if (!worst) {
    box.replaceChildren(h('span', { class: 'kpi-label', text: 'Capacity' }), h('span', { class: 'kpi-sub', text: 'See Capacity below.' }));
    return;
  }
  const close = bars.filter((b) => b.level !== 'green').length;
  box.replaceChildren(
    h('span', { class: 'kpi-label', text: 'Capacity' }),
    h(
      'span',
      { class: 'kpi-ring' },
      ring(worst.pct, worst.level, { size: 64, stroke: 7, used: worst.used, label: `Fullest: ${worst.label}` }),
      h('span', { class: 'kpi-ring-words' }, h('strong', { text: worst.label }), h('span', { class: `level-word level-${worst.level}`, text: LEVEL_WORD[worst.level] ?? 'Green' })),
    ),
    h('span', { class: 'kpi-sub', text: close ? `${close} of ${bars.length} lines are yellow or red` : `All ${bars.length} lines are green` }),
  );
}

let version = 0;

/** Loads and draws the counts. onNotOwner when the server says this isn't the owner. */
export async function loadTop(api, everyone, onNotOwner) {
  const mine = ++version;
  const row = document.getElementById('top-tiles');
  const status = document.getElementById('top-status');
  const range = document.getElementById('top-range');
  row.classList.add('busy');
  status.hidden = false;
  status.classList.remove('error');
  status.textContent = row.children.length > 1 ? 'Updating...' : 'Loading...';
  try {
    const [overview, engagement] = await Promise.all(
      ['overview', 'engagement'].map((section) => api.rpc('admin_stats', { section, range_days: RANGE_DAYS, everyone })),
    );
    if (mine !== version) return;
    const by = { overview: overview?.data ?? {}, engagement: engagement?.data ?? {} };
    const to = overview?.to ?? engagement?.to;
    const kept = document.getElementById('top-capacity');
    row.replaceChildren(...TOP.map((spec) => tile(spec, by[spec.section], to)), kept);
    range.textContent = to ? `Last 7 days, to ${fmtDay(to)}, against the 7 before${everyone ? ', with your own use and test updates' : ''}` : '';
    status.hidden = true;
  } catch (e) {
    if (mine !== version) return;
    if (isNotOwner(e)) return onNotOwner();
    status.classList.add('error');
    status.replaceChildren(`Couldn't load this: ${errorWords(e)} `, h('button', { type: 'button', class: 'btn quiet small', text: 'Try Again', onclick: () => loadTop(api, everyone, onNotOwner) }));
  } finally {
    if (mine === version) row.classList.remove('busy');
  }
}
