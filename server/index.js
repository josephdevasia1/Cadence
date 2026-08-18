import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { db, uid, nowISO, allSettings, setSetting, getSetting } from './db.js';
import {
  syncFeed,
  syncAllFeeds,
  buildIcsFeed,
  graphConfigured,
  buildGraphAuthUrl,
  completeGraphAuth,
} from './calendar.js';
import { suggestMakeupSlots } from './makeup.js';
import { parseQuickAdd } from './quickparse.js';
import { computeBreaks, describeBreaks, breakStateAt } from './breaks.js';
import { planSessions } from './planner.js';
import { listGoals, goalById, goalStatusLine, goalProgress } from './goals.js';
import { historyInsight, completionStats } from './history.js';
import {
  computeStats,
  evaluateRewards,
  allRewards,
  activityHeatmap,
  xpForSession,
  drawTreat,
} from './progress.js';
import { startScheduler, addEventClient, broadcast, nativeNotify } from './scheduler.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
// Deliberately not `PORT` — dev tooling often injects that for the web server,
// and the API must stay on its own port for the Vite proxy to find it.
const PORT = Number(process.env.CADENCE_PORT ?? 48080);

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const wrap = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

/* ----------------------------- sessions ----------------------------- */

const sessionById = (id) => db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);

function hydrate(session) {
  if (!session) return null;
  const reflection = db
    .prepare('SELECT * FROM reflections WHERE session_id = ?')
    .get(session.id);
  const miss = db.prepare('SELECT * FROM misses WHERE session_id = ?').get(session.id);
  return {
    ...session,
    reflection: reflection ?? null,
    miss: miss ?? null,
    breaks: computeBreaks(session),
    breakSummary: describeBreaks(session),
  };
}

app.get(
  '/api/week',
  wrap((req, res) => {
    const start = req.query.start ?? new Date().toISOString();
    const end =
      req.query.end ??
      new Date(new Date(start).getTime() + 7 * 86400000).toISOString();

    const sessions = db
      .prepare(
        `SELECT * FROM sessions WHERE end_at > ? AND start_at < ? ORDER BY start_at`
      )
      .all(start, end)
      .map(hydrate);

    const events = db
      .prepare(
        `SELECT e.*, f.label AS feed_label, f.color AS feed_color, f.account AS feed_account
           FROM external_events e JOIN feeds f ON f.id = e.feed_id
          WHERE e.end_at > ? AND e.start_at < ? AND f.enabled = 1
          ORDER BY e.start_at`
      )
      .all(start, end);

    res.json({ sessions, events });
  })
);

