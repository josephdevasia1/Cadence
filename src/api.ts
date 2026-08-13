export type SessionStatus = 'planned' | 'active' | 'done' | 'missed' | 'skipped';
export type Priority = 'low' | 'normal' | 'high';

export interface BreakWindow {
  index: number;
  start_at: string;
  end_at: string;
  minutes: number;
}

export interface Reflection {
  id: string;
  session_id: string;
  learned: string;
  resource: string | null;
  confidence: number | null;
  focus_minutes: number | null;
  created_at: string;
}

export interface Miss {
  id: string;
  session_id: string;
  category: string | null;
  reason: string | null;
  did_instead: string | null;
  makeup_session_id: string | null;
}

export interface StudySession {
  id: string;
  title: string;
  subject: string | null;
  goal: string | null;
  notes: string | null;
  start_at: string;
  end_at: string;
  status: SessionStatus;
  color: string | null;
  reminder_minutes: number;
  completed_at: string | null;
  is_makeup: number;
  makeup_for: string | null;
  series_id: string | null;
  priority: Priority;
  break_minutes: number | null;
  break_every_minutes: number | null;
  started_at: string | null;
  ended_at: string | null;
  reflection?: Reflection | null;
  miss?: Miss | null;
  breaks?: BreakWindow[];
  breakSummary?: string | null;
}

export interface ExternalEvent {
  id: string;
  feed_id: string;
  title: string;
  location: string | null;
  start_at: string;
  end_at: string;
  all_day: number;
  organizer: string | null;
  feed_label: string;
  feed_color: string;
  feed_account: string;
}

export interface GoalProgress {
  doneMinutes: number;
  plannedMinutes: number;
  targetMinutes: number | null;
  remainingMinutes: number | null;
  requiredPerDay: number | null;
  coverage: number | null;
  behind: boolean;
  daysLeft: number;
  overdue: boolean;
  percent: number | null;
}

export interface Goal {
  id: string;
  title: string;
  subject: string | null;
  color: string | null;
  due_at: string;
  target_minutes: number | null;
  notes: string | null;
  status: 'open' | 'done' | 'archived';
  progress: GoalProgress;
  statusLine?: string;
}

export interface PlanSlot {
  start_at: string;
  end_at: string;
  minutes: number;
  rationale: string;
}

export interface PlanResult {
  slots: PlanSlot[];
  scheduledMinutes: number;
  shortfallMinutes: number;
  blockMinutes: number;
  reason: 'ok' | 'partial' | 'no-space' | 'past';
}

export interface FreezeState {
  earned: number;
  used: number;
  available: number;
  dates: string[];
}

export interface Stats {
  currentStreak: number;
  longestStreak: number;
  studiedToday: boolean;
  totalSessions: number;
  totalMinutes: number;
  totalReflections: number;
  missedCount: number;
  makeupsCompleted: number;
  xp: number;
  level: number;
  intoLevel: number;
  levelSpan: number;
  toNext: number;
  completionRate: number;
  studiedDays: string[];
  freezes: FreezeState;
}

export interface Reward {
  key: string;
  title: string;
  description: string;
  icon: string;
  tier: 'bronze' | 'silver' | 'gold' | 'legendary';
  unlocked_at: string | null;
}

export interface Feed {
  id: string;
  label: string;
  kind: 'ics' | 'graph';
  url: string;
  account: 'work' | 'student' | 'personal';
  color: string;
  enabled: number;
  last_synced_at: string | null;
  last_error: string | null;
  event_count: number;
}

export interface Settings {
  displayName: string;
  dayStartHour: number;
  dayEndHour: number;
  defaultReminderMinutes: number;
  defaultSessionMinutes: number;
  weeklyGoalSessions: number;
  nativeNotifications: boolean;
  missGraceMinutes: number;
  subjects: { name: string; color: string }[];
}

export interface CompletionResult {
  session: StudySession;
  xpGained: number;
  leveledUp: boolean;
  streakExtended: boolean;
  unlocked: Reward[];
  treat: string;
  stats: Stats;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const text = await res.text();
  const payload = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(payload.error ?? `Request failed (${res.status})`);
  return payload as T;
}

