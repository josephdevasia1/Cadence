import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  type BreakWindow,
  type CompletionResult,
  type ExternalEvent,
  type Goal,
  type Reward,
  type Settings,
  type Stats,
  type StudySession,
} from './api';
import { addDays, isToday, startOfWeek, weekLabel } from './lib/time';
import Aside from './components/Aside';
import Celebration from './components/Celebration';
import CompleteModal from './components/CompleteModal';
import Insights from './components/Insights';
import Journal from './components/Journal';
import ReviewModal from './components/ReviewModal';
import SessionModal from './components/SessionModal';
import SettingsPage from './components/SettingsPage';
import CopyWeekModal from './components/CopyWeekModal';
import FindTimeModal from './components/FindTimeModal';
import GoalModal from './components/GoalModal';
import QuickAdd from './components/QuickAdd';
import QuickAddBar from './components/QuickAddBar';
import FocusBar from './components/FocusBar';
import WeekGrid from './components/WeekGrid';
import Widget from './components/Widget';
import {
  IconBook,
  IconCalendar,
  IconChart,
  IconChevronLeft,
  IconChevronRight,
  IconCopyWeek,
  IconMoon,
  IconPlus,
  IconRefresh,
  IconSettings,
  IconSun,
} from './components/icons';

type Toast = { id: number; message: string; kind: 'info' | 'success' | 'error' };
type Draft = { start: Date; end: Date; title?: string; subject?: string };
type Modal =
  | { type: 'session'; session?: StudySession; draft?: Draft }
  | { type: 'complete'; session: StudySession }
  | null;

const SHORTCUTS = [
  { keys: ['A'], label: 'Quick add — type it in one line' },
  { keys: ['/'], label: 'Quick add (same thing)' },
  { keys: ['⌘', 'K'], label: 'Quick add — if your browser lets it through' },
  { keys: ['N'], label: 'New session (full form)' },
  { keys: ['T'], label: 'Jump to this week' },
  { keys: ['['], label: 'Previous week' },
  { keys: [']'], label: 'Next week' },
  { keys: ['1'], label: 'Week' },
  { keys: ['2'], label: 'Journal' },
  { keys: ['3'], label: 'Insights' },
  { keys: ['4'], label: 'Settings' },
  { keys: ['R'], label: 'Sync calendars now' },
  { keys: ['?'], label: 'This list' },
  { keys: ['Esc'], label: 'Close whatever is open' },
];

const NAV = [
  { path: '/', label: 'Week', Icon: IconCalendar },
  { path: '/journal', label: 'Journal', Icon: IconBook },
  { path: '/insights', label: 'Insights', Icon: IconChart },
  { path: '/settings', label: 'Settings', Icon: IconSettings },
];

function usePath(): [string, (p: string) => void] {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const navigate = useCallback((p: string) => {
    window.history.pushState({}, '', p);
    setPath(p);
  }, []);
  return [path, navigate];
}

