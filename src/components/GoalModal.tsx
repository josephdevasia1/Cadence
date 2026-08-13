import { useState } from 'react';
import { api, type Goal, type Settings } from '../api';
import { toLocalInput, fromLocalInput } from '../lib/time';
import { IconTrash, IconX } from './icons';

interface Props {
  settings: Settings;
  goal?: Goal | null;
  onClose: () => void;
  onSaved: (goal: Goal, isNew: boolean) => void;
  onDeleted: () => void;
}

const HOUR_PRESETS = [5, 10, 20, 40, 80];

function defaultDue() {
  const d = new Date();
  d.setDate(d.getDate() + 14);
  d.setHours(17, 0, 0, 0);
  return d;
}

export default function GoalModal({ settings, goal, onClose, onSaved, onDeleted }: Props) {
  const editing = Boolean(goal);
  const [title, setTitle] = useState(goal?.title ?? '');
  const [dueAt, setDueAt] = useState(toLocalInput(goal?.due_at ?? defaultDue()));
  const [hours, setHours] = useState(
    goal?.target_minutes ? Math.round(goal.target_minutes / 60) : 20
  );
  const [trackHours, setTrackHours] = useState(
    goal ? goal.target_minutes != null : true
  );
  const [subject, setSubject] = useState(goal?.subject ?? settings.subjects[0]?.name ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (!title.trim()) {
      setError('Give the deadline a name.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const body = {
        title: title.trim(),
        due_at: fromLocalInput(dueAt),
        target_minutes: trackHours ? hours * 60 : null,
        subject,
        color: settings.subjects.find((s) => s.name === subject)?.color ?? null,
      };
      const r = editing
        ? await api.updateGoal(goal!.id, body as any)
        : await api.createGoal(body);
      onSaved(r.goal, !editing);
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
          <div className="modal-icon warm">🎯</div>
          <div>
            <h2>{editing ? 'Edit deadline' : 'New deadline'}</h2>
            <div className="sub">
              Cadence works backwards from it and tells you the pace you need.
            </div>
          </div>
          <div className="spacer" />
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <IconX />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="error-note">{error}</div>}

          <div className="field">
            <label htmlFor="g-title">What is due?</label>
            <input
              id="g-title"
              className="input"
              autoFocus
              value={title}
              placeholder="Thesis draft"
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="g-due">Due</label>
            <input
              id="g-due"
              type="datetime-local"
              className="input"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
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

          <div className="setting-row" style={{ borderBottom: 'none', paddingBottom: 4 }}>
            <div className="info">
              <div className="l">Track hours needed</div>
              <div className="d">
                Lets Cadence work out your required pace and warn you when you fall behind.
              </div>
            </div>
            <div
              className={`toggle${trackHours ? ' on' : ''}`}
              role="switch"
              aria-checked={trackHours}
              onClick={() => setTrackHours(!trackHours)}
            />
          </div>

          {trackHours && (
            <div className="field">
              <label>Total hours of work</label>
              <div className="chip-row">
                {HOUR_PRESETS.map((h) => (
                  <button
                    key={h}
                    className={`chip${hours === h ? ' selected' : ''}`}
                    onClick={() => setHours(h)}
                  >
                    {h}h
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={1}
                className="input num"
                style={{ marginTop: 8, maxWidth: 120 }}
                value={hours}
                onChange={(e) => setHours(Math.max(1, Number(e.target.value)))}
              />
            </div>
          )}
        </div>

        <div className="modal-foot">
          {editing && (
            <button
              className="btn danger small"
              onClick={async () => {
                await api.deleteGoal(goal!.id);
                onDeleted();
                onClose();
              }}
            >
              <IconTrash /> Delete
            </button>
          )}
          <div className="spacer" />
          {editing && goal!.status === 'open' && (
            <button
              className="btn"
              onClick={async () => {
                const r = await api.updateGoal(goal!.id, { status: 'done' } as any);
                onSaved(r.goal, false);
                onClose();
              }}
            >
              Mark finished
            </button>
          )}
          <button className="btn primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save' : 'Add deadline'}
          </button>
        </div>
      </div>
    </div>
  );
}
