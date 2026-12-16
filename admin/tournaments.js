// Tournaments: the numbers (admin_stats('tournaments')), the list with Start, End Early and
// Cancel, a form for a new one (always a draft first), the entry review with both photos, the
// checks and a Smells Fishy? reading, and picking the winners once a tournament has ended.
// Every call is an owner-only server function; this page only asks.
//
// The functions may not be on a server yet: then the section says so in one line.

import { C, dataTable, funnel, part } from './charts.js';
import { FISHY_LABEL, HINT_NOT_PROOF, laterLine, smellsFishy } from './smells-fishy.js';
import { TZ, errorWords, fmt, fmtLength, fmtTime, h, isMissingFunction, words } from './lib.js';
import { RAW_NOTE } from './sections.js';

export const NOT_SET_UP = "Tournaments aren't set up on this server yet.";

const KINDS = ['longest_walleye', 'longest_bass', 'longest_pike', 'most_species'];
const KIND_NAME = { longest_walleye: 'Walleye', longest_bass: 'Bass', longest_pike: 'Pike', most_species: 'Most Species' };
const list = (v) => (Array.isArray(v) ? v : []);
const pad = (n) => String(n).padStart(2, '0');

// What stays open across a reload of the section: the review or winners panel, and the line
// that says a draft was made.
let openPanel = null;
let flash = '';

// ---------------------------------------------------------------- Toronto time

/** The wall clock in Toronto for an instant: { year, month, day, hour, minute, second }. */
export function torontoParts(date) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = Object.fromEntries(f.formatToParts(date).filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour % 24, minute: parts.minute, second: parts.second };
}

function offsetAt(ms) {
  const p = torontoParts(new Date(ms));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** The instant a Toronto wall clock time names. */
export function fromToronto(year, month, day, hour = 0, minute = 0, second = 0) {
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  let t = wall - offsetAt(wall);
  t = wall - offsetAt(t);
  return new Date(t);
}

/** A datetime-local value ("2026-12-01T00:00:00") read as Toronto time. Null when it isn't one. */
export function torontoInput(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(value ?? ''));
  if (!m) return null;
  return fromToronto(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0));
}

/** The first and last moment of this month in Toronto, as datetime-local values. */
export function thisMonth(now = new Date()) {
  const p = torontoParts(now);
  const last = new Date(Date.UTC(p.year, p.month, 0)).getUTCDate();
  return { start: `${p.year}-${pad(p.month)}-01T00:00:00`, end: `${p.year}-${pad(p.month)}-${pad(last)}T23:59:59` };
}

/** "January Walleye Tournament" from the type and the start. */
export function tournamentName(kind, startValue) {
  const start = torontoInput(startValue) ?? new Date();
  const month = start.toLocaleDateString('en-CA', { month: 'long', timeZone: TZ });
  return `${month} ${KIND_NAME[kind] ?? 'Fishing'} Tournament`;
}

// ---------------------------------------------------------------- small pieces

function stateBadge(state) {
  return h('span', { class: `badge state-${state}` }, words('tState', state));
}

/** A button that asks once more before it acts, like the app's two taps. */
function twoTap(label, sure, act, cls = 'btn quiet') {
  let armed = false;
  let timer;
  const b = h('button', {
    type: 'button',
    class: cls,
    text: label,
    onclick: async () => {
      if (!armed) {
        armed = true;
        b.textContent = sure;
        b.classList.add('armed');
        timer = setTimeout(() => {
          armed = false;
          b.textContent = label;
          b.classList.remove('armed');
        }, 5000);
        return;
      }
      clearTimeout(timer);
      b.disabled = true;
      await act();
      armed = false;
      b.disabled = false;
      b.textContent = label;
      b.classList.remove('armed');
    },
  });
  return b;
}

