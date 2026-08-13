import { execFile } from 'node:child_process';
import { db, uid, nowISO, getSetting } from './db.js';
import { syncAllFeeds } from './calendar.js';
import { computeBreaks } from './breaks.js';
import { maybeUseFreeze } from './progress.js';

const clients = new Set();

export function addEventClient(res) {
  clients.add(res);
  res.on('close', () => clients.delete(res));
}

export function broadcast(type, data = {}) {
  const payload = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    try {
      client.write(payload);
    } catch {
      clients.delete(client);
    }
  }
}

/** AppleScript string literals only need backslash and double-quote escaped. */
const osaEscape = (value) => String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');

export function nativeNotify({ title, subtitle, body, sound = 'Glass' }) {
  if (!getSetting('nativeNotifications')) return;
  if (process.platform !== 'darwin') return;

  const script = [
    `display notification "${osaEscape(body)}"`,
    `with title "${osaEscape(title)}"`,
    subtitle ? `subtitle "${osaEscape(subtitle)}"` : '',
    `sound name "${osaEscape(sound)}"`,
  ]
    .filter(Boolean)
    .join(' ');

  execFile('osascript', ['-e', script], (err) => {
    if (err) console.warn('[cadence] notification failed:', err.message);
  });
}

function recordNotification(sessionId, kind, title, body) {
  db.prepare(
    `INSERT INTO notifications (id, session_id, kind, title, body, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(uid(), sessionId, kind, title, body, nowISO());
}

const formatTime = (iso) =>
  new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Reminders for sessions whose lead time has arrived and that haven't started yet. */
function fireDueReminders() {
  const now = Date.now();
  const upcoming = db
    .prepare(
      `SELECT * FROM sessions
        WHERE status = 'planned' AND reminder_sent_at IS NULL AND reminder_minutes >= 0`
    )
    .all();

  for (const session of upcoming) {
    const startsAt = new Date(session.start_at).getTime();
    const fireAt = startsAt - session.reminder_minutes * 60000;
    // Skip anything whose window closed while the app was shut down.
    if (now < fireAt || now > startsAt + 60000) continue;

    const minutesOut = Math.max(0, Math.round((startsAt - now) / 60000));
    const body = minutesOut <= 1
      ? `Starting now · ${formatTime(session.start_at)}`
      : `In ${minutesOut} min · ${formatTime(session.start_at)}`;

    nativeNotify({
      title: session.title,
      subtitle: session.subject || 'Study session',
      body: session.goal ? `${body} — ${session.goal}` : body,
    });
    recordNotification(session.id, 'reminder', session.title, body);
    db.prepare('UPDATE sessions SET reminder_sent_at = ? WHERE id = ?').run(nowISO(), session.id);
    broadcast('reminder', { session, body });
  }
}

/** Anything still 'planned' well after it ended becomes 'missed' — that drives the comeback flow. */
function markOverdueAsMissed() {
  const grace = Number(getSetting('missGraceMinutes') ?? 30);
  const cutoff = new Date(Date.now() - grace * 60000).toISOString();
  const overdue = db
    .prepare(`SELECT * FROM sessions WHERE status = 'planned' AND end_at < ?`)
    .all(cutoff);
  if (!overdue.length) return;

  const update = db.prepare(
    `UPDATE sessions SET status = 'missed', updated_at = ? WHERE id = ?`
  );
  for (const session of overdue) update.run(nowISO(), session.id);
  broadcast('missed', { count: overdue.length, sessions: overdue });
}

/** Has this exact nudge already gone out? Keeps ticks idempotent. */
function alreadySent(sessionId, kind) {
  return Boolean(
    db
      .prepare('SELECT 1 FROM notifications WHERE session_id = ? AND kind = ? LIMIT 1')
      .get(sessionId, kind)
  );
}

/**
 * Break and finish nudges for whatever session is running. Breaks are anchored
 * to the moment Start was pressed, so they follow the real session.
 */
function handleActiveSession() {
  const active = db.prepare(`SELECT * FROM sessions WHERE status = 'active' LIMIT 1`).get();
  if (!active) return;

  const now = Date.now();
  const windows = computeBreaks(active);

  for (const window of windows) {
    const startsAt = new Date(window.start_at).getTime();
    const endsAt = new Date(window.end_at).getTime();

    const startKind = `break-start-${window.index}`;
    if (now >= startsAt && now < endsAt && !alreadySent(active.id, startKind)) {
      const body = `${window.minutes} minutes. Back at ${formatTime(window.end_at)}.`;
      nativeNotify({
        title: '☕️  Break time',
        subtitle: active.title,
        body,
        sound: 'Glass',
      });
      recordNotification(active.id, startKind, 'Break time', body);
      broadcast('break-start', { session: active, window });
    }

    const endKind = `break-end-${window.index}`;
    if (now >= endsAt && !alreadySent(active.id, endKind)) {
      const body = 'Break over — back to it.';
      nativeNotify({
        title: '▶︎  Back to work',
        subtitle: active.title,
        body,
        sound: 'Ping',
      });
      recordNotification(active.id, endKind, 'Back to work', body);
      broadcast('break-end', { session: active, window });
    }
  }

  // The planned finish time has arrived.
  const plannedEnd =
    new Date(active.started_at ?? active.start_at).getTime() +
    (new Date(active.end_at) - new Date(active.start_at));

  if (now >= plannedEnd && !alreadySent(active.id, 'session-end')) {
    const body = 'Time is up. Mark it done and jot down what you learned.';
    nativeNotify({
      title: `✓  ${active.title} finished`,
      subtitle: 'Cadence',
      body,
      sound: 'Hero',
    });
    recordNotification(active.id, 'session-end', 'Session finished', body);
    broadcast('session-finished', { session: active });
  }

  // Left running long past the end — hand it back so the miss logic can see it.
  if (now > plannedEnd + 3 * 60 * 60000) {
    db.prepare(
      `UPDATE sessions SET status = 'planned', ended_at = ?, updated_at = ? WHERE id = ?`
    ).run(nowISO(), nowISO(), active.id);
    broadcast('sessions-changed', {});
  }
}

/** Spend a freeze to bridge a missed day, so a long run survives one bad day. */
function protectStreak() {
  const bridged = maybeUseFreeze();
  if (!bridged) return;

  const body = 'Yesterday was covered by a streak freeze. Your run is intact.';
  nativeNotify({
    title: '❄️  Streak protected',
    subtitle: 'Cadence',
    body,
    sound: 'Glass',
  });
  recordNotification(null, `freeze-${bridged}`, 'Streak protected', body);
  broadcast('streak-frozen', { date: bridged });
}

let ticking = false;

export function startScheduler() {
  const tick = () => {
    if (ticking) return;
    ticking = true;
    try {
      fireDueReminders();
      handleActiveSession();
      markOverdueAsMissed();
      protectStreak();
    } catch (err) {
      console.error('[cadence] scheduler tick failed:', err);
    } finally {
      ticking = false;
    }
  };

  tick();
  setInterval(tick, 30_000);

  // Refresh calendar feeds on boot and then every 15 minutes.
  const sync = async () => {
    try {
      const results = await syncAllFeeds();
      if (results.length) broadcast('feeds-synced', { results });
    } catch (err) {
      console.error('[cadence] feed sync failed:', err);
    }
  };
  sync();
  setInterval(sync, 15 * 60_000);

  // A gentle nudge if the day is nearly over and nothing has been completed.
  setInterval(() => {
    const hour = new Date().getHours();
    if (hour !== 20) return;
    const doneToday = db
      .prepare(
        `SELECT COUNT(*) AS c FROM sessions
          WHERE status = 'done' AND date(start_at, 'localtime') = date('now', 'localtime')`
      )
      .get().c;
    const plannedToday = db
      .prepare(
        `SELECT COUNT(*) AS c FROM sessions
          WHERE status = 'planned' AND date(start_at, 'localtime') = date('now', 'localtime')`
      )
      .get().c;
    if (doneToday === 0 && plannedToday > 0) {
      nativeNotify({
        title: 'Your streak is still open',
        subtitle: 'Cadence',
        body: `${plannedToday} session${plannedToday === 1 ? '' : 's'} left today. Even 20 minutes keeps it alive.`,
        sound: 'Submarine',
      });
    }
  }, 60 * 60_000);
}
