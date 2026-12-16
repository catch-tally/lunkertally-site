// Made by scripts/admin-page.mjs from supabase/functions/_shared/smells-fishy.ts. Don't edit here.
// "Smells Fishy?": a hint about one angler's catches in a comp, from patterns real fishing
// rarely makes. Fresh, A Bit Off or Smells Fishy, with the reasons in plain words. It's a
// hint, not proof, and every screen that shows it says so. Logged Later catches were
// entered afterward on purpose, so their times are never checked. The reading still says
// how many there were, so marking everything Logged Later can't quietly buy a Fresh.
//
// Pure, so it's easy to test with made up patterns (clockwork vs natural bursts).
export const FISHY_LABEL = { fresh: 'Fresh', off: 'A Bit Fishy', fishy: 'Smells Fishy' };
export const HINT_NOT_PROOF = 'This is a hint, not proof.';
/** Added when more than half were Logged Later. It never moves the meter. */
export const MOSTLY_LATER = "Most of these were logged later, so this reading can't say much.";
export const ENGLISH_FISHY = {
    span: (hours, minutes) => {
        if (hours === 0)
            return `${minutes} minutes`;
        const h = `${hours} hour${hours === 1 ? '' : 's'}`;
        return minutes ? `${h} ${minutes} minutes` : h;
    },
    clockwork: (every) => `Catches came like clockwork, one every ${every}.`,
    evenBatches: (size, every) => `Same size batches at even times: ${size} fish every ${every}.`,
    tapping: (count) => `${count} fish logged within seconds of each other.`,
    sameDays: (days) => `${days} days with the exact same catches.`,
    roundSizes: 'Almost every size is a perfectly round number.',
    sameSize: 'Lots of fish the exact same size.',
    oddHours: (count) => `${count} catches between midnight and 4 AM, none of them on a trip.`,
    mostlyLater: MOSTLY_LATER,
    laterOnlyOne: "The only catch was logged later, so its time wasn't checked.",
    laterAll: (count) => `All ${count} catches were logged later, so their times weren't checked.`,
    laterOneOf: (total) => `1 of ${total} catches was logged later, so its time wasn't checked.`,
    laterSomeOf: (later, total) => `${later} of ${total} catches were logged later, so their times weren't checked.`,
};
/** "8 of 20 catches were logged later, so their times weren't checked." Null when none were. */
export function laterLine(reading, words = ENGLISH_FISHY) {
    const later = reading.total - reading.looked_at;
    if (later <= 0)
        return null;
    if (later === reading.total)
        return later === 1 ? words.laterOnlyOne : words.laterAll(later);
    return later === 1 ? words.laterOneOf(reading.total) : words.laterSomeOf(later, reading.total);
}
const MIN = 60000;
/** "45 minutes", "2 hours", "1 hour 30 minutes". */
function span(ms, words) {
    const minutes = Math.round(ms / MIN);
    const hours = Math.floor(minutes / 60);
    return hours === 0 ? words.span(0, minutes) : words.span(hours, minutes % 60);
}
/** Spread compared to the average: 0 is perfectly even. */
function unevenness(values) {
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    if (mean === 0)
        return 0;
    const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
    return Math.sqrt(variance) / mean;
}
/** Fish landing at the same gap over and over, like one every 20 minutes on the dot. */
function clockwork(times, words) {
    const gaps = times.slice(1).map((t, i) => t - times[i]).filter((g) => g >= 5 * MIN && g <= 6 * 60 * MIN);
    if (gaps.length < 4 || unevenness(gaps) > 0.08)
        return null;
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    return { weight: 2, reason: words.clockwork(span(mean, words)), kind: 'clockwork' };
}
/** Batches of the same size at even times, like 5 fish every 2 hours. */
function evenBatches(times, words) {
    const batches = [];
    for (const t of times) {
        const last = batches[batches.length - 1];
        if (last && t - last[last.length - 1] <= 10 * MIN)
            last.push(t);
        else
            batches.push([t]);
    }
    const big = batches.filter((b) => b.length >= 2);
    if (big.length < 3 || big.length !== batches.length)
        return null;
    const size = big[0].length;
    if (!big.every((b) => b.length === size))
        return null;
    const starts = big.map((b) => b[0]);
    const gaps = starts.slice(1).map((t, i) => t - starts[i]);
    if (unevenness(gaps) > 0.1)
        return null;
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    return { weight: 2, reason: words.evenBatches(size, span(mean, words)), kind: 'batches' };
}
/** Lots of fish logged seconds apart, faster than anyone lands them. */
function batchTapping(times, words) {
    let longest = 1;
    let run = 1;
    for (let i = 1; i < times.length; i++) {
        run = times[i] - times[i - 1] <= 20000 ? run + 1 : 1;
        longest = Math.max(longest, run);
    }
    if (longest >= 4)
        return { weight: 2, reason: words.tapping(longest), kind: 'tapping' };
    if (longest === 3)
        return { weight: 1, reason: words.tapping(3), kind: 'tapping' };
    return null;
}
/** Two days with the exact same catches: same species, sizes and hours. */
function copyPasteDays(live, words) {
    const days = new Map();
    for (const c of live)
        days.set(c.local_day, [...(days.get(c.local_day) ?? []), c]);
    const prints = new Map();
    for (const list of days.values()) {
        if (list.length < 3)
            continue;
        const sorted = [...list].sort((a, b) => a.caught_at.localeCompare(b.caught_at));
        // A hidden size never matches anything (one of a kind), so private catches can't make two days look the same.
        const sizes = sorted.map((c, i) => `${c.species.toLowerCase()}:${c.size_hidden ? `?${c.local_day}#${i}` : (c.length_mm ?? '-')}`).sort().join(',');
        const hours = sorted.map((c) => `${c.species.toLowerCase()}@${c.local_hour}`).join(',');
        for (const print of [`s|${sizes}`, `h|${hours}`])
            prints.set(print, (prints.get(print) ?? 0) + 1);
    }
    const repeats = Math.max(0, ...prints.values());
    return repeats >= 2 ? { weight: 2, reason: words.sameDays(repeats), kind: 'sameDays' } : null;
}
/** Sizes that are all perfectly round, or lots of fish exactly the same size. */
function tooPerfect(live, words) {
    const sizes = live.map((c) => c.length_mm).filter((mm) => mm != null);
    if (sizes.length < 6)
        return [];
    const findings = [];
    const round = sizes.filter((mm) => Math.abs(mm / 25.4 - Math.round(mm / 25.4)) < 0.02 || mm % 50 === 0);
    if (round.length / sizes.length >= 0.85)
        findings.push({ weight: 1, reason: words.roundSizes, kind: 'roundSizes' });
    const counts = new Map();
    for (const mm of sizes)
        counts.set(mm, (counts.get(mm) ?? 0) + 1);
    if (Math.max(...counts.values()) / sizes.length >= 0.5)
        findings.push({ weight: 1, reason: words.sameSize, kind: 'sameSize' });
    return findings;
}
/** Lots of catches between midnight and 4 AM, and not on a trip. */
function oddHours(live, words) {
    const odd = live.filter((c) => c.local_hour < 4 && !c.on_trip).length;
    if (odd >= 6)
        return { weight: 2, reason: words.oddHours(odd), kind: 'oddHours' };
    if (odd >= 3)
        return { weight: 1, reason: words.oddHours(odd), kind: 'oddHours' };
    return null;
}
/**
 * Reads one angler's catches. Logged Later ones stay out of every check. Fewer than 3 live
 * catches is always Fresh: not enough to go on. The reasons come out in English unless the
 * caller hands in other words.
 */
export function smellsFishy(catches, words = ENGLISH_FISHY) {
    const live = catches.filter((c) => !c.logged_later).sort((a, b) => a.caught_at.localeCompare(b.caught_at));
    const total = catches.length;
    const note = (total - live.length) * 2 > total ? [words.mostlyLater] : [];
    if (live.length < 3)
        return { level: 'fresh', reasons: note, kinds: [], weights: [], looked_at: live.length, total };
    const times = live.map((c) => new Date(c.caught_at).getTime());
    const findings = [
        clockwork(times, words),
        evenBatches(times, words),
        batchTapping(times, words),
        copyPasteDays(live, words),
        ...tooPerfect(live, words),
        oddHours(live, words),
    ].filter((f) => f !== null);
    const score = findings.reduce((sum, f) => sum + f.weight, 0);
    return {
        level: score >= 2 ? 'fishy' : score === 1 ? 'off' : 'fresh',
        reasons: [...findings.map((f) => f.reason), ...note],
        kinds: findings.map((f) => f.kind),
        weights: findings.map((f) => f.weight),
        looked_at: live.length,
        total,
    };
}
