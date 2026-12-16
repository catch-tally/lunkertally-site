// One renderer for each part of admin_stats (supabase/migrations/20261217020000_admin_stats.sql,
// one admin_section_<name> function each). A renderer gets the section's context (where to draw,
// the range, what goes in its CSV) and the section's `data`, and draws it. Every chart has its
// table view, and every table it draws goes in the section's Download CSV.

import { C, barList, dataTable, dayChart, funnel, heatColour, heatInk, heatScale, monthChart, part, rowChart, tableView, tiles } from './charts.js';
import { fmt, fmtDate, fmtDay, fmtMonth, h, regionLabel, share, shareWords, words } from './lib.js';

export const RAW_NOTE = 'Last 90 days (raw events are kept 90 days)';
const raw = (ctx) => (ctx.env.clamped ? RAW_NOTE : null);
const list = (v) => (Array.isArray(v) ? v : []);

/** A row of parts that sit side by side on a wide screen. */
function grid(ctx, ...parts) {
  ctx.add(h('div', { class: 'grid' }, parts.filter(Boolean).map((p) => p.root ?? p)));
}

/** A part with ranked bars. rows: [{ label, n, text?, color? }]. */
function listPart(ctx, title, rows, { note, sub, limit, color, max, valueLabel = 'Count', extra } = {}) {
  const p = part(title, { note, sub });
  p.body.append(barList(rows, { limit, color, max }));
  if (extra) p.body.append(extra);
  ctx.csv(title, ['Value', valueLabel], rows.map((r) => [r.label, r.csv ?? (Number(r.n) || 0)]));
  return p;
}

/** A part from [{ value, n }] counts, the values put in words. */
function countsPart(ctx, title, counts, group, opts = {}) {
  const label = typeof group === 'function' ? group : group ? (v) => words(group, v) : (v) => String(v ?? 'Not set');
  const rows = list(counts).map((c) => ({ label: label(c.value), n: c.n, color: opts.colorOf?.(c.value) }));
  return listPart(ctx, title, rows, opts);
}

/** A chart over days with its table view. series: [{ name, data: [{ day, n }], color? }]. */
function dailyPart(ctx, title, series, { kind = 'line', note, sub, wide } = {}) {
  const p = part(title, { note, sub, wide });
  const usable = series.filter((s) => Array.isArray(s.data));
  if (!usable.length || !usable[0].data.length) {
    p.body.append(h('p', { class: 'empty', text: 'Nothing yet.' }));
    return p;
  }
  const { el, chart } = dayChart(usable, { kind, label: title });
  ctx.keep(chart);
  const days = usable[0].data.map((d) => d.day);
  const rows = days.map((day, i) => [day, ...usable.map((s) => Number(s.data[i]?.n) || 0)]);
  const total = usable.map((s) => `${s.name}: ${fmt(s.data.reduce((a, d) => a + (Number(d.n) || 0), 0))} in all`).join(' · ');
  p.body.append(el, h('p', { class: 'chart-foot', text: total }));
  p.body.append(
    tableView(
      [{ key: 0, label: 'Day', format: (v) => fmtDay(v) }, ...usable.map((s, i) => ({ key: i + 1, label: s.name, num: true, format: fmt }))],
      rows.map((r) => Object.assign({}, r)),
    ),
  );
  ctx.csv(title, ['Day', ...usable.map((s) => s.name)], rows);
  return p;
}

/** Horizontal bars by name for one or more series, with a table view. */
function rowsPart(ctx, title, rows, series, { note, sub, stacked, percent, tableCols } = {}) {
  const p = part(title, { note, sub });
  if (!rows.length) {
    p.body.append(h('p', { class: 'empty', text: 'Nothing yet.' }));
    ctx.csv(title, ['Value', ...series.map((s) => s.name)], []);
    return p;
  }
  const { el, chart } = rowChart(rows, series, { stacked, percent, label: title });
  ctx.keep(chart);
  p.body.append(el);
  const cols = tableCols ?? [{ key: 'label', label: '' }, ...series.map((s, i) => ({ key: `v${i}`, label: s.name, num: true }))];
  const tableRows = rows.map((r) => ({ label: r.label, ...Object.fromEntries(series.map((s, i) => [`v${i}`, r.tips?.[i] ?? (r.values[i] == null ? 'Not yet' : fmt(r.values[i]))])), ...(r.extra ?? {}) }));
  p.body.append(tableView(cols, tableRows));
  ctx.csv(title, cols.map((c) => c.label || 'Value'), tableRows.map((r) => cols.map((c) => r[c.key])));
  return p;
}

