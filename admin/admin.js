// lunkertally.com/admin: the app owner's analytics. Log in with the app account's email and
// password; anyone who isn't the owner sees one line and a Log Out button, nothing else. The
// numbers come from admin_stats(section, range_days, everyone) and the tournament functions,
// which check the owner on the server (supabase/migrations/20261217020000_admin_stats.sql).
// Sections load as they scroll into view, two at a time.
//
// Round W1 (Dec 17, 2026): the page opens on "This week" (the few numbers that matter most, each
// with a trend line and the change against the week before) and Capacity as rings, both about
// now, above the range buttons. Below them the sections sit in groups (GROUPS), same numbers.

import { toCsv } from './csv.js';
import { setupCharts } from './charts.js';
import { loadCapacity } from './capacity-view.js';
import { makeClient } from './client.js';
import { errorWords, fmtDayLong, h, isMissingFunction, isNotOwner } from './lib.js';
import * as S from './sections.js';
import { capacityTile, loadTop } from './top.js';
import { tournaments } from './tournaments.js';

const config = window.LT_ADMIN ?? {};
const APP = config.appName || 'LunkerTally';

/** Every section, with one line on what it answers. The page shows them in GROUPS' order. */
export const SECTIONS = [
  { id: 'overview', title: 'Overview', blurb: 'Who opened the app, new installs, sign-ups, crashes and versions.' },
  { id: 'growth', title: 'Growth', blurb: 'Where people found out about us, and who stuck around.' },
  { id: 'first_week', title: 'First Week', blurb: 'What new installs did in their first 7 days, and whether it kept them.' },
  { id: 'retention', title: 'Retention', blurb: 'Weekly groups of new installs: who came back.' },
  { id: 'map', title: 'Map', blurb: 'Opens, searches, spot cards, directions, layers and filters.' },
  { id: 'spots', title: 'Spots', blurb: 'The spots people open and save most, and the ones that said CHECK.' },
  { id: 'missing', title: 'Missing Lakes', blurb: 'Waters people looked for and couldn\'t find.' },
  { id: 'log', title: 'Log a Catch', blurb: 'How far people get on the form, and where they quit.' },
  { id: 'onboarding', title: 'Onboarding', blurb: 'The questions after sign-up: each step and every answer.' },
  { id: 'pro', title: 'PRO Features', blurb: 'Which Pro features get tapped, locked or open.' },
  { id: 'regions', title: 'Regions', blurb: 'People by province and Ontario fishing zone.' },
  { id: 'fish', title: 'Fish', blurb: 'The fish people look up, filter, log and tally.' },
  { id: 'when', title: 'When', blurb: 'When people open the app.' },
  { id: 'notifications', title: 'Notifications', blurb: 'Who allows them, what gets opened, what gets muted.' },
  { id: 'health', title: 'Health', blurb: 'Load times, failed loads and crashes.' },
  { id: 'engagement', title: 'Engagement', blurb: 'Everything else people do, added up.' },
  { id: 'tournaments', title: 'Tournaments', blurb: 'Entries, the entry funnel, and running tournaments.' },
];

/** The groups the sections sit in, in page order. Every section is in exactly one. */
export const GROUPS = [
  { id: 'people', title: 'People', blurb: 'Who uses the app, where they came from, and who comes back.', sections: ['overview', 'growth', 'first_week', 'retention', 'onboarding', 'regions', 'when', 'notifications'] },
  { id: 'catches', title: 'Catches and posts', blurb: 'What people log, tally, like and enter.', sections: ['engagement', 'log', 'fish', 'tournaments'] },
  { id: 'map', title: 'Map, spots and Pro', blurb: 'Fishing Spots, the lakes people miss, and the Pro features they tap.', sections: ['map', 'spots', 'missing', 'pro'] },
  { id: 'crashes', title: 'Crashes and speed', blurb: 'Crashes, slow screens and failed loads.', sections: ['health'] },
];

/** The renderer for each section (sections.js and tournaments.js). */
export const RENDERERS = {
  overview: S.overview,
  growth: S.growth,
  first_week: S.first_week,
  retention: S.retention,
  map: S.map,
  spots: S.spots,
  missing: S.missing,
  log: S.log,
  onboarding: S.onboarding,
  pro: S.pro,
  regions: S.regions,
  fish: S.fish,
  when: S.when,
  notifications: S.notifications,
  health: S.health,
  engagement: S.engagement,
  tournaments,
};

const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: null, label: 'All time' },
];

const state = { range: 30, everyone: false };
const $ = (id) => document.getElementById(id);
let api = null;

function show(view) {
  for (const v of ['notset', 'signin', 'refused', 'dash', 'broken']) $(`view-${v}`).hidden = v !== view;
}

// ---------------------------------------------------------------- signing in

