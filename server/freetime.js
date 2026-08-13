import { db, getSetting } from './db.js';

/**
 * Everything that knows how to find a genuinely free hour in your week.
 *
 * Shared by make-up suggestions and by goal/deadline planning, so all three
 * respect the same commitments: synced calendar events, sessions you have
 * already planned, and your working hours.
 */

export const MS_MIN = 60000;

/** Synced calendar events plus your own sessions, as sorted busy intervals. */
export function busyIntervals(from, to, { excludeSessionIds = [] } = {}) {
  const external = db
    .prepare(
      `SELECT e.start_at, e.end_at, e.title
         FROM external_events e JOIN feeds f ON f.id = e.feed_id
        WHERE f.enabled = 1 AND e.end_at > ? AND e.start_at < ?`
    )
    .all(from.toISOString(), to.toISOString());

  const own = db
    .prepare(
      `SELECT id, start_at, end_at, title FROM sessions
        WHERE status IN ('planned','active','done') AND end_at > ? AND start_at < ?`
    )
    .all(from.toISOString(), to.toISOString())
    .filter((s) => !excludeSessionIds.includes(s.id));

  return [...external, ...own]
    .map((e) => ({
      start: new Date(e.start_at).getTime(),
      end: new Date(e.end_at).getTime(),
      title: e.title,
    }))
    .sort((a, b) => a.start - b.start);
}

export function overlaps(busy, start, end) {
  return busy.find((b) => start < b.end && end > b.start);
}

/** What sits immediately before a candidate slot — used to explain a suggestion. */
export function precedingEvent(busy, start) {
  let best = null;
  for (const b of busy) {
    if (b.end <= start && start - b.end <= 30 * MS_MIN) {
      if (!best || b.end > best.end) best = b;
    }
  }
  return best;
}

/**
 * Every free slot of `durationMinutes` between `from` and `to`, inside your
 * working hours, on 30-minute boundaries.
 *
 * Returns raw candidates; callers score and choose among them.
 */
export function freeSlots({
  durationMinutes,
  from = new Date(),
  to,
  busy,
  leadMinutes = 30,
}) {
  const dayStart = Number(getSetting('dayStartHour') ?? 7);
  const dayEnd = Number(getSetting('dayEndHour') ?? 23);

  const earliest = new Date(from.getTime() + leadMinutes * MS_MIN);
  const candidates = [];

  const cursor = new Date(from);
  cursor.setHours(0, 0, 0, 0);
  // Day offsets are calendar days, not elapsed 24-hour periods — at 10pm,
  // 8am the next morning is "tomorrow", not "today".
  const originDay = cursor.getTime();

  while (cursor <= to) {
    for (let hour = dayStart; hour < dayEnd; hour++) {
      for (const minute of [0, 30]) {
        const start = new Date(cursor);
        start.setHours(hour, minute, 0, 0);
        const end = new Date(start.getTime() + durationMinutes * MS_MIN);

        if (start < earliest) continue;
        if (end > to) continue;
        if (end.getDate() !== start.getDate()) continue;
        if (end.getHours() > dayEnd || (end.getHours() === dayEnd && end.getMinutes() > 0)) {
          continue;
        }
        if (overlaps(busy, start.getTime(), end.getTime())) continue;

        candidates.push({
          start_at: start.toISOString(),
          end_at: end.toISOString(),
          hour,
          weekday: start.getDay(),
          dayKey: `${start.getFullYear()}-${start.getMonth()}-${start.getDate()}`,
          dayOffset: Math.round(
            (new Date(start).setHours(0, 0, 0, 0) - originDay) / 86400000
          ),
          after: precedingEvent(busy, start.getTime())?.title ?? null,
        });
      }
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  return candidates;
}