// ---------------------------------------------------------------- the sections

export function overview(ctx, d) {
  const a = d.active ?? {};
  ctx.add(
    tiles([
      { label: 'Active today', value: fmt(a.day), sub: 'Phones that opened the app' },
      { label: 'Active this week', value: fmt(a.week), sub: 'The last 7 days' },
      { label: 'Active this month', value: fmt(a.month), sub: 'The last 30 days' },
    ]),
  );
  ctx.csv('Active', ['Today', 'Last 7 days', 'Last 30 days'], [[a.day, a.week, a.month]]);
  grid(ctx, dailyPart(ctx, 'Daily users', [{ name: 'Users', data: d.users }], { kind: 'line', sub: 'Phones that opened the app each day', wide: true }));
  grid(
    ctx,
    dailyPart(ctx, 'New installs and sign-ups', [{ name: 'New installs', data: d.new }, { name: 'Sign-ups', data: d.signups }], { kind: 'bar' }),
    dailyPart(ctx, 'Crashes per day', [{ name: 'Crashes', data: d.crashes, color: C.critical }], { kind: 'bar' }),
  );
  const versions = part('Versions and updates in use', { sub: 'The last 7 days, phones on each' });
  const vRows = list(d.versions).map((v) => ({ version: v.version, update: v.update === 'built-in' ? 'Built-in' : String(v.update).slice(0, 8), users: v.users, full: v.update }));
  versions.body.append(
    dataTable(
      [
        { key: 'version', label: 'Version' },
        { key: 'update', label: 'Update' },
        { key: 'users', label: 'Phones', num: true, format: fmt },
      ],
      vRows,
    ),
  );
  ctx.csv('Versions and updates in use (last 7 days)', ['Version', 'Update', 'Phones'], vRows.map((v) => [v.version, v.full, v.users]));
  grid(ctx, versions, countsPart(ctx, 'iPhone and Android', d.platforms, 'platform', { sub: 'The last 30 days, phones on each', valueLabel: 'Phones' }));
}

export function growth(ctx, d) {
  const sources = list(d.sources);
  const found = listPart(
    ctx,
    'Where did you find out about us?',
    sources.map((s) => ({ label: words('obAnswer', s.source), n: s.installs })),
    { note: raw(ctx), sub: 'New installs that answered, by answer', valueLabel: 'Installs' },
  );
  const keep = part('Still using the app', { note: raw(ctx), sub: 'Of the installs old enough to tell. Under 20 shows the count, not a percent.' });
  const kept = (n, of) => {
    const s = share(n, of);
    return of >= 20 ? `${s.text} of ${fmt(of)}` : s.text;
  };
  const rows = sources.map((s) => ({ source: words('obAnswer', s.source), installs: s.installs, d7: kept(s.back7, s.eligible7), d30: kept(s.back30, s.eligible30) }));
  keep.body.append(
    dataTable(
      [
        { key: 'source', label: 'Answer' },
        { key: 'installs', label: 'Installs', num: true, format: fmt },
        { key: 'd7', label: 'After 7 days', num: true },
        { key: 'd30', label: 'After 30 days', num: true },
      ],
      rows,
    ),
  );
  ctx.csv(
    'Still using the app',
    ['Answer', 'Installs', 'Old enough for 7 days', 'Back after 7 days', 'Old enough for 30 days', 'Back after 30 days'],
    sources.map((s) => [words('obAnswer', s.source), s.installs, s.eligible7, s.back7, s.eligible30, s.back30]),
  );
  grid(ctx, found, keep);
  grid(ctx, countsPart(ctx, 'Answers saved on accounts', d.accounts, 'obAnswer', { sub: 'Every account that answered, any time', valueLabel: 'Accounts' }));
}

