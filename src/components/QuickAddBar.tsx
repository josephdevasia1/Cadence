import { useEffect, useRef, useState } from 'react';
import { api, type StudySession } from '../api';
import { durationMinutes, fmtDuration, fmtTime, relativeDay } from '../lib/time';
import { IconPlus } from './icons';

interface Props {
  onAdded: (session: StudySession) => void;
  onError: (message: string) => void;
}

type Preview = {
  title: string;
  subject: string | null;
  color: string | null;
  start_at: string;
  end_at: string;
};

/**
 * Always visible above the week. No shortcut to remember, nothing to discover —
 * click it and type. The keyboard palette is the same thing for people who
 * prefer keys.
 */
export default function QuickAddBar({ onAdded, onError }: Props) {
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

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
    try {
      const r = await api.quickAdd(text);
      if (r.session) onAdded(r.session);
      setText('');
      setPreview(null);
      inputRef.current?.focus();
    } catch (err: any) {
      onError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const minutes = preview
    ? Math.round(durationMinutes(preview.start_at, preview.end_at))
    : 0;

  return (
    <div className="quickbar">
      <div className={`quickbar-field${preview ? ' has-preview' : ''}`}>
        <span className="qb-plus">
          <IconPlus />
        </span>

        <input
          ref={inputRef}
          className="qb-input"
          value={text}
          spellCheck={false}
          placeholder="Add a session — try “Revision tomorrow 3pm 90m”"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            } else if (e.key === 'Escape') {
              setText('');
              (e.target as HTMLInputElement).blur();
            }
          }}
        />

        {preview && (
          <div className="qb-preview">
            <span
              className="qb-dot"
              style={{ background: preview.color ?? 'var(--accent)' }}
            />
            <span className="qb-when">
              {relativeDay(preview.start_at)} · {fmtTime(preview.start_at)} ·{' '}
              {fmtDuration(minutes)}
            </span>
          </div>
        )}

        <button
          className="btn primary small qb-go"
          onClick={submit}
          disabled={!text.trim() || saving}
        >
          {saving ? 'Adding…' : 'Add'}
        </button>
      </div>
    </div>
  );
}
