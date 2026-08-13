import { useEffect, useState } from 'react';
import { api, type StudySession } from '../api';
import { fmtDuration, durationMinutes, fmtTime, relativeDay } from '../lib/time';

interface Props {
  sessions: StudySession[];
  onFinished: () => void;
}

const CATEGORIES = [
  { key: 'overran', icon: '⏱', label: 'Something ran over' },
  { key: 'work', icon: '💼', label: 'Work came up' },
  { key: 'energy', icon: '🥱', label: 'Too tired' },
  { key: 'forgot', icon: '🌀', label: 'Forgot / lost track' },
  { key: 'health', icon: '🤒', label: 'Health' },
  { key: 'social', icon: '👥', label: 'Something social' },
  { key: 'unmotivated', icon: '😮‍💨', label: 'Could not face it' },
  { key: 'other', icon: '…', label: 'Something else' },
];

type Slot = { start_at: string; end_at: string; rationale: string };

export default function ReviewModal({ sessions, onFinished }: Props) {
  const [index, setIndex] = useState(0);
  const [step, setStep] = useState<'why' | 'makeup'>('why');
  const [category, setCategory] = useState('');
  const [reason, setReason] = useState('');
  const [didInstead, setDidInstead] = useState('');
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const session = sessions[index];

  useEffect(() => {
    if (step !== 'makeup' || !session) return;
    setLoadingSlots(true);
    api
      .makeupSuggestions(session.id)
      .then((r) => setSlots(r.suggestions))
      .catch(() => setSlots([]))
      .finally(() => setLoadingSlots(false));
  }, [step, session?.id]);

  if (!session) return null;

  function next() {
    if (index + 1 >= sessions.length) {
      onFinished();
      return;
    }
    setIndex(index + 1);
    setStep('why');
    setCategory('');
    setReason('');
    setDidInstead('');
    setSlots([]);
    setChosen(null);
  }

  async function saveWhy() {
    setBusy(true);
    try {
      await api.recordMiss(session.id, {
        category: category || 'other',
        reason: reason.trim() || undefined,
        did_instead: didInstead.trim() || undefined,
      });
      setStep('makeup');
    } finally {
      setBusy(false);
    }
  }

  async function takeSlot(slot: Slot) {
    setBusy(true);
    setChosen(slot.start_at);
    try {
      await api.scheduleMakeup(session.id, {
        start_at: slot.start_at,
        end_at: slot.end_at,
      });
      setTimeout(next, 550);
    } finally {
      setBusy(false);
    }
  }

  const minutes = Math.round(durationMinutes(session.start_at, session.end_at));

  return (
    <div className="overlay">
      <div className="modal wide">
        <div className="modal-head">
          <div className="modal-icon warm">{step === 'why' ? '👋' : '🔄'}</div>
          <div style={{ minWidth: 0 }}>
            <h2>{step === 'why' ? 'Welcome back' : 'Let us find it a new home'}</h2>
            <div className="sub">
              {step === 'why' ? (
                <>
                  You had <strong>{session.title}</strong> {relativeDay(session.start_at).toLowerCase()} at{' '}
                  {fmtTime(session.start_at)} and it slipped. No judgement — what happened?
                </>
              ) : (
                <>Here are real gaps in your week where {fmtDuration(minutes)} would actually fit.</>
              )}
            </div>
          </div>
          <div className="spacer" />
          {sessions.length > 1 && (
            <div className="queue-pips" title={`${index + 1} of ${sessions.length}`}>
              {sessions.map((_, i) => (
                <i key={i} className={i <= index ? 'on' : ''} />
              ))}
            </div>
          )}
        </div>

        {step === 'why' ? (
          <>
            <div className="modal-body">
              <div className="field">
                <label>Closest reason</label>
                <div className="chip-row">
                  {CATEGORIES.map((c) => (
                    <button
                      key={c.key}
                      className={`chip${category === c.key ? ' selected' : ''}`}
                      onClick={() => setCategory(c.key)}
                    >
                      <span style={{ marginRight: 5 }}>{c.icon}</span>
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label htmlFor="r-why">Anything worth remembering about why?</label>
                <textarea
                  id="r-why"
                  className="textarea"
                  style={{ minHeight: 72 }}
                  value={reason}
                  placeholder="Optional — patterns show up in your insights over time."
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="r-did">What did you do with that time instead?</label>
                <textarea
                  id="r-did"
                  className="textarea"
                  style={{ minHeight: 72 }}
                  value={didInstead}
                  placeholder="Covered a shift, caught up on sleep, worked on something else…"
                  onChange={(e) => setDidInstead(e.target.value)}
                />
                <div className="hint">
                  This gets logged against the session, so the gap in your week has an answer.
                </div>
              </div>
            </div>

            <div className="modal-foot">
              <button className="btn ghost" onClick={next}>
                Skip this one
              </button>
              <div className="spacer" />
              <button className="btn primary" onClick={saveWhy} disabled={busy}>
                {busy ? 'Saving…' : 'Next — find a make-up slot'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="modal-body">
              {loadingSlots ? (
                <div className="empty-note">Reading your calendars for free time…</div>
              ) : slots.length === 0 ? (
                <div className="empty-note">
                  Your next week is packed solid. Try widening your study hours in Settings, or
                  reschedule this one by hand.
                </div>
              ) : (
                slots.map((slot) => (
                  <button
                    key={slot.start_at}
                    className={`suggestion${chosen === slot.start_at ? ' chosen' : ''}`}
                    onClick={() => takeSlot(slot)}
                    disabled={busy}
                  >
                    <div className="slot-icon">{chosen === slot.start_at ? '✓' : '📅'}</div>
                    <div style={{ minWidth: 0 }}>
                      <div className="when">
                        {relativeDay(slot.start_at)}, {fmtTime(slot.start_at)} –{' '}
                        {fmtTime(slot.end_at)}
                      </div>
                      <div className="why">{slot.rationale}</div>
                    </div>
                  </button>
                ))
              )}
            </div>

            <div className="modal-foot">
              <button className="btn ghost" onClick={next}>
                No make-up needed
              </button>
              <div className="spacer" />
              <span className="hint">Make-ups earn bonus XP.</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