export function first_week(ctx, d) {
  const installs = Number(d.installs) || 0;
  const actions = list(d.actions);
  const did = listPart(
    ctx,
    'What new installs did in their first 7 days',
    actions.map((a) => ({ label: words('action', a.action), n: a.did, text: share(a.did, installs).text, csv: a.did })),
    { note: raw(ctx), sub: `${fmt(installs)} new installs, each at least a week old`, max: installs || 1, valueLabel: 'Did it' },
  );
  const rows = actions.map((a) => {
    const yes = share(a.backDid, a.eligDid);
    const no = share(a.backNot, a.eligNot);
    return { label: words('action', a.action), values: [yes.pct, no.pct], tips: [yes.pct == null ? 'Not yet' : yes.full, no.pct == null ? 'Not yet' : no.full] };
  });
  const back = rowsPart(ctx, 'Back 30 days later', rows, [{ name: 'Did it in week 1' }, { name: "Didn't" }], {
    percent: true,
    note: raw(ctx),
    sub: 'Of those at least 30 days old. Small groups are rough: the table has the counts.',
  });
  grid(ctx, did, back);
}

export function retention(ctx, d) {
  const weeks = list(d.weeks);
  const p = part('Weekly groups of new installs', { note: raw(ctx), sub: 'Each row is the phones that first opened the app that week: back on their second day, any time from day 7, any time from day 30. Blank: not old enough yet.' });
  if (!weeks.length) p.body.append(h('p', { class: 'empty', text: 'Nothing yet.' }));
  else {
    const cell = (n, of) => {
      const s = share(n, of);
      if (s.pct == null) return h('td', { class: 'num cohort blank', title: 'Not old enough yet' }, '');
      const bg = heatColour(s.pct, 100);
      return h('td', { class: 'num cohort', title: s.full, style: { background: bg, color: heatInk(bg) } }, s.text);
    };
    p.body.append(
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'tbl cohorts' },
          h('thead', null, h('tr', null, ['Week of', 'Installs', 'Day 1', 'Day 7+', 'Day 30+'].map((t, i) => h('th', { class: i ? 'num' : null, scope: 'col', text: t })))),
          h(
            'tbody',
            null,
            weeks.map((w) => h('tr', null, h('th', { scope: 'row', text: fmtDay(w.week) }), h('td', { class: 'num', text: fmt(w.size) }), cell(w.d1, w.e1), cell(w.d7, w.e7), cell(w.d30, w.e30))),
          ),
        ),
      ),
      heatScale(100, '%'),
    );
  }
  ctx.csv(
    'Weekly groups of new installs',
    ['Week of', 'New installs', 'Old enough for day 1', 'Back on day 1', 'Old enough for day 7', 'Back from day 7', 'Old enough for day 30', 'Back from day 30'],
    weeks.map((w) => [w.week, w.size, w.e1, w.d1, w.e7, w.d7, w.e30, w.d30]),
  );
  ctx.add(p.root);
}

