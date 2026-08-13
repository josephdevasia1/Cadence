import { useMemo, useState } from 'react';
import { api, type StudySession } from '../api';
import { DAY_NAMES, fmtDuration, durationMinutes, fmtTime, weekLabel, addDays } from '../lib/time';
import { IconCheck, IconX } from './icons';

interface Props {
  weekStart: Date;
  sessions: StudySession[];
  onClose: () => void;
  onDone: (created: number, skipped: number, weeks: number) => void;
}

const WEEK_CHOICES = [1, 2, 4, 8, 12, 16];

export default function CopyWeekModal({ weekStart, sessions, onClose, onDone }: Props) {
  // Everything in the week is a candidate — a shift you already worked is still
  // a shift you work again next week.
  const ordered = useMemo(
    () => [...sessions].sort((a, b) => a.start_at.localeCompare(b.start_at)),
    [sessions]
  );

  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(ordered.map((s) => s.id))
  );
  const [weeks, setWeeks] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const allSelected = selected.size === ordered.length && ordered.length > 0;

  async function copy() {
    if (!selected.size) return;
    setBusy(true);
    setError('');
    try {
      const r = await api.copyWeek([...selected], weeks);
      onDone(r.created, r.skipped, r.weeks);
      onClose();
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  }

  const target =
    weeks === 1
      ? `week of ${weekLabel(addDays(weekStart, 7))}`
      : `the next ${weeks} weeks`;

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-icon accent">📋</div>
          <div>
            <h2>Copy this week forward</h2>
            <div className="sub">
              From {weekLabel(weekStart)} into {target}.
            </div>
          </div>
          <div className="spacer" />
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <IconX />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="error-note">{error}</div>}

          {ordered.length === 0 ? (
            <div className="empty-note">
              Nothing in this week to copy. Move to a week with your shifts in it
              and try again.
            </div>
          ) : (
            <>
              <div className="field">
                <label>Repeat for</label>
                <div className="chip-row">
                  {WEEK_CHOICES.map((n) => (
                    <button
                      key={n}
                      className={`chip${weeks === n ? ' selected' : ''}`}
                      onClick={() => setWeeks(n)}
                    >
                      {n === 1 ? 'Next week' : `${n} weeks`}
                    </button>
                  ))}
                </div>
                <div className="hint">
                  {weeks === 1
                    ? 'Creates one copy of each selected session, seven days later.'
                    : `Creates ${weeks} copies of each selected session, one per week. Anything already scheduled at that exact time is skipped.`}
                </div>
              </div>

              <div className="field">
                <label>
                  <button
                    className="link-btn"
                    onClick={() =>
                      setSelected(allSelected ? new Set() : new Set(ordered.map((s) => s.id)))
                    }
                  >
                    {allSelected ? 'Clear all' : 'Select all'}
                  </button>
                  {' · '}
                  {selected.size} of {ordered.length} selected
                </label>

                <div className="copy-list">
                  {ordered.map((s) => {
                    const day = new Date(s.start_at).getDay();
                    const on = selected.has(s.id);
                    return (
                      <button
                        key={s.id}
                        className={`copy-row${on ? ' on' : ''}`}
                        onClick={() => toggle(s.id)}
                      >
                        <span className={`copy-tick${on ? ' on' : ''}`}>
                          {on && <IconCheck />}
                        </span>
                        <span className="copy-day">
                          {DAY_NAMES[(day + 6) % 7]}
                        </span>
                        <span
                          className="copy-dot"
                          style={{ background: s.color ?? 'var(--accent)' }}
                        />
                        <span className="copy-title">
                          {s.priority === 'high' && <span className="prio-flag">!</span>}
                          {s.title}
                        </span>
                        <span className="copy-time num">
                          {fmtTime(s.start_at)} ·{' '}
                          {fmtDuration(Math.round(durationMinutes(s.start_at, s.end_at)))}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="modal-foot">
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <div className="spacer" />
          <button
            className="btn primary"
            onClick={copy}
            disabled={busy || !selected.size}
          >
            {busy
              ? 'Copying…'
              : `Copy ${selected.size} session${selected.size === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}
