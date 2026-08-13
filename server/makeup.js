import { busyIntervals, freeSlots } from './freetime.js';
import { completionStats, slotAffinity } from './history.js';

/**
 * Suggest concrete make-up slots for a missed session: real gaps in the next
 * week that clear your synced calendars and everything already planned.
 *
 * Scoring balances three things — sooner is better, the same time of day as the
 * original is easiest to keep, and times you historically follow through on
 * beat times you historically skip.
 */
export function suggestMakeupSlots({
  durationMinutes = 60,
  preferredHour = null,
  horizonDays = 7,
  limit = 3,
} = {}) {
  const now = new Date();
  const horizon = new Date(now);
  horizon.setDate(horizon.getDate() + horizonDays);

  const busy = busyIntervals(now, horizon);
  const candidates = freeSlots({ durationMinutes, from: now, to: horizon, busy });
  if (!candidates.length) return [];

  const stats = completionStats();

  const scored = candidates.map((slot) => {
    let score = slot.dayOffset * 4;
    if (preferredHour !== null) score += Math.abs(slot.hour - preferredHour) * 1.5;
    if (slot.after) score -= 1.5;

    // Affinity runs 0..1; pull the schedule toward hours that actually stick.
    const affinity = slotAffinity(slot.hour, slot.weekday, stats);
    score += (1 - affinity) * 8;

    return { ...slot, score, affinity };
  });

  scored.sort((a, b) => a.score - b.score);

  // Spread across different days so the options feel like real alternatives.
  const chosen = [];
  const usedDays = new Set();
  for (const slot of scored) {
    if (usedDays.has(slot.dayKey)) continue;
    usedDays.add(slot.dayKey);
    chosen.push(slot);
    if (chosen.length >= limit) break;
  }
  for (const slot of scored) {
    if (chosen.length >= limit) break;
    if (!chosen.includes(slot)) chosen.push(slot);
  }

  return chosen.map((slot) => ({
    start_at: slot.start_at,
    end_at: slot.end_at,
    rationale: buildRationale(slot, preferredHour, stats),
  }));
}

function buildRationale(slot, preferredHour, stats) {
  const when =
    slot.dayOffset === 0
      ? 'Later today'
      : slot.dayOffset === 1
        ? 'Tomorrow'
        : new Date(slot.start_at).toLocaleDateString([], { weekday: 'long' });

  if (preferredHour !== null && Math.abs(slot.hour - preferredHour) <= 1) {
    return `${when}, same time of day as the session you missed — easiest to keep.`;
  }
  if (slot.affinity >= 0.75 && stats.sampleSize >= 8) {
    return `${when} — a time of day you reliably follow through on.`;
  }
  if (slot.after) {
    return `${when}, in the gap right after "${slot.after}".`;
  }
  return `${when} — the earliest clear stretch on your calendar.`;
}