export function map(ctx, d) {
  const t = d.totals ?? {};
  const foundRows = list(d.found);
  const yes = Number(foundRows.find((f) => f.value === 'true')?.n) || 0;
  const no = Number(foundRows.find((f) => f.value === 'false')?.n) || 0;
  const rate = share(yes, yes + no);
  const names = ['map_opened', 'search_done', 'spot_opened', 'directions_tapped', 'spot_saved', 'pin_saved', 'pin_cancelled', 'my_spots_opened', 'filters_used', 'best_spots_used', 'missing_water_sent'];
  ctx.add(
    tiles([
      ...names.slice(0, 2).map((n) => ({ label: words('event', n), value: fmt(t[n] ?? 0) })),
      { label: 'Searches that found it', value: rate.text, sub: rate.pct == null ? null : rate.full },
      ...names.slice(2).map((n) => ({ label: words('event', n), value: fmt(t[n] ?? 0) })),
    ]),
  );
  ctx.csv('Totals', ['Event', 'Count'], Object.entries(t).map(([k, v]) => [words('event', k), v]));
  grid(ctx, dailyPart(ctx, 'Map opens per day', [{ name: 'Map opens', data: d.opens }], { kind: 'line' }), countsPart(ctx, 'Map opened from', d.openedFrom, 'mapFrom'));
  grid(
    ctx,
    countsPart(ctx, 'Did the search find it?', d.found, 'found', { colorOf: (v) => (v === 'true' ? C.good : C.critical) }),
    countsPart(ctx, 'What searches landed on', d.result, 'result'),
  );
  grid(
    ctx,
    countsPart(ctx, 'Most picked waters', d.waters, null, { sub: 'Waters picked from the search, most first' }),
    countsPart(ctx, 'Spot cards by tier', d.tiers, 'tier'),
  );
  const answerColour = { yes: C.good, no: C.critical, check: C.neutral };
  const accessColour = { green: C.good, amber: C.warning, none: C.neutral };
  grid(
    ctx,
    countsPart(ctx, 'Can I fish here today? answers shown', d.answers, 'answer', { colorOf: (v) => answerColour[v] }),
    countsPart(ctx, 'Access line shown', d.access, 'access', { colorOf: (v) => accessColour[v] }),
  );
  grid(ctx, countsPart(ctx, 'Directions: which app', d.directionsApp, 'app'), countsPart(ctx, 'Directions: to where', d.directionsTo, 'to'));
  grid(
    ctx,
    rowsPart(
      ctx,
      'Layers turned on and off',
      list(d.layers).map((l) => ({ label: words('layer', l.value), values: [l.on, l.off] })),
      [{ name: 'Turned on' }, { name: 'Turned off' }],
      { note: raw(ctx) },
    ),
    countsPart(ctx, 'Filters used', d.filters, 'filter'),
  );
}

export function spots(ctx, d) {
  const spotRows = (rows, text) =>
    list(rows).map((r) => ({ label: r.name || r.spot, n: r.n, text: text(r), title: `${r.name || r.spot} (${r.spot})` }));
  const opened = listPart(ctx, 'Most opened spots', spotRows(d.opened, (r) => `${fmt(r.n)} · ${fmt(r.people)} people`), { note: raw(ctx), valueLabel: 'Opens' });
  opened.body.append(
    tableView(
      [
        { key: 'name', label: 'Spot' },
        { key: 'tier', label: 'Tier', format: (v) => (v ? words('tier', v) : '-') },
        { key: 'n', label: 'Opens', num: true, format: fmt },
        { key: 'people', label: 'People', num: true, format: fmt },
      ],
      list(d.opened),
    ),
  );
  const saved = listPart(ctx, 'Most saved spots', spotRows(d.saved, (r) => `${fmt(r.n)} · ${fmt(r.people)} people`), { note: raw(ctx), valueLabel: 'Saves' });
  const checks = listPart(ctx, 'Spots that showed CHECK most', spotRows(d.checks, (r) => `${fmt(r.n)} of ${fmt(r.opened)} opens`), {
    note: raw(ctx),
    sub: 'Data worth a look: the card could not say YES or NO here.',
    color: C.neutral,
    valueLabel: 'CHECK shown',
  });
  // The spot ids too, so the data can be found again.
  ctx.csv('Spot ids', ['List', 'Spot', 'Name', 'Count'], [
    ...list(d.opened).map((r) => ['Opened', r.spot, r.name, r.n]),
    ...list(d.saved).map((r) => ['Saved', r.spot, r.name, r.n]),
    ...list(d.checks).map((r) => ['CHECK', r.spot, r.name, r.n]),
  ]);
  grid(ctx, opened, saved);
  grid(ctx, checks);
}