async function boot() {
  document.querySelectorAll('[data-app]').forEach((el) => (el.textContent = APP));
  if (!config.demo && (!config.url || !config.key)) return show('notset');
  if (!config.demo && !window.supabase) {
    $('broken-line').textContent = "Couldn't load the page's scripts. Reload to try again.";
    return show('broken');
  }
  if (config.demo) document.body.classList.add('demo');
  api = makeClient(config);
  $('signin-form').addEventListener('submit', signIn);
  for (const b of document.querySelectorAll('[data-signout]')) b.addEventListener('click', signOut);
  try {
    const session = await api.session();
    if (session) return enter(session);
  } catch {
    // A stale session: log in again.
  }
  show('signin');
  $('email').focus();
}

async function signIn(ev) {
  ev.preventDefault();
  const email = $('email').value.trim();
  const password = $('password').value;
  const err = $('signin-error');
  err.textContent = '';
  if (!email || !password) {
    err.textContent = 'Type your email and password.';
    (!email ? $('email') : $('password')).focus();
    return;
  }
  const button = $('signin-button');
  button.disabled = true;
  button.textContent = 'Logging In...';
  try {
    const session = await api.signIn(email, password);
    $('password').value = '';
    await enter(session);
  } catch (e) {
    err.textContent = /invalid login/i.test(e?.message ?? '') ? "That email and password didn't work." : errorWords(e);
  } finally {
    button.disabled = false;
    button.textContent = 'Log In';
  }
}

async function signOut() {
  try {
    await api.signOut();
  } finally {
    location.reload();
  }
}

function refuse(email) {
  $('refused-email').textContent = email ? `You're logged in as ${email}.` : '';
  for (const el of document.querySelectorAll('.who')) el.hidden = false;
  show('refused');
}

async function enter(session) {
  $('who-email').textContent = session.email;
  try {
    const rows = await api.rpc('my_profile');
    const me = Array.isArray(rows) ? rows[0] : rows;
    if (!me?.owner_tools) return refuse(session.email);
  } catch (e) {
    // An older server without owner_tools in my_profile: admin_stats decides below.
    if (!isMissingFunction(e) && isNotOwner(e)) return refuse(session.email);
  }
  for (const el of document.querySelectorAll('.who')) el.hidden = false;
  show('dash');
  buildDashboard();
}

// ---------------------------------------------------------------- the dashboard

const sections = [];
const queue = [];
let running = 0;

