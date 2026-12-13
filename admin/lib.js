// Small helpers for the admin page: building the page safely (text always goes in as text,
// never as HTML), numbers, days and times, and the words for each value the app sends.

/** Makes an element. Strings and numbers among the children become text nodes. */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key === 'style') Object.assign(el.style, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (['value', 'checked', 'disabled', 'selected', 'hidden'].includes(key)) el[key] = value;
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const TZ = 'America/Toronto';

/** 1,234 (a dash for nothing). */
export function fmt(n) {
  if (n == null || Number.isNaN(Number(n))) return '-';
  return Number(n).toLocaleString('en-CA');
}

/** 1,284, 12.9K, 4.2M for an axis or a tile. */
export function compact(n) {
  const v = Number(n);
  if (Math.abs(v) < 10000) return v.toLocaleString('en-CA');
  return new Intl.NumberFormat('en-CA', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
}

const dayDate = (day) => new Date(`${String(day).slice(0, 10)}T12:00:00Z`);

/** "Dec 13" for a "2026-12-13" day. */
export function fmtDay(day) {
  return dayDate(day).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** "Sun, Dec 13, 2026". */
export function fmtDayLong(day) {
  return dayDate(day).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/** "Dec 13, 7:42 p.m." in Toronto time, for a timestamp. */
export function fmtTime(ts) {
  if (!ts) return '-';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TZ });
}

/** "Dec 13, 2026" in Toronto time, for a timestamp. */
export function fmtDate(ts) {
  if (!ts) return '-';
  return new Date(ts).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ });
}

