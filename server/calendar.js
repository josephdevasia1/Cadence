import ical from 'node-ical';
import { db, uid, nowISO } from './db.js';

const WINDOW_BACK_DAYS = 30;
const WINDOW_FORWARD_DAYS = 120;

function syncWindow() {
  const start = new Date();
  start.setDate(start.getDate() - WINDOW_BACK_DAYS);
  const end = new Date();
  end.setDate(end.getDate() + WINDOW_FORWARD_DAYS);
  return { start, end };
}

/** Outlook hands out `webcal://` links; they are plain HTTPS underneath. */
function normalizeUrl(url) {
  const trimmed = String(url || '').trim();
  if (trimmed.startsWith('webcal://')) return 'https://' + trimmed.slice('webcal://'.length);
  return trimmed;
}

/**
 * `rrule.between()` hands back "floating" dates: the UTC fields carry the local
 * wall-clock time of the occurrence, not a real instant. Calling toISOString()
 * on one shifts it by the UTC offset, so rebuild it as a genuine local Date.
 */
function floatingToLocal(date) {
  return new Date(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds()
  );
}

const localDateKey = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;

function exdateKeys(event) {
  const keys = new Set();
  for (const value of Object.values(event.exdate ?? {})) {
    if (value instanceof Date) keys.add(localDateKey(value));
  }
  return keys;
}

/**
 * Flatten a parsed ICS document into concrete events inside the sync window,
 * expanding recurrence rules and honouring per-instance overrides.
 */
function expandEvents(parsed, { start, end }) {
  const out = [];

  for (const event of Object.values(parsed)) {
    if (!event || event.type !== 'VEVENT' || !event.start) continue;

    const allDay = event.datetype === 'date' ? 1 : 0;
    const durationMs =
      event.end && event.start ? new Date(event.end) - new Date(event.start) : 3600000;

    const base = {
      uid: event.uid ?? null,
      title: event.summary?.val ?? event.summary ?? 'Untitled',
      location: event.location ?? null,
      organizer: event.organizer?.params?.CN ?? event.organizer?.val ?? null,
      all_day: allDay,
    };

    if (event.rrule) {
      const skip = exdateKeys(event);
      const overrides = event.recurrences ?? {};
      let occurrences = [];
      try {
        occurrences = event.rrule.between(start, end, true);
      } catch {
        occurrences = [];
      }

      for (const floating of occurrences.slice(0, 400)) {
        const date = floatingToLocal(floating);
        const dayKey = localDateKey(date);
        if (skip.has(dayKey)) continue;

        const override = overrides[dayKey];
        if (override) {
          out.push({
            ...base,
            title: override.summary ?? base.title,
            location: override.location ?? base.location,
            start_at: new Date(override.start).toISOString(),
            end_at: new Date(
              override.end ?? new Date(override.start).getTime() + durationMs
            ).toISOString(),
          });
          continue;
        }

        out.push({
          ...base,
          start_at: date.toISOString(),
          end_at: new Date(date.getTime() + durationMs).toISOString(),
        });
      }
      continue;
    }

    const startsAt = new Date(event.start);
    if (startsAt < start || startsAt > end) continue;
    out.push({
      ...base,
      start_at: startsAt.toISOString(),
      end_at: new Date(event.end ?? startsAt.getTime() + durationMs).toISOString(),
    });
  }

  return out;
}