export const api = {
  bootstrap: () =>
    request<{
      settings: Settings;
      stats: Stats;
      rewards: Reward[];
      pendingReviews: StudySession[];
      upcoming: StudySession[];
      feeds: Feed[];
      graphConfigured: boolean;
    }>('/api/bootstrap'),

  week: (start: string, end: string) =>
    request<{ sessions: StudySession[]; events: ExternalEvent[] }>(
      `/api/week?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`
    ),

  /** One-line capture. `preview` parses without saving, for the command palette. */
  quickAdd: (text: string, preview = false) =>
    request<{
      preview?: {
        title: string;
        subject: string | null;
        color: string | null;
        start_at: string;
        end_at: string;
        matched: Record<string, string>;
      };
      session?: StudySession;
    }>('/api/quick-add', {
      method: 'POST',
      body: JSON.stringify({ text, preview }),
    }),

  createSession: (body: Partial<StudySession> & { repeatDays?: number[] }) =>
    request<{ sessions: StudySession[] }>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateSession: (id: string, body: Partial<StudySession>) =>
    request<{ session: StudySession }>(`/api/sessions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteSession: (id: string) =>
    request<{ ok: boolean }>(`/api/sessions/${id}`, { method: 'DELETE' }),

  goals: () => request<{ goals: Goal[] }>('/api/goals'),

  createGoal: (body: {
    title: string;
    due_at: string;
    target_minutes?: number | null;
    subject?: string | null;
    color?: string | null;
  }) => request<{ goal: Goal }>('/api/goals', { method: 'POST', body: JSON.stringify(body) }),

  updateGoal: (id: string, body: Partial<Goal>) =>
    request<{ goal: Goal }>(`/api/goals/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),

  deleteGoal: (id: string) =>
    request<{ ok: boolean }>(`/api/goals/${id}`, { method: 'DELETE' }),

  /** Propose blocks without saving anything. */
  planSuggest: (body: {
    totalMinutes: number;
    before?: string;
    sessionMinutes?: number;
    maxPerDay?: number;
    goalId?: string;
  }) => request<PlanResult>('/api/plan/suggest', { method: 'POST', body: JSON.stringify(body) }),

  planCommit: (body: {
    slots: { start_at: string; end_at: string }[];
    title: string;
    subject?: string | null;
    color?: string | null;
    goalId?: string | null;
  }) =>
    request<{ created: number }>('/api/plan/commit', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  /** Replicate chosen sessions forward by whole weeks. */
  copyWeek: (sessionIds: string[], weeks: number) =>
    request<{ created: number; skipped: number; weeks: number }>('/api/weeks/copy', {
      method: 'POST',
      body: JSON.stringify({ sessionIds, weeks }),
    }),

  startSession: (id: string) =>
    request<{ session: StudySession }>(`/api/sessions/${id}/start`, { method: 'POST' }),

  stopSession: (id: string) =>
    request<{ session: StudySession }>(`/api/sessions/${id}/stop`, { method: 'POST' }),

  /** Whatever is running right now, plus its break state. */
  active: () =>
    request<{
      session: StudySession | null;
      onBreak?: BreakWindow | null;
      nextBreak?: BreakWindow | null;
    }>('/api/active'),

  completeSession: (
    id: string,
    body: { learned: string; resource?: string; confidence?: number; focus_minutes?: number }
  ) =>
    request<CompletionResult>(`/api/sessions/${id}/complete`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  recordMiss: (
    id: string,
    body: { category?: string; reason?: string; did_instead?: string }
  ) =>
    request<{ session: StudySession }>(`/api/sessions/${id}/miss`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  makeupSuggestions: (id: string) =>
    request<{ suggestions: { start_at: string; end_at: string; rationale: string }[] }>(
      `/api/sessions/${id}/makeup-suggestions`
    ),

  scheduleMakeup: (id: string, body: { start_at: string; end_at: string }) =>
    request<{ session: StudySession }>(`/api/sessions/${id}/makeup`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  pendingReviews: () => request<{ sessions: StudySession[] }>('/api/pending-reviews'),
  stats: () => request<Stats>('/api/stats'),
  rewards: () => request<{ rewards: Reward[] }>('/api/rewards'),
  heatmap: () =>
    request<{ days: { date: string; done: number; missed: number; minutes: number }[] }>(
      '/api/heatmap'
    ),
  journal: () =>
    request<{
      entries: (Reflection & {
        title: string;
        subject: string | null;
        start_at: string;
        end_at: string;
        is_makeup: number;
      })[];
    }>('/api/journal'),
  insights: () =>
    request<{
      bySubject: { subject: string; sessions: number; minutes: number }[];
      missReasons: { category: string; count: number }[];
      byWeekday: { weekday: number; done: number; missed: number }[];
      timeOfDay: {
        key: string;
        label: string;
        done: number;
        missed: number;
        total: number;
        rate: number | null;
      }[];
      insight: { text: string; best: string; worst: string } | null;
    }>('/api/insights'),

  feeds: () => request<{ feeds: Feed[]; graphConfigured: boolean }>('/api/feeds'),
  addFeed: (body: { label: string; url: string; account: string }) =>
    request<{ feed: Feed; result: { ok: boolean; error?: string; count?: number } }>(
      '/api/feeds',
      { method: 'POST', body: JSON.stringify(body) }
    ),
  updateFeed: (id: string, body: Partial<Feed>) =>
    request<{ feed: Feed }>(`/api/feeds/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteFeed: (id: string) => request<{ ok: boolean }>(`/api/feeds/${id}`, { method: 'DELETE' }),
  syncFeed: (id: string) => request<{ feed: Feed }>(`/api/feeds/${id}/sync`, { method: 'POST' }),
  syncAll: () => request<{ feeds: Feed[] }>('/api/feeds/sync-all', { method: 'POST' }),

  graphConnect: (account: string) =>
    request<{ url: string }>(`/api/graph/connect?account=${account}`),

  settings: () => request<Settings>('/api/settings'),
  saveSettings: (body: Partial<Settings>) =>
    request<Settings>('/api/settings', { method: 'PUT', body: JSON.stringify(body) }),
  testNotification: () => request<{ ok: boolean }>('/api/test-notification', { method: 'POST' }),
};