/** "Dec 2026" for a "2026-12" month. */
export function fmtMonth(month) {
  return new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/**
 * A share that never looks surer than it is: "3 of 4" under 20, "64%" from 20 up, "Not yet"
 * when nobody is old enough to tell. `full` always has both.
 */
export function share(n, of) {
  if (!of) return { text: 'Not yet', pct: null, full: 'Not enough time has passed yet' };
  const pct = (Number(n) / Number(of)) * 100;
  return { text: of < 20 ? `${fmt(n)} of ${fmt(of)}` : `${Math.round(pct)}%`, pct, full: `${fmt(n)} of ${fmt(of)} (${Math.round(pct)}%)` };
}

/** "24¼ in (61.6 cm)" from millimetres: inches to the nearest quarter, like the app. */
export function fmtLength(mm) {
  if (mm == null) return '-';
  const quarters = Math.round((Number(mm) / 25.4) * 4);
  const whole = Math.floor(quarters / 4);
  const frac = ['', '¼', '½', '¾'][quarters % 4];
  return `${whole}${frac} in (${(Number(mm) / 10).toFixed(1)} cm)`;
}

/** The first letter up, underscores to spaces: the fallback for any value we have no words for. */
export function titleCase(value) {
  const text = String(value ?? '').replace(/_/g, ' ').trim();
  return text ? text[0].toUpperCase() + text.slice(1) : 'Not set';
}

const PROVINCES = {
  AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador',
  NS: 'Nova Scotia', NT: 'Northwest Territories', NU: 'Nunavut', ON: 'Ontario', PE: 'Prince Edward Island',
  QC: 'Quebec', SK: 'Saskatchewan', YT: 'Yukon',
};

/** "Ontario", "NY (US)", "Outside Canada and the US" for a "CA-ON" style value. */
export function regionLabel(value) {
  const [country, province] = String(value ?? '').split('-');
  if (country === 'CA') return PROVINCES[province] ?? (province && province !== '?' ? `${province} (Canada)` : 'Canada, no province');
  if (country === 'US') return province && province !== '?' ? `${province} (US)` : 'US, no state';
  if (country === 'ZZ') return 'Outside Canada and the US';
  return 'Not set';
}

// The words for each value the app sends (src/features/analytics/events.json).
const WORDS = {
  bool: { true: 'Yes', false: 'No' },
  found: { true: 'Found it', false: "Didn't find it" },
  platform: { ios: 'iPhone', android: 'Android', web: 'Web', unknown: 'Unknown' },
  mapFrom: { tab: 'Map tab', home: 'Home', fish_card: 'Fish card', whats_open: "What's Open", link: 'A link' },
  result: { water: 'A water', town: 'A town', place: 'A place', none: 'Nothing' },
  tier: { popular: 'Popular (free)', pro: 'Pro only', hidden_gem: 'Hidden Gem' },
  answer: { yes: 'YES', no: 'NO', check: 'CHECK' },
  access: { green: 'Public access (green)', amber: 'None on file (amber)', none: 'No access line' },
  app: { apple: 'Apple Maps', google: 'Google Maps' },
  to: { launch: 'A launch', pin: 'A pin', water: 'The water' },
  layer: {
    satellite: 'Satellite', launches: 'Launches', sanctuaries: 'Fish Sanctuaries', depth: 'Depth', stocked: 'Stocked Waters',
    zones: 'Fishing Zones', catches: 'Catches (Pro)', mine: 'My Catches',
  },
  filter: {
    open_all_year: 'Open All Year', launch: 'Has a Launch', stocked: 'Stocked', ring_10: '10 km ring', ring_25: '25 km ring',
    ring_50: '50 km ring', ring_100: '100 km ring', date: 'Pick a Date', clear: 'Clear Filters',
  },
  logFrom: { journal: 'Journal', tally_toast: "Tally's toast", add_details: 'Add Details', tally_plus: "Tally's +", trip: 'A trip', other: 'Other' },
  whereHow: { photo: 'From the photo', my_location: 'Use My Location', list: 'Waters Near You', search: 'Search Any Water', map: 'Pick on Map', auto: 'Filled in by itself' },
  logStep: { start: 'Start', photo: 'Photo', fish: 'Fish', where: 'Where', share: 'Who Can See It' },
  funnel: { started: 'Started', photo: 'Added a photo', fish: 'Picked a fish', where: 'Set where', share: 'Picked who can see it', saved: 'Saved' },
  how: { cancel: 'Tapped Cancel', left: 'Left the screen' },
  photo: { true: 'With a photo', false: 'No photo' },
  obStep: {
    experience: 'Experience', uses: 'What for', styles: 'How they fish', area: 'Where', found: 'Found us', notifications: 'Notifications', welcome: 'Welcome',
  },
  obFrom: { signup: 'New sign-ups', card: 'Personalize card', settings: 'Account Settings' },
  obAnswer: {
    beginner: 'Beginner', casual: 'Casual', intermediate: 'Intermediate', advanced: 'Advanced',
    log: 'Track my catches', spots: 'Find where to fish', open: "Check what's open today", compete: 'Compete with friends',
    forecast: 'Plan with the forecast', fish: 'Learn about fish', chat: 'Chat with friends', exploring: 'Just exploring',
    shore: 'Shore or Pier', boat: 'Boat', kayak: 'Kayak or Canoe', wading: 'Wading', ice: 'Ice',
    google: 'Google', app_store: 'App Store', instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook', youtube: 'YouTube',
    friend: 'A friend told me', group: 'A fishing group or forum', other: 'Other', turned_on: 'Turned on', not_now: 'Not now',
  },
  feature: {
    filters: 'Filters', best_spots: 'Best Spots', pick_date: 'Pick a Date', depth: 'Depth', stocked: 'Stocked Waters', zones: 'Fishing Zones',
    hidden_gems: 'Hidden Gems', all_fish: 'All fish on a spot', catches_layer: 'Catches layer', download_area: 'Download This Area',
    spot_details: 'Spot details', my_catches: 'My Catches', launch: 'Launch', directions: 'Directions', more_spots: 'More spots',
    tally_presets: 'Tally Presets', perks: 'Perks', early_bird: 'Early Bird', kept_today: 'Kept today', regs_offline: 'Rules with no signal', other: 'Other',
  },
  permission: { allowed: 'Allowed', denied: 'Turned off', not_asked: 'Not asked yet' },
  pushType: { chat: 'Chat', friend_request: 'Friend request', comp: 'Comp news', like: 'Like', tournament: 'Tournament' },
  muteType: { comp_chat: 'Comp chat', friend_chat: 'Friend chat', group_chat: 'Group chat', all_chats: 'All chats', likes: 'Likes', tournaments: 'Tournaments' },
  muteLength: { '15m': '15 min', '1h': '1 hour', '8h': '8 hours', '24h': '24 hours', always: 'Until turned on', off: 'Turned off', paused: 'Paused' },
  screen: { map: 'Map', spot_card: 'Spot card', forecast: 'Forecast', journal: 'Journal', profile: 'Profile', whats_open: "What's Open" },
  forecastFrom: { home: 'Home', spot: 'A spot card', link: 'A link' },
  whose: { own: 'Their own', friend: "A friend's", stranger: "A stranger's" },
  chat: { comp: 'Comp chats', friend: 'Friend chats', group: 'Group chats' },
  action: {
    tally: 'Tallied a fish', log: 'Logged a catch', comp: 'Joined or made a comp', friend: 'Sent or accepted a friend request',
    pin: 'Dropped a pin', spot: 'Opened a spot card',
  },
  event: {
    map_opened: 'Map opens', search_done: 'Searches', spot_opened: 'Spot cards opened', directions_tapped: 'Directions tapped',
    spot_saved: 'Spots saved', pin_saved: 'Pins made', pin_cancelled: 'Pins cancelled', my_spots_opened: 'My Spots opened',
    filters_used: 'Filters used', best_spots_used: 'Best Spots used', layer_toggled: 'Layer switches', missing_water_sent: 'Missing lakes sent',
    tally_tap: 'Tally taps', log_saved: 'Catches logged', forecast_opened: 'Forecast opens', small_boat_info_tapped: 'Small Boat info taps',
    whats_open_opened: "What's Open opens", fish_card_opened: 'Fish cards opened', comp_created: 'Comps made', comp_joined: 'Comps joined',
    chat_message_sent: 'Chat messages', sticker_sent: 'Stickers sent', friend_request_sent: 'Friend requests sent',
    friend_request_accepted: 'Friend requests accepted', profile_viewed: 'Profiles viewed', smells_fishy_opened: 'Smells Fishy opens',
    post_liked: 'Likes', feedback_sent: 'Feedback sent',
  },
  kind: { longest_walleye: 'Longest Walleye', longest_bass: 'Longest Bass (any bass)', longest_pike: 'Longest Pike', most_species: 'Most Species' },
  tState: { draft: 'Draft', upcoming: 'Upcoming', live: 'Live', ended: 'Ended', final: 'Final', cancelled: 'Cancelled' },
  entryState: { pending: 'Pending', verified: 'Verified', disqualified: 'Disqualified' },
  entryStep: {
    rules: 'Rules', location: 'Location', code: 'Code word', board: 'Board photo', holding: 'Holding photo', details: 'Details', share: 'Share', submit: 'Submit',
  },
};

/** The words for one value in one group, or the value itself made readable. */
export function words(group, value) {
  return WORDS[group]?.[String(value)] ?? titleCase(value);
}

/** Who can see a catch: Private, Water Name Only, Exact Spot, and the no-place choice. */
export function shareWords(value) {
  const known = { private: 'Private', water: 'Water Name Only', exact: 'Exact Spot' };
  return known[value] ?? `${titleCase(value)} Spot`;
}

/** Postgres or PostgREST saying the function isn't on this server (yet). */
export function isMissingFunction(error) {
  return error?.code === '42883' || error?.code === 'PGRST202';
}

/** Anyone but the app owner. */
export function isNotOwner(error) {
  return error?.code === '42501' || /not_owner/.test(error?.message ?? '');
}

/** Plain words for an error, never a stack. */
export function errorWords(error) {
  if (!error) return 'Something went wrong.';
  if (error.name === 'TypeError' && /fetch/i.test(error.message ?? '')) return "Couldn't reach the server. Check the connection and try again.";
  const bits = [error.message, error.code ? `(${error.code})` : ''].filter(Boolean);
  return bits.join(' ') || 'Something went wrong.';
}
