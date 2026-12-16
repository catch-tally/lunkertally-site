// How the page talks to the server: supabase-js with the project's public address and
// publishable key (the same two every app build holds), signed in as the owner. Every number
// comes from owner-only server functions, which refuse anyone else.
//
// The demo stand-in answers from scripts/admin/demo/ instead. Only `node scripts/admin-dev.mjs
// --demo` turns it on (config.js), never anything in the address, and the published site has
// no demo folder.

export function makeClient(config) {
  if (config.demo) return demoClient();
  const sb = window.supabase.createClient(config.url, config.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'lunkertally-admin-auth' },
  });
  return {
    async session() {
      const { data } = await sb.auth.getSession();
      return data.session ? { email: data.session.user?.email ?? '' } : null;
    },
    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      return { email: data.user?.email ?? email };
    },
    async signOut() {
      await sb.auth.signOut();
    },
    async rpc(name, args) {
      const { data, error } = await sb.rpc(name, args ?? {});
      if (error) throw error;
      return data;
    },
    async signedUrl(path) {
      const { data, error } = await sb.storage.from('catch-photos').createSignedUrl(path, 600);
      if (error) throw error;
      return data.signedUrl;
    },
  };
}

// ---------------------------------------------------------------- demo

const SIGNED_IN = 'lunkertally-admin-demo';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (code, message) => Object.assign(new Error(message), { code });

async function fixture(path) {
  const res = await fetch(`demo/${path}`, { cache: 'no-store' });
  if (!res.ok) throw fail('PGRST202', `demo file ${path} is missing`);
  return res.json();
}

const addDays = (day, n) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Keeps only the days inside the range, the way the server would answer. */
function sliceDays(value, from, to) {
  if (Array.isArray(value)) {
    if (value.length && value.every((v) => v && typeof v === 'object' && 'day' in v)) return value.filter((v) => v.day >= from && v.day <= to);
    if (value.length && value.every((v) => v && typeof v === 'object' && 'month' in v)) return value.filter((v) => v.month >= from.slice(0, 7));
    return value;
  }
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, sliceDays(v, from, to)]));
  return value;
}

function demoClient() {
  let tournaments = null;
  const who = () => sessionStorage.getItem(SIGNED_IN);
  const stranger = () => /^stranger/i.test(who() ?? '');
  const oldServer = () => /^old/i.test(who() ?? '');

  async function data() {
    tournaments = tournaments ?? (await fixture('tournaments.json'));
    return tournaments;
  }

  function recount(t, entries) {
    const by = (s) => entries.filter((e) => e.state === s).length;
    Object.assign(t, { entries: entries.length, anglers: new Set(entries.map((e) => e.user_id)).size, pending: by('pending'), verified: by('verified'), disqualified: by('disqualified') });
  }

  const calls = {
    async my_profile() {
      return [{ display_name: stranger() ? 'NotTheOwner' : 'LunkerTally', owner_tools: !stranger() }];
    },
    async admin_stats({ section, range_days: range, everyone }) {
      if (stranger()) throw fail('42501', 'not_owner');
      const meta = await fixture('meta.json');
      const file = await fixture(`stats/${section}.json`);
      const to = meta.today;
      const from = range == null ? meta.first : addDays(to, -(range - 1));
      const rawFrom = from > addDays(to, -89) ? from : addDays(to, -89);
      return { section, from, to, rawFrom, clamped: rawFrom > from, everyone: Boolean(everyone), data: sliceDays(file.data ?? {}, from, to) };
    },
    async admin_capacity() {
      if (stranger()) throw fail('42501', 'not_owner');
      if (oldServer()) throw fail('PGRST202', 'Could not find the function public.admin_capacity without parameters in the schema cache');
      return fixture('capacity.json');
    },
    async tournament_admin_list() {
      if (oldServer()) throw fail('PGRST202', 'Could not find the function public.tournament_admin_list without parameters in the schema cache');
      return structuredClone((await data()).list);
    },
    async tournament_create(a) {
      const d = await data();
      d.list.unshift({
        id: `demo-${Date.now()}`, name: a.t_name, kind: a.t_kind, region: 'ON', starts_at: a.t_starts, ends_at: a.t_ends, code_word: a.t_code_word,
        test: a.t_test, state: 'draft', entries: 0, anglers: 0, pending: 0, verified: 0, disqualified: 0, winners: [],
      });
      return d.list[0].id;
    },
    async tournament_start({ t }) {
      const x = (await data()).list.find((y) => y.id === t);
      x.state = new Date(x.starts_at) > new Date() ? 'upcoming' : 'live';
    },
    async tournament_end_early({ t }) {
      (await data()).list.find((y) => y.id === t).state = 'ended';
    },
    async tournament_cancel({ t }) {
      (await data()).list.find((y) => y.id === t).state = 'cancelled';
    },
    async tournament_review_list({ t }) {
      return structuredClone((await data()).reviews[t] ?? []);
    },
    async tournament_review({ entry, decision, why }) {
      const d = await data();
      for (const [id, entries] of Object.entries(d.reviews)) {
        const e = entries.find((x) => x.id === entry);
        if (!e) continue;
        e.state = decision;
        e.reason = decision === 'disqualified' ? why : null;
        recount(d.list.find((x) => x.id === id), entries);
      }
    },
    async tournament_pick_winners({ t, first_user, second_user, third_user }) {
      const d = await data();
      const x = d.list.find((y) => y.id === t);
      const name = (u) => d.reviews[t].find((e) => e.user_id === u)?.username;
      x.winners = [first_user, second_user, third_user].map((u, i) => (u ? { place: i + 1, user_id: u, username: name(u) } : null)).filter(Boolean);
      x.state = 'final';
    },
  };

  return {
    async session() {
      return who() ? { email: who() } : null;
    },
    async signIn(email, password) {
      await wait(300);
      if (!email || !password) throw fail('400', 'Invalid login credentials');
      sessionStorage.setItem(SIGNED_IN, email);
      return { email };
    },
    async signOut() {
      sessionStorage.removeItem(SIGNED_IN);
    },
    async rpc(name, args) {
      await wait(150 + Math.round(Math.random() * 350));
      if (!calls[name]) throw fail('PGRST202', `Could not find the function public.${name}`);
      return calls[name](args ?? {});
    },
    async signedUrl(path) {
      const base = String(path).split('/').pop().replace(/\.[a-z]+$/i, '');
      return `demo/photos/${base}.svg`;
    },
  };
}