export function missing(ctx, d) {
  const waters = list(d.waters);
  ctx.add(
    tiles([
      { label: 'Times sent', value: fmt(d.total ?? 0) },
      { label: 'Different names', value: fmt(waters.length) },
      { label: 'From the Map', value: fmt(waters.reduce((a, w) => a + (Number(w.map) || 0), 0)) },
      { label: 'From Log a Catch', value: fmt(waters.reduce((a, w) => a + (Number(w.log) || 0), 0)) },
    ]),
  );
  grid(ctx, dailyPart(ctx, 'Sent per day', [{ name: 'Sent', data: d.days }], { kind: 'bar', note: ctx.env.clamped ? 'Last 90 days' : null }));
  const p = part('Missing Lakes', { sub: '"Can\'t find your lake? Tell us", grouped by name, most first', wide: true });
  const cols = [
    { key: 'name', label: 'Name' },
    { key: 'n', label: 'Times', num: true, format: fmt },
    { key: 'people', label: 'People', num: true, format: fmt },
    { key: 'towns', label: 'Near', format: (v) => (list(v).length ? list(v).join(', ') : '-') },
    { key: 'map', label: 'Map', num: true, format: fmt },
    { key: 'log', label: 'Log', num: true, format: fmt },
    { key: 'first', label: 'First seen', format: fmtDate },
    { key: 'last', label: 'Last seen', format: fmtDate },
  ];
  p.body.append(dataTable(cols, waters, { empty: 'Nobody has sent a missing lake yet.' }));
  ctx.csv('Missing Lakes', cols.map((c) => c.label), waters.map((w) => [w.name, w.n, w.people, list(w.towns), w.map, w.log, w.first, w.last]));
  ctx.add(p.root);
}

const LOG_STEPS = ['start', 'photo', 'fish', 'where', 'share'];

export function log(ctx, d) {
  const steps = list(d.funnel).map((s) => ({ label: words('funnel', s.step), n: Number(s.n) || 0 }));
  const f = part('Log a Catch, step by step', { note: raw(ctx), sub: 'Each visit to the form, from opening it to Save' });
  f.body.append(funnel(steps));
  ctx.csv('Log a Catch, step by step', ['Step', 'Visits'], steps.map((s) => [s.label, s.n]));
  const ab = list(d.abandoned);
  const at = (step, how) => ab.filter((a) => a.step === step && a.how === how).reduce((n, a) => n + (Number(a.n) || 0), 0);
  const quitRows = LOG_STEPS.map((s) => ({ label: words('logStep', s), values: [at(s, 'cancel'), at(s, 'left')] })).filter((r) => r.values[0] + r.values[1] > 0);
  const quit = rowsPart(ctx, 'Where people quit', quitRows, [{ name: words('how', 'cancel') }, { name: words('how', 'left') }], {
    stacked: true,
    note: raw(ctx),
    sub: 'The last step they were on',
  });
  grid(ctx, f, quit);
  grid(ctx, countsPart(ctx, 'Opened from', d.from, 'logFrom'), countsPart(ctx, 'How Where was set', d.whereHow, 'whereHow'));
  grid(ctx, countsPart(ctx, 'Who can see it (saved catches)', d.share, shareWords), countsPart(ctx, 'Saved with a photo', d.withPhoto, 'photo'));
}

const OB_STEPS = ['experience', 'uses', 'styles', 'area', 'found', 'notifications', 'welcome'];
const OB_TITLES = {
  experience: 'Fishing experience',
  uses: 'What they want to use it for',
  styles: 'How they fish',
  found: 'Where they found out about us',
  notifications: 'Notifications',
};