function createSession(payload) {
  const id = uid();
  const now = nowISO();
  db.prepare(
    `INSERT INTO sessions
       (id, title, subject, goal, notes, start_at, end_at, status, color,
        reminder_minutes, is_makeup, makeup_for, series_id,
        priority, break_minutes, break_every_minutes, goal_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'planned', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    payload.title?.trim() || 'Study session',
    payload.subject ?? null,
    payload.goal ?? null,
    payload.notes ?? null,
    new Date(payload.start_at).toISOString(),
    new Date(payload.end_at).toISOString(),
    payload.color ?? null,
    payload.reminder_minutes ?? getSetting('defaultReminderMinutes') ?? 10,
    payload.is_makeup ? 1 : 0,
    payload.makeup_for ?? null,
    payload.series_id ?? null,
    payload.priority ?? 'normal',
    payload.break_minutes ?? null,
    payload.break_every_minutes ?? null,
    payload.goal_id ?? null,
    now,
    now
  );
  return sessionById(id);
}

app.post(
  '/api/sessions',
  wrap((req, res) => {
    const { repeatDays } = req.body;
    // repeatDays lets one form fill the whole week: [1,3,5] = Mon/Wed/Fri.
    if (Array.isArray(repeatDays) && repeatDays.length) {
      const seriesId = uid();
      const base = new Date(req.body.start_at);
      const duration = new Date(req.body.end_at) - base;
      const weekStart = new Date(base);
      weekStart.setDate(base.getDate() - base.getDay());

      const created = [];
      for (const weekday of repeatDays) {
        const start = new Date(weekStart);
        start.setDate(weekStart.getDate() + Number(weekday));
        start.setHours(base.getHours(), base.getMinutes(), 0, 0);
        if (start < new Date(Date.now() - 86400000)) continue;
        created.push(
          createSession({
            ...req.body,
            start_at: start.toISOString(),
            end_at: new Date(start.getTime() + duration).toISOString(),
            series_id: seriesId,
          })
        );
      }
      broadcast('sessions-changed', {});
      return res.status(201).json({ sessions: created.map(hydrate) });
    }

    const session = createSession(req.body);
    broadcast('sessions-changed', {});
    res.status(201).json({ sessions: [hydrate(session)] });
  })
);

/**
 * One-line capture: "Math revision tomorrow 3pm 90m".
 * Pass preview=true to parse without saving — the command palette uses that to
 * show what it understood as you type. Also the endpoint a global macOS
 * keyboard shortcut posts to.
 */
app.post(
  '/api/quick-add',
  wrap((req, res) => {
    const settings = allSettings();
    const parsed = parseQuickAdd(req.body.text, {
      defaultMinutes: settings.defaultSessionMinutes,
      subjects: settings.subjects,
      dayStartHour: settings.dayStartHour,
    });

    if (!parsed) return res.status(400).json({ error: 'Type something to add.' });

    const color = settings.subjects.find((s) => s.name === parsed.subject)?.color ?? null;

    if (req.body.preview) return res.json({ preview: { ...parsed, color } });

    const session = createSession({ ...parsed, color });
    broadcast('sessions-changed', {});
    res.status(201).json({ session: hydrate(session), parsed });
  })
);

app.patch(
  '/api/sessions/:id',
  wrap((req, res) => {
    const existing = sessionById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Session not found' });

    const fields = [
      'title', 'subject', 'goal', 'notes', 'color', 'status', 'reminder_minutes',
      'priority', 'break_minutes', 'break_every_minutes', 'goal_id',
    ];
    const updates = [];
    const values = [];
    for (const field of fields) {
      if (req.body[field] !== undefined) {
        updates.push(`${field} = ?`);
        values.push(req.body[field]);
      }
    }
    for (const field of ['start_at', 'end_at']) {
      if (req.body[field] !== undefined) {
        updates.push(`${field} = ?`);
        values.push(new Date(req.body[field]).toISOString());
      }
    }
    // Moving a session re-arms its reminder.
    if (req.body.start_at !== undefined) updates.push('reminder_sent_at = NULL');

    if (updates.length) {
      updates.push('updated_at = ?');
      values.push(nowISO(), req.params.id);
      db.prepare(`UPDATE sessions SET ${updates.join(', ')} WHERE id = ?`).run(...values);
    }
    broadcast('sessions-changed', {});
    res.json({ session: hydrate(sessionById(req.params.id)) });
  })
);

app.delete(
  '/api/sessions/:id',
  wrap((req, res) => {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(req.params.id);
    broadcast('sessions-changed', {});
    res.json({ ok: true });
  })
);

/**
 * Copy chosen sessions forward by whole weeks — the fast way to lay a repeating
 * shift pattern across a semester.
 *
 * Dates are shifted with local date arithmetic rather than by adding
 * 7 × 86400000 ms, so a 7am shift stays at 7am across a daylight-saving change
 * instead of drifting an hour.
 */
function shiftByWeeks(iso, weeks) {
  const date = new Date(iso);
  date.setDate(date.getDate() + 7 * weeks);
  return date.toISOString();
}

app.post(
  '/api/weeks/copy',
  wrap((req, res) => {
    const ids = Array.isArray(req.body.sessionIds) ? req.body.sessionIds : [];
    const weeks = Math.max(1, Math.min(Number(req.body.weeks ?? 1), 26));
    if (!ids.length) {
      return res.status(400).json({ error: 'Pick at least one session to copy.' });
    }

    // Same title at the same instant means it is already there — copying twice
    // by accident should be harmless.
    const duplicate = db.prepare(
      'SELECT 1 FROM sessions WHERE title = ? AND start_at = ? LIMIT 1'
    );

    let created = 0;
    let skipped = 0;

    for (const id of ids) {
      const source = sessionById(id);
      if (!source) continue;

      for (let week = 1; week <= weeks; week++) {
        const start_at = shiftByWeeks(source.start_at, week);
        const end_at = shiftByWeeks(source.end_at, week);

        if (duplicate.get(source.title, start_at)) {
          skipped++;
          continue;
        }

        createSession({
          ...source,
          start_at,
          end_at,
          // A copy is a fresh commitment, never a carried-over make-up.
          is_makeup: 0,
          makeup_for: null,
        });
        created++;
      }
    }

    broadcast('sessions-changed', {});
    res.json({ created, skipped, weeks });
  })
);

/* ------------------------- deadlines + planning ------------------------- */

app.get(
  '/api/goals',
  wrap((_req, res) => {
    const goals = listGoals().map((g) => ({ ...g, statusLine: goalStatusLine(g, g.progress) }));
    res.json({ goals });
  })
);

app.post(
  '/api/goals',
  wrap((req, res) => {
    const { title, due_at, target_minutes, subject, color, notes } = req.body;
    if (!title?.trim()) return res.status(400).json({ error: 'Give the deadline a name.' });
    if (!due_at) return res.status(400).json({ error: 'When is it due?' });

    const id = uid();
    db.prepare(
      `INSERT INTO goals (id, title, subject, color, due_at, target_minutes, notes, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`
    ).run(
      id,
      title.trim(),
      subject ?? null,
      color ?? null,
      new Date(due_at).toISOString(),
      target_minutes ?? null,
      notes ?? null,
      nowISO()
    );

    broadcast('goals-changed', {});
    res.status(201).json({ goal: goalById(id) });
  })
);

app.patch(
  '/api/goals/:id',
  wrap((req, res) => {
    const existing = db.prepare('SELECT * FROM goals WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Deadline not found' });

    const updates = [];
    const values = [];
    for (const field of ['title', 'subject', 'color', 'target_minutes', 'notes', 'status']) {
      if (req.body[field] !== undefined) {
        updates.push(`${field} = ?`);
        values.push(req.body[field]);
      }
    }
    if (req.body.due_at !== undefined) {
      updates.push('due_at = ?');
      values.push(new Date(req.body.due_at).toISOString());
    }
    if (req.body.status === 'done') {
      updates.push('completed_at = ?');
      values.push(nowISO());
    }

    if (updates.length) {
      values.push(req.params.id);
      db.prepare(`UPDATE goals SET ${updates.join(', ')} WHERE id = ?`).run(...values);
    }
    broadcast('goals-changed', {});
    res.json({ goal: goalById(req.params.id) });
  })
);

app.delete(
  '/api/goals/:id',
  wrap((req, res) => {
    // Sessions already done against it stay in your history, just unlinked.
    db.prepare('UPDATE sessions SET goal_id = NULL WHERE goal_id = ?').run(req.params.id);
    db.prepare('DELETE FROM goals WHERE id = ?').run(req.params.id);
    broadcast('goals-changed', {});
    res.json({ ok: true });
  })
);

/**
 * "Find me six hours before Friday." Proposes blocks without saving anything —
 * you review them, then commit the ones you want.
 */
app.post(
  '/api/plan/suggest',
  wrap((req, res) => {
    const { totalMinutes, before, sessionMinutes, maxPerDay, goalId } = req.body;

    let deadline = before;
    if (!deadline && goalId) deadline = goalById(goalId)?.due_at;

    const plan = planSessions({
      totalMinutes,
      before: deadline,
      sessionMinutes,
      maxPerDay: maxPerDay ?? 2,
    });

    res.json(plan);
  })
);

app.post(
  '/api/plan/commit',
  wrap((req, res) => {
    const { slots = [], title, subject, color, goalId, reminder_minutes } = req.body;
    if (!slots.length) return res.status(400).json({ error: 'Nothing selected to schedule.' });
    if (!title?.trim()) return res.status(400).json({ error: 'What should these be called?' });

    const created = slots.map((slot) =>
      createSession({
        title: title.trim(),
        subject: subject ?? null,
        color: color ?? null,
        start_at: slot.start_at,
        end_at: slot.end_at,
        goal_id: goalId ?? null,
        reminder_minutes,
      })
    );

    broadcast('sessions-changed', {});
    broadcast('goals-changed', {});
    res.status(201).json({ created: created.length, sessions: created.map(hydrate) });
  })
);

/* --------------------------- running a session --------------------------- */

/** Press Start: the session goes live and its breaks anchor to right now. */
app.post(
  '/api/sessions/:id/start',
  wrap((req, res) => {
    const session = sessionById(req.params.id);
    if (!session) return res.status(404).json({ error: 'Session not found' });

    // Only one session runs at a time — starting a new one releases the last.
    db.prepare(
      `UPDATE sessions SET status = 'planned', started_at = NULL, updated_at = ?
        WHERE status = 'active' AND id != ?`
    ).run(nowISO(), session.id);

    db.prepare(
      `UPDATE sessions SET status = 'active', started_at = ?, ended_at = NULL, updated_at = ?
        WHERE id = ?`
    ).run(nowISO(), nowISO(), session.id);

    const updated = sessionById(session.id);
    const breaks = computeBreaks(updated);
    nativeNotify({
      title: `Started · ${session.title}`,
      subtitle: 'Cadence',
      body: breaks.length
        ? `${breaks.length} break${breaks.length === 1 ? '' : 's'} scheduled — first at ${formatClock(breaks[0].start_at)}`
        : session.goal || 'Focus time. Good luck.',
    });

    broadcast('sessions-changed', {});
    res.json({ session: hydrate(updated) });
  })
);

/** Press End: stop the clock. The reflection prompt follows in the UI. */
app.post(
  '/api/sessions/:id/stop',
  wrap((req, res) => {
    const session = sessionById(req.params.id);
    if (!session) return res.status(404).json({ error: 'Session not found' });

    db.prepare(
      `UPDATE sessions SET status = 'planned', ended_at = ?, updated_at = ? WHERE id = ?`
    ).run(nowISO(), nowISO(), session.id);

    broadcast('sessions-changed', {});
    res.json({ session: hydrate(sessionById(session.id)) });
  })
);

/** Whatever is running right now, with its break state — drives the focus bar. */
app.get(
  '/api/active',
  wrap((_req, res) => {
    const active = db.prepare(`SELECT * FROM sessions WHERE status = 'active' LIMIT 1`).get();
    if (!active) return res.json({ session: null });

    const { current, next } = breakStateAt(active);
    res.json({
      session: hydrate(active),
      onBreak: current,
      nextBreak: next,
    });
  })
);

const formatClock = (iso) =>
  new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Completing always carries a reflection — that is the point of the ritual. */
app.post(
  '/api/sessions/:id/complete',
  wrap((req, res) => {
    const session = sessionById(req.params.id);
    if (!session) return res.status(404).json({ error: 'Session not found' });

    const learned = (req.body.learned ?? '').trim();
    if (learned.length < 3) {
      return res
        .status(400)
        .json({ error: 'Write a line about what you learned or did before closing this out.' });
    }

    const beforeStats = computeStats();

    db.prepare(
      `INSERT INTO reflections (id, session_id, learned, resource, confidence, focus_minutes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET
         learned = excluded.learned, resource = excluded.resource,
         confidence = excluded.confidence, focus_minutes = excluded.focus_minutes`
    ).run(
      uid(),
      session.id,
      learned,
      req.body.resource ?? null,
      req.body.confidence ?? null,
      req.body.focus_minutes ?? null,
      nowISO()
    );

    db.prepare(
      `UPDATE sessions SET status = 'done', completed_at = ?, updated_at = ? WHERE id = ?`
    ).run(nowISO(), nowISO(), session.id);

    const stats = computeStats();
    const unlocked = evaluateRewards(stats);
    const xpGained = xpForSession(session, {
      confidence: req.body.confidence,
      learned,
    });
    const leveledUp = stats.level > beforeStats.level;
    const streakExtended = stats.currentStreak > beforeStats.currentStreak;
    const treat = drawTreat();

    if (unlocked.length) {
      nativeNotify({
        title: `${unlocked[0].icon}  ${unlocked[0].title} unlocked`,
        subtitle: 'Cadence',
        body: unlocked[0].description,
        sound: 'Hero',
      });
    }

    broadcast('sessions-changed', {});
    res.json({
      session: hydrate(sessionById(session.id)),
      xpGained,
      leveledUp,
      streakExtended,
      unlocked,
      treat,
      stats,
    });
  })
);

/* ------------------------ missed + make-up flow ------------------------ */

/** Missed sessions we have not yet asked about. */
app.get(
  '/api/pending-reviews',
  wrap((_req, res) => {
    const rows = db
      .prepare(
        `SELECT s.* FROM sessions s
           LEFT JOIN misses m ON m.session_id = s.id
          WHERE s.status = 'missed' AND m.id IS NULL
          ORDER BY s.start_at DESC
          LIMIT 10`
      )
      .all();
    res.json({ sessions: rows.map(hydrate) });
  })
);

app.post(
  '/api/sessions/:id/miss',
  wrap((req, res) => {
    const session = sessionById(req.params.id);
    if (!session) return res.status(404).json({ error: 'Session not found' });

    db.prepare(
      `INSERT INTO misses (id, session_id, category, reason, did_instead, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET
         category = excluded.category, reason = excluded.reason,
         did_instead = excluded.did_instead`
    ).run(
      uid(),
      session.id,
      req.body.category ?? null,
      req.body.reason ?? null,
      req.body.did_instead ?? null,
      nowISO()
    );

    db.prepare(`UPDATE sessions SET status = 'missed', updated_at = ? WHERE id = ?`).run(
      nowISO(),
      session.id
    );
    broadcast('sessions-changed', {});
    res.json({ session: hydrate(sessionById(session.id)) });
  })
);

app.get(
  '/api/sessions/:id/makeup-suggestions',
  wrap((req, res) => {
    const session = sessionById(req.params.id);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    const durationMinutes = Math.round(
      (new Date(session.end_at) - new Date(session.start_at)) / 60000
    );
    res.json({
      suggestions: suggestMakeupSlots({
        durationMinutes,
        preferredHour: new Date(session.start_at).getHours(),
      }),
    });
  })
);

app.post(
  '/api/sessions/:id/makeup',
  wrap((req, res) => {
    const original = sessionById(req.params.id);
    if (!original) return res.status(404).json({ error: 'Session not found' });

    const makeup = createSession({
      title: original.title,
      subject: original.subject,
      goal: original.goal,
      notes: original.notes,
      color: original.color,
      start_at: req.body.start_at,
      end_at: req.body.end_at,
      is_makeup: 1,
      makeup_for: original.id,
      reminder_minutes: original.reminder_minutes,
    });

    db.prepare('UPDATE misses SET makeup_session_id = ? WHERE session_id = ?').run(
      makeup.id,
      original.id
    );
    broadcast('sessions-changed', {});
    res.status(201).json({ session: hydrate(makeup) });
  })
);

/* ------------------------- progress + journal ------------------------- */

app.get('/api/stats', wrap((_req, res) => res.json(computeStats())));

/**
 * Compact payload for the native macOS widget. Kept small and flat so the
 * Swift side can decode it without ceremony, and so a widget timeline refresh
 * stays cheap.
 */
app.get(
  '/api/widget',
  wrap((_req, res) => {
    const stats = computeStats();
    const settings = allSettings();

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date(startOfToday);
    endOfToday.setDate(endOfToday.getDate() + 1);

    const today = db
      .prepare(
        `SELECT * FROM sessions WHERE start_at >= ? AND start_at < ? ORDER BY start_at`
      )
      .all(startOfToday.toISOString(), endOfToday.toISOString());

    const nextEvent = db
      .prepare(
        `SELECT e.title, e.start_at FROM external_events e JOIN feeds f ON f.id = e.feed_id
          WHERE f.enabled = 1 AND e.end_at > ? AND e.start_at < ?
          ORDER BY e.start_at LIMIT 1`
      )
      .get(nowISO(), endOfToday.toISOString());

    const pendingReviews =
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM sessions s LEFT JOIN misses m ON m.session_id = s.id
            WHERE s.status = 'missed' AND m.id IS NULL`
        )
        .get().c ?? 0;

    res.json({
      streak: stats.currentStreak,
      longestStreak: stats.longestStreak,
      studiedToday: stats.studiedToday,
      level: stats.level,
      intoLevel: stats.intoLevel,
      levelSpan: stats.levelSpan,
      toNext: stats.toNext,
      doneToday: today.filter((s) => s.status === 'done').length,
      totalToday: today.length,
      pendingReviews,
      nextEventTitle: nextEvent?.title ?? null,
      nextEventStart: nextEvent?.start_at ?? null,
      sessions: today.map((s) => ({
        id: s.id,
        title: s.title,
        start: s.start_at,
        end: s.end_at,
        status: s.status,
        isMakeup: Boolean(s.is_makeup),
        color:
          s.color ??
          settings.subjects.find((x) => x.name === s.subject)?.color ??
          '#8b93ff',
      })),
      updatedAt: nowISO(),
    });
  })
);
app.get('/api/rewards', wrap((_req, res) => res.json({ rewards: allRewards() })));
app.get('/api/heatmap', wrap((_req, res) => res.json({ days: activityHeatmap() })));

app.get(
  '/api/journal',
  wrap((req, res) => {
    const limit = Number(req.query.limit ?? 100);
    const entries = db
      .prepare(
        `SELECT r.*, s.title, s.subject, s.start_at, s.end_at, s.is_makeup
           FROM reflections r JOIN sessions s ON s.id = r.session_id
          ORDER BY s.start_at DESC LIMIT ?`
      )
      .all(limit);
    res.json({ entries });
  })
);

app.get(
  '/api/insights',
  wrap((_req, res) => {
    const bySubject = db
      .prepare(
        `SELECT COALESCE(subject, 'Unsorted') AS subject,
                COUNT(*) AS sessions,
                SUM((julianday(end_at) - julianday(start_at)) * 1440) AS minutes
           FROM sessions WHERE status = 'done'
          GROUP BY subject ORDER BY minutes DESC`
      )
      .all();

    const missReasons = db
      .prepare(
        `SELECT COALESCE(category, 'Unspecified') AS category, COUNT(*) AS count
           FROM misses GROUP BY category ORDER BY count DESC`
      )
      .all();

    const byWeekday = db
      .prepare(
        `SELECT CAST(strftime('%w', start_at, 'localtime') AS INTEGER) AS weekday,
                SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done,
                SUM(CASE WHEN status = 'missed' THEN 1 ELSE 0 END) AS missed
           FROM sessions WHERE status IN ('done','missed')
          GROUP BY weekday ORDER BY weekday`
      )
      .all();

    res.json({
      bySubject: bySubject.map((r) => ({ ...r, minutes: Math.round(r.minutes ?? 0) })),
      missReasons,
      byWeekday,
      timeOfDay: completionStats().byPart,
      insight: historyInsight(),
    });
  })
);

/* ------------------------------- feeds ------------------------------- */

app.get(
  '/api/feeds',
  wrap((_req, res) => {
    res.json({
      feeds: db.prepare('SELECT * FROM feeds ORDER BY created_at').all(),
      graphConfigured: graphConfigured(),
    });
  })
);

app.post(
  '/api/feeds',
  wrap(async (req, res) => {
    const { label, url, account = 'personal', color } = req.body;
    if (!url?.trim()) return res.status(400).json({ error: 'Paste the calendar ICS link.' });

    const id = uid();
    db.prepare(
      `INSERT INTO feeds (id, label, kind, url, account, color, enabled, created_at)
       VALUES (?, ?, 'ics', ?, ?, ?, 1, ?)`
    ).run(
      id,
      label?.trim() || 'Calendar',
      url.trim(),
      account,
      color ?? (account === 'work' ? '#4ecdc4' : account === 'student' ? '#ffb86b' : '#8b93ff'),
      nowISO()
    );

    const result = await syncFeed(db.prepare('SELECT * FROM feeds WHERE id = ?').get(id));
    broadcast('feeds-synced', {});
    res.status(201).json({
      feed: db.prepare('SELECT * FROM feeds WHERE id = ?').get(id),
      result,
    });
  })
);

app.patch(
  '/api/feeds/:id',
  wrap((req, res) => {
    const { label, enabled, color, account } = req.body;
    const updates = [];
    const values = [];
    if (label !== undefined) (updates.push('label = ?'), values.push(label));
    if (enabled !== undefined) (updates.push('enabled = ?'), values.push(enabled ? 1 : 0));
    if (color !== undefined) (updates.push('color = ?'), values.push(color));
    if (account !== undefined) (updates.push('account = ?'), values.push(account));
    if (updates.length) {
      values.push(req.params.id);
      db.prepare(`UPDATE feeds SET ${updates.join(', ')} WHERE id = ?`).run(...values);
    }
    broadcast('feeds-synced', {});
    res.json({ feed: db.prepare('SELECT * FROM feeds WHERE id = ?').get(req.params.id) });
  })
);

app.delete(
  '/api/feeds/:id',
  wrap((req, res) => {
    db.prepare('DELETE FROM feeds WHERE id = ?').run(req.params.id);
    broadcast('feeds-synced', {});
    res.json({ ok: true });
  })
);

app.post(
  '/api/feeds/:id/sync',
  wrap(async (req, res) => {
    const feed = db.prepare('SELECT * FROM feeds WHERE id = ?').get(req.params.id);
    if (!feed) return res.status(404).json({ error: 'Feed not found' });
    const result = await syncFeed(feed);
    broadcast('feeds-synced', {});
    res.json({ result, feed: db.prepare('SELECT * FROM feeds WHERE id = ?').get(feed.id) });
  })
);

app.post(
  '/api/feeds/sync-all',
  wrap(async (_req, res) => {
    const results = await syncAllFeeds();
    broadcast('feeds-synced', {});
    res.json({ results, feeds: db.prepare('SELECT * FROM feeds').all() });
  })
);

/* --------------------------- Microsoft Graph --------------------------- */

app.get(
  '/api/graph/connect',
  wrap(async (req, res) => {
    if (!graphConfigured()) {
      return res
        .status(400)
        .json({ error: 'Set GRAPH_CLIENT_ID in .env to enable Microsoft sign-in.' });
    }
    const redirectUri = `${req.protocol}://${req.get('host')}/api/graph/callback`;
    const url = await buildGraphAuthUrl(req.query.account ?? 'work', redirectUri);
    res.json({ url });
  })
);

app.get(
  '/api/graph/callback',
  wrap(async (req, res) => {
    if (req.query.error) {
      return res.send(renderPopupClose(`Sign-in failed: ${req.query.error_description ?? req.query.error}`));
    }
    try {
      await completeGraphAuth(req.query.code, req.query.state);
      res.send(renderPopupClose('Account connected. You can close this window.'));
    } catch (err) {
      res.send(renderPopupClose(`Sign-in failed: ${err.message}`));
    }
  })
);

const renderPopupClose = (message) => `<!doctype html>
<meta charset="utf-8">
<title>Cadence</title>
<style>
  body{font:16px/1.6 -apple-system,BlinkMacSystemFont,sans-serif;background:#0e0f16;color:#e8e9f3;
       display:grid;place-items:center;height:100vh;margin:0;text-align:center;padding:2rem}
</style>
<div><p>${message}</p><p style="opacity:.6;font-size:14px">This window closes automatically.</p></div>
<script>try{window.opener&&window.opener.postMessage({type:'cadence-graph-connected'},'*')}catch(e){}
setTimeout(()=>window.close(),2200)</script>`;

/* ---------------------------- settings + misc ---------------------------- */

app.get('/api/settings', wrap((_req, res) => res.json(allSettings())));

app.put(
  '/api/settings',
  wrap((req, res) => {
    for (const [key, value] of Object.entries(req.body)) setSetting(key, value);
    res.json(allSettings());
  })
);

app.post(
  '/api/test-notification',
  wrap((_req, res) => {
    nativeNotify({
      title: 'Cadence is watching your back',
      subtitle: 'Test reminder',
      body: 'Reminders will arrive here, even when the browser is in the background.',
    });
    res.json({ ok: true });
  })
);

/** Everything the app needs on first paint, in one request. */
app.get(
  '/api/bootstrap',
  wrap((_req, res) => {
    const stats = computeStats();
    const pendingReviews = db
      .prepare(
        `SELECT s.* FROM sessions s LEFT JOIN misses m ON m.session_id = s.id
          WHERE s.status = 'missed' AND m.id IS NULL ORDER BY s.start_at DESC LIMIT 10`
      )
      .all()
      .map(hydrate);

    const upcoming = db
      .prepare(
        `SELECT * FROM sessions WHERE status = 'planned' AND end_at > ?
          ORDER BY start_at LIMIT 5`
      )
      .all(nowISO())
      .map(hydrate);

    res.json({
      settings: allSettings(),
      stats,
      rewards: allRewards(),
      goals: listGoals().map((g) => ({ ...g, statusLine: goalStatusLine(g, g.progress) })),
      pendingReviews,
      upcoming,
      feeds: db.prepare('SELECT * FROM feeds ORDER BY created_at').all(),
      graphConfigured: graphConfigured(),
    });
  })
);

/** Live updates: reminders, misses, sync results. */
app.get('/api/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write('retry: 3000\n\n');
  addEventClient(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => clearInterval(ping));
});

