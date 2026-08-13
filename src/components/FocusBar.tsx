import { useEffect, useMemo, useState } from 'react';
import type { BreakWindow, StudySession } from '../api';
import { fmtTime } from '../lib/time';

interface Props {
  session: StudySession;
  onBreak: BreakWindow | null;
  nextBreak: BreakWindow | null;
  onEnd: () => void;
  onOpen: () => void;
}

/** mm:ss for anything under an hour, otherwise h:mm:ss. */
function clock(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

export default function FocusBar({ session, onBreak, nextBreak, onEnd, onOpen }: Props) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const { startedAt, finishAt, elapsed, remaining, progress } = useMemo(() => {
    const started = new Date(session.started_at ?? session.start_at).getTime();
    const planned = new Date(session.end_at).getTime() - new Date(session.start_at).getTime();
    const finish = started + planned;
    return {
      startedAt: started,
      finishAt: finish,
      elapsed: now - started,
      remaining: finish - now,
      progress: Math.min(1, Math.max(0, (now - started) / planned)),
    };
  }, [session, now]);

  const breaking = Boolean(onBreak);
  const breakRemaining = onBreak ? new Date(onBreak.end_at).getTime() - now : 0;
  const untilBreak = nextBreak ? new Date(nextBreak.start_at).getTime() - now : 0;
  const overrun = remaining < 0;

  return (
    <div className={`focusbar${breaking ? ' on-break' : ''}${overrun ? ' overrun' : ''}`}>
      <div className="fb-pulse" aria-hidden="true" />

      <div className="fb-main" onClick={onOpen} role="button" tabIndex={0}>
        <div className="fb-label">
          {breaking ? '☕️ On a break' : overrun ? 'Running over' : 'In progress'}
        </div>
        <div className="fb-title">{session.title}</div>
      </div>

      <div className="fb-timer">
        <div className="fb-time num">
          {breaking ? clock(breakRemaining) : clock(Math.abs(remaining))}
        </div>
        <div className="fb-sub">
          {breaking
            ? 'until back to work'
            : overrun
              ? 'past the planned end'
              : 'left'}
        </div>
      </div>

      {!breaking && nextBreak && untilBreak > 0 && (
        <div className="fb-next">
          <span className="fb-next-icon">☕️</span>
          <div>
            <div className="fb-next-time num">{clock(untilBreak)}</div>
            <div className="fb-sub">to your {nextBreak.minutes}m break</div>
          </div>
        </div>
      )}

      <div className="fb-meta num">
        {fmtTime(new Date(startedAt).toISOString())} – {fmtTime(new Date(finishAt).toISOString())}
        <span className="fb-elapsed"> · {clock(elapsed)} elapsed</span>
      </div>

      <button className="btn small fb-end" onClick={onEnd}>
        End session
      </button>

      <div className="fb-progress">
        <div className="fb-progress-fill" style={{ width: `${progress * 100}%` }} />
      </div>
    </div>
  );
}
