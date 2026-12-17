// The admin page's small drawings, as plain numbers: the rings for anything that is a percent of
// a limit (Capacity, Emails today), the sparklines under the counts at the top, and the change
// against the week before. No imports and no page, so scripts/__tests__/admin-viz.test.js runs
// this file as it is (like csv.js). The DOM is built from these in top.js and capacity-view.js.
//
// A ring never picks its own colour: it takes the level capacity.js already gave the line
// (supabase/functions/_shared/capacity.ts, levelOf: green under 70%, yellow from 70%, red from
// 90%), so the page, #stats and the rings always agree.

/** The ring colour for each level: the same green, yellow and red as the old bars. */
export const RING_COLOUR = { green: '#4CC38A', yellow: '#FBB315', red: '#DC3C3D' };

/** The words beside a ring, so it never rests on colour alone. */
export const LEVEL_WORD = { green: 'Green', yellow: 'Yellow', red: 'Red' };

/**
 * One ring: a track and an arc filled to the percent (full at 100% and past it). The text in the
 * middle is the real percent, so 112% still says 112%. A line that has anything in it shows at
 * least a sliver.
 */
export function ringModel(pct, level, { size = 88, stroke = 9, used = 0 } = {}) {
  const value = Math.max(0, Number(pct) || 0);
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const shown = Math.min(100, Math.max(value, used > 0 ? 1 : 0));
  const dash = (circumference * shown) / 100;
  const known = Object.prototype.hasOwnProperty.call(RING_COLOUR, level);
  return {
    size,
    stroke,
    r,
    centre: size / 2,
    circumference,
    dash,
    gap: circumference - dash,
    level: known ? level : 'green',
    colour: RING_COLOUR[known ? level : 'green'],
    word: LEVEL_WORD[known ? level : 'green'],
    text: `${Math.round(value)}%`,
    full: value >= 100,
  };
}

/** The worst of a set of lines, for the one ring in the top row: red, then yellow, then the fullest. */
export function worstLine(bars) {
  const rank = { red: 2, yellow: 1, green: 0 };
  return [...(bars ?? [])].sort((a, b) => (rank[b.level] ?? 0) - (rank[a.level] ?? 0) || (Number(b.pct) || 0) - (Number(a.pct) || 0))[0] ?? null;
}

// ---------------------------------------------------------------- counts by day

/** "2026-12-13" plus n days. */
export function addDays(day, n) {
  const d = new Date(`${String(day).slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The counts for the `days` days that end on `to`, oldest first; a day the server left out is 0. */
export function dailyValues(series, to, days) {
  const byDay = new Map();
  for (const p of Array.isArray(series) ? series : []) {
    if (p && p.day) byDay.set(String(p.day).slice(0, 10), (byDay.get(String(p.day).slice(0, 10)) ?? 0) + (Number(p.n) || 0));
  }
  return Array.from({ length: days }, (_, i) => byDay.get(addDays(to, i - (days - 1))) ?? 0);
}

const total = (values) => values.reduce((a, n) => a + n, 0);

/**
 * The last 7 days (ending on `to`, today in Toronto) against the 7 before them. pct is null when
 * the week before had nothing to compare against.
 */
export function weekChange(series, to) {
  const values = dailyValues(series, to, 14);
  const before = total(values.slice(0, 7));
  const now = total(values.slice(7));
  const diff = now - before;
  return {
    now,
    before,
    diff,
    pct: before > 0 ? Math.round((diff / before) * 100) : null,
    dir: diff > 0 ? 'up' : diff < 0 ? 'down' : 'same',
  };
}

/** good, bad or flat: up is good for sign-ups and catches, bad for crashes. */
export function changeTone(dir, upIsGood = true) {
  if (dir !== 'up' && dir !== 'down') return 'flat';
  return (dir === 'up') === upIsGood ? 'good' : 'bad';
}

const whole = (n) => Math.round(Number(n) || 0).toLocaleString('en-CA');
const perDay = (n) => {
  const v = (Number(n) || 0) / 7;
  return v >= 10 || v === 0 ? Math.round(v).toLocaleString('en-CA') : v.toFixed(1);
};

/**
 * The change in plain words, the way the rest of the page says a share: a count under 20 (a
 * percent of a small number looks surer than it is), a percent from 20 up.
 * average: the counts are phone-days (daily users), so say them as a day's average.
 */
export function changeWords(change, { average = false } = {}) {
  const { now, before, diff, pct, dir } = change;
  const Dir = dir === 'up' ? 'Up' : 'Down';
  if (dir === 'same') return before === 0 ? 'None this week or the week before' : 'Same as the week before';
  if (before === 0) return average ? `Up from none the week before` : `Up from 0 the week before`;
  if (average) {
    if (before < 20) return `${perDay(now)} a day, ${dir} from ${perDay(before)} the week before`;
    return `${Dir} ${Math.abs(pct)}% from ${perDay(before)} a day the week before`;
  }
  if (before < 20) return `${Dir} ${whole(Math.abs(diff))} from ${whole(before)} the week before`;
  return `${Dir} ${Math.abs(pct)}% from ${whole(before)} the week before`;
}

/**
 * A sparkline in a width x height box: the line, the area under it and the last point. Zero sits
 * on the bottom edge; the top is the busiest day. `recent` days at the end get their own path, so
 * the last week can wear the accent while the weeks before stay quiet.
 */
export function sparkModel(values, { width = 120, height = 36, pad = 3, recent = 7 } = {}) {
  const v = (Array.isArray(values) ? values : []).map((n) => Math.max(0, Number(n) || 0));
  if (!v.length) return { width, height, line: '', area: '', recentLine: '', last: null, max: 0, points: [] };
  const max = Math.max(...v);
  const step = v.length > 1 ? (width - pad * 2) / (v.length - 1) : 0;
  const y = (n) => (max > 0 ? height - pad - ((height - pad * 2) * n) / max : height - pad);
  const points = v.map((n, i) => ({ x: +(pad + step * i).toFixed(2), y: +y(n).toFixed(2), n }));
  const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
  const line = path(points);
  const first = points[0];
  const last = points[points.length - 1];
  const area = `${line} L${last.x} ${height} L${first.x} ${height} Z`;
  const from = Math.max(0, points.length - recent - 1);
  return { width, height, line, area, recentLine: path(points.slice(from)), last, max, points };
}
