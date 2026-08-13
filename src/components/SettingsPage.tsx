import { useEffect, useState } from 'react';
import { api, type Feed, type Settings } from '../api';
import { IconLink, IconRefresh, IconTrash } from './icons';

interface Props {
  settings: Settings;
  onSettingsChange: (next: Settings) => void;
  toast: (msg: string, kind?: 'success' | 'error') => void;
}

const ACCOUNTS = [
  { key: 'work', label: 'Work (Microsoft)', color: '#45cfc0' },
  { key: 'student', label: 'Student (Microsoft)', color: '#ff9f4a' },
  { key: 'personal', label: 'Personal', color: '#7c83ff' },
];

export default function SettingsPage({ settings, onSettingsChange, toast }: Props) {
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [graphReady, setGraphReady] = useState(false);
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [account, setAccount] = useState('work');
  const [adding, setAdding] = useState(false);
  const [syncing, setSyncing] = useState<string | null>(null);

  const origin = window.location.origin;

  useEffect(() => {
    refresh();
  }, []);

  async function refresh() {
    const r = await api.feeds();
    setFeeds(r.feeds);
    setGraphReady(r.graphConfigured);
  }

  async function addFeed() {
    if (!url.trim()) return;
    setAdding(true);
    try {
      const r = await api.addFeed({
        label: label.trim() || ACCOUNTS.find((a) => a.key === account)!.label,
        url: url.trim(),
        account,
      });
      if (r.result.ok) {
        toast(`Connected — pulled in ${r.result.count} events`, 'success');
        setUrl('');
        setLabel('');
      } else {
        toast(r.result.error ?? 'Could not read that calendar', 'error');
      }
      refresh();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setAdding(false);
    }
  }

  async function syncOne(feed: Feed) {
    setSyncing(feed.id);
    try {
      const r = await api.syncFeed(feed.id);
      toast(
        r.feed.last_error ? `${feed.label}: ${r.feed.last_error}` : `${feed.label} up to date`,
        r.feed.last_error ? 'error' : 'success'
      );
      refresh();
    } finally {
      setSyncing(null);
    }
  }

  async function connectGraph(which: string) {
    try {
      const { url: authUrl } = await api.graphConnect(which);
      window.open(authUrl, 'cadence-graph', 'width=520,height=680');
      const onMessage = (e: MessageEvent) => {
        if (e.data?.type === 'cadence-graph-connected') {
          refresh();
          toast('Microsoft account connected', 'success');
          window.removeEventListener('message', onMessage);
        }
      };
      window.addEventListener('message', onMessage);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function update(patch: Partial<Settings>) {
    const next = await api.saveSettings(patch);
    onSettingsChange(next);
  }

  return (
    <div className="page">
      {/* ------------------------- calendars ------------------------- */}
      <div className="section" style={{ marginTop: 4 }}>
        <div className="card">
          <div className="card-title">
            <span>Connected calendars</span>
            <button
              className="btn small ghost"
              onClick={async () => {
                await api.syncAll();
                refresh();
                toast('All calendars refreshed', 'success');
              }}
            >
              <IconRefresh /> Sync all
            </button>
          </div>

          {feeds.length === 0 ? (
            <div className="empty-note">
              Nothing connected yet. Add your work and student Outlook calendars below so study
              blocks land around your real commitments.
            </div>
          ) : (
            feeds.map((feed) => (
              <div key={feed.id} className="feed-row">
                <div className="feed-swatch" style={{ background: feed.color }} />
                <div className="info">
                  <div className="l">{feed.label}</div>
                  <div className={`m${feed.last_error ? ' err' : ''}`}>
                    {feed.last_error
                      ? feed.last_error
                      : `${feed.event_count} events · ${
                          feed.last_synced_at
                            ? `synced ${new Date(feed.last_synced_at).toLocaleTimeString([], {
                                hour: 'numeric',
                                minute: '2-digit',
                              })}`
                            : 'never synced'
                        } · ${feed.account}`}
                  </div>
                </div>
                <button
                  className={`icon-btn${syncing === feed.id ? ' spinning' : ''}`}
                  onClick={() => syncOne(feed)}
                  aria-label="Sync now"
                >
                  <IconRefresh />
                </button>
                <div
                  className={`toggle${feed.enabled ? ' on' : ''}`}
                  role="switch"
                  aria-checked={Boolean(feed.enabled)}
                  onClick={async () => {
                    await api.updateFeed(feed.id, { enabled: feed.enabled ? 0 : 1 } as any);
                    refresh();
                  }}
                />
                <button
                  className="icon-btn"
                  onClick={async () => {
                    await api.deleteFeed(feed.id);
                    refresh();
                    toast('Calendar removed');
                  }}
                  aria-label="Remove"
                >
                  <IconTrash />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* ------------------------- add feed ------------------------- */}
      <div className="section">
        <div className="card">
          <div className="card-title">Add a calendar</div>

          <div className="field" style={{ marginBottom: 13 }}>
            <label>Which account is this?</label>
            <div className="chip-row">
              {ACCOUNTS.map((a) => (
                <button
                  key={a.key}
                  className={`chip${account === a.key ? ' selected' : ''}`}
                  style={
                    account === a.key
                      ? { background: a.color, borderColor: a.color, color: '#0b0c12' }
                      : undefined
                  }
                  onClick={() => setAccount(a.key)}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field" style={{ marginBottom: 13 }}>
            <label htmlFor="f-url">iCalendar (ICS) link</label>
            <input
              id="f-url"
              className="input"
              value={url}
              placeholder="https://outlook.office365.com/owa/calendar/…/calendar.ics"
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>

          <div className="field" style={{ marginBottom: 15 }}>
            <label htmlFor="f-label">Label (optional)</label>
            <input
              id="f-label"
              className="input"
              value={label}
              placeholder="e.g. Uni timetable"
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>

          <button className="btn primary" onClick={addFeed} disabled={adding || !url.trim()}>
            <IconLink /> {adding ? 'Connecting…' : 'Connect calendar'}
          </button>

          <div className="callout" style={{ marginTop: 17 }}>
            <strong>Getting the link from Outlook</strong> — do this once per account:
            <ol>
              <li>Open Outlook on the web and sign in with that account.</li>
              <li>
                Go to <strong>Settings → Calendar → Shared calendars</strong>.
              </li>
              <li>
                Under <strong>Publish a calendar</strong>, pick the calendar, choose{' '}
                <strong>Can view all details</strong>, and select <strong>Publish</strong>.
              </li>
              <li>
                Copy the <strong>ICS</strong> link (not the HTML one) and paste it above.
              </li>
            </ol>
            If your work or school tenant has publishing switched off, use the Microsoft sign-in
            option below instead.
          </div>
        </div>
      </div>

      {/* ------------------------- graph ------------------------- */}
      <div className="section">
        <div className="card">
          <div className="card-title">Microsoft sign-in (two-way sync)</div>
          {graphReady ? (
            <>
              <div className="hint" style={{ marginBottom: 13 }}>
                Sign in directly instead of publishing a link. Each account connects separately.
              </div>
              <div style={{ display: 'flex', gap: 9 }}>
                <button className="btn" onClick={() => connectGraph('work')}>
                  Connect work account
                </button>
                <button className="btn" onClick={() => connectGraph('student')}>
                  Connect student account
                </button>
              </div>
            </>
          ) : (
            <div className="callout">
              <strong>Not configured yet.</strong> Microsoft sign-in needs a free app registration:
              <ol>
                <li>
                  Go to <code>portal.azure.com</code> → <strong>App registrations</strong> →{' '}
                  <strong>New registration</strong>.
                </li>
                <li>
                  Set the redirect URI (type <strong>Web</strong>) to{' '}
                  <code>{origin}/api/graph/callback</code>.
                </li>
                <li>
                  Choose <strong>Accounts in any organizational directory and personal Microsoft
                  accounts</strong> so both your work and student accounts can sign in.
                </li>
                <li>
                  Copy the <strong>Application (client) ID</strong> into the project's{' '}
                  <code>.env</code> file as <code>GRAPH_CLIENT_ID=…</code>, then restart the app.
                </li>
              </ol>
              Until then, the published ICS links above work fine and need no setup.
            </div>
          )}
        </div>
      </div>

      {/* ------------------------- export ------------------------- */}
      <div className="section">
        <div className="card">
          <div className="card-title">Show study blocks in Apple Calendar</div>
          <div className="hint" style={{ marginBottom: 12 }}>
            Subscribe to this feed and every session you plan here appears in your Mac's Calendar
            app alongside everything else.
          </div>
          <div style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
            <input className="input" readOnly value={`${origin}/calendar.ics`} />
            <button
              className="btn"
              onClick={() => {
                navigator.clipboard.writeText(`${origin}/calendar.ics`);
                toast('Feed URL copied', 'success');
              }}
            >
              Copy
            </button>
          </div>
          <div className="callout" style={{ marginTop: 14 }}>
            In Calendar: <strong>File → New Calendar Subscription</strong>, paste the URL, and set
            auto-refresh to every 5 minutes.
          </div>
        </div>
      </div>

      {/* ------------------------- preferences ------------------------- */}
      <div className="section">
        <div className="card">
          <div className="card-title">Preferences</div>

          <div className="setting-row">
            <div className="info">
              <div className="l">What should I call you?</div>
              <div className="d">Used in the greeting at the top of your week.</div>
            </div>
            <div className="ctl">
              <input
                className="input"
                defaultValue={settings.displayName}
                onBlur={(e) => update({ displayName: e.target.value })}
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="info">
              <div className="l">Native macOS reminders</div>
              <div className="d">
                Notifications arrive through macOS, so they reach you even when the browser is
                behind other windows.
              </div>
            </div>
            <div
              className={`toggle${settings.nativeNotifications ? ' on' : ''}`}
              role="switch"
              aria-checked={settings.nativeNotifications}
              onClick={() => update({ nativeNotifications: !settings.nativeNotifications })}
            />
          </div>

          <div className="setting-row">
            <div className="info">
              <div className="l">Test a reminder</div>
              <div className="d">Fires a notification right now so you can confirm it lands.</div>
            </div>
            <button
              className="btn small"
              onClick={async () => {
                await api.testNotification();
                toast('Sent — check your notifications', 'success');
              }}
            >
              Send test
            </button>
          </div>

          <div className="setting-row">
            <div className="info">
              <div className="l">Default reminder lead time</div>
              <div className="d">How far ahead new sessions nudge you.</div>
            </div>
            <div className="ctl">
              <select
                className="select"
                value={settings.defaultReminderMinutes}
                onChange={(e) => update({ defaultReminderMinutes: Number(e.target.value) })}
              >
                {[0, 5, 10, 15, 30, 60].map((m) => (
                  <option key={m} value={m}>
                    {m === 0 ? 'At start' : `${m} min before`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="setting-row">
            <div className="info">
              <div className="l">Day starts / ends</div>
              <div className="d">
                The hours shown in the week grid, and the window make-up slots are drawn from.
              </div>
            </div>
            <div className="ctl" style={{ display: 'flex', gap: 7 }}>
              <select
                className="select"
                value={settings.dayStartHour}
                onChange={(e) => update({ dayStartHour: Number(e.target.value) })}
              >
                {Array.from({ length: 13 }, (_, i) => i).map((h) => (
                  <option key={h} value={h}>
                    {h}:00
                  </option>
                ))}
              </select>
              <select
                className="select"
                value={settings.dayEndHour}
                onChange={(e) => update({ dayEndHour: Number(e.target.value) })}
              >
                {Array.from({ length: 12 }, (_, i) => i + 13).map((h) => (
                  <option key={h} value={h}>
                    {h}:00
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="setting-row">
            <div className="info">
              <div className="l">Default session length</div>
              <div className="d">Used when you click an empty slot in the week.</div>
            </div>
            <div className="ctl">
              <select
                className="select"
                value={settings.defaultSessionMinutes}
                onChange={(e) => update({ defaultSessionMinutes: Number(e.target.value) })}
              >
                {[25, 30, 45, 60, 90, 120].map((m) => (
                  <option key={m} value={m}>
                    {m} minutes
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="setting-row">
            <div className="info">
              <div className="l">Weekly goal</div>
              <div className="d">Sessions per week you are aiming for.</div>
            </div>
            <div className="ctl">
              <input
                type="number"
                min={1}
                className="input num"
                defaultValue={settings.weeklyGoalSessions}
                onBlur={(e) => update({ weeklyGoalSessions: Number(e.target.value) })}
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="info">
              <div className="l">Grace period before a session counts as missed</div>
              <div className="d">
                Minutes after the end time before it moves to missed and joins the comeback queue.
              </div>
            </div>
            <div className="ctl">
              <select
                className="select"
                value={settings.missGraceMinutes}
                onChange={(e) => update({ missGraceMinutes: Number(e.target.value) })}
              >
                {[0, 15, 30, 60, 120, 240].map((m) => (
                  <option key={m} value={m}>
                    {m} minutes
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* ------------------------- widget ------------------------- */}
      <div className="section">
        <div className="card">
          <div className="card-title">Mac widget &amp; Dock app</div>
          <div className="callout">
            <strong>Put Cadence in your Dock:</strong> open{' '}
            <code>{origin}</code> in Safari, then <strong>File → Add to Dock</strong>. It runs in
            its own window with no browser chrome, and reminders keep working.
            <br />
            <br />
            <strong>Glanceable widget:</strong> open <code>{origin}/widget</code> and add that to
            the Dock the same way. It shows today's sessions, your streak, and what is next — sized
            to sit in a corner of the screen.
          </div>
          <div style={{ display: 'flex', gap: 9, marginTop: 13 }}>
            <a className="btn" href="/widget" target="_blank" rel="noreferrer">
              Open widget view
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
