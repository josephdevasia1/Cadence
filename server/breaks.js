/**
 * Breaks live *inside* a session's block: an 8–10pm block with a 10-minute
 * break still ends at 10pm, it just contains 110 minutes of work and one pause.
 *
 * Windows are anchored to when you actually pressed Start where possible, so a
 * session begun ten minutes late still gets its breaks at sensible moments.
 */

const MS_MIN = 60000;

export function computeBreaks(session) {
  const breakMinutes = Number(session.break_minutes ?? 0);
  if (!breakMinutes || breakMinutes <= 0) return [];

  const anchor = new Date(session.started_at ?? session.start_at);
  const planned = new Date(session.end_at) - new Date(session.start_at);
  const finish = new Date(anchor.getTime() + planned);
  const totalMinutes = planned / MS_MIN;
  if (totalMinutes <= breakMinutes + 5) return [];

  // No stated interval means a single break in the middle.
  const every = Number(session.break_every_minutes ?? 0);
  const windows = [];

  if (!every || every <= 0) {
    const offset = Math.round((totalMinutes - breakMinutes) / 2);
    const start = new Date(anchor.getTime() + offset * MS_MIN);
    windows.push({
      index: 0,
      start_at: start.toISOString(),
      end_at: new Date(start.getTime() + breakMinutes * MS_MIN).toISOString(),
      minutes: breakMinutes,
    });
    return windows;
  }

  let cursor = anchor.getTime();
  let index = 0;
  // Cap the loop so a silly interval can't spin.
  while (index < 24) {
    const breakStart = cursor + every * MS_MIN;
    const breakEnd = breakStart + breakMinutes * MS_MIN;
    // Skip a break that would land on or past the end of the block.
    if (breakEnd >= finish.getTime() - 5 * MS_MIN) break;

    windows.push({
      index,
      start_at: new Date(breakStart).toISOString(),
      end_at: new Date(breakEnd).toISOString(),
      minutes: breakMinutes,
    });
    cursor = breakEnd;
    index++;
  }

  return windows;
}

/** Human summary for the UI, e.g. "10m break every 45m" or "one 10m break". */
export function describeBreaks(session) {
  const minutes = Number(session.break_minutes ?? 0);
  if (!minutes) return null;
  const every = Number(session.break_every_minutes ?? 0);
  if (every > 0) return `${minutes}m break every ${every}m`;
  return `one ${minutes}m break`;
}

/** Which break, if any, contains `at` — plus what comes next. */
export function breakStateAt(session, at = new Date()) {
  const windows = computeBreaks(session);
  const now = at.getTime();

  const current = windows.find(
    (w) => now >= new Date(w.start_at).getTime() && now < new Date(w.end_at).getTime()
  );
  const next = windows.find((w) => new Date(w.start_at).getTime() > now);

  return { windows, current: current ?? null, next: next ?? null };
}
