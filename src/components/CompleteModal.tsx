import { useState } from 'react';
import type { StudySession } from '../api';
import { durationMinutes, fmtTime, fmtDuration } from '../lib/time';
import { IconX } from './icons';

interface Props {
  session: StudySession;
  onSubmit: (body: {
    learned: string;
    resource?: string;
    confidence?: number;
    focus_minutes?: number;
  }) => Promise<void>;
  onClose: () => void;
}

const CONFIDENCE = [
  { value: 1, label: 'Lost' },
  { value: 2, label: 'Shaky' },
  { value: 3, label: 'Getting there' },
  { value: 4, label: 'Solid' },
  { value: 5, label: 'Could teach it' },
];

const PROMPTS = [
  'What clicked that had not clicked before?',
  'What is the one idea worth keeping from this?',
  'What did you actually get done?',
  'Explain it like you would to a friend.',
  'What is still fuzzy and worth another pass?',
];

export default function CompleteModal({ session, onSubmit, onClose }: Props) {
  const planned = Math.round(durationMinutes(session.start_at, session.end_at));
  const [learned, setLearned] = useState('');
  const [resource, setResource] = useState('');
  const [confidence, setConfidence] = useState<number | null>(null);
  const [focus, setFocus] = useState<number>(planned);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [prompt] = useState(() => PROMPTS[Math.floor(Math.random() * PROMPTS.length)]);

  async function submit() {
    if (learned.trim().length < 3) {
      setError('Even one honest line counts — what did you learn or get done?');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSubmit({
        learned: learned.trim(),
        resource: resource.trim() || undefined,
        confidence: confidence ?? undefined,
        focus_minutes: focus,
      });
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-icon accent">🎓</div>
          <div>
            <h2>Before you close this out</h2>
            <div className="sub">
              {session.title} · {fmtTime(session.start_at)} · {fmtDuration(planned)} planned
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
            <label htmlFor="c-learned">What did you learn or do?</label>
            <textarea
              id="c-learned"
              className="textarea"
              autoFocus
              value={learned}
              placeholder={prompt}
              onChange={(e) => setLearned(e.target.value)}
            />
            <div className="hint">
              This is the whole point — future you reads these back in the journal.
            </div>
          </div>

          <div className="field">
            <label>How solid does it feel?</label>
            <div className="rating">
              {CONFIDENCE.map((c) => (
                <button
                  key={c.value}
                  className={confidence === c.value ? 'on' : ''}
                  onClick={() => setConfidence(c.value)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="c-focus">Minutes actually focused</label>
              <input
                id="c-focus"
                type="number"
                min={0}
                className="input num"
                value={focus}
                onChange={(e) => setFocus(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="c-res">Link or reference</label>
              <input
                id="c-res"
                className="input"
                value={resource}
                placeholder="Chapter, video, repo…"
                onChange={(e) => setResource(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="modal-foot">
          <button className="btn ghost" onClick={onClose}>
            Not yet
          </button>
          <div className="spacer" />
          <button className="btn primary" onClick={submit} disabled={saving}>
            {saving ? 'Saving…' : 'Complete session'}
          </button>
        </div>
      </div>
    </div>
  );
}