/** Subscribe to this from Apple Calendar to see study blocks alongside everything else. */
app.get('/calendar.ics', (_req, res) => {
  res.set('Content-Type', 'text/calendar; charset=utf-8');
  res.set('Content-Disposition', 'inline; filename="cadence.ics"');
  res.send(buildIcsFeed());
});

/* ------------------------------ static ------------------------------ */

const distDir = join(__dirname, '..', 'dist');
if (existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(distDir, 'index.html')));
}

app.use((err, _req, res, _next) => {
  console.error('[cadence]', err);
  res.status(500).json({ error: err.message ?? 'Something went wrong' });
});

/*
 * Bind address. Defaults to every interface so another machine on your network
 * can use the same instance (one database, one streak). Set
 * CADENCE_HOST=127.0.0.1 to make it local-only — worth doing on a shared or
 * campus network, where anyone on the same Wi-Fi could otherwise reach it.
 */
const HOST = process.env.CADENCE_HOST ?? '0.0.0.0';

app.listen(PORT, HOST, () => {
  console.log(`\n  Cadence server  →  http://localhost:${PORT}`);
  if (HOST !== '127.0.0.1' && HOST !== 'localhost') {
    for (const nets of Object.values(networkInterfaces())) {
      for (const net of nets ?? []) {
        if (net.family === 'IPv4' && !net.internal) {
          console.log(`  On this network  →  http://${net.address}:${PORT}`);
        }
      }
    }
  }
  console.log(`  Calendar feed   →  http://localhost:${PORT}/calendar.ics`);
  if (!existsSync(distDir)) console.log('  (dev mode — run `npm run dev:web` for the UI)\n');
  startScheduler();
});
