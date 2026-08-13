import { useEffect, useMemo } from 'react';
import type { CompletionResult } from '../api';

const COLORS = ['#7c83ff', '#45cfc0', '#ff9f4a', '#ff7ab6', '#9a6bff', '#46d68a'];

const HEADLINES = [
  'That is one in the bank',
  'Logged and locked in',
  'Nicely done',
  'That counts',
  'Another one down',
];

export default function Celebration({
  result,
  onClose,
}: {
  result: CompletionResult;
  onClose: () => void;
}) {
  const confetti = useMemo(
    () =>
      Array.from({ length: 34 }, (_, i) => ({
        id: i,
        left: Math.random() * 100,
        color: COLORS[i % COLORS.length],
        delay: Math.random() * 0.5,
        duration: 2 + Math.random() * 1.6,
        size: 5 + Math.random() * 6,
      })),
    []
  );

  const headline = useMemo(
    () => HEADLINES[Math.floor(Math.random() * HEADLINES.length)],
    []
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const timer = setTimeout(onClose, 14000);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearTimeout(timer);
    };
  }, [onClose]);

  const { stats, unlocked, xpGained, treat, streakExtended, leveledUp } = result;

  return (
    <div className="celebrate" onClick={onClose}>
      {confetti.map((c) => (
        <span
          key={c.id}
          className="confetti"
          style={{
            left: `${c.left}%`,
            width: c.size,
            height: c.size,
            background: c.color,
            animationDelay: `${c.delay}s`,
            animationDuration: `${c.duration}s`,
          }}
        />
      ))}

      <div className="celebrate-card" onClick={(e) => e.stopPropagation()}>
        <div className="celebrate-emoji">
          {leveledUp ? '🚀' : unlocked.length ? unlocked[0].icon : streakExtended ? '🔥' : '✅'}
        </div>

        <h2>{leveledUp ? `Level ${stats.level}` : headline}</h2>

        <div className="say">
          {streakExtended ? (
            <>
              <strong>{stats.currentStreak} day{stats.currentStreak === 1 ? '' : 's'}</strong> in a row.{' '}
              {stats.currentStreak >= stats.longestStreak
                ? 'That is your best run yet.'
                : `Your record is ${stats.longestStreak}.`}
            </>
          ) : (
            <>
              {stats.totalSessions} session{stats.totalSessions === 1 ? '' : 's'} completed ·{' '}
              {Math.round(stats.totalMinutes / 60)}h logged
            </>
          )}
        </div>

        <div className="xp-pill">
          <span>+{xpGained} XP</span>
          <span style={{ opacity: 0.7 }}>·</span>
          <span style={{ opacity: 0.85, fontWeight: 500 }}>
            {stats.toNext} to level {stats.level + 1}
          </span>
        </div>

        <div className="treat-box">
          <div className="gift">🎁</div>
          <div>
            <div className="lbl">Your reward</div>
            <div className="txt">{treat}</div>
          </div>
        </div>

        {unlocked.map((reward, i) => (
          <div
            key={reward.key}
            className="unlock-row"
            style={{ animationDelay: `${0.25 + i * 0.12}s` }}
          >
            <div className="ico">{reward.icon}</div>
            <div>
              <div className="t">{reward.title} unlocked</div>
              <div className="d">{reward.description}</div>
            </div>
          </div>
        ))}

        <button className="btn primary full" style={{ marginTop: 20 }} onClick={onClose}>
          Keep going
        </button>
      </div>
    </div>
  );
}