export default function App() {
  const [path, navigate] = usePath();

  const [settings, setSettings] = useState<Settings | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [upcoming, setUpcoming] = useState<StudySession[]>([]);
  const [reviewQueue, setReviewQueue] = useState<StudySession[]>([]);
  // Snapshot taken when the review opens. Recording a miss removes it from the
  // pending queue, so the modal must not be driven by that live list.
  const [activeReview, setActiveReview] = useState<StudySession[] | null>(null);

  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [sessions, setSessions] = useState<StudySession[]>([]);
  const [events, setEvents] = useState<ExternalEvent[]>([]);

  const [modal, setModal] = useState<Modal>(null);
  const [celebration, setCelebration] = useState<CompletionResult | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [active, setActive] = useState<{
    session: StudySession | null;
    onBreak: BreakWindow | null;
    nextBreak: BreakWindow | null;
  }>({ session: null, onBreak: null, nextBreak: null });
  const [showPalette, setShowPalette] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showCopyWeek, setShowCopyWeek] = useState(false);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [goalModal, setGoalModal] = useState<{ goal: Goal | null } | null>(null);
  const [findTime, setFindTime] = useState<{ goal: Goal | null } | null>(null);
  const [theme, setTheme] = useState(() => localStorage.getItem('cadence-theme') ?? 'dark');

  const toastId = useRef(0);

  const toast = useCallback((message: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('cadence-theme', theme);
  }, [theme]);

  /* --------------------------- data loading --------------------------- */

  const loadWeek = useCallback(async (start: Date) => {
    const end = addDays(start, 7);
    const data = await api.week(start.toISOString(), end.toISOString());
    setSessions(data.sessions);
    setEvents(data.events);
  }, []);

  const loadBoot = useCallback(async () => {
    const boot = await api.bootstrap();
    setSettings(boot.settings);
    setStats(boot.stats);
    setRewards(boot.rewards);
    setUpcoming(boot.upcoming);
    setReviewQueue(boot.pendingReviews);
    setGoals(boot.goals ?? []);
    return boot;
  }, []);

  useEffect(() => {
    loadBoot().then((boot) => {
      // Coming back to missed sessions is the first thing that should happen.
      if (boot.pendingReviews.length) setActiveReview(boot.pendingReviews);
    });
  }, [loadBoot]);

  useEffect(() => {
    loadWeek(weekStart);
  }, [weekStart, loadWeek]);

  const loadActive = useCallback(async () => {
    try {
      const r = await api.active();
      setActive({
        session: r.session,
        onBreak: r.onBreak ?? null,
        nextBreak: r.nextBreak ?? null,
      });
    } catch {
      /* the focus bar simply stays hidden if this fails */
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadBoot(), loadWeek(weekStart), loadActive()]);
  }, [loadBoot, loadWeek, weekStart, loadActive]);

  // Break boundaries are time-driven, so poll even when nothing else changes.
  useEffect(() => {
    loadActive();
    const id = setInterval(loadActive, 20000);
    return () => clearInterval(id);
  }, [loadActive]);

  /* ------------------------------- live ------------------------------- */

  useEffect(() => {
    if (!settings) return;
    const source = new EventSource('/api/events');

    source.addEventListener('sessions-changed', () => {
      loadWeek(weekStart);
      loadBoot();
    });

    source.addEventListener('reminder', (e: MessageEvent) => {
      const { session, body } = JSON.parse(e.data);
      toast(`⏰ ${session.title} — ${body}`, 'info');
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(session.title, { body, tag: session.id });
      }
      loadWeek(weekStart);
    });

    source.addEventListener('missed', () => {
      loadBoot().then((boot) => {
        if (boot.pendingReviews.length) setReviewQueue(boot.pendingReviews);
      });
      loadWeek(weekStart);
    });

    source.addEventListener('feeds-synced', () => loadWeek(weekStart));

    source.addEventListener('break-start', (e: MessageEvent) => {
      const { window: w } = JSON.parse(e.data);
      toast(`☕️ Break time — ${w.minutes} minutes`, 'info');
      loadActive();
    });

    source.addEventListener('break-end', () => {
      toast('▶︎ Break over — back to it', 'info');
      loadActive();
    });

    source.addEventListener('goals-changed', () => loadBoot());

    source.addEventListener('streak-frozen', () => {
      toast('❄️ A streak freeze covered yesterday — your run is intact', 'success');
      loadBoot();
    });

    source.addEventListener('session-finished', (e: MessageEvent) => {
      const { session } = JSON.parse(e.data);
      toast(`${session.title} — time is up`, 'success');
      loadActive();
    });

    return () => source.close();
  }, [settings, weekStart, loadWeek, loadBoot, loadActive, toast]);

  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }, []);

  /* ------------------------------ actions ------------------------------ */

  async function saveSession(body: any, id?: string) {
    if (id) await api.updateSession(id, body);
    else await api.createSession(body);
    await refreshAll();
    toast(id ? 'Session updated' : 'Added to your week', 'success');
  }

  async function deleteSession(id: string) {
    await api.deleteSession(id);
    await refreshAll();
    toast('Session removed');
  }

  async function completeSession(
    session: StudySession,
    body: { learned: string; resource?: string; confidence?: number; focus_minutes?: number }
  ) {
    const result = await api.completeSession(session.id, body);
    setModal(null);
    setCelebration(result);
    await refreshAll();
  }

  async function startSession(session: StudySession) {
    try {
      await api.startSession(session.id);
      await refreshAll();
      toast(`Started — ${session.title}`, 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  /** Ending stops the clock, then asks what you learned. */
  async function endSession(session: StudySession) {
    try {
      await api.stopSession(session.id);
      await refreshAll();
      setModal({ type: 'complete', session });
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function syncNow() {
    setSyncing(true);
    try {
      await api.syncAll();
      await loadWeek(weekStart);
      toast('Calendars refreshed', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSyncing(false);
    }
  }

  const openNewSession = useCallback(
    (prefill?: Partial<Draft>) => {
      const start = prefill?.start ?? (() => {
        const d = new Date();
        d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
        return d;
      })();
      const end =
        prefill?.end ??
        new Date(start.getTime() + (settings?.defaultSessionMinutes ?? 60) * 60000);
      setModal({
        type: 'session',
        draft: { start, end, title: prefill?.title, subject: prefill?.subject },
      });
    },
    [settings]
  );

  /* --------------------------- keyboard --------------------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing =
        !!el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable);

      // Quick add is reachable from anywhere, even mid-typing. ⌘J is offered
      // alongside ⌘K because some hosts (Chrome's address bar, the Claude
      // desktop app) swallow ⌘K before the page ever sees it.
      if ((e.metaKey || e.ctrlKey) && ['k', 'j'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        setShowShortcuts(false);
        setShowPalette(true);
        return;
      }

      if (e.key === 'Escape') {
        setShowShortcuts(false);
        return;
      }

      // Single-key shortcuts stay out of the way of typing and open dialogs.
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (showPalette || modal || celebration || activeReview) return;

      switch (e.key) {
        // Plain keys, so no browser or host app can intercept them.
        case 'a': case 'A': case '/':
          e.preventDefault();
          setShowPalette(true);
          break;
        case 'n': case 'N':
          e.preventDefault();
          openNewSession();
          break;
        case 't': case 'T':
          e.preventDefault();
          navigate('/');
          setWeekStart(startOfWeek(new Date()));
          break;
        case '[':
          e.preventDefault();
          setWeekStart((w) => addDays(w, -7));
          break;
        case ']':
          e.preventDefault();
          setWeekStart((w) => addDays(w, 7));
          break;
        case '1': navigate('/'); break;
        case '2': navigate('/journal'); break;
        case '3': navigate('/insights'); break;
        case '4': navigate('/settings'); break;
        case 'r': case 'R':
          e.preventDefault();
          syncNow();
          break;
        case '?':
          e.preventDefault();
          setShowShortcuts((s) => !s);
          break;
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 5) return 'Still up';
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  }, []);

  /* ------------------------------ render ------------------------------ */

  if (path === '/widget') return <Widget />;

  if (!settings || !stats) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <div style={{ color: 'var(--text-faint)', fontSize: 13.5 }}>Loading your week…</div>
      </div>
    );
  }

  const isWeek = path === '/';

  return (
    <div className={`app${isWeek ? '' : ' no-aside'}`}>
      <nav className="rail">
        <div className="rail-logo" title="Cadence">
          ◈
        </div>
        {NAV.map(({ path: p, label, Icon }) => (
          <button
            key={p}
            className={`rail-btn${path === p ? ' active' : ''}`}
            onClick={() => navigate(p)}
            aria-label={label}
          >
            <Icon />
            {p === '/' && reviewQueue.length > 0 && <span className="badge-dot" />}
            <span className="tooltip">{label}</span>
          </button>
        ))}
        <div className="rail-spacer" />
        <button
          className="rail-btn"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          aria-label="Toggle theme"
        >
          {theme === 'dark' ? <IconSun /> : <IconMoon />}
          <span className="tooltip">{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
        </button>
      </nav>

      <main className="main">
        {isWeek ? (
          <>
            <header className="topbar">
              <div>
                <h1>
                  {greeting}
                  {settings.displayName && settings.displayName !== 'there'
                    ? `, ${settings.displayName}`
                    : ''}
                </h1>
                <div className="sub">
                  {weekLabel(weekStart)}
                  {stats.currentStreak > 0 && ` · ${stats.currentStreak} day streak`}
                  {reviewQueue.length > 0 &&
                    ` · ${reviewQueue.length} missed session${reviewQueue.length === 1 ? '' : 's'} to review`}
                </div>
              </div>

              <div className="topbar-spacer" />

              {reviewQueue.length > 0 && (
                <button className="btn" onClick={() => setActiveReview(reviewQueue)}>
                  Review misses
                </button>
              )}

              <button
                className="btn small"
                onClick={() => setFindTime({ goal: null })}
                title="Find free time for a piece of work"
              >
                🔍 Find time
              </button>

              <button
                className="icon-btn"
                onClick={() => setShowCopyWeek(true)}
                aria-label="Copy this week forward"
                title="Copy this week forward"
              >
                <IconCopyWeek />
              </button>

              <button
                className={`icon-btn${syncing ? ' spinning' : ''}`}
                onClick={syncNow}
                aria-label="Sync calendars"
                title="Sync calendars"
              >
                <IconRefresh />
              </button>

              <div className="week-nav">
                <button
                  className="icon-btn"
                  onClick={() => setWeekStart(addDays(weekStart, -7))}
                  aria-label="Previous week"
                >
                  <IconChevronLeft />
                </button>
                <button
                  className="btn small ghost"
                  onClick={() => setWeekStart(startOfWeek(new Date()))}
                >
                  Today
                </button>
                <button
                  className="icon-btn"
                  onClick={() => setWeekStart(addDays(weekStart, 7))}
                  aria-label="Next week"
                >
                  <IconChevronRight />
                </button>
              </div>

              <button
                className="kbd-hint"
                onClick={() => setShowPalette(true)}
                title="Quick add — press A (or / or ⌘K) and type a session in one line"
              >
                <kbd>A</kbd> Quick add
              </button>

              <button className="btn primary" onClick={() => openNewSession()}>
                <IconPlus /> New session
              </button>
            </header>

            {active.session && (
              <FocusBar
                session={active.session}
                onBreak={active.onBreak}
                nextBreak={active.nextBreak}
                onEnd={() => endSession(active.session!)}
                onOpen={() => setModal({ type: 'session', session: active.session! })}
              />
            )}

            <QuickAddBar
              onAdded={async (session) => {
                await refreshAll();
                setWeekStart(startOfWeek(new Date(session.start_at)));
                toast(`Added — ${session.title}`, 'success');
              }}
              onError={(message) => toast(message, 'error')}
            />

            <WeekGrid
              weekStart={weekStart}
              sessions={sessions}
              events={events}
              settings={settings}
              onCreate={(start, end) => setModal({ type: 'session', draft: { start, end } })}
              onOpenSession={(session) => setModal({ type: 'session', session })}
            />
          </>
        ) : (
          <>
            <header className="topbar">
              <div>
                <h1>{NAV.find((n) => n.path === path)?.label ?? 'Cadence'}</h1>
                <div className="sub">
                  {path === '/journal' && 'What you have learned, session by session'}
                  {path === '/insights' && 'Patterns, consistency, and everything you have unlocked'}
                  {path === '/settings' && 'Calendars, reminders, and the shape of your week'}
                </div>
              </div>
              <div className="topbar-spacer" />
              <button className="btn ghost" onClick={() => navigate('/')}>
                Back to week
              </button>
            </header>

            <div className="scroll-area">
              {path === '/journal' && <Journal />}
              {path === '/insights' && <Insights stats={stats} rewards={rewards} />}
              {path === '/settings' && (
                <SettingsPage
                  settings={settings}
                  onSettingsChange={(next) => {
                    setSettings(next);
                    loadWeek(weekStart);
                  }}
                  toast={toast}
                />
              )}
            </div>
          </>
        )}
      </main>

      {isWeek && (
        <Aside
          stats={stats}
          sessions={sessions}
          upcoming={upcoming}
          settings={settings}
          onOpenSession={(s) => setModal({ type: 'session', session: s })}
          onComplete={(s) => setModal({ type: 'complete', session: s })}
          onStart={startSession}
          onNew={() => openNewSession()}
          goals={goals}
          onOpenGoal={(goal) => setGoalModal({ goal })}
          onFindTime={(goal) => setFindTime({ goal })}
        />
      )}

      {showPalette && (
        <QuickAdd
          onClose={() => setShowPalette(false)}
          onAdded={async (session) => {
            await refreshAll();
            setWeekStart(startOfWeek(new Date(session.start_at)));
            toast(`Added — ${session.title}`, 'success');
          }}
          onOpenFull={async (text) => {
            setShowPalette(false);
            try {
              const { preview } = await api.quickAdd(text, true);
              if (preview) {
                openNewSession({
                  start: new Date(preview.start_at),
                  end: new Date(preview.end_at),
                  title: preview.title,
                  subject: preview.subject ?? undefined,
                });
                return;
              }
            } catch {
              /* fall through to a blank form */
            }
            openNewSession();
          }}
        />
      )}

      {findTime && (
        <FindTimeModal
          settings={settings}
          goals={goals}
          presetGoal={findTime.goal}
          onClose={() => setFindTime(null)}
          onScheduled={async (count) => {
            await refreshAll();
            toast(`Scheduled ${count} block${count === 1 ? '' : 's'}`, 'success');
          }}
        />
      )}

      {goalModal && (
        <GoalModal
          settings={settings}
          goal={goalModal.goal}
          onClose={() => setGoalModal(null)}
          onSaved={async (goal, isNew) => {
            await refreshAll();
            toast(isNew ? `Deadline added — ${goal.title}` : 'Deadline updated', 'success');
            // A brand-new deadline with hours attached is exactly the moment to
            // offer to fill them in.
            if (isNew && goal.target_minutes) setFindTime({ goal });
          }}
          onDeleted={async () => {
            await refreshAll();
            toast('Deadline removed');
          }}
        />
      )}

      {showCopyWeek && (
        <CopyWeekModal
          weekStart={weekStart}
          sessions={sessions}
          onClose={() => setShowCopyWeek(false)}
          onDone={async (created, skipped, weeks) => {
            await refreshAll();
            const span = weeks === 1 ? 'next week' : `the next ${weeks} weeks`;
            toast(
              skipped > 0
                ? `Copied ${created} into ${span} · ${skipped} already there`
                : `Copied ${created} session${created === 1 ? '' : 's'} into ${span}`,
              'success'
            );
          }}
        />
      )}

      {showShortcuts && (
        <div className="overlay" onMouseDown={() => setShowShortcuts(false)}>
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="modal-icon accent">⌨️</div>
              <div>
                <h2>Keyboard shortcuts</h2>
                <div className="sub">Everything you can do without reaching for the mouse.</div>
              </div>
            </div>
            <div className="modal-body">
              <div className="shortcut-grid">
                {SHORTCUTS.map((s) => (
                  <div key={s.label} className="shortcut-row">
                    <span className="lbl">{s.label}</span>
                    <span className="keys">
                      {s.keys.map((k) => (
                        <kbd key={k}>{k}</kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="modal-foot">
              <div className="spacer" />
              <button className="btn primary" onClick={() => setShowShortcuts(false)}>
                Got it
              </button>
            </div>
          </div>
        </div>
      )}

      {modal?.type === 'session' && (
        <SessionModal
          settings={settings}
          session={modal.session}
          draft={modal.draft}
          onSave={saveSession}
          onDelete={deleteSession}
          onComplete={(s) => setModal({ type: 'complete', session: s })}
          onStart={startSession}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === 'complete' && (
        <CompleteModal
          session={modal.session}
          onSubmit={(body) => completeSession(modal.session, body)}
          onClose={() => setModal(null)}
        />
      )}

      {activeReview && activeReview.length > 0 && (
        <ReviewModal
          sessions={activeReview}
          onFinished={async () => {
            setActiveReview(null);
            await refreshAll();
            toast('Caught up — back on track', 'success');
          }}
        />
      )}

      {celebration && (
        <Celebration result={celebration} onClose={() => setCelebration(null)} />
      )}

      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <span className="ico">
              {t.kind === 'success' ? '✓' : t.kind === 'error' ? '⚠️' : '•'}
            </span>
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
