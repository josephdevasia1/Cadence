import { useEffect, useRef, useState } from 'react';
import { api, type StudySession } from '../api';
import { fmtDuration, durationMinutes, fmtTime, relativeDay } from '../lib/time';

interface Props {
  onAdded: (session: StudySession) => void;
  onClose: () => void;
  onOpenFull: (text: string) => void;
}

type Preview = {
  title: string;
  subject: string | null;
  color: string | null;
  start_at: string;
  end_at: string;
  matched: Record<string, string>;
};

const EXAMPLES = [
  'Compiler revision tomorrow 3pm 90m',
  'Read chapter 4 today 7-8:30pm',
  'Problem set friday 10am 2h',
  '#Practice Mock exam next monday 9am',
];

export default function QuickAdd({ onAdded, onClose, onOpenFull }: Props) {
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [placeholder] = useState(
    () => EXAMPLES[Math.floor(Math.random() * EXAMPLES.length)]
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Ask the server what it makes of the text as you type — same parser that
  // will actually create it, so the preview can't drift from the result.
  useEffect(() => {
    if (!text.trim()) {
      setPreview(null);
      return;
    }
    const id = ++seq.current;
    const timer = setTimeout(async () => {
      try {
        const r = await api.quickAdd(text, true);
        if (seq.current === id) setPreview(r.preview ?? null);
      } catch {
        if (seq.current === id) setPreview(null);
      }
    }, 160);
    return () => clearTimeout(timer);
  }, [text]);

  async function submit() {
    if (!text.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      const r = await api.quickAdd(text);
      onAdded(r.session!);
      onClose();
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Tab' && preview) {
      // Hand off to the full form with everything already filled in.
      e.preventDefault();
      onOpenFull(text);
    }
  }

  const minutes = preview
    ? Math.round(durationMinutes(preview.start_at, preview.end_at))
    : 0;

  return (
    <div className="overlay palette-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input-row">
          <span className="palette-icon">✎</span>
          <input
            ref={inputRef}
            className="palette-input"
            value={text}
            placeholder={placeholder}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            spellCheck={false}
          />
          {saving && <span className="palette-spinner" />}
        </div>

        {error && <div className="palette-error">{error}</div>}

        {preview ? (
          <div className="palette-preview">
            <div
              className="pp-swatch"
              style={{ background: preview.color ?? 'var(--accent)' }}
            />
            <div className="pp-body">
              <div className="pp-title">{preview.title}</div>
              <div className="pp-when">
                {relativeDay(preview.start_at)} · {fmtTime(preview.start_at)} –{' '}
                {fmtTime(preview.end_at)} · {fmtDuration(minutes)}
                {preview.subject ? ` · ${preview.subject}` : ''}
              </div>
            </div>
            <div className="pp-hint">
              <kbd>↵</kbd> add
            </div>
          </div>
        ) : (
          <div className="palette-help">
            <div className="ph-label">Try</div>
            {EXAMPLES.slice(0, 3).map((ex) => (
              <button key={ex} className="ph-example" onClick={() => setText(ex)}>
                {ex}
              </button>
            ))}
          </div>
        )}

        <div className="palette-foot">
          <span>
            Understands <em>tomorrow</em>, <em>friday</em>, <em>3pm</em>,{' '}
            <em>7-8:30pm</em>, <em>90m</em>, <em>#Subject</em>
          </span>
          <span className="pf-keys">
            <kbd>Tab</kbd> full form <kbd>Esc</kbd> close
          </span>
        </div>
      </div>
    </div>
  );
}
