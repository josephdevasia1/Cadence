import { db, uid, nowISO } from './db.js';

/** Local (not UTC) calendar date key for an ISO timestamp — streaks are a human, local-time idea. */
export function localDayKey(iso) {
  const d = new Date(iso);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayKey() {
  return localDayKey(new Date().toISOString());
}

function shiftKey(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return localDayKey(dt.toISOString());
}

/** Every local date on which at least one session was actually completed. */
function studiedDays() {
  const rows = db
    .prepare(`SELECT start_at, end_at FROM sessions WHERE status = 'done'`)
    .all();
  const set = new Set();
  for (const r of rows) set.add(localDayKey(r.start_at));
  return set;
}

function frozenDays() {
  return new Set(db.prepare('SELECT date FROM streak_freezes').all().map((r) => r.date));
}

/**
 * Streak freezes: one earned per 7 days actually studied, at most 2 held.
 *
 * They exist because losing a 30-day streak to a single bad day is exactly when
 * people give up on a habit tracker. A freeze bridges the gap so the run
 * survives — but they are earned slowly and capped, so they cannot paper over
 * genuinely falling off.
 */
export function freezeState() {
  const earned = Math.floor(studiedDays().size / 7);
  const used = db.prepare('SELECT COUNT(*) AS c FROM streak_freezes').get().c ?? 0;
  return {
    earned,
    used,
    available: Math.max(0, Math.min(2, earned - used)),
    dates: [...frozenDays()].sort(),
  };
}

/**
 * At day rollover, bridge yesterday if it was missed and a freeze is spare.
 * Returns the bridged date, or null. Safe to call repeatedly.
 */
export function maybeUseFreeze() {
  const days = studiedDays();
  const frozen = frozenDays();
  const yesterday = shiftKey(todayKey(), -1);

  if (days.has(yesterday) || frozen.has(yesterday)) return null;

  // Only protect a run that was actually going.
  const dayBefore = shiftKey(yesterday, -1);
  if (!days.has(dayBefore) && !frozen.has(dayBefore)) return null;

  if (freezeState().available <= 0) return null;

  db.prepare(
    'INSERT OR IGNORE INTO streak_freezes (date, used_at, automatic) VALUES (?, ?, 1)'
  ).run(yesterday, nowISO());

  return yesterday;
}

function computeStreaks(days) {
  const today = todayKey();
  const yesterday = shiftKey(today, -1);

  // A streak stays alive through today even before you've studied today —
  // it only breaks once a full day passes with nothing completed.
  let cursor = days.has(today) ? today : days.has(yesterday) ? yesterday : null;
  let current = 0;
  while (cursor && days.has(cursor)) {
    current++;
    cursor = shiftKey(cursor, -1);
  }

  let longest = 0;
  const sorted = [...days].sort();
  for (const day of sorted) {
    if (days.has(shiftKey(day, -1))) continue; // not a run start
    let len = 0;
    let c = day;
    while (days.has(c)) {
      len++;
      c = shiftKey(c, 1);
    }
    longest = Math.max(longest, len);
  }

  return { current, longest, studiedToday: days.has(today) };
}

/** XP is weighted toward finishing what you planned, with a nudge for makeups and honest reflection. */
export function xpForSession(session, reflection) {
  const minutes = Math.max(
    0,
    (new Date(session.end_at) - new Date(session.start_at)) / 60000
  );
  let xp = 10 + Math.round(minutes / 6);
  if (session.is_makeup) xp += 8;
  if (reflection?.confidence >= 4) xp += 5;
  if ((reflection?.learned || '').trim().length >= 120) xp += 5;
  return xp;
}

/** Levels get gently longer: 100, 160, 220, ... XP per level. */
export function levelFromXp(totalXp) {
  let level = 1;
  let need = 100;
  let remaining = totalXp;
  while (remaining >= need) {
    remaining -= need;
    level++;
    need += 60;
  }
  return { level, intoLevel: remaining, levelSpan: need, toNext: need - remaining };
}

export function totalXp() {
  const rows = db
    .prepare(
      `SELECT s.*, r.confidence, r.learned
         FROM sessions s LEFT JOIN reflections r ON r.session_id = s.id
        WHERE s.status = 'done'`
    )
    .all();
  return rows.reduce(
    (sum, r) => sum + xpForSession(r, { confidence: r.confidence, learned: r.learned }),
    0
  );
}

const REWARD_CATALOG = [
  { key: 'first-step', title: 'First Step', description: 'Completed your very first session.', icon: '🌱', tier: 'bronze', test: (s) => s.totalSessions >= 1 },
  { key: 'streak-3', title: 'Three in a Row', description: 'Studied 3 days straight.', icon: '🔥', tier: 'bronze', test: (s) => s.longestStreak >= 3 },
  { key: 'streak-7', title: 'Full Week', description: 'A 7-day streak. Consistency is compounding.', icon: '⚡️', tier: 'silver', test: (s) => s.longestStreak >= 7 },
  { key: 'streak-14', title: 'Fortnight', description: '14 days without dropping the thread.', icon: '💎', tier: 'gold', test: (s) => s.longestStreak >= 14 },
  { key: 'streak-30', title: 'Month of Momentum', description: '30-day streak. This is who you are now.', icon: '👑', tier: 'legendary', test: (s) => s.longestStreak >= 30 },
  { key: 'sessions-10', title: 'Double Digits', description: '10 sessions completed.', icon: '🎯', tier: 'bronze', test: (s) => s.totalSessions >= 10 },
  { key: 'sessions-50', title: 'Half Century', description: '50 sessions in the bank.', icon: '🏅', tier: 'silver', test: (s) => s.totalSessions >= 50 },
  { key: 'sessions-100', title: 'Centurion', description: '100 sessions completed.', icon: '🏆', tier: 'gold', test: (s) => s.totalSessions >= 100 },
  { key: 'hours-10', title: '10 Hours Deep', description: '10 focused hours logged.', icon: '⏳', tier: 'bronze', test: (s) => s.totalMinutes >= 600 },
  { key: 'hours-50', title: '50 Hours Deep', description: '50 focused hours logged.', icon: '🌊', tier: 'silver', test: (s) => s.totalMinutes >= 3000 },
  { key: 'comeback', title: 'The Comeback', description: 'Completed a make-up session after missing one.', icon: '🔄', tier: 'silver', test: (s) => s.makeupsCompleted >= 1 },
  { key: 'comeback-5', title: 'Unbreakable', description: 'Recovered from 5 missed sessions.', icon: '🛡️', tier: 'gold', test: (s) => s.makeupsCompleted >= 5 },
  { key: 'scribe', title: 'The Scribe', description: 'Wrote 25 reflections on what you learned.', icon: '📖', tier: 'silver', test: (s) => s.totalReflections >= 25 },
  { key: 'perfect-week', title: 'Perfect Week', description: 'Completed every session you planned in a week.', icon: '✨', tier: 'gold', test: (s) => s.perfectWeek },
  { key: 'level-5', title: 'Level 5', description: 'Reached level 5.', icon: '🚀', tier: 'silver', test: (s) => s.level >= 5 },
  { key: 'level-10', title: 'Level 10', description: 'Reached level 10.', icon: '🌟', tier: 'legendary', test: (s) => s.level >= 10 },
];

/** Small tangible treats drawn at random when you finish something. */
const TREATS = [
  'Take a proper 15-minute walk outside. You earned it.',
  'Coffee of your choice, no guilt attached.',
  'One episode of whatever you are watching.',
  'Twenty minutes of the game you keep not playing.',
  'Text a friend back and actually catch up.',
  'A snack you did not have to negotiate with yourself about.',
  'Put on the album you love and do nothing else.',
  'Ten minutes of stretching, phone in another room.',
  'Buy the small thing you have had in your cart.',
  'A genuinely lazy hour. No plans, no screens if you like.',
];

export function drawTreat() {
  return TREATS[Math.floor(Math.random() * TREATS.length)];
}

export function computeStats() {
  const realDays = studiedDays();
  // A frozen day counts as unbroken for streak purposes, but never as study.
  const days = new Set([...realDays, ...frozenDays()]);
  const { current, longest } = computeStreaks(days);
  const studiedToday = realDays.has(todayKey());

  const done = db
    .prepare(`SELECT start_at, end_at, is_makeup FROM sessions WHERE status = 'done'`)
    .all();
  const totalMinutes = done.reduce(
    (sum, s) => sum + (new Date(s.end_at) - new Date(s.start_at)) / 60000,
    0
  );
  const makeupsCompleted = done.filter((s) => s.is_makeup).length;
  const totalReflections =
    db.prepare('SELECT COUNT(*) AS c FROM reflections').get().c ?? 0;
  const missedCount =
    db.prepare(`SELECT COUNT(*) AS c FROM sessions WHERE status = 'missed'`).get().c ?? 0;

  const xp = totalXp();
  const { level, intoLevel, levelSpan, toNext } = levelFromXp(xp);

  // Perfect week = a completed week where everything planned got done (min 3 sessions).
  const weekRows = db
    .prepare(
      `SELECT start_at, status FROM sessions
        WHERE start_at >= datetime('now', '-7 days') AND status IN ('done','missed','skipped')`
    )
    .all();
  const perfectWeek =
    weekRows.length >= 3 && weekRows.every((r) => r.status === 'done');

  const stats = {
    currentStreak: current,
    longestStreak: longest,
    studiedToday,
    totalSessions: done.length,
    totalMinutes: Math.round(totalMinutes),
    totalReflections,
    missedCount,
    makeupsCompleted,
    xp,
    level,
    intoLevel,
    levelSpan,
    toNext,
    perfectWeek,
    studiedDays: [...realDays].sort(),
    freezes: freezeState(),
  };

  const completionRate =
    stats.totalSessions + missedCount > 0
      ? Math.round((stats.totalSessions / (stats.totalSessions + missedCount)) * 100)
      : 100;

  return { ...stats, completionRate };
}

/** Unlock any newly-earned badges and return only the ones earned on this call. */
export function evaluateRewards(stats = computeStats()) {
  const existing = new Set(db.prepare('SELECT key FROM rewards').all().map((r) => r.key));
  const fresh = [];
  const insert = db.prepare(
    `INSERT INTO rewards (key, title, description, icon, tier, unlocked_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  for (const reward of REWARD_CATALOG) {
    if (existing.has(reward.key)) continue;
    if (!reward.test(stats)) continue;
    insert.run(reward.key, reward.title, reward.description, reward.icon, reward.tier, nowISO());
    fresh.push({ ...reward, unlocked_at: nowISO(), test: undefined });
  }
  return fresh;
}

export function allRewards() {
  const unlocked = new Map(
    db.prepare('SELECT * FROM rewards').all().map((r) => [r.key, r])
  );
  return REWARD_CATALOG.map(({ test, ...meta }) => ({
    ...meta,
    unlocked_at: unlocked.get(meta.key)?.unlocked_at ?? null,
  }));
}

/** Day-by-day activity for the consistency heatmap. */
export function activityHeatmap(daysBack = 119) {
  const rows = db
    .prepare(
      `SELECT start_at, end_at, status FROM sessions WHERE status IN ('done','missed')`
    )
    .all();
  const byDay = new Map();
  for (const r of rows) {
    const key = localDayKey(r.start_at);
    const entry = byDay.get(key) ?? { done: 0, missed: 0, minutes: 0 };
    if (r.status === 'done') {
      entry.done++;
      entry.minutes += (new Date(r.end_at) - new Date(r.start_at)) / 60000;
    } else entry.missed++;
    byDay.set(key, entry);
  }
  const out = [];
  let key = shiftKey(todayKey(), -daysBack);
  for (let i = 0; i <= daysBack; i++) {
    const e = byDay.get(key) ?? { done: 0, missed: 0, minutes: 0 };
    out.push({ date: key, ...e, minutes: Math.round(e.minutes) });
    key = shiftKey(key, 1);
  }
  return out;
}

export { REWARD_CATALOG, uid };
