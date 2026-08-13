import { useEffect, useState } from 'react';
import type { Settings, StudySession } from '../api';
import { DAY_INDEX, DAY_NAMES, fmtDayLong, toLocalInput, fromLocalInput } from '../lib/time';
import { IconTrash, IconX } from './icons';

interface Props {
  settings: Settings;
  session?: StudySession | null;
  draft?: { start: Date; end: Date; title?: string; subject?: string } | null;
  onSave: (body: any, id?: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onComplete: (session: StudySession) => void;
  onStart: (session: StudySession) => void;
  onClose: () => void;
}

const BREAK_CHOICES = [
  { value: 0, label: 'No breaks' },
  { value: 5, label: '5 min' },
  { value: 10, label: '10 min' },
  { value: 15, label: '15 min' },
];

const INTERVAL_CHOICES = [
  { value: 0, label: 'Once, in the middle' },
  { value: 25, label: 'Every 25 min (pomodoro)' },
  { value: 45, label: 'Every 45 min' },
  { value: 50, label: 'Every 50 min' },
  { value: 60, label: 'Every hour' },
  { value: 90, label: 'Every 90 min' },
];

const REMINDER_CHOICES = [
  { value: -1, label: 'No reminder' },
  { value: 0, label: 'At start time' },
  { value: 5, label: '5 minutes before' },
  { value: 10, label: '10 minutes before' },
  { value: 15, label: '15 minutes before' },
  { value: 30, label: '30 minutes before' },
  { value: 60, label: '1 hour before' },
];

export default function SessionModal({
  settings,
  session,
  draft,
  onSave,
  onDelete,
  onComplete,
  onStart,
  onClose,
}: Props) {
  const editing = Boolean(session);
  const [title, setTitle] = useState(session?.title ?? draft?.title ?? '');
  const [subject, setSubject] = useState(
    session?.subject ?? draft?.subject ?? settings.subjects[0]?.name ?? ''
  );
  const [goal, setGoal] = useState(session?.goal ?? '');
  const [notes, setNotes] = useState(session?.notes ?? '');
  const [start, setStart] = useState(
    toLocalInput(session?.start_at ?? draft?.start ?? new Date())
  );
  const [end, setEnd] = useState(toLocalInput(session?.end_at ?? draft?.end ?? new Date()));
  const [reminder, setReminder] = useState(
    session?.reminder_minutes ?? settings.defaultReminderMinutes
  );
  const [priority, setPriority] = useState(session?.priority ?? 'normal');
  const [breakMinutes, setBreakMinutes] = useState(session?.break_minutes ?? 0);
  const [breakEvery, setBreakEvery] = useState(session?.break_every_minutes ?? 0);
  const [repeatDays, setRepeatDays] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const toggleDay = (idx: number) =>
    setRepeatDays((d) => (d.includes(idx) ? d.filter((x) => x !== idx) : [...d, idx]));

  async function save() {
    if (new Date(end) <= new Date(start)) {
      setError('The end time needs to come after the start time.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(
        {
          title: title.trim() || 'Study session',
          subject,
          goal: goal.trim() || null,
          notes: notes.trim() || null,
          start_at: fromLocalInput(start),
          end_at: fromLocalInput(end),
          reminder_minutes: reminder,
          priority,
          break_minutes: breakMinutes > 0 ? breakMinutes : null,
          break_every_minutes: breakMinutes > 0 && breakEvery > 0 ? breakEvery : null,
          color: settings.subjects.find((s) => s.name === subject)?.color ?? null,
          ...(repeatDays.length && !editing ? { repeatDays } : {}),
        },
        session?.id
      );
      onClose();
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-icon accent">{editing ? '✏️' : '✨'}</div>
          <div>
            <h2>{editing ? 'Edit session' : 'New study session'}</h2>
            <div className="sub">{fmtDayLong(start)}</div>
          </div>
          <div className="spacer" />
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <IconX />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="error-note">{error}</div>}

          <div className="field">
            <label htmlFor="s-title">What are you working on?</label>
            <input
              id="s-title"
              className="input"
              value={title}
              autoFocus
              placeholder="e.g. Linear algebra problem set"
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="field">
            <label>Subject</label>
            <div className="chip-row">
              {settings.subjects.map((s) => (
                <button
                  key={s.name}
                  className={`chip${subject === s.name ? ' selected' : ''}`}
                  style={
                    subject === s.name
                      ? { background: s.color, borderColor: s.color, color: '#0b0c12' }
                      : undefined
                  }
                  onClick={() => setSubject(s.name)}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label htmlFor="s-goal">Goal for this block <span style={{ textTransform: 'none', letterSpacing: 0 }}>(optional)</span></label>
            <input
              id="s-goal"
              className="input"
              value={goal}
              placeholder="Finish questions 1–8 and review the proof"
              onChange={(e) => setGoal(e.target.value)}
            />
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="s-start">Starts</label>
              <input
                id="s-start"
                type="datetime-local"
                className="input"
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="s-end">Ends</label>
              <input
                id="s-end"
                type="datetime-local"
                className="input"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label>Priority</label>
            <div className="chip-row">
              {[
                { value: 'low', label: 'Optional' },
                { value: 'normal', label: 'Normal' },
                { value: 'high', label: 'Mandatory' },
              ].map((p) => (
                <button
                  key={p.value}
                  className={`chip${priority === p.value ? ' selected' : ''}`}
                  onClick={() => setPriority(p.value as any)}
                >
                  {p.value === 'high' ? '! ' : ''}
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label>Breaks</label>
            <div className="field-row">
              <select
                className="select"
                value={breakMinutes}
                onChange={(e) => setBreakMinutes(Number(e.target.value))}
              >
                {BREAK_CHOICES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <select
                className="select"
                value={breakEvery}
                disabled={breakMinutes === 0}
                onChange={(e) => setBreakEvery(Number(e.target.value))}
              >
                {INTERVAL_CHOICES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="hint">
              {breakMinutes === 0
                ? 'Breaks sit inside the block — the session still ends when you planned.'
                : breakEvery === 0
                  ? `One ${breakMinutes}-minute break halfway through, with a notification each way.`
                  : `A ${breakMinutes}-minute break every ${breakEvery} minutes of work.`}
            </div>
          </div>

          <div className="field">
            <label htmlFor="s-remind">Reminder</label>
            <select
              id="s-remind"
              className="select"
              value={reminder}
              onChange={(e) => setReminder(Number(e.target.value))}
            >
              {REMINDER_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          {!editing && (
            <div className="field">
              <label>Repeat across this week</label>
              <div className="chip-row">
                {DAY_NAMES.map((name, i) => (
                  <button
                    key={name}
                    className={`chip day${repeatDays.includes(DAY_INDEX[i]) ? ' selected' : ''}`}
                    onClick={() => toggleDay(DAY_INDEX[i])}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <div className="hint">
                {repeatDays.length
                  ? `Creates ${repeatDays.length} sessions at this time across the week.`
                  : 'Leave empty for a one-off session.'}
              </div>
            </div>
          )}

          <div className="field">
            <label htmlFor="s-notes">Notes</label>
            <textarea
              id="s-notes"
              className="textarea"
              style={{ minHeight: 70 }}
              value={notes}
              placeholder="Anything you want waiting for you when this starts"
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        <div className="modal-foot">
          {editing && (
            <button
              className="btn danger small"
              onClick={async () => {
                await onDelete(session!.id);
                onClose();
              }}
            >
              <IconTrash /> Delete
            </button>
          )}
          <div className="spacer" />
          {editing && session!.status !== 'done' && session!.status !== 'active' && (
            <button
              className="btn"
              onClick={() => {
                onStart(session!);
                onClose();
              }}
            >
              ▶ Start now
            </button>
          )}
          {editing && session!.status !== 'done' && (
            <button className="btn" onClick={() => onComplete(session!)}>
              Mark done
            </button>
          )}
          <button className="btn primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Add to week'}
          </button>
        </div>
      </div>
    </div>
  );
}
