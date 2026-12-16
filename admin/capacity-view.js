// Round N, part 4: the Capacity section at the top of the admin page. The numbers come from
// admin_capacity() (owner only on the server, like admin_stats); the bars, colours and the upgrade
// line from capacity.js, the same code the #stats post uses (supabase/functions/_shared/capacity.ts).
// Data out (egress), Edge Function calls and Expo's numbers can't be read here without an account
// token, so the page links to Supabase's and Expo's own usage pages instead.

import { capacityBars, expoUsageUrl, readCapacity, SUPABASE_USAGE_URL, upgradeLine } from './capacity.js';
import { errorWords, fmtTime, h, isMissingFunction, isNotOwner } from './lib.js';

const WORD = { green: 'Green', yellow: 'Yellow', red: 'Red' };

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

export function drawBar(bar) {
  const width = `${Math.min(100, Math.max(bar.pct, bar.used > 0 ? 1 : 0))}%`;
  return h(
    'div',
    { class: `cap-bar level-${bar.level}` },
    h(
      'div',
      { class: 'cap-top' },
      h('strong', { class: 'cap-label', text: bar.label }),
      h('span', { class: 'cap-numbers', text: `${bar.usedText} of ${bar.limitText} · ${bar.pct}%` }),
      h('span', { class: 'cap-level', text: WORD[bar.level] }),
    ),
    h(
      'div',
      { class: 'cap-track', role: 'meter', 'aria-label': bar.label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.min(100, bar.pct)) },
      h('div', { class: 'cap-fill', style: { width } }),
    ),
    h('p', { class: 'cap-note', text: bar.note }),
  );
}

/** Loads and draws the section. Calls onNotOwner when the server says this isn't the owner. */
export async function loadCapacity(api, config, onNotOwner) {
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
    barsEl.replaceChildren(...bars.map(drawBar));
    line.textContent = upgradeLine(bars);
    line.className = `cap-line level-${bars.some((b) => b.level === 'red') ? 'red' : bars.some((b) => b.level === 'yellow') ? 'yellow' : 'green'}`;
    status.textContent = numbers.at ? `Read ${fmtTime(numbers.at)}` : '';
  } catch (e) {
    if (isNotOwner(e)) return onNotOwner();
    status.classList.add('error');
    if (isMissingFunction(e)) {
      status.textContent = "Capacity needs the next prod-setup (admin_capacity isn't on this server yet). Until then, the usage pages below have every number.";
      return;
    }
    status.replaceChildren(
      `Couldn't load this: ${errorWords(e)} `,
      h('button', { type: 'button', class: 'btn quiet small', text: 'Try Again', onclick: () => loadCapacity(api, config, onNotOwner) }),
    );
  }
}