function check(label, ok, detail) {
  return h('li', { class: ok == null ? 'check none' : ok ? 'check ok' : 'check bad' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', { class: 'check-label', text: label }), h('strong', { text: detail ?? (ok ? 'Yes' : 'No') }));
}

/** smellsFishy's input from the review list's catches (Toronto time; trips aren't known here). */
function fishyInput(rows) {
  return list(rows).map((r) => {
    const p = torontoParts(new Date(r.caught_at));
    return {
      caught_at: new Date(r.caught_at).toISOString(),
      species: r.species ?? '',
      length_mm: r.length_mm ?? null,
      logged_later: Boolean(r.logged_later),
      on_trip: false,
      local_hour: p.hour,
      local_day: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
    };
  });
}

const FISHY_COLOUR = { fresh: C.good, off: C.warning, fishy: C.critical };

// ---------------------------------------------------------------- the section

/**
 * Draws the tournaments section. payload: { stats, list, missing, listError, statsError } from
 * admin.js's loader; api: { rpc, signedUrl }; reload: draws the section again from the server.
 */
export function tournaments(ctx, payload, { api, reload }) {
  if (payload.missing) {
    const p = part('Tournaments');
    p.body.append(h('p', { class: 'empty big', text: NOT_SET_UP }));
    ctx.add(p.root);
    return;
  }

  // The numbers.
  const stats = payload.stats?.data ?? {};
  const ts = list(stats.tournaments);
  const withTests = Boolean(payload.stats?.everyone);
  const numbers = part('Entries per tournament', { sub: withTests ? 'Every tournament that has started, test ones too' : 'Every real tournament that has started (test ones show with the switch on)' });
  const cols = [
    { key: 'name', label: 'Tournament' },
    { key: 'state', label: 'State', format: (v) => words('tState', v) },
    { key: 'entries', label: 'Entries', num: true, format: fmt },
    { key: 'anglers', label: 'Anglers', num: true, format: fmt },
    { key: 'pending', label: 'Pending', num: true, format: fmt },
    { key: 'verified', label: 'Verified', num: true, format: fmt },
    { key: 'disqualified', label: 'Out', num: true, format: fmt },
  ];
  numbers.body.append(dataTable(cols, ts, { empty: payload.statsError ? `Couldn't load the numbers: ${errorWords(payload.statsError)}` : 'No tournament numbers yet.' }));
  ctx.csv('Entries per tournament', cols.map((c) => c.label), ts.map((t) => [t.name, t.state, t.entries, t.anglers, t.pending, t.verified, t.disqualified]));
  const funnels = list(stats.funnel);
  const nameOf = (id) => ts.find((t) => t.id === id)?.name ?? list(payload.list).find((t) => t.id === id)?.name ?? 'A tournament';
  const funnelParts = funnels.slice(0, 6).map((f) => {
    const p = part(`Entering: ${nameOf(f.tournament)}`, { note: payload.stats?.clamped ? RAW_NOTE : null });
    p.body.append(
      funnel([
        { label: 'Viewed', n: f.viewed },
        { label: 'Started an entry', n: f.started },
        { label: 'Sent it in', n: f.submitted },
      ]),
    );
    const left = list(f.abandoned).map((a) => ({ step: words('entryStep', a.step), n: a.n }));
    if (left.length) p.body.append(h('p', { class: 'sub', text: 'Where people stopped' }), dataTable([{ key: 'step', label: 'Step' }, { key: 'n', label: 'Stopped', num: true, format: fmt }], left));
    return p.root;
  });
  ctx.csv(
    'Entry funnel',
    ['Tournament', 'Viewed', 'Started', 'Sent in', 'Stopped at'],
    funnels.map((f) => [nameOf(f.tournament), f.viewed, f.started, f.submitted, list(f.abandoned).map((a) => `${words('entryStep', a.step)}: ${a.n}`)]),
  );
  const numbersGrid = h('div', { class: 'grid' }, numbers.root, ...funnelParts);

  // The list, with what can be done to each.
  const all = list(payload.list);
  const manage = part('Your tournaments', { wide: true });
  const review = h('div', { class: 'review-area' });
  if (payload.listError) manage.body.append(h('p', { class: 'error', text: `Couldn't load the list: ${errorWords(payload.listError)}` }));
  else if (!all.length) manage.body.append(h('p', { class: 'empty', text: 'No tournaments yet. Make one below.' }));
  else manage.body.append(h('ul', { class: 'tlist' }, all.map((t) => tournamentRow(t, { api, reload, review }))));
  ctx.csv(
    'Tournaments',
    ['Name', 'Type', 'Starts', 'Ends', 'State', 'Test', 'Code word', 'Entries', 'Anglers', 'Pending', 'Verified', 'Out', 'Winners'],
    all.map((t) => [t.name, words('kind', t.kind), t.starts_at, t.ends_at, t.state, t.test, t.code_word, t.entries, t.anglers, t.pending, t.verified, t.disqualified, list(t.winners).map((w) => `${w.place}: ${w.username}`)]),
  );
  if (flash) {
    manage.body.prepend(h('p', { class: 'done', role: 'status', text: flash }));
    flash = '';
  }
  ctx.add(manage.root, review);
  const again = openPanel && all.find((t) => t.id === openPanel.id);
  if (again) (openPanel.kind === 'review' ? openReview : openWinners)(again, { api, reload, review }, false);
  else openPanel = null;

  ctx.add(createForm({ api, reload }).root, numbersGrid);
}

function tournamentRow(t, { api, reload, review }) {
  const act = (fn, args) => async () => {
    try {
      await api.rpc(fn, args);
      await reload();
    } catch (e) {
      msg.textContent = errorWords(e);
    }
  };
  const msg = h('p', { class: 'error', role: 'status' });
  const buttons = [];
  if (t.state === 'draft') buttons.push(twoTap('Start', t.test ? 'Start It (just you)' : 'Start It (everyone gets told)', act('tournament_start', { t: t.id }), 'btn quiet go'));
  if (t.state === 'live') buttons.push(twoTap('End Early', 'Sure? End It Now', act('tournament_end_early', { t: t.id })));
  if (['draft', 'upcoming', 'live'].includes(t.state)) buttons.push(twoTap('Cancel', 'Sure? Cancel It', act('tournament_cancel', { t: t.id }), 'btn quiet danger'));
  const sent = (Number(t.pending) || 0) + (Number(t.verified) || 0) + (Number(t.disqualified) || 0);
  if (sent > 0) buttons.push(h('button', { type: 'button', class: 'btn quiet', text: `Review Entries${t.pending ? ` (${t.pending} waiting)` : ''}`, onclick: () => openReview(t, { api, reload, review }) }));
  if (t.state === 'ended') buttons.push(h('button', { type: 'button', class: 'btn quiet go', text: 'Pick Winners', onclick: () => openWinners(t, { api, reload, review }) }));
  const winners = list(t.winners).sort((a, b) => a.place - b.place);
  return h(
    'li',
    { class: 'trow' },
    h(
      'div',
      { class: 'trow-head' },
      h('strong', { class: 'tname', text: t.name }),
      stateBadge(t.state),
      t.test ? h('span', { class: 'badge test', text: 'TEST' }) : null,
      t.code_word ? h('span', { class: 'badge', text: 'Code word' }) : null,
    ),
    h('p', { class: 'tmeta', text: `${words('kind', t.kind)} · Ontario · ${fmtTime(t.starts_at)} to ${fmtTime(t.ends_at)}` }),
    h(
      'p',
      { class: 'tcounts' },
      `${fmt(t.pending)} pending · ${fmt(t.verified)} verified · ${fmt(t.disqualified)} out · ${fmt(t.anglers)} anglers still in`,
    ),
    winners.length ? h('p', { class: 'twinners', text: `Winners: ${winners.map((w) => `${w.place}. ${w.username}`).join(', ')}` }) : null,
    buttons.length ? h('div', { class: 'actions' }, buttons) : null,
    msg,
  );
}

// ---------------------------------------------------------------- review

async function openReview(t, { api, reload, review }, scroll = true) {
  openPanel = { kind: 'review', id: t.id };
  review.replaceChildren(h('p', { class: 'loading', text: `Loading ${t.name}'s entries...` }));
  if (scroll) review.scrollIntoView({ behavior: 'smooth', block: 'start' });
  let entries;
  try {
    entries = list(await api.rpc('tournament_review_list', { t: t.id }));
  } catch (e) {
    review.replaceChildren(h('p', { class: 'error', text: isMissingFunction(e) ? NOT_SET_UP : `Couldn't load the entries: ${errorWords(e)}` }));
    return;
  }
  const p = part(`Review: ${t.name}`, { wide: true, sub: 'Top 10 on the board first. Photo links last 10 minutes.' });
  p.root.prepend(h('button', { type: 'button', class: 'btn quiet close', text: 'Close', onclick: () => { openPanel = null; review.replaceChildren(); } }));
  if (!entries.length) p.body.append(h('p', { class: 'empty', text: 'No entries yet.' }));
  p.body.append(h('ol', { class: 'entries' }, entries.map((e) => entryCard(e, t, { api, reload, review }))));
  review.replaceChildren(p.root);
}

function photo(api, path, alt) {
  const img = h('img', { alt, loading: 'lazy', decoding: 'async' });
  const link = h('a', { class: 'photo', target: '_blank', rel: 'noopener noreferrer' }, img);
  if (!path) return h('div', { class: 'photo none', text: 'No photo' });
  api
    .signedUrl(path)
    .then((url) => {
      img.src = url;
      link.href = url;
    })
    .catch(() => link.replaceChildren(h('span', { class: 'error', text: "Couldn't load the photo" })));
  return link;
}

function entryCard(e, t, ctx) {
  const { api } = ctx;
  const msg = h('p', { class: 'error', role: 'status' });
  const decide = async (decision, why) => {
    try {
      await api.rpc('tournament_review', { entry: e.id, decision, why: why ?? null });
      await ctx.reload();
    } catch (err) {
      msg.textContent = errorWords(err);
    }
  };
  const reading = smellsFishy(fishyInput(e.fishy));
  const later = laterLine(reading);
  const reused = list(e.reused);
  const why = h('input', { type: 'text', class: 'input', placeholder: 'Why? (the angler sees this)', maxlength: '200', 'aria-label': 'Why it was disqualified' });
  const dqBox = h(
    'div',
    { class: 'dq', hidden: true },
    why,
    h('button', {
      type: 'button',
      class: 'btn quiet danger',
      text: 'Disqualify',
      onclick: () => {
        if (!why.value.trim()) {
          msg.textContent = 'Say why first.';
          why.focus();
          return;
        }
        decide('disqualified', why.value.trim());
      },
    }),
    h('button', { type: 'button', class: 'btn quiet', text: 'Back', onclick: () => (dqBox.hidden = true) }),
  );
  const buttons = [];
  if (e.state !== 'verified') buttons.push(h('button', { type: 'button', class: 'btn quiet go', text: 'Verify', onclick: () => decide('verified') }));
  if (e.state !== 'disqualified')
    buttons.push(
      h('button', {
        type: 'button',
        class: 'btn quiet danger',
        text: 'Disqualify...',
        onclick: () => {
          dqBox.hidden = false;
          why.focus();
        },
      }),
    );
  if (e.state !== 'pending') buttons.push(h('button', { type: 'button', class: 'btn quiet', text: 'Back to Pending', onclick: () => decide('pending') }));
  const isLength = t.kind !== 'most_species';
  return h(
    'li',
    { class: `entry state-${e.state}` },
    h(
      'div',
      { class: 'entry-head' },
      e.rank ? h('span', { class: 'rank', text: `#${e.rank}` }) : null,
      h('strong', { text: e.username ?? 'Deleted Angler' }),
      h('span', { class: 'entry-fish', text: `${e.species ?? ''}${isLength || e.length_mm ? ` · ${fmtLength(e.length_mm)}` : ''}` }),
      h('span', { class: `badge entry-${e.state}`, text: words('entryState', e.state) }),
    ),
    h('p', { class: 'tmeta', text: `Caught ${fmtTime(e.caught_at)} · Sent in ${fmtTime(e.entered_at)}` }),
    e.state === 'disqualified' && e.reason ? h('p', { class: 'reason', text: `Why: ${e.reason}` }) : null,
    h(
      'div',
      { class: 'entry-body' },
      h(
        'div',
        { class: 'photos' },
        h('figure', null, photo(api, e.board_path, `Board photo for ${e.username}'s entry`), h('figcaption', { text: 'On the board' })),
        h('figure', null, photo(api, e.holding_path, `Holding photo for ${e.username}'s entry`), h('figcaption', { text: 'Holding it' })),
      ),
      h(
        'div',
        { class: 'entry-checks' },
        h(
          'ul',
          { class: 'checks' },
          check('Caught in Ontario', Boolean(e.in_region)),
          check('Caught in the dates', Boolean(e.in_dates)),
          check(
            'Photo used before',
            reused.length === 0,
            reused.length ? `Yes: ${reused.map((r) => (r.entry_id ? (r.username ?? 'another entry') : 'their own older photo')).join(', ')}` : 'No',
          ),
          check('Code word that day', null, e.code_word ? `"${e.code_word}": is it on the board?` : 'Not needed'),
          // Round L: friends who said they were there (I Was There). A hint: friends vouch for friends.
          check('Friends who were there', null, list(e.vouches).length ? list(e.vouches).map((v) => v.username).join(', ') : 'None'),
          check('OK to share on socials', Boolean(e.socials_ok)),
        ),
        h(
          'div',
          { class: 'fishy' },
          h('p', { class: 'fishy-head' }, h('span', { class: 'dot', style: { background: FISHY_COLOUR[reading.level] }, 'aria-hidden': 'true' }), 'Smells Fishy? ', h('strong', { text: FISHY_LABEL[reading.level] })),
          h('p', { class: 'sub', text: `Read from ${fmt(reading.total)} of their catches around then. Trips aren't known here, so late night catches count.` }),
          reading.reasons.length ? h('ul', { class: 'reasons' }, reading.reasons.map((r) => h('li', { text: r }))) : null,
          later ? h('p', { class: 'sub', text: later }) : null,
          h('p', { class: 'sub', text: HINT_NOT_PROOF }),
        ),
      ),
    ),
    h('div', { class: 'actions' }, buttons),
    dqBox,
    msg,
  );
}

// ---------------------------------------------------------------- winners

async function openWinners(t, { api, reload, review }, scroll = true) {
  openPanel = { kind: 'winners', id: t.id };
  review.replaceChildren(h('p', { class: 'loading', text: `Loading ${t.name}'s verified entries...` }));
  if (scroll) review.scrollIntoView({ behavior: 'smooth', block: 'start' });
  let entries;
  try {
    entries = list(await api.rpc('tournament_review_list', { t: t.id }));
  } catch (e) {
    review.replaceChildren(h('p', { class: 'error', text: isMissingFunction(e) ? NOT_SET_UP : `Couldn't load the entries: ${errorWords(e)}` }));
    return;
  }
  // One choice per angler with a verified entry, best first (board order).
  const seen = new Set();
  const anglers = entries
    .filter((e) => e.state === 'verified')
    .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999))
    .filter((e) => !seen.has(e.user_id) && seen.add(e.user_id))
    .map((e) => ({ id: e.user_id, label: `${e.username}${e.length_mm ? ` · ${fmtLength(e.length_mm)}` : ''}` }));
  const p = part(`Winners: ${t.name}`, { wide: true, sub: 'Only anglers with a verified entry. Second and third can stay empty.' });
  p.root.prepend(h('button', { type: 'button', class: 'btn quiet close', text: 'Close', onclick: () => { openPanel = null; review.replaceChildren(); } }));
  if (!anglers.length) {
    p.body.append(h('p', { class: 'empty', text: 'No verified entries yet. Review the entries first.' }));
    review.replaceChildren(p.root);
    return;
  }
  const select = (label, required, preset) =>
    h(
      'select',
      { class: 'input', 'aria-label': label },
      h('option', { value: '', text: required ? 'Pick an angler' : 'Nobody' }),
      anglers.map((a) => h('option', { value: a.id, text: a.label, selected: a.id === preset })),
    );
  const first = select('First place', true, anglers[0]?.id);
  const second = select('Second place', false, anglers[1]?.id);
  const third = select('Third place', false, anglers[2]?.id);
  const msg = h('p', { class: 'error', role: 'status' });
  const save = twoTap('Save Winners', 'Sure? Save Them', async () => {
    const picks = [first.value, second.value, third.value].filter(Boolean);
    if (!first.value) {
      msg.textContent = 'Pick first place.';
      save.disabled = false;
      return;
    }
    if (new Set(picks).size !== picks.length) {
      msg.textContent = 'One angler can only win one place.';
      save.disabled = false;
      return;
    }
    try {
      await api.rpc('tournament_pick_winners', { t: t.id, first_user: first.value, second_user: second.value || null, third_user: third.value || null });
      openPanel = null;
      flash = `Saved the winners for ${t.name}.`;
      await reload();
    } catch (e) {
      msg.textContent = errorWords(e);
      save.disabled = false;
    }
  }, 'btn quiet go');
  p.body.append(
    h('div', { class: 'winners-grid' }, h('label', { class: 'field' }, h('span', { text: 'First' }), first), h('label', { class: 'field' }, h('span', { text: 'Second' }), second), h('label', { class: 'field' }, h('span', { text: 'Third' }), third)),
    h('div', { class: 'actions' }, save),
    msg,
  );
  review.replaceChildren(p.root);
}