function replaceFeedEvents(feedId, events) {
  db.prepare('DELETE FROM external_events WHERE feed_id = ?').run(feedId);
  const insert = db.prepare(
    `INSERT INTO external_events (id, feed_id, uid, title, location, start_at, end_at, all_day, organizer)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const e of events) {
    insert.run(
      uid(),
      feedId,
      e.uid,
      e.title,
      e.location,
      e.start_at,
      e.end_at,
      e.all_day,
      e.organizer
    );
  }
}

export async function syncFeed(feed) {
  const window = syncWindow();
  try {
    let events;

    if (feed.kind === 'graph') {
      events = await fetchGraphEvents(feed, window);
    } else {
      const res = await fetch(normalizeUrl(feed.url), {
        headers: { 'User-Agent': 'Cadence/1.0' },
        redirect: 'follow',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      const text = await res.text();
      if (!text.includes('BEGIN:VCALENDAR')) {
        throw new Error('That URL did not return an iCalendar feed. Copy the ICS link, not the web page.');
      }
      events = expandEvents(ical.sync.parseICS(text), window);
    }

    replaceFeedEvents(feed.id, events);
    db.prepare(
      `UPDATE feeds SET last_synced_at = ?, last_error = NULL, event_count = ? WHERE id = ?`
    ).run(nowISO(), events.length, feed.id);

    return { ok: true, count: events.length };
  } catch (err) {
    db.prepare(`UPDATE feeds SET last_synced_at = ?, last_error = ? WHERE id = ?`).run(
      nowISO(),
      err.message,
      feed.id
    );
    return { ok: false, error: err.message };
  }
}

export async function syncAllFeeds() {
  const feeds = db.prepare('SELECT * FROM feeds WHERE enabled = 1').all();
  const results = [];
  for (const feed of feeds) {
    results.push({ feed: feed.label, ...(await syncFeed(feed)) });
  }
  return results;
}

/* ------------------------------------------------------------------ *
 * Microsoft Graph (optional — set GRAPH_CLIENT_ID to switch this on)
 * ------------------------------------------------------------------ */

const GRAPH_SCOPES = 'offline_access User.Read Calendars.Read';
const AUTHORITY = 'https://login.microsoftonline.com/common/oauth2/v2.0';

export const graphConfigured = () => Boolean(process.env.GRAPH_CLIENT_ID);

const pkceStore = new Map();

function base64url(buffer) {
  return Buffer.from(buffer).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function buildGraphAuthUrl(account, redirectUri) {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64url(new Uint8Array(digest));
  const state = uid();

  pkceStore.set(state, { verifier, account, redirectUri, createdAt: Date.now() });
  for (const [key, val] of pkceStore) {
    if (Date.now() - val.createdAt > 10 * 60 * 1000) pkceStore.delete(key);
  }

  const params = new URLSearchParams({
    client_id: process.env.GRAPH_CLIENT_ID,
    response_type: 'code',
    redirect_uri: redirectUri,
    response_mode: 'query',
    scope: GRAPH_SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return `${AUTHORITY}/authorize?${params}`;
}

export async function completeGraphAuth(code, state) {
  const pending = pkceStore.get(state);
  if (!pending) throw new Error('Sign-in session expired. Start the connection again.');
  pkceStore.delete(state);

  const body = new URLSearchParams({
    client_id: process.env.GRAPH_CLIENT_ID,
    grant_type: 'authorization_code',
    code,
    redirect_uri: pending.redirectUri,
    code_verifier: pending.verifier,
    scope: GRAPH_SCOPES,
  });
  if (process.env.GRAPH_CLIENT_SECRET) body.set('client_secret', process.env.GRAPH_CLIENT_SECRET);

  const res = await fetch(`${AUTHORITY}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const token = await res.json();
  if (!res.ok) throw new Error(token.error_description || 'Token exchange failed');

  const me = await fetch('https://graph.microsoft.com/v1.0/me', {
    headers: { Authorization: `Bearer ${token.access_token}` },
  }).then((r) => r.json());

  const accountId = uid();
  db.prepare(
    `INSERT INTO accounts (id, account, username, access_token, refresh_token, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    accountId,
    pending.account,
    me.userPrincipalName ?? me.mail ?? 'Microsoft account',
    token.access_token,
    token.refresh_token ?? null,
    new Date(Date.now() + (token.expires_in ?? 3600) * 1000).toISOString(),
    nowISO()
  );

  const feedId = uid();
  db.prepare(
    `INSERT INTO feeds (id, label, kind, url, account, color, enabled, created_at)
     VALUES (?, ?, 'graph', ?, ?, ?, 1, ?)`
  ).run(
    feedId,
    `${me.displayName ?? 'Microsoft'} (${pending.account})`,
    accountId,
    pending.account,
    pending.account === 'work' ? '#4ecdc4' : '#ffb86b',
    nowISO()
  );

  const feed = db.prepare('SELECT * FROM feeds WHERE id = ?').get(feedId);
  await syncFeed(feed);
  return feed;
}

async function graphAccessToken(accountId) {
  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(accountId);
  if (!account) throw new Error('Connected account no longer exists.');
  if (new Date(account.expires_at) > new Date(Date.now() + 60000)) return account.access_token;
  if (!account.refresh_token) throw new Error('Sign-in expired. Reconnect this account.');

  const body = new URLSearchParams({
    client_id: process.env.GRAPH_CLIENT_ID,
    grant_type: 'refresh_token',
    refresh_token: account.refresh_token,
    scope: GRAPH_SCOPES,
  });
  if (process.env.GRAPH_CLIENT_SECRET) body.set('client_secret', process.env.GRAPH_CLIENT_SECRET);

  const res = await fetch(`${AUTHORITY}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const token = await res.json();
  if (!res.ok) throw new Error(token.error_description || 'Could not refresh sign-in');

  db.prepare(
    `UPDATE accounts SET access_token = ?, refresh_token = ?, expires_at = ? WHERE id = ?`
  ).run(
    token.access_token,
    token.refresh_token ?? account.refresh_token,
    new Date(Date.now() + (token.expires_in ?? 3600) * 1000).toISOString(),
    accountId
  );
  return token.access_token;
}

async function fetchGraphEvents(feed, window) {
  const accessToken = await graphAccessToken(feed.url); // feed.url holds the account id for graph feeds
  const params = new URLSearchParams({
    startDateTime: window.start.toISOString(),
    endDateTime: window.end.toISOString(),
    $top: '500',
    $select: 'subject,start,end,location,isAllDay,organizer,iCalUId',
  });

  const res = await fetch(`https://graph.microsoft.com/v1.0/me/calendarView?${params}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Prefer: 'outlook.timezone="UTC"',
    },
  });
  const payload = await res.json();
  if (!res.ok) throw new Error(payload.error?.message ?? 'Graph request failed');

  return (payload.value ?? []).map((e) => ({
    uid: e.iCalUId ?? null,
    title: e.subject || 'Untitled',
    location: e.location?.displayName ?? null,
    organizer: e.organizer?.emailAddress?.name ?? null,
    all_day: e.isAllDay ? 1 : 0,
    start_at: new Date(e.start.dateTime + 'Z').toISOString(),
    end_at: new Date(e.end.dateTime + 'Z').toISOString(),
  }));
}

/* ------------------------------------------------------------------ *
 * Outbound feed — subscribe to this from Apple Calendar
 * ------------------------------------------------------------------ */

const icsDate = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

function escapeText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** RFC 5545 asks for lines under 75 octets. */
function fold(line) {
  if (line.length <= 74) return line;
  const chunks = [line.slice(0, 74)];
  let rest = line.slice(74);
  while (rest.length > 73) {
    chunks.push(' ' + rest.slice(0, 73));
    rest = rest.slice(73);
  }
  if (rest) chunks.push(' ' + rest);
  return chunks.join('\r\n');
}

export function buildIcsFeed() {
  const sessions = db
    .prepare(`SELECT * FROM sessions WHERE status != 'skipped' ORDER BY start_at`)
    .all();

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cadence//Study Scheduler//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Cadence Study Sessions',
    'X-PUBLISHED-TTL:PT15M',
  ];

  for (const s of sessions) {
    const statusTag =
      s.status === 'done' ? '✅ ' : s.status === 'missed' ? '⚠️ ' : s.is_makeup ? '🔄 ' : '';
    lines.push(
      'BEGIN:VEVENT',
      `UID:${s.id}@cadence.local`,
      `DTSTAMP:${icsDate(s.created_at)}`,
      `DTSTART:${icsDate(s.start_at)}`,
      `DTEND:${icsDate(s.end_at)}`,
      fold(`SUMMARY:${escapeText(statusTag + s.title)}`),
      fold(
        `DESCRIPTION:${escapeText(
          [s.subject && `Subject: ${s.subject}`, s.goal && `Goal: ${s.goal}`, s.notes]
            .filter(Boolean)
            .join('\n')
        )}`
      ),
      `STATUS:${s.status === 'done' ? 'CONFIRMED' : 'TENTATIVE'}`,
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
