import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
/*
 * Where the database lives. Inside a packaged desktop app the program folder is
 * read-only, so the Electron shell points this at the user's app-data
 * directory. Running from source it stays alongside the project.
 */
const DATA_DIR = process.env.CADENCE_DATA_DIR
  ? process.env.CADENCE_DATA_DIR
  : join(__dirname, '..', 'data');
mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(join(DATA_DIR, 'cadence.db'));

db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

-- Calendar sources: published ICS links (Outlook work/student) or Graph-connected accounts.
CREATE TABLE IF NOT EXISTS feeds (
  id             TEXT PRIMARY KEY,
  label          TEXT NOT NULL,
  kind           TEXT NOT NULL DEFAULT 'ics',        -- 'ics' | 'graph'
  url            TEXT,
  account        TEXT NOT NULL DEFAULT 'personal',   -- 'work' | 'student' | 'personal'
  color          TEXT NOT NULL DEFAULT '#8b93ff',
  enabled        INTEGER NOT NULL DEFAULT 1,
  last_synced_at TEXT,
  last_error     TEXT,
  event_count    INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL
);

-- Events pulled in from those sources. Wiped + rewritten per feed on each sync.
CREATE TABLE IF NOT EXISTS external_events (
  id        TEXT PRIMARY KEY,
  feed_id   TEXT NOT NULL,
  uid       TEXT,
  title     TEXT,
  location  TEXT,
  start_at  TEXT NOT NULL,
  end_at    TEXT NOT NULL,
  all_day   INTEGER NOT NULL DEFAULT 0,
  organizer TEXT,
  FOREIGN KEY (feed_id) REFERENCES feeds(id) ON DELETE CASCADE
);

-- The things you actually commit to doing.
CREATE TABLE IF NOT EXISTS sessions (
  id               TEXT PRIMARY KEY,
  title            TEXT NOT NULL,
  subject          TEXT,
  goal             TEXT,
  notes            TEXT,
  start_at         TEXT NOT NULL,
  end_at           TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'planned',  -- planned | done | missed | skipped
  color            TEXT,
  reminder_minutes INTEGER NOT NULL DEFAULT 10,
  reminder_sent_at TEXT,
  completed_at     TEXT,
  is_makeup        INTEGER NOT NULL DEFAULT 0,
  makeup_for       TEXT,
  series_id        TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

-- "What did you learn?" — required to close out a session.
CREATE TABLE IF NOT EXISTS reflections (
  id            TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL UNIQUE,
  learned       TEXT NOT NULL,
  resource      TEXT,
  confidence    INTEGER,
  focus_minutes INTEGER,
  created_at    TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

-- "Why did you miss it?" — captured when you come back.
CREATE TABLE IF NOT EXISTS misses (
  id                TEXT PRIMARY KEY,
  session_id        TEXT NOT NULL UNIQUE,
  category          TEXT,
  reason            TEXT,
  did_instead       TEXT,
  makeup_session_id TEXT,
  created_at        TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS rewards (
  key         TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  description TEXT,
  icon        TEXT,
  tier        TEXT,
  unlocked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id         TEXT PRIMARY KEY,
  session_id TEXT,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT,
  created_at TEXT NOT NULL
);

-- Microsoft Graph tokens, only used when GRAPH_CLIENT_ID is configured.
CREATE TABLE IF NOT EXISTS accounts (
  id            TEXT PRIMARY KEY,
  account       TEXT NOT NULL,
  username      TEXT,
  access_token  TEXT,
  refresh_token TEXT,
  expires_at    TEXT,
  created_at    TEXT NOT NULL
);

-- Deadlines you are working toward. Sessions can be attached to one, which is
-- what makes progress and required pace computable.
CREATE TABLE IF NOT EXISTS goals (
  id             TEXT PRIMARY KEY,
  title          TEXT NOT NULL,
  subject        TEXT,
  color          TEXT,
  due_at         TEXT NOT NULL,
  target_minutes INTEGER,
  notes          TEXT,
  status         TEXT NOT NULL DEFAULT 'open',   -- open | done | archived
  created_at     TEXT NOT NULL,
  completed_at   TEXT
);

-- Days bridged by a streak freeze, so one bad day does not erase a long run.
CREATE TABLE IF NOT EXISTS streak_freezes (
  date       TEXT PRIMARY KEY,     -- local YYYY-MM-DD that was covered
  used_at    TEXT NOT NULL,
  automatic  INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_sessions_start   ON sessions(start_at);
CREATE INDEX IF NOT EXISTS idx_goals_due        ON goals(due_at);
CREATE INDEX IF NOT EXISTS idx_sessions_status  ON sessions(status);
CREATE INDEX IF NOT EXISTS idx_external_start   ON external_events(start_at);
CREATE INDEX IF NOT EXISTS idx_external_feed    ON external_events(feed_id);
`);

/**
 * Additive migrations. Columns are appended in place so existing sessions and
 * their history survive an upgrade untouched.
 */
function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (columns.some((c) => c.name === column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

// 'mandatory' style emphasis, so important blocks read differently.
ensureColumn('sessions', 'priority', "TEXT NOT NULL DEFAULT 'normal'");
// Breaks taken inside the block: length, and how much work sits between them.
ensureColumn('sessions', 'break_minutes', 'INTEGER');
ensureColumn('sessions', 'break_every_minutes', 'INTEGER');
// Actual wall-clock start/stop, set by the Start and End buttons.
ensureColumn('sessions', 'started_at', 'TEXT');
ensureColumn('sessions', 'ended_at', 'TEXT');
// Which deadline this session counts toward, if any.
ensureColumn('sessions', 'goal_id', 'TEXT');

/** Settings are a simple KV store; values are JSON-encoded. */
const DEFAULT_SETTINGS = {
  displayName: 'there',
  dayStartHour: 7,
  dayEndHour: 23,
  defaultReminderMinutes: 10,
  defaultSessionMinutes: 60,
  weeklyGoalSessions: 10,
  nativeNotifications: true,
  missGraceMinutes: 30,
  subjects: [
    { name: 'Deep Work', color: '#8b93ff' },
    { name: 'Coursework', color: '#4ecdc4' },
    { name: 'Reading', color: '#ffb86b' },
    { name: 'Practice', color: '#ff7ab6' },
  ],
};

export function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return DEFAULT_SETTINGS[key];
  try {
    return JSON.parse(row.value);
  } catch {
    return row.value;
  }
}

export function setSetting(key, value) {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, JSON.stringify(value));
}

export function allSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const stored = {};
  for (const r of rows) {
    try {
      stored[r.key] = JSON.parse(r.value);
    } catch {
      stored[r.key] = r.value;
    }
  }
  return { ...DEFAULT_SETTINGS, ...stored };
}

export const uid = () => crypto.randomUUID();
export const nowISO = () => new Date().toISOString();