export function onboarding(ctx, d) {
  const steps = list(d.steps);
  const froms = ['signup', 'card', 'settings'].filter((f) => steps.some((s) => s.from === f));
  const charts = froms.map((from) => {
    const rows = OB_STEPS.map((step) => steps.find((s) => s.from === from && s.step === step))
      .filter(Boolean)
      .map((s) => ({ label: words('obStep', s.step), values: [s.reached, s.done], extra: { left: fmt(s.left) } }));
    return rowsPart(ctx, `${words('obFrom', from)}: each step`, rows, [{ name: 'Reached' }, { name: 'Finished' }], {
      note: raw(ctx),
      sub: from === 'signup' ? 'Right after picking a username' : 'Opened again later',
      tableCols: [
        { key: 'label', label: 'Step' },
        { key: 'v0', label: 'Reached', num: true },
        { key: 'v1', label: 'Finished', num: true },
        { key: 'left', label: 'Left here', num: true },
      ],
    });
  });
  if (!charts.length) {
    const p = part('Each step', { note: raw(ctx) });
    p.body.append(h('p', { class: 'empty', text: 'Nobody has reached the questions yet.' }));
    charts.push(p);
  }
  const tapped = part('Personalize card taps', { sub: 'From Home, for people who signed up before the questions' });
  tapped.body.append(h('p', { class: 'big-number', text: fmt(d.personalize ?? 0) }));
  grid(ctx, ...charts, tapped);
  ctx.csv('Personalize card taps', ['Taps'], [[d.personalize ?? 0]]);
  const answers = list(d.answers);
  const answerParts = ['experience', 'uses', 'styles', 'found', 'notifications'].map((step) =>
    countsPart(
      ctx,
      OB_TITLES[step],
      answers.filter((a) => a.step === step).map((a) => ({ value: a.answer, n: a.n })),
      'obAnswer',
      { note: raw(ctx), valueLabel: 'People' },
    ),
  );
  for (let i = 0; i < answerParts.length; i += 2) grid(ctx, answerParts[i], answerParts[i + 1]);
  const others = list(d.others);
  const o = part('"Other" answers to Where did you find out about us?', { sub: 'Exactly as typed (the word filter already starred anything rude), newest first', wide: true });
  o.body.append(
    others.length
      ? h('ul', { class: 'others' }, others.map((x) => h('li', null, h('span', { class: 'other-text', text: x.text }), h('span', { class: 'other-at', text: fmtDate(x.at) }))))
      : h('p', { class: 'empty', text: 'Nobody has picked Other yet.' }),
  );
  ctx.csv('Other answers', ['Answer', 'When'], others.map((x) => [x.text, x.at]));
  ctx.add(o.root);
}

export function pro(ctx, d) {
  const tapped = countsPart(ctx, 'PRO features tapped', d.features, 'feature', { sub: 'Most first' });
  const split = rowsPart(
    ctx,
    'Locked or open when tapped',
    list(d.split).map((s) => ({ label: words('feature', s.value), values: [s.locked, s.open] })),
    [{ name: 'Locked (a free account)' }, { name: 'Open (a Pro account)' }],
    { stacked: true, note: raw(ctx) },
  );
  grid(ctx, tapped, split);
}

export function regions(ctx, d) {
  const provinces = countsPart(ctx, 'People by province', d.provinces, regionLabel, {
    note: raw(ctx),
    sub: "From each phone's latest app open (Where You Fish)",
    valueLabel: 'Phones',
  });
  const zones = list(d.zones);
  const zonePart = listPart(
    ctx,
    'People by Ontario fishing zone',
    zones.map((z) => ({ label: `Zone ${z.value}`, n: z.n })),
    { note: raw(ctx), sub: 'Zone order', valueLabel: 'Phones', extra: h('p', { class: 'chart-foot', text: `No zone set: ${fmt(d.noZone ?? 0)}` }) },
  );
  ctx.csv('No zone set', ['Phones'], [[d.noZone ?? 0]]);
  grid(ctx, provinces, zonePart);
}

export function fish(ctx, d) {
  const top = { limit: 20, sub: 'Top 20, most first' };
  grid(ctx, countsPart(ctx, 'Fish cards opened', d.cards, null, top), countsPart(ctx, 'Fish picked in the Map filter', d.mapFilter, null, top));
  grid(ctx, countsPart(ctx, 'Fish picked on Log a Catch', d.logged, null, top), countsPart(ctx, 'Tally taps by fish', d.tallied, null, top));
}

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const hourWords = (hr) => (hr === 0 ? '12 AM' : hr < 12 ? `${hr} AM` : hr === 12 ? '12 PM' : `${hr - 12} PM`);

