import { useEffect, useState } from 'react';
import { api, type ExternalEvent, type Settings, type Stats, type StudySession } from '../api';
import { addDays, fmtTimeShort, startOfDay } from '../lib/time';

/** Compact glanceable view — meant to be added to the Dock and left in a corner. */
export default function Widget() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [sessions, setSessions] = useState<StudySession[]>([]);
  const [events, setEvents] = useState<ExternalEvent[]>([]);

  useEffect(() => {
    document.body.classList.add('widget-mode');
    return () => document.body.classList.remove('widget-mode');
  }, []);

  async function load() {
    const today = startOfDay(new Date());
    const [boot, week] = await Promise.all([
      api.bootstrap(),
      api.week(today.toISOString(), addDays(today, 1).toISOString()),
    ]);
    setStats(boot.stats);
    setSettings(boot.settings);
    setSessions(week.sessions.sort((a, b) => a.start_at.localeCompare(b.start_at)));
    setEvents(week.events.filter((e) => !e.all_day));
  }

  useEffect(() => {
    load();
    const id = setInterval(load, 60000);
    const source = new EventSource('/api/events');
    source.addEventListener('sessions-changed', load as any);
    source.addEventListener('reminder', load as any);
    return () => {
      clearInterval(id);
      source.close();
    };
  }, []);

  if (!stats || !settings) {
    return (
      <div className="widget">
        <div className="widget-empty">Loading…</div>
      </div>
    );
  }

  const now = Date.now();
  const remaining = sessions.filter((s) => new Date(s.end_at).getTime() > now);
  const nextEvent = events
    .filter((e) => new Date(e.end_at).getTime() > now)
    .sort((a, b) => a.start_at.localeCompare(b.start_at))[0];
  const done = sessions.filter((s) => s.status === 'done').length;

  return (
    <div className="widget">
      <div className="widget-top">
        <div className="widget-streak">
          <span>🔥</span>
          <span className="n num">{stats.currentStreak}</span>
          <span className="l">day{stats.currentStreak === 1 ? '' : 's'}</span>
        </div>
        <div className="spacer" />
        <div className="widget-level">
          <div className="lv">Level {stats.level}</div>
          <div className="xp num">{stats.toNext} XP to go</div>
        </div>
      </div>

      <div className="bar">
        <div
          className="bar-fill"
          style={{ width: `${Math.max(2, (stats.intoLevel / stats.levelSpan) * 100)}%` }}
        />
      </div>

      <div className="widget-list">
        {sessions.length === 0 ? (
          <div className="widget-empty">
            Nothing planned today.
            <br />
            {stats.studiedToday ? 'Streak already secured.' : 'Add a session to keep the streak.'}
          </div>
        ) : (
          sessions.map((s) => (
            <div
              key={s.id}
              className={`widget-item${s.status === 'done' ? ' done' : ''}`}
              style={{
                ['--block-color' as any]:
                  s.color ||
                  settings.subjects.find((x) => x.name === s.subject)?.color ||
                  'var(--accent)',
              }}
            >
              <span className="time num">{fmtTimeShort(s.start_at)}</span>
              <span className="t">{s.title}</span>
              <span className="badge-mini">
                {s.status === 'done' ? '✅' : s.status === 'missed' ? '⚠️' : s.is_makeup ? '🔄' : ''}
              </span>
            </div>
          ))
        )}
      </div>

      <div className="widget-foot">
        <span>
          {done}/{sessions.length} done
          {remaining.length > 0 && ` · ${remaining.length} left`}
          {nextEvent && ` · next: ${nextEvent.title.slice(0, 22)}`}
        </span>
        <a href="/" target="_blank" rel="noreferrer">
          Open →
        </a>
      </div>
    </div>
  );
}