function buildDashboard() {
  if (sections.length) return;
  setupCharts();
  const notOwner = () => refuse($('who-email').textContent);
  // Round W1: This week, then Round N's Capacity, near the top. Neither follows the range: they're about now.
  loadTop(api, state.everyone, notOwner);
  loadCapacity(api, config, notOwner, capacityTile);
  const rangeRow = $('range');
  for (const r of RANGES) {
    rangeRow.append(
      h('button', {
        type: 'button',
        class: 'seg',
        'aria-pressed': String(r.days === state.range),
        text: r.label,
        onclick: (ev) => {
          state.range = r.days;
          for (const b of rangeRow.children) b.setAttribute('aria-pressed', String(b === ev.currentTarget));
          refreshAll();
        },
      }),
    );
  }
  $('everyone').addEventListener('change', (ev) => {
    state.everyone = ev.currentTarget.checked;
    loadTop(api, state.everyone, notOwner);
    refreshAll();
  });
  // Round I: the time-range bar sticks to the top and wraps to two or three lines on a phone. A jump
  // to a section (and Review's own scroll) stops under its real height, so it never covers a title or
  // a chart.
  const bar = document.querySelector('.filters');
  if (bar) {
    const keep = () => document.documentElement.style.setProperty('--filters-h', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
    keep();
    if (typeof ResizeObserver === 'function') new ResizeObserver(keep).observe(bar);
    else window.addEventListener('resize', keep);
  }
  const nav = $('nav');
  const host = $('sections');
  nav.append(h('li', null, h('a', { href: '#top', text: 'This week' })), h('li', null, h('a', { href: '#capacity', text: 'Capacity' })));
  for (const g of GROUPS) {
    const members = g.sections.map((id) => SECTIONS.find((s) => s.id === id)).filter(Boolean);
    nav.append(h('li', null, h('a', { href: `#g-${g.id}`, text: g.title })));
    const group = h(
      'section',
      { id: `g-${g.id}`, class: `group group-${g.id}`, 'aria-labelledby': `hg-${g.id}` },
      h(
        'header',
        { class: 'group-head' },
        h('h2', { id: `hg-${g.id}`, text: g.title }),
        h('p', { class: 'blurb', text: g.blurb }),
        members.length > 1 ? h('ul', { class: 'group-links', 'aria-label': `In ${g.title}` }, members.map((s) => h('li', null, h('a', { href: `#s-${s.id}`, text: s.title })))) : null,
      ),
    );
    host.append(group);
    for (const s of members) {
      const status = h('p', { class: 'status', role: 'status', text: 'Loads when you scroll here.' });
      const body = h('div', { class: 'section-body' });
      const download = h('button', { type: 'button', class: 'btn quiet small', text: 'Download CSV', disabled: true });
      const range = h('p', { class: 'range-line' });
      const el = h(
        'section',
        { id: `s-${s.id}`, class: 'section', 'aria-labelledby': `h-${s.id}` },
        h('header', { class: 'section-head' }, h('div', null, h('h3', { id: `h-${s.id}`, text: s.title }), h('p', { class: 'blurb', text: s.blurb }), range), download),
        status,
        body,
      );
      group.append(el);
      const sec = { ...s, el, body, status, range, download, loaded: false, queued: false, running: false, version: 0, charts: [], tables: [], env: null };
      download.addEventListener('click', () => downloadCsv(sec));
      sections.push(sec);
    }
  }
  const seen = new IntersectionObserver(
    (items) => {
      for (const it of items) {
        if (!it.isIntersecting) continue;
        const sec = sections.find((x) => x.el === it.target);
        if (sec && !sec.loaded && !sec.queued && !sec.running) enqueue(sec);
      }
    },
    { rootMargin: '400px 0px' },
  );
  for (const sec of sections) seen.observe(sec.el);
}

function enqueue(sec) {
  if (sec.queued) return;
  sec.queued = true;
  queue.push(sec);
  pump();
}

function pump() {
  while (running < 2 && queue.length) {
    const sec = queue.shift();
    sec.queued = false;
    sec.running = true;
    running += 1;
    load(sec).finally(() => {
      sec.running = false;
      running -= 1;
      pump();
    });
  }
}

function refreshAll() {
  for (const sec of sections) {
    if (sec.loaded || sec.queued || sec.running) {
      sec.version += 1;
      enqueue(sec);
    }
  }
}

async function loadTournaments() {
  const out = {};
  try {
    out.stats = await api.rpc('admin_stats', { section: 'tournaments', range_days: state.range, everyone: state.everyone });
  } catch (e) {
    if (isNotOwner(e)) throw e;
    out.statsError = e;
  }
  try {
    out.list = await api.rpc('tournament_admin_list');
  } catch (e) {
    if (isNotOwner(e)) throw e;
    if (isMissingFunction(e)) out.missing = true;
    else out.listError = e;
  }
  return out;
}

async function load(sec) {
  const version = ++sec.version;
  sec.el.classList.add('busy');
  sec.status.hidden = false;
  sec.status.classList.remove('error');
  sec.status.replaceChildren(sec.loaded ? 'Updating...' : 'Loading...');
  try {
    const payload = sec.id === 'tournaments' ? await loadTournaments() : await api.rpc('admin_stats', { section: sec.id, range_days: state.range, everyone: state.everyone });
    if (version !== sec.version) return;
    draw(sec, payload);
    sec.loaded = true;
    sec.status.hidden = true;
  } catch (e) {
    if (version !== sec.version) return;
    if (isNotOwner(e)) return refuse($('who-email').textContent);
    sec.status.classList.add('error');
    sec.status.replaceChildren(
      `Couldn't load this: ${errorWords(e)} `,
      h('button', { type: 'button', class: 'btn quiet small', text: 'Try Again', onclick: () => enqueue(sec) }),
    );
  } finally {
    if (version === sec.version) sec.el.classList.remove('busy');
  }
}

function draw(sec, payload) {
  for (const c of sec.charts) c.destroy();
  sec.charts = [];
  sec.tables = [];
  const env = sec.id === 'tournaments' ? (payload.stats ?? { clamped: false }) : payload;
  sec.env = env;
  sec.body.replaceChildren();
  const ctx = {
    env,
    add: (...els) => sec.body.append(...els),
    csv: (title, columns, rows) => sec.tables.push({ title, columns, rows }),
    keep: (chart) => sec.charts.push(chart),
  };
  try {
    if (sec.id === 'tournaments') tournaments(ctx, payload, { api, reload: () => load(sec) });
    else RENDERERS[sec.id](ctx, payload.data ?? {});
  } catch (e) {
    console.error(e);
    sec.body.append(h('p', { class: 'error', text: `Couldn't draw this part: ${e?.message ?? e}` }));
  }
  sec.range.textContent = env?.from
    ? `${fmtDayLong(env.from)} to ${fmtDayLong(env.to)}${env.everyone ? ', with your own use and test updates' : ''}`
    : '';
  sec.download.disabled = sec.tables.length === 0;
}

function downloadCsv(sec) {
  if (!sec.tables.length) return;
  const csv = toCsv([{ title: `${APP} ${sec.title}`, columns: ['From', 'To', 'Includes your own use'], rows: [[sec.env?.from ?? '', sec.env?.to ?? '', Boolean(sec.env?.everyone)]] }, ...sec.tables]);
  const blob = new Blob([String.fromCharCode(0xfeff), csv], { type: 'text/csv;charset=utf-8' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${APP.toLowerCase()}-${sec.id.replace(/_/g, '-')}-${sec.env?.from ?? 'now'}-to-${sec.env?.to ?? 'now'}.csv` });
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

boot();
