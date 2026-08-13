import { useEffect, useState } from 'react';
import { api, type Reward, type Stats } from '../api';
import { fmtDuration } from '../lib/time';

const SUBJECT_COLORS = ['#7c83ff', '#45cfc0', '#ff9f4a', '#ff7ab6', '#9a6bff', '#46d68a'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const REASON_LABELS: Record<string, string> = {
  overran: 'Something ran over',
  work: 'Work came up',
  energy: 'Too tired',
  forgot: 'Forgot / lost track',
  health: 'Health',
  social: 'Something social',
  unmotivated: 'Could not face it',
  other: 'Something else',
  Unspecified: 'Not recorded',
};

export default function Insights({ stats, rewards }: { stats: Stats; rewards: Reward[] }) {
  const [heat, setHeat] = useState<{ date: string; done: number; missed: number; minutes: number }[]>([]);
  const [insights, setInsights] = useState<Awaited<ReturnType<typeof api.insights>> | null>(null);

  useEffect(() => {
    api.heatmap().then((r) => setHeat(r.days));
    api.insights().then(setInsights);
  }, []);

  const maxMinutes = Math.max(1, ...(insights?.bySubject ?? []).map((s) => s.minutes));
  const unlockedCount = rewards.filter((r) => r.unlocked_at).length;

  return (
    <div className="page">
      <div className="section" style={{ marginTop: 4 }}>
        <div className="card">
          <div className="card-title">
            <span>Consistency · last 17 weeks</span>
            <span className="num">
              {stats.longestStreak} day best streak · {stats.completionRate}% kept
            </span>
          </div>
          <div className="heatmap">
            {heat.map((d) => {
              const level =
                d.done === 0 && d.missed > 0
                  ? 'miss'
                  : d.minutes === 0
                    ? ''
                    : d.minutes < 45
                      ? 'l1'
                      : d.minutes < 90
                        ? 'l2'
                        : d.minutes < 180
                          ? 'l3'
                          : 'l4';
              return (
                <div
                  key={d.date}
                  className={`heat-cell ${level}`}
                  title={`${d.date} · ${d.done} done${d.missed ? `, ${d.missed} missed` : ''}${
                    d.minutes ? ` · ${fmtDuration(d.minutes)}` : ''
                  }`}
                />
              );
            })}
          </div>
          <div className="heat-legend">
            <span>Less</span>
            <span className="heat-cell" />
            <span className="heat-cell l1" />
            <span className="heat-cell l2" />
            <span className="heat-cell l3" />
            <span className="heat-cell l4" />
            <span>More</span>
            <span style={{ marginLeft: 12 }} className="heat-cell miss" />
            <span>Missed</span>
          </div>
        </div>
      </div>

      {insights?.timeOfDay?.some((p) => p.total > 0) && (
        <div className="section">
          <div className="card">
            <div className="card-title">
              <span>When you actually follow through</span>
              {insights.insight && <span>suggestions now lean this way</span>}
            </div>

            {insights.insight && (
              <div className="callout" style={{ marginBottom: 14 }}>
                {insights.insight.text}
              </div>
            )}

            {insights.timeOfDay
              .filter((p) => p.total > 0)
              .map((part) => (
                <div key={part.key} className="sbar">
                  <div className="sbar-head">
                    <span className="n" style={{ textTransform: 'capitalize' }}>
                      {part.label}
                    </span>
                    <span className="v num">
                      {part.rate !== null ? `${Math.round(part.rate * 100)}% kept` : '—'} ·{' '}
                      {part.done}/{part.total}
                    </span>
                  </div>
                  <div className="sbar-track">
                    <div
                      className="sbar-fill"
                      style={{
                        width: `${Math.max(3, (part.rate ?? 0) * 100)}%`,
                        background:
                          (part.rate ?? 0) >= 0.7
                            ? 'var(--success)'
                            : (part.rate ?? 0) >= 0.45
                              ? 'var(--flame)'
                              : 'var(--danger)',
                      }}
                    />
                  </div>
                </div>
              ))}

            <div className="hint" style={{ marginTop: 10 }}>
              Parts of the day with fewer than 4 sessions are ignored when ranking
              suggestions, so one bad evening doesn't skew your schedule.
            </div>
          </div>
        </div>
      )}

      <div className="section" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div className="card">
          <div className="card-title">Time by subject</div>
          {!insights?.bySubject.length ? (
            <div className="empty-note">Complete a few sessions to see this fill in.</div>
          ) : (
            insights.bySubject.map((s, i) => (
              <div key={s.subject} className="sbar">
                <div className="sbar-head">
                  <span className="n">{s.subject}</span>
                  <span className="v num">
                    {fmtDuration(s.minutes)} · {s.sessions} session{s.sessions === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="sbar-track">
                  <div
                    className="sbar-fill"
                    style={{
                      width: `${Math.max(3, (s.minutes / maxMinutes) * 100)}%`,
                      background: SUBJECT_COLORS[i % SUBJECT_COLORS.length],
                    }}
                  />
                </div>
              </div>
            ))
          )}
        </div>

        <div className="card">
          <div className="card-title">Why sessions slip</div>
          {!insights?.missReasons.length ? (
            <div className="empty-note">
              Nothing missed yet. When something slips, the reason lands here.
            </div>
          ) : (
            insights.missReasons.map((r) => {
              const max = Math.max(...insights.missReasons.map((x) => x.count));
              return (
                <div key={r.category} className="sbar">
                  <div className="sbar-head">
                    <span className="n">{REASON_LABELS[r.category] ?? r.category}</span>
                    <span className="v num">{r.count}×</span>
                  </div>
                  <div className="sbar-track">
                    <div
                      className="sbar-fill"
                      style={{
                        width: `${Math.max(4, (r.count / max) * 100)}%`,
                        background: 'var(--danger)',
                      }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {insights?.byWeekday.length ? (
        <div className="section">
          <div className="card">
            <div className="card-title">Which days you actually show up</div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', height: 130 }}>
              {WEEKDAYS.map((name, i) => {
                const row = insights.byWeekday.find((w) => w.weekday === i);
                const done = row?.done ?? 0;
                const missed = row?.missed ?? 0;
                const max = Math.max(
                  1,
                  ...insights.byWeekday.map((w) => w.done + w.missed)
                );
                return (
                  <div key={name} style={{ flex: 1, textAlign: 'center', maxWidth: 76 }}>
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column-reverse',
                        height: 96,
                        justifyContent: 'flex-start',
                        gap: 2,
                        margin: '0 auto',
                        maxWidth: 48,
                      }}
                      title={`${done} completed, ${missed} missed`}
                    >
                      <div
                        style={{
                          height: `${(done / max) * 96}px`,
                          background: 'var(--grad-accent)',
                          borderRadius: '0 0 5px 5px',
                        }}
                      />
                      <div
                        style={{
                          height: `${(missed / max) * 96}px`,
                          background: 'color-mix(in srgb, var(--danger) 45%, transparent)',
                          borderRadius: '5px 5px 0 0',
                        }}
                      />
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: 'var(--text-faint)',
                        marginTop: 7,
                        fontWeight: 560,
                      }}
                    >
                      {name}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      <div className="section">
        <h2 style={{ marginBottom: 4 }}>Rewards</h2>
        <div className="page-sub">
          {unlockedCount} of {rewards.length} unlocked · Level {stats.level} · {stats.xp.toLocaleString()} XP
        </div>
        <div className="badge-grid">
          {rewards.map((r) => (
            <div
              key={r.key}
              className={`badge tier-${r.tier} ${r.unlocked_at ? 'unlocked' : 'locked'}`}
              title={
                r.unlocked_at
                  ? `Unlocked ${new Date(r.unlocked_at).toLocaleDateString()}`
                  : 'Locked'
              }
            >
              <div className="ico">{r.icon}</div>
              <div className="t">{r.title}</div>
              <div className="d">{r.description}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