export function when(ctx, d) {
  const cells = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const g of list(d.grid)) if (g.dow >= 1 && g.dow <= 7 && g.hour >= 0 && g.hour < 24) cells[g.dow - 1][g.hour] += Number(g.n) || 0;
  const max = Math.max(0, ...cells.flat());
  const p = part('App opens by day and hour', { sub: 'Toronto time. Lighter is busier.', wide: true });
  if (!max) p.body.append(h('p', { class: 'empty', text: 'Nothing yet.' }));
  else {
    p.body.append(
      h(
        'div',
        { class: 'heat-wrap' },
        h(
          'table',
          { class: 'heat', 'aria-label': 'App opens by day of the week and hour, Toronto time' },
          h('thead', null, h('tr', null, h('th', { scope: 'col', class: 'sr-col' }, ''), Array.from({ length: 24 }, (_, hr) => h('th', { scope: 'col', text: hr % 3 === 0 ? hourWords(hr).replace(' ', '') : '' })))),
          h(
            'tbody',
            null,
            cells.map((row, i) =>
              h(
                'tr',
                null,
                h('th', { scope: 'row', text: DOW[i] }),
                row.map((n, hr) => {
                  const bg = heatColour(n, max);
                  return h('td', { title: `${DOW[i]} ${hourWords(hr)}: ${fmt(n)} opens`, style: { background: bg } }, h('span', { class: 'sr', text: `${DOW[i]} ${hourWords(hr)}: ${fmt(n)}` }));
                }),
              ),
            ),
          ),
        ),
      ),
      heatScale(max),
    );
    const busiest = cells.flatMap((row, i) => row.map((n, hr) => ({ day: DOW[i], hour: hourWords(hr), n }))).sort((a, b) => b.n - a.n);
    p.body.append(
      tableView(
        [
          { key: 'day', label: 'Day' },
          { key: 'hour', label: 'Hour' },
          { key: 'n', label: 'Opens', num: true, format: fmt },
        ],
        busiest.filter((b) => b.n > 0),
      ),
    );
  }
  ctx.csv('App opens by day and hour (Toronto time)', ['Day', ...Array.from({ length: 24 }, (_, hr) => hourWords(hr))], cells.map((row, i) => [DOW[i], ...row]));
  ctx.add(p.root);
  const months = list(d.months);
  const m = part('App opens by month');
  if (!months.length) m.body.append(h('p', { class: 'empty', text: 'Nothing yet.' }));
  else {
    const { el, chart } = monthChart(months.map((x) => fmtMonth(x.month)), months.map((x) => Number(x.n) || 0), { name: 'App opens' });
    ctx.keep(chart);
    m.body.append(el, tableView([{ key: 'month', label: 'Month', format: fmtMonth }, { key: 'n', label: 'App opens', num: true, format: fmt }], months));
  }
  ctx.csv('App opens by month', ['Month', 'App opens'], months.map((x) => [x.month, x.n]));
  grid(ctx, m);
}

export function notifications(ctx, d) {
  const perm = list(d.permission);
  const total = perm.reduce((a, p) => a + (Number(p.n) || 0), 0);
  const allowed = Number(perm.find((p) => p.value === 'allowed')?.n) || 0;
  const s = share(allowed, total);
  ctx.add(tiles([{ label: 'Notifications allowed', value: s.text, sub: total ? `${fmt(allowed)} of ${fmt(total)} phones` : 'No phones yet' }]));
  const permColour = { allowed: C.good, denied: C.critical, not_asked: C.neutral };
  grid(
    ctx,
    countsPart(ctx, 'What phones said', perm, 'permission', { note: raw(ctx), sub: "Each phone's latest answer", colorOf: (v) => permColour[v], valueLabel: 'Phones' }),
    countsPart(ctx, 'Notifications opened, by type', d.opened, 'pushType'),
  );
  const mutes = list(d.mutes);
  const types = [...new Set(mutes.map((m) => m.type))];
  const lengths = ['15m', '1h', '8h', '24h', 'always', 'paused', 'off'].filter((l) => mutes.some((m) => m.length === l));
  const extra = [...new Set(mutes.map((m) => m.length))].filter((l) => !lengths.includes(l));
  const allLengths = [...lengths, ...extra];
  const p = part('Mutes, by type and length', { note: raw(ctx), wide: true });
  const rows = types.map((t) => ({
    type: words('muteType', t),
    ...Object.fromEntries(allLengths.map((l) => [l, mutes.filter((m) => m.type === t && m.length === l).reduce((a, m) => a + (Number(m.n) || 0), 0)])),
  }));
  p.body.append(
    dataTable([{ key: 'type', label: 'Type' }, ...allLengths.map((l) => ({ key: l, label: words('muteLength', l), num: true, format: (v) => (v ? fmt(v) : '-') }))], rows, {
      empty: 'Nobody has muted anything yet.',
    }),
  );
  ctx.csv('Mutes, by type and length', ['Type', ...allLengths.map((l) => words('muteLength', l))], rows.map((r) => [r.type, ...allLengths.map((l) => r[l])]));
  ctx.add(p.root);
}

