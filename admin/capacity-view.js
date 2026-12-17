// Round N, part 4: the Capacity section near the top of the admin page. The numbers come from
// admin_capacity() (owner only on the server, like admin_stats); the lines, levels and the upgrade
// line from capacity.js, the same code the #stats post uses (supabase/functions/_shared/capacity.ts).
// Data out (egress), Edge Function calls and Expo's numbers can't be read here without an account
// token, so the page links to Supabase's and Expo's own usage pages instead.
//
// Round W1 (Dec 17, 2026): each line is a ring with its percent in the middle (every one is a
// percent of its own limit), coloured by the level capacity.js gave it (green under 70%, yellow
// from 70%, red from 90%), with the numbers and the level word beside it. What each line means
// folds away under the rings.

import { capacityBars, expoUsageUrl, readCapacity, SUPABASE_USAGE_URL, upgradeLine } from './capacity.js';
import { errorWords, fmtTime, h, isMissingFunction, isNotOwner } from './lib.js';
import { ring } from './top.js';
import { LEVEL_WORD } from './viz.js';

function link(href, text) {
  return h('a', { href, text, target: '_blank', rel: 'noopener noreferrer' });
}

function links(config) {
  const parts = [
    'Data out (egress), Edge Function calls and the busiest moment for live chats: ',
    link(SUPABASE_USAGE_URL, "Supabase's Usage page"),
    ' (free: 5 GB data out a month). App update users (free: 1,000 a month) and builds: ',
  ];
  if (config.expoAccount) parts.push(link(expoUsageUrl(config.expoAccount), "Expo's Usage page"));
  else parts.push("Expo's Usage page (expo.dev, Account Settings, Usage)");
  parts.push('.');
  return parts;
}

/** One Capacity line: the ring, its name, its numbers and its level in words. */
export function drawRing(bar) {
  return h(
    'div',
    { class: `cap-item level-${bar.level}`, title: bar.note },
    ring(bar.pct, bar.level, { used: bar.used, label: bar.label }),
    h(
      'div',
      { class: 'cap-words' },
      h('strong', { class: 'cap-label', text: bar.label }),
      h('span', { class: 'cap-numbers', text: `${bar.usedText} of ${bar.limitText}` }),
      h('span', { class: `level-word level-${bar.level}`, text: LEVEL_WORD[bar.level] ?? 'Green' }),
    ),
  );
}

/** What each line means, folded away under the rings. */
function notes(bars) {
  return h(
    'details',
    { class: 'cap-notes' },
    h('summary', { text: 'What each one means' }),
    h('dl', null, bars.map((b) => [h('dt', { text: b.label }), h('dd', { text: b.note })])),
  );
}

/**
 * Loads and draws the section. Calls onNotOwner when the server says this isn't the owner, and
 * onBars with the lines once they're in (the top row's Capacity ring).
 */
export async function loadCapacity(api, config, onNotOwner, onBars = () => {}) {
  const status = document.getElementById('capacity-status');
  const barsEl = document.getElementById('capacity-bars');
  const line = document.getElementById('capacity-line');
  document.getElementById('capacity-links').replaceChildren(...links(config));
  status.hidden = false;
  status.classList.remove('error');
  status.textContent = 'Loading...';
  try {
    const numbers = readCapacity(await api.rpc('admin_capacity'));
    if (!numbers) throw new Error('the server sent no numbers');
    const bars = capacityBars(numbers);
    barsEl.replaceChildren(h('div', { class: 'cap-rings' }, bars.map(drawRing)), notes(bars));
    line.textContent = upgradeLine(bars);
    line.className = `cap-line level-${bars.some((b) => b.level === 'red') ? 'red' : bars.some((b) => b.level === 'yellow') ? 'yellow' : 'green'}`;
    status.textContent = numbers.at ? `Read ${fmtTime(numbers.at)}` : '';
    onBars(bars);
  } catch (e) {
    if (isNotOwner(e)) return onNotOwner();
    onBars([]);
    status.classList.add('error');
    if (isMissingFunction(e)) {
      status.textContent = "Capacity needs the next prod-setup (admin_capacity isn't on this server yet). Until then, the usage pages below have every number.";
      return;
    }
    status.replaceChildren(
      `Couldn't load this: ${errorWords(e)} `,
      h('button', { type: 'button', class: 'btn quiet small', text: 'Try Again', onclick: () => loadCapacity(api, config, onNotOwner, onBars) }),
    );
  }
}
