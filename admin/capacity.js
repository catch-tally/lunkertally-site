// Made by scripts/admin-page.mjs from supabase/functions/_shared/capacity.ts. Don't edit here.
// How close the project is to Supabase's free plan limits (Round N, part 4), from
// capacity_numbers()'s counts. Plain code with no imports: the admin page's Capacity section
// (scripts/admin-page.mjs turns this into capacity.js), the stats-discord function's capacity line
// and scripts/stats-post.mjs all use the same bars, colours and words. English only: it's for the team.
//
// Green under 70%, yellow from 70%, red from 90%.
const MB = 1024 * 1024;
const GB = 1024 * MB;
/** Supabase's free plan, what the database itself can count. */
export const FREE_LIMITS = { dbBytes: 500 * MB, storageBytes: GB, mau: 50000, realtime: 200 };
export const YELLOW_AT = 70;
export const RED_AT = 90;
export const PRO_PRICE = '$25 US a month';
/** Hostinger's Free Business Email (hello@lunkertally.com): about 100 messages a day for the mailbox. */
export const EMAILS_PER_DAY = 100;
/** Where the numbers this page can't read live: Supabase's and Expo's own usage pages. */
export const SUPABASE_USAGE_URL = 'https://supabase.com/dashboard/org/_/usage';
export const expoUsageUrl = (account) => `https://expo.dev/accounts/${encodeURIComponent(account)}/settings/usage`;
export function levelOf(pct) {
    if (pct >= RED_AT)
        return 'red';
    if (pct >= YELLOW_AT)
        return 'yellow';
    return 'green';
}
/** 33 MB, 1.2 GB, 512 KB. */
export function sizeText(bytes) {
    const b = Math.max(0, Number(bytes) || 0);
    if (b >= GB)
        return `${(b / GB).toFixed(b >= 10 * GB ? 0 : 1).replace(/\.0$/, '')} GB`;
    if (b >= MB)
        return `${Math.round(b / MB)} MB`;
    return `${Math.max(1, Math.round(b / 1024))} KB`;
}
const count = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
function bar(key, label, used, limit, usedText, limitText, note, alert) {
    const pct = limit > 0 ? Math.min(999, Math.round((Math.max(0, used) / limit) * 100)) : 0;
    return { key, label, used, limit, pct, level: levelOf(pct), usedText, limitText, note, alert: `${alert.replace('{pct}', String(pct))}` };
}
/** What the files are, biggest first: "Fishing Spots packs 157 MB, photos 2 MB". */
export function bucketWords(buckets) {
    const names = {
        spots: 'Fishing Spots packs',
        'catch-photos': 'catch photos',
        avatars: 'profile photos',
        'feedback-screenshots': 'Feedback screenshots',
        regs: 'the rules',
    };
    return Object.entries(buckets ?? {})
        .filter(([, b]) => Number(b) > 0)
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .map(([k, b]) => `${names[k] ?? k} ${sizeText(Number(b))}`)
        .join(', ');
}
/** Every bar, in the order the page shows them. */
export function capacityBars(n) {
    const capBytes = (Number(n.cap_mb) || 900) * MB;
    const files = bucketWords(n.buckets);
    const bars = [
        bar('db', 'Database', n.db_bytes, FREE_LIMITS.dbBytes, sizeText(n.db_bytes), 'the free 500 MB', 'Everything people save. Once it passes the free 500 MB, Supabase makes it read only and nobody can save.', 'database at {pct}% of the free 500 MB'),
        bar('files', 'File storage', n.storage_bytes, FREE_LIMITS.storageBytes, sizeText(n.storage_bytes), 'the free 1 GB', files ? `${files[0].toUpperCase()}${files.slice(1)}.` : 'No files yet.', 'files at {pct}% of the free 1 GB'),
        bar('cap', 'Until uploads stop', n.storage_bytes, capBytes, sizeText(n.storage_bytes), `our ${sizeText(capBytes)} cap`, 'Our own cap (storage_cap_mb), so files stay under the free 1 GB. At it, new photos wait.', `files at {pct}% of our ${sizeText(capBytes)} upload cap`),
        bar('mau', 'Monthly users', n.mau, FREE_LIMITS.mau, count(n.mau), 'the free 50,000', `People signed in this month, the way Supabase counts them (${count(n.users)} accounts in all).`, 'monthly users at {pct}% of the free 50,000'),
    ];
    if (n.realtime_now !== null && n.realtime_now !== undefined) {
        bars.push(bar('realtime', 'Live chat connections', n.realtime_now, FREE_LIMITS.realtime, count(n.realtime_now), 'the free 200', 'Right now, not the busiest moment of the day. Past 200, chats still work but check for new messages every 15 seconds.', 'live chat connections at {pct}% of the free 200'));
    }
    if (n.emails_today !== null && n.emails_today !== undefined) {
        const cap = Number(n.email_day_cap) || EMAILS_PER_DAY;
        bars.push(bar('emails', 'Emails today', n.emails_today, cap, count(n.emails_today), `about ${count(cap)} a day`, "Confirm emails and Forgot Password codes in the last 24 hours. It counts each account's newest one, so it can run a little low, and mail you send yourself from the same mailbox isn't in it. Past the mailbox's daily limit, emails stop until the next day; Continue with Apple and Google still work.", `emails at {pct}% of about ${count(cap)} a day`));
    }
    bars.push(bar('analytics_day', 'Analytics today', n.analytics_today, n.analytics_day_cap, count(n.analytics_today), `${count(n.analytics_day_cap)} a day`, "Past it, the rest of today's events are dropped. The app keeps working.", `analytics at {pct}% of today's ${count(n.analytics_day_cap)}`), bar('analytics_rows', 'Analytics kept', n.analytics_rows, n.analytics_rows_cap, count(n.analytics_rows), `${count(n.analytics_rows_cap)} events`, 'Raw events kept 90 days for the charts below. Past it, new events are dropped until old ones age out.', `analytics kept at {pct}% of ${count(n.analytics_rows_cap)} events`));
    return bars;
}
/** One line under the bars: when to upgrade and what it costs. */
export function upgradeLine(bars) {
    const worst = bars.some((b) => b.level === 'red') ? 'red' : bars.some((b) => b.level === 'yellow') ? 'yellow' : 'green';
    const close = bars.filter((b) => b.level !== 'green');
    const analyticsOnly = close.every((b) => b.key.startsWith('analytics'));
    // Round N2: email is Hostinger's, not Supabase's.
    if (close.some((b) => b.key === 'emails') && close.every((b) => b.key === 'emails' || b.key.startsWith('analytics'))) {
        return 'Only email is close: Supabase is fine. Upgrade the Hostinger email plan (the free mailbox sends about 100 a day), then set email_day_cap in app_config to the new number.';
    }
    if (worst !== 'green' && analyticsOnly) {
        return `Only analytics is close: the app is fine. After upgrading to Supabase Pro (${PRO_PRICE}), raise analytics_room in app_config.`;
    }
    if (worst === 'red')
        return `Upgrade now: Supabase Pro is ${PRO_PRICE} (8 GB database, 100 GB files, 250 GB data out, 100,000 monthly users).`;
    if (worst === 'yellow')
        return `Getting close: plan to upgrade to Supabase Pro (${PRO_PRICE}) within a few weeks.`;
    return `All green: no need to upgrade yet. When a bar turns yellow, Supabase Pro is ${PRO_PRICE}.`;
}
/** The #stats line, only when something is yellow or red: "Capacity: files at 74% of the free 1 GB." */
export function capacityAlert(bars) {
    const close = bars.filter((b) => b.level !== 'green').sort((a, b) => b.pct - a.pct);
    if (!close.length)
        return null;
    return `Capacity: ${close.map((b) => b.alert).join(', ')}.`;
}
/** Reads capacity_numbers()'s answer; null when it isn't one. */
export function readCapacity(raw) {
    const v = (typeof raw === 'string' ? JSON.parse(raw) : raw);
    if (!v || typeof v !== 'object' || typeof v.db_bytes !== 'number')
        return null;
    return {
        at: v.at,
        db_bytes: Number(v.db_bytes) || 0,
        storage_bytes: Number(v.storage_bytes) || 0,
        buckets: v.buckets ?? {},
        cap_mb: Number(v.cap_mb) || 900,
        users: Number(v.users) || 0,
        mau: Number(v.mau) || 0,
        realtime_now: v.realtime_now === null || v.realtime_now === undefined ? null : Number(v.realtime_now),
        analytics_today: Number(v.analytics_today) || 0,
        analytics_day_cap: Number(v.analytics_day_cap) || 25000,
        analytics_rows: Number(v.analytics_rows) || 0,
        analytics_rows_cap: Number(v.analytics_rows_cap) || 250000,
        emails_today: v.emails_today === null || v.emails_today === undefined ? null : Number(v.emails_today),
        email_day_cap: Number(v.email_day_cap) || EMAILS_PER_DAY,
    };
}