export function health(ctx, d) {
  const loads = list(d.loads).map((l) => {
    const total = (Number(l.fast) || 0) + (Number(l.ok) || 0) + (Number(l.slow) || 0);
    return { label: words('screen', l.screen), values: [l.fast, l.ok, l.slow], extra: { slow: share(l.slow, total).text } };
  });
  const loadPart = rowsPart(
    ctx,
    'Load times by screen',
    loads,
    [
      { name: 'Under 1 second', color: C.good },
      { name: '1 to 3 seconds', color: C.warning },
      { name: 'Over 3 seconds', color: C.critical },
    ],
    {
      stacked: true,
      note: raw(ctx),
      tableCols: [
        { key: 'label', label: 'Screen' },
        { key: 'v0', label: 'Under 1 second', num: true },
        { key: 'v1', label: '1 to 3 seconds', num: true },
        { key: 'v2', label: 'Over 3 seconds', num: true },
        { key: 'slow', label: 'Slow share', num: true },
      ],
    },
  );
  grid(ctx, loadPart, countsPart(ctx, "Couldn't load, by screen", d.failed, null, { sub: 'With signal: the app kept going', color: C.critical }));
  grid(
    ctx,
    dailyPart(ctx, 'Crashes per day', [{ name: 'Crashes', data: d.crashes, color: C.critical }], { kind: 'bar' }),
    countsPart(ctx, 'Crashes by screen', d.crashRoutes, null, { color: C.critical }),
  );
  // Round J: the same groups as the daily #stats post, version and screen together.
  if (d.crashWhere) grid(ctx, countsPart(ctx, 'Crashes by version and screen', d.crashWhere, null, { sub: 'Like "1.0.4 in Compete"', color: C.critical }));
}

const ENGAGEMENT = [
  'tally_tap', 'log_saved', 'forecast_opened', 'small_boat_info_tapped', 'whats_open_opened', 'fish_card_opened', 'comp_created', 'comp_joined',
  'chat_message_sent', 'sticker_sent', 'friend_request_sent', 'friend_request_accepted', 'profile_viewed', 'smells_fishy_opened', 'post_liked', 'feedback_sent',
];

export function engagement(ctx, d) {
  const t = d.totals ?? {};
  ctx.add(tiles(ENGAGEMENT.map((n) => ({ label: words('event', n), value: fmt(t[n] ?? 0) }))));
  ctx.csv('Totals', ['Event', 'Count'], ENGAGEMENT.map((n) => [words('event', n), t[n] ?? 0]));
  grid(
    ctx,
    dailyPart(ctx, 'Tally taps per day', [{ name: 'Tally taps', data: d.tally }], { kind: 'bar' }),
    dailyPart(ctx, 'Catches logged per day', [{ name: 'Catches logged', data: d.logs }], { kind: 'bar' }),
  );
  grid(
    ctx,
    countsPart(ctx, 'Forecast opened from', d.forecastFrom, 'forecastFrom'),
    countsPart(ctx, 'Profiles viewed', d.profiles, 'whose'),
    countsPart(ctx, 'Chat messages, by chat', d.chats, 'chat'),
  );
}

/** Shared with the tournaments section. */
export const helpers = { grid, listPart, countsPart, rowsPart, raw };
