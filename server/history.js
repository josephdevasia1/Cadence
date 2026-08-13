import { db } from './db.js';

/**
 * What you actually follow through on, by time of day and day of week.
 *
 * Used to bias every slot suggestion toward the hours you genuinely keep, so
 * the planner stops proposing 9pm sessions if you never do 9pm sessions.
 *
 * Bucketed into parts of the day rather than individual hours: with a few dozen
 * sessions, per-hour rates are noise. Anything under MIN_SAMPLE falls back to
 * neutral so a single bad Tuesday cannot skew the whole schedule.
 */

const MIN_SAMPLE = 4;

export const DAY_PARTS = [
  { key: 'early', label: 'early morning', from: 5, to: 9 },
  { key: 'morning', label: 'morning', from: 9, to: 12 },
  { key: 'afternoon', label: 'afternoon', from: 12, to: 17 },
  { key: 'evening', label: 'evening', from: 17, to: 21 },
  { key: 'night', label: 'late night', from: 21, to: 29 }, // wraps past midnight
];

export function partForHour(hour) {
  const normalised = hour < 5 ? hour + 24 : hour;
  return DAY_PARTS.find((p) => normalised >= p.from && normalised < p.to) ?? DAY_PARTS[2];
}

/** Completed vs missed, grouped both ways. */
export function completionStats() {
  const rows = db
    .prepare(
      `SELECT start_at, status FROM sessions WHERE status IN ('done','missed')`
    )
    .all();

  const blank = () => ({ done: 0, missed: 0 });
  const byPart = Object.fromEntries(DAY_PARTS.map((p) => [p.key, blank()]));
  const byWeekday = Array.from({ length: 7 }, blank);

  for (const row of rows) {
    const date = new Date(row.start_at);
    const part = partForHour(date.getHours()).key;
    const bucket = row.status === 'done' ? 'done' : 'missed';
    byPart[part][bucket]++;
    byWeekday[date.getDay()][bucket]++;
  }

  const rate = (b) => (b.done + b.missed > 0 ? b.done / (b.done + b.missed) : null);
  const overall = rate(
    rows.reduce(
      (acc, r) => {
        r.status === 'done' ? acc.done++ : acc.missed++;
        return acc;
      },
      blank()
    )
  );

  return {
    byPart: DAY_PARTS.map((p) => ({
      ...p,
      ...byPart[p.key],
      total: byPart[p.key].done + byPart[p.key].missed,
      rate: rate(byPart[p.key]),
    })),
    byWeekday: byWeekday.map((b, i) => ({
      weekday: i,
      ...b,
      total: b.done + b.missed,
      rate: rate(b),
    })),
    overall,
    sampleSize: rows.length,
  };
}

/**
 * How likely you are to keep a session at this hour/weekday, as 0..1.
 * Returns 0.5 (neutral) wherever there isn't enough history to judge.
 */
export function slotAffinity(hour, weekday, stats = completionStats()) {
  const baseline = stats.overall ?? 0.5;

  const part = stats.byPart.find((p) => p.key === partForHour(hour).key);
  const partScore = part && part.total >= MIN_SAMPLE ? part.rate : baseline;

  const day = stats.byWeekday[weekday];
  const dayScore = day && day.total >= MIN_SAMPLE ? day.rate : baseline;

  // Time of day matters more than which weekday it is.
  return 0.65 * partScore + 0.35 * dayScore;
}

/** A sentence for Insights, or null when there isn't enough evidence yet. */
export function historyInsight(stats = completionStats()) {
  const usable = stats.byPart.filter((p) => p.total >= MIN_SAMPLE && p.rate !== null);
  if (usable.length < 2) return null;

  const sorted = [...usable].sort((a, b) => b.rate - a.rate);
  const best = sorted[0];
  const worst = sorted[sorted.length - 1];
  if (best.rate - worst.rate < 0.2) return null;

  return {
    best: best.label,
    worst: worst.label,
    bestRate: Math.round(best.rate * 100),
    worstRate: Math.round(worst.rate * 100),
    text:
      `You keep ${Math.round(best.rate * 100)}% of ${best.label} sessions but only ` +
      `${Math.round(worst.rate * 100)}% of ${worst.label} ones. New suggestions now lean ${best.label}.`,
  };
}
