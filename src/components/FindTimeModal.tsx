import { useEffect, useState } from 'react';
import { api, type Goal, type PlanResult, type Settings } from '../api';
import { fmtDuration, fmtTime, relativeDay, toLocalInput, fromLocalInput } from '../lib/time';
import { IconCheck, IconX } from './icons';

interface Props {
  settings: Settings;
  goals: Goal[];
  presetGoal?: Goal | null;
  onClose: () => void;
  onScheduled: (count: number) => void;
}

const HOUR_CHOICES = [2, 4, 6, 8, 12, 20];
const BLOCK_CHOICES = [45, 60, 90, 120];

function defaultDeadline() {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  d.setHours(18, 0, 0, 0);
  return d;
}

export default function FindTimeModal({
  settings,
  goals,
  presetGoal,
  onClose,
  onScheduled,
}: Props) {
  const [title, setTitle] = useState(presetGoal?.title ?? '');
  const [goalId, setGoalId] = useState(presetGoal?.id ?? '');
  const [subject, setSubject] = useState(
    presetGoal?.subject ?? settings.subjects[0]?.name ?? ''
  );
  const [hours, setHours] = useState(() => {
    const remaining = presetGoal?.progress.remainingMinutes;
    return remaining ? Math.max(1, Math.round(remaining / 60)) : 6;
  });
  const [blockMinutes, setBlockMinutes] = useState(90);
  const [before, setBefore] = useState(
    toLocalInput(presetGoal?.due_at ?? defaultDeadline())
  );
  const [maxPerDay, setMaxPerDay] = useState(2);

  const [plan, setPlan] = useState<PlanResult | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Re-plan whenever the inputs settle.
  useEffect(() => {
    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const result = await api.planSuggest({
          totalMinutes: hours * 60,
          before: fromLocalInput(before),
          sessionMinutes: blockMinutes,
          maxPerDay,
        });
        setPlan(result);
        setChosen(new Set(result.slots.map((s) => s.start_at)));
      } catch (err: any) {
        setError(err.message);
        setPlan(null);
      } finally {
        setLoading(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [hours, blockMinutes, before, maxPerDay]);

  const toggle = (key: string) =>
    setChosen((current) => {
      const next = new Set(current);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });

  async function commit() {
    if (!title.trim()) {
      setError('Give these sessions a name.');
      return;
    }
    const slots = (plan?.slots ?? []).filter((s) => chosen.has(s.start_at));
    if (!slots.length) return;

    setSaving(true);
    setError('');
    try {
      const r = await api.planCommit({
        slots: slots.map(({ start_at, end_at }) => ({ start_at, end_at })),
        title: title.trim(),
        subject,
        color: settings.subjects.find((s) => s.name === subject)?.color ?? null,
        goalId: goalId || null,
      });
      onScheduled(r.created);
      onClose();
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  }

  const selectedMinutes = (plan?.slots ?? [])
    .filter((s) => chosen.has(s.start_at))
    .reduce((sum, s) => sum + s.minutes, 0);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-icon accent">🔍</div>
          <div>
            <h2>Find time for this</h2>
            <div className="sub">
              It looks for genuinely free gaps around your calendar and spreads the
              work out.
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
            <label htmlFor="ft-title">What are you working on?</label>
            <input
              id="ft-title"
              className="input"
              autoFocus
              value={title}
              placeholder="Thesis chapter 2"
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          {goals.length > 0 && (
            <div className="field">
              <label htmlFor="ft-goal">Count toward a deadline</label>
              <select
                id="ft-goal"
                className="select"
                value={goalId}
                onChange={(e) => {
                  setGoalId(e.target.value);
                  const g = goals.find((x) => x.id === e.target.value);
                  if (g) {
                    setBefore(toLocalInput(g.due_at));
                    if (!title.trim()) setTitle(g.title);
                  }
                }}
              >
                <option value="">Not linked</option>
                {goals
                  .filter((g) => g.status === 'open')
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title} — due {new Date(g.due_at).toLocaleDateString()}
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div className="field">
            <label>How much time in total?</label>
            <div className="chip-row">
              {HOUR_CHOICES.map((h) => (
                <button
                  key={h}
                  className={`chip${hours === h ? ' selected' : ''}`}
                  onClick={() => setHours(h)}
                >
                  {h}h
                </button>
              ))}
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="ft-before">Finish by</label>
              <input
                id="ft-before"
                type="datetime-local"
                className="input"
                value={before}
                onChange={(e) => setBefore(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ft-block">Block length</label>
              <select
                id="ft-block"
                className="select"
                value={blockMinutes}
                onChange={(e) => setBlockMinutes(Number(e.target.value))}
              >
                {BLOCK_CHOICES.map((m) => (
                  <option key={m} value={m}>
                    {fmtDuration(m)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="ft-max">Most per day</label>
            <select
              id="ft-max"
              className="select"
              value={maxPerDay}
              onChange={(e) => setMaxPerDay(Number(e.target.value))}
            >
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n} block{n === 1 ? '' : 's'} a day
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>
              Proposed plan
              {plan && plan.slots.length > 0 && (
                <span style={{ textTransform: 'none', letterSpacing: 0, marginLeft: 6 }}>
                  · {fmtDuration(selectedMinutes)} of {hours}h selected
                </span>
              )}
            </label>

            {loading ? (
              <div className="empty-note">Looking for gaps…</div>
            ) : !plan || plan.slots.length === 0 ? (
              <div className="empty-note">
                {plan?.reason === 'past'
                  ? 'That deadline has already passed.'
                  : 'No free space that fits. Try shorter blocks, a later deadline, or widen your day in Settings.'}
              </div>
            ) : (
              <>
                <div className="copy-list">
                  {plan.slots.map((slot) => {
                    const on = chosen.has(slot.start_at);
                    return (
                      <button
                        key={slot.start_at}
                        className={`copy-row${on ? ' on' : ''}`}
                        onClick={() => toggle(slot.start_at)}
                      >
                        <span className={`copy-tick${on ? ' on' : ''}`}>
                          {on && <IconCheck />}
                        </span>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span className="plan-when">
                            {relativeDay(slot.start_at)} · {fmtTime(slot.start_at)} –{' '}
                            {fmtTime(slot.end_at)}
                          </span>
                          <span className="plan-why">{slot.rationale}</span>
                        </span>
                        <span className="copy-time num">{fmtDuration(slot.minutes)}</span>
                      </button>
                    );
                  })}
                </div>

                {plan.shortfallMinutes > 0 && (
                  <div className="hint" style={{ color: 'var(--flame)' }}>
                    Only found room for {fmtDuration(plan.scheduledMinutes)} of your{' '}
                    {hours}h — {fmtDuration(plan.shortfallMinutes)} short. Allow more per
                    day, or push the deadline out.
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <div className="modal-foot">
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <div className="spacer" />
          <button
            className="btn primary"
            onClick={commit}
            disabled={saving || !chosen.size || loading}
          >
            {saving ? 'Scheduling…' : `Schedule ${chosen.size} block${chosen.size === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}
