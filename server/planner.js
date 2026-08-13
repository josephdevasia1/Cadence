import { busyIntervals, freeSlots, MS_MIN } from './freetime.js';
import { completionStats, slotAffinity } from './history.js';
import { getSetting } from './db.js';

/**
 * "Find me six hours of thesis work before Friday."
 *
 * Picks concrete blocks out of the genuinely free time in your week. The rules
 * it follows, in rough order of importance:
 *
 *  - never double-book against a synced event or an existing session
 *  - prefer times of day you actually follow through on (see history.js)
 *  - spread the work out rather than stacking it all on one day, because five
 *    hours in one evening is how plans die
 *  - work earlier rather than leaving it all against the deadline
 */

const DEFAULT_SESSION_MINUTES = 90;

export function planSessions({
  totalMinutes,
  before,
  sessionMinutes,
  from = new Date(),
  maxPerDay = 2,
  leadMinutes = 30,
} = {}) {
  const target = Math.max(15, Number(totalMinutes) || 0);
  const chunk = Math.max(
    15,
    Number(sessionMinutes) || Number(getSetting('defaultSessionMinutes')) || DEFAULT_SESSION_MINUTES
  );

  const deadline = before ? new Date(before) : null;
  const horizon = deadline ?? new Date(from.getTime() + 14 * 86400000);
  if (horizon <= from) {
    return { slots: [], scheduledMinutes: 0, shortfallMinutes: target, reason: 'past' };
  }

  const busy = busyIntervals(from, horizon);
  const stats = completionStats();

  // How many blocks we need, and how long each should be. If the last chunk
  // would be a stub, fold it into a slightly longer set of blocks instead.
  let blockCount = Math.max(1, Math.round(target / chunk));
  let blockMinutes = Math.max(15, Math.round(target / blockCount / 15) * 15);

  const candidates = freeSlots({
    durationMinutes: blockMinutes,
    from,
    to: horizon,
    busy,
    leadMinutes,
  });

  if (!candidates.length) {
    return { slots: [], scheduledMinutes: 0, shortfallMinutes: target, reason: 'no-space' };
  }

  const totalDays = Math.max(1, Math.ceil((horizon - from) / 86400000));

  const scored = candidates.map((slot) => {
    const affinity = slotAffinity(slot.hour, slot.weekday, stats);

    // Lower is better.
    let score = 0;
    score += (1 - affinity) * 10;              // times you keep
    score += (slot.dayOffset / totalDays) * 6; // do it sooner, not at the wire
    if (slot.hour < 8 || slot.hour >= 21) score += 3;
    if (slot.after) score -= 1;                // slotting next to something already there

    return { ...slot, score, affinity };
  });

  scored.sort((a, b) => a.score - b.score);

  const chosen = [];
  const perDay = new Map();
  const taken = [];
  const picked = new Set();

  /*
   * Greedy, but re-costed after every pick: once a day has a block on it, other
   * slots that day get more expensive. Without this the scheduler stacks
   * everything onto the first day or two, which is precisely how a plan dies —
   * six hours before Friday should be four spread evenings, not two brutal ones.
   */
  for (let round = 0; round < blockCount; round++) {
    let best = null;

    for (const slot of scored) {
      if (picked.has(slot.start_at)) continue;

      const usedToday = perDay.get(slot.dayKey) ?? 0;
      if (usedToday >= maxPerDay) continue;

      const start = new Date(slot.start_at).getTime();
      const end = new Date(slot.end_at).getTime();

      // Leave breathing room around blocks already chosen in this pass.
      const clashes = taken.some(
        (t) => start < t.end + 15 * MS_MIN && end > t.start - 15 * MS_MIN
      );
      if (clashes) continue;

      const effective = slot.score + usedToday * 9;
      if (!best || effective < best.effective) best = { slot, effective };
    }

    if (!best) break;

    chosen.push(best.slot);
    picked.add(best.slot.start_at);
    taken.push({
      start: new Date(best.slot.start_at).getTime(),
      end: new Date(best.slot.end_at).getTime(),
    });
    perDay.set(best.slot.dayKey, (perDay.get(best.slot.dayKey) ?? 0) + 1);
  }

  chosen.sort((a, b) => a.start_at.localeCompare(b.start_at));

  const scheduledMinutes = chosen.length * blockMinutes;

  return {
    slots: chosen.map((slot) => ({
      start_at: slot.start_at,
      end_at: slot.end_at,
      minutes: blockMinutes,
      rationale: rationaleFor(slot, stats),
    })),
    scheduledMinutes,
    shortfallMinutes: Math.max(0, target - scheduledMinutes),
    blockMinutes,
    reason: chosen.length < blockCount ? 'partial' : 'ok',
  };
}

function rationaleFor(slot, stats) {
  const date = new Date(slot.start_at);
  const when =
    slot.dayOffset === 0
      ? 'today'
      : slot.dayOffset === 1
        ? 'tomorrow'
        : date.toLocaleDateString([], { weekday: 'long' });

  if (slot.affinity >= 0.75 && stats.sampleSize >= 8) {
    return `${when} — you reliably keep sessions at this time`;
  }
  if (slot.after) return `${when} — free right after "${slot.after}"`;
  return `${when} — clear on your calendar`;
}
