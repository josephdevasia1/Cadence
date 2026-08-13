import type { Goal, Settings, Stats, StudySession } from '../api';
import { fmtDuration, fmtTime, isToday, relativeDay } from '../lib/time';
import { IconCheck, IconPlus } from './icons';

interface Props {
  stats: Stats;
  sessions: StudySession[];
  upcoming: StudySession[];
  goals: Goal[];
  settings: Settings;
  onOpenGoal: (goal: Goal | null) => void;
  onFindTime: (goal: Goal | null) => void;
  onOpenSession: (s: StudySession) => void;
  onComplete: (s: StudySession) => void;
  onStart: (s: StudySession) => void;
  onNew: () => void;
}

const MILESTONES = [3, 7, 14, 30, 60, 100, 200, 365];

export default function Aside({
  stats,
  sessions,
  upcoming,
  goals,
  settings,
  onOpenGoal,
  onFindTime,
  onOpenSession,
  onComplete,
  onStart,
  onNew,
}: Props) {
  const today = sessions
    .filter((s) => isToday(new Date(s.start_at)))
    .sort((a, b) => a.start_at.localeCompare(b.start_at));

  const nextMilestone = MILESTONES.find((m) => m > stats.currentStreak) ?? stats.currentStreak + 1;
  const previousMilestone = [...MILESTONES].reverse().find((m) => m <= stats.currentStreak) ?? 0;
  const ringProgress =
    nextMilestone === previousMilestone
      ? 1
      : (stats.currentStreak - previousMilestone) / (nextMilestone - previousMilestone);

  const R = 34;
  const C = 2 * Math.PI * R;

  const weekDone = sessions.filter((s) => s.status === 'done').length;
  const weekGoal = settings.weeklyGoalSessions;

  return (
    <aside className="aside">
      <svg width="0" height="0" style={{ position: 'absolute' }}>
        <defs>
          <linearGradient id="flameGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ffb648" />
            <stop offset="60%" stopColor="#ff7a4a" />
            <stop offset="100%" stopColor="#ff5f8f" />
          </linearGradient>
        </defs>
      </svg>

      <div className="card streak-card">
        <div className="ring-wrap">
          <svg width="82" height="82">
            <circle className="ring-track" cx="41" cy="41" r={R} fill="none" strokeWidth="7" />
            <circle
              className="ring-fill"
              cx="41"
              cy="41"
              r={R}
              fill="none"
              strokeWidth="7"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - Math.max(0.02, ringProgress))}
            />
          </svg>
          <div className="ring-center">
            <div>
              <div className="big num">{stats.currentStreak}</div>
              <div className="lbl">day{stats.currentStreak === 1 ? '' : 's'}</div>
            </div>
          </div>
        </div>

        <div className="streak-meta">
          <div className="head">
            {stats.currentStreak === 0
              ? 'Start a streak'
              : stats.studiedToday
                ? 'Streak secured today'
                : 'Streak still open'}{' '}
            <span className="streak-flame">{stats.currentStreak >= 3 ? '🔥' : ''}</span>
          </div>
          <div className="sub">
            {stats.currentStreak === 0
              ? 'Finish one session today to get it going.'
              : stats.studiedToday
                ? `${nextMilestone - stats.currentStreak} more day${nextMilestone - stats.currentStreak === 1 ? '' : 's'} to hit ${nextMilestone}.`
                : 'Complete a session today to keep it alive.'}
          </div>
          {stats.freezes && (stats.freezes.available > 0 || stats.freezes.used > 0) && (
            <div
              className="freeze-row"
              title="Earned one per 7 days studied, up to 2 held. Spent automatically to cover a missed day."
            >
              {Array.from({ length: stats.freezes.available }).map((_, i) => (
                <span key={i} className="freeze-pip">❄️</span>
              ))}
              <span className="freeze-label">
                {stats.freezes.available > 0
                  ? `${stats.freezes.available} freeze${stats.freezes.available === 1 ? '' : 's'} banked`
                  : `${stats.freezes.used} freeze${stats.freezes.used === 1 ? '' : 's'} used`}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="card tight">
        <div className="level-row">
          <span className="level-num">Level {stats.level}</span>
          <span className="level-xp num">
            {stats.intoLevel} / {stats.levelSpan} XP
          </span>
        </div>
        <div className="bar">
          <div
            className="bar-fill"
            style={{ width: `${Math.max(2, (stats.intoLevel / stats.levelSpan) * 100)}%` }}
          />
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat">
          <div className="v num">{stats.totalSessions}</div>
          <div className="k">Sessions</div>
        </div>
        <div className="stat">
          <div className="v num">{fmtDuration(stats.totalMinutes)}</div>
          <div className="k">Focused</div>
        </div>
        <div className="stat">
          <div className="v num">{stats.completionRate}%</div>
          <div className="k">Kept</div>
        </div>
      </div>

      <div className="card">
        <div className="card-title">
          <span>Today</span>
          <span className="num">
            {weekDone}/{weekGoal} this week
          </span>
        </div>

        {today.length === 0 ? (
          <div className="empty-note">
            Nothing scheduled today.
            <br />
            <button className="btn small" style={{ marginTop: 11 }} onClick={onNew}>
              <IconPlus /> Add a session
            </button>
          </div>
        ) : (
          today.map((s) => (
            <div
              key={s.id}
              className={`agenda-item${s.status === 'done' ? ' is-done' : ''}`}
              onClick={() => onOpenSession(s)}
            >
              <button
                className={`tick${s.status === 'done' ? ' done' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (s.status !== 'done') onComplete(s);
                }}
                aria-label={s.status === 'done' ? 'Completed' : `Mark ${s.title} done`}
              >
                {s.status === 'done' && <IconCheck />}
              </button>
              <div className="body">
                <div className="t">
                  {s.priority === 'high' && <span className="prio-flag" title="Mandatory">!</span>}
                  {s.title}
                </div>
                <div className="m num">
                  {fmtTime(s.start_at)} – {fmtTime(s.end_at)}
                  {s.status === 'missed' && ' · missed'}
                  {s.is_makeup ? ' · make-up' : ''}
                  {s.breakSummary ? ` · ☕️ ${s.breakSummary}` : ''}
                </div>
              </div>

              {s.status !== 'done' && (
                <button
                  className={`start-btn${s.status === 'active' ? ' running' : ''}`}
                  title={s.status === 'active' ? 'Running' : 'Start this session'}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (s.status !== 'active') onStart(s);
                  }}
                >
                  {s.status === 'active' ? '■' : '▶'}
                </button>
              )}
            </div>
          ))
        )}
      </div>

      <div className="card">
        <div className="card-title">
          <span>Deadlines</span>
          <button className="link-btn" onClick={() => onOpenGoal(null)}>
            + Add
          </button>
        </div>

        {goals.filter((g) => g.status === 'open').length === 0 ? (
          <div className="empty-note" style={{ padding: '10px 6px' }}>
            Nothing due. Add one and Cadence works backwards from it.
          </div>
        ) : (
          goals
            .filter((g) => g.status === 'open')
            .slice(0, 4)
            .map((goal) => {
              const p = goal.progress;
              return (
                <div key={goal.id} className="goal-card">
                  <div className="goal-head" onClick={() => onOpenGoal(goal)}>
                    <span
                      className="goal-dot"
                      style={{ background: goal.color ?? 'var(--accent)' }}
                    />
                    <span className="goal-title">{goal.title}</span>
                    <span className={`goal-days${p.overdue ? ' overdue' : p.daysLeft <= 2 ? ' soon' : ''}`}>
                      {p.overdue
                        ? 'overdue'
                        : p.daysLeft === 0
                          ? 'today'
                          : `${p.daysLeft}d`}
                    </span>
                  </div>

                  {p.targetMinutes != null && (
                    <>
                      <div className="goal-bar">
                        <div
                          className="goal-bar-done"
                          style={{
                            width: `${p.percent}%`,
                            background: goal.color ?? 'var(--accent)',
                          }}
                        />
                        <div
                          className="goal-bar-planned"
                          style={{
                            width: `${Math.min(
                              100 - (p.percent ?? 0),
                              ((p.plannedMinutes ?? 0) / p.targetMinutes) * 100
                            )}%`,
                          }}
                        />
                      </div>
                      <div className={`goal-meta${p.behind ? ' behind' : ''}`}>
                        {fmtDuration(p.doneMinutes)} of {fmtDuration(p.targetMinutes)}
                        {p.remainingMinutes! > 0 && (
                          <> · {fmtDuration(p.requiredPerDay!)}/day needed</>
                        )}
                      </div>
                      {p.behind && (
                        <button className="goal-fix" onClick={() => onFindTime(goal)}>
                          {fmtDuration(p.remainingMinutes! - p.plannedMinutes)} unscheduled — find time
                        </button>
                      )}
                    </>
                  )}
                </div>
              );
            })
        )}
      </div>

      {upcoming.length > 0 && (
        <div className="card">
          <div className="card-title">Coming up</div>
          {upcoming
            .filter((s) => !isToday(new Date(s.start_at)))
            .slice(0, 4)
            .map((s) => (
              <div key={s.id} className="agenda-item" onClick={() => onOpenSession(s)}>
                <div
                  className="dot"
                  style={{
                    background:
                      s.color ||
                      settings.subjects.find((x) => x.name === s.subject)?.color ||
                      'var(--accent)',
                  }}
                />
                <div className="body">
                  <div className="t">{s.title}</div>
                  <div className="m">
                    {relativeDay(s.start_at)} · {fmtTime(s.start_at)}
                  </div>
                </div>
              </div>
            ))}
        </div>
      )}
    </aside>
  );
}