// ---------------------------------------------------------------- a new tournament

function createForm({ api, reload }) {
  const p = part('New tournament', { wide: true, sub: 'It starts as a draft: nothing happens until you tap Start.' });
  const month = thisMonth();
  const kind = h('select', { class: 'input', id: 't-kind' }, KINDS.map((k) => h('option', { value: k, text: words('kind', k) })));
  const starts = h('input', { class: 'input', id: 't-starts', type: 'datetime-local', step: '1', value: month.start });
  const ends = h('input', { class: 'input', id: 't-ends', type: 'datetime-local', step: '1', value: month.end });
  const name = h('input', { class: 'input', id: 't-name', type: 'text', maxlength: '60', value: tournamentName(kind.value, starts.value) });
  let nameTouched = false;
  name.addEventListener('input', () => (nameTouched = true));
  const refreshName = () => {
    if (!nameTouched) name.value = tournamentName(kind.value, starts.value);
  };
  kind.addEventListener('change', refreshName);
  starts.addEventListener('change', refreshName);
  const code = h('input', { type: 'checkbox', id: 't-code', class: 'switch-input' });
  const test = h('input', { type: 'checkbox', id: 't-test', class: 'switch-input', checked: true });
  const errs = { name: h('p', { class: 'field-error' }), dates: h('p', { class: 'field-error' }) };
  const msg = h('p', { class: 'error', role: 'status' });
  const done = h('p', { class: 'done', role: 'status' });
  const field = (label, input, forId, err) => h('div', { class: 'field' }, h('label', { for: forId, text: label }), input, err ?? null);
  const switchRow = (input, label, line) =>
    h('label', { class: 'switch', for: input.id }, input, h('span', { class: 'switch-track', 'aria-hidden': 'true' }), h('span', { class: 'switch-text' }, h('strong', { text: label }), line ? h('small', { text: line }) : null));
  const button = h('button', { type: 'submit', class: 'btn main', text: 'Make the Draft' });
  const form = h(
    'form',
    {
      class: 'form tform',
      novalidate: true,
      onsubmit: async (ev) => {
        ev.preventDefault();
        msg.textContent = '';
        done.textContent = '';
        errs.name.textContent = '';
        errs.dates.textContent = '';
        const s = torontoInput(starts.value);
        const e = torontoInput(ends.value);
        let bad = null;
        if (name.value.trim().length < 2) {
          errs.name.textContent = 'Give it a name.';
          bad = bad ?? name;
        }
        if (!s || !e) {
          errs.dates.textContent = 'Pick when it starts and ends.';
          bad = bad ?? starts;
        } else if (e <= s) {
          errs.dates.textContent = 'It has to end after it starts.';
          bad = bad ?? ends;
        }
        if (bad) {
          bad.focus();
          return;
        }
        button.disabled = true;
        try {
          await api.rpc('tournament_create', {
            t_name: name.value.trim(),
            t_kind: kind.value,
            t_starts: s.toISOString(),
            t_ends: e.toISOString(),
            t_code_word: code.checked,
            t_test: test.checked,
          });
          flash = `Made "${name.value.trim()}" as a draft. Start it from the list when it's ready.`;
          await reload();
        } catch (err) {
          msg.textContent = isMissingFunction(err) ? NOT_SET_UP : errorWords(err);
        } finally {
          button.disabled = false;
        }
      },
    },
    h('div', { class: 'form-grid' }, field('Type', kind, 't-kind'), field('Name', name, 't-name', errs.name), field('Starts (Toronto time)', starts, 't-starts'), field('Ends (Toronto time)', ends, 't-ends', errs.dates), h('div', { class: 'field' }, h('span', { class: 'label', text: 'Region' }), h('p', { class: 'fixed', text: 'Ontario' }))),
    switchRow(code, 'Require a Code Word', 'A word a day that has to be on the board photo'),
    switchRow(test, 'Test only (just me)', 'Everyone gets a notification when a real tournament starts.'),
    h('div', { class: 'actions' }, button),
    msg,
    done,
  );
  p.body.append(form);
  return p;
}

