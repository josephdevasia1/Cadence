import { db } from './db.js';

/**
 * Deadlines, and the arithmetic that turns one into a plan.
 *
 * The useful question is never "when is it due" — it is "am I doing enough per
 * day to get there". So every goal reports the pace it now requires, compared
 * with the pace you have actually been managing.
 */

const MS_DAY = 86400000;

export function goalProgress(goal) {
  const logged =
    db
      .prepare(
        `SELECT COALESCE(SUM((julianday(end_at) - julianday(start_at)) * 1440), 0) AS m
           FROM sessions WHERE goal_id = ? AND status = 'done'`
      )
      .get(goal.id).m ?? 0;

  const planned =
    db
      .prepare(
        `SELECT COALESCE(SUM((julianday(end_at) - julianday(start_at)) * 1440), 0) AS m
           FROM sessions WHERE goal_id = ? AND status IN ('planned','active')`
      )
      .get(goal.id).m ?? 0;

  const doneMinutes = Math.round(logged);
  const plannedMinutes = Math.round(planned);
  const target = goal.target_minutes ?? null;

  const now = new Date();
  const due = new Date(goal.due_at);
  const msLeft = due - now;
  const daysLeft = Math.max(0, Math.ceil(msLeft / MS_DAY));
  const overdue = msLeft < 0 && goal.status === 'open';

  let remainingMinutes = null;
  let requiredPerDay = null;
  let coverage = null;
  let behind = false;

  if (target) {
    remainingMinutes = Math.max(0, target - doneMinutes);
    // Spread over the days you have left; the last day still counts as one.
    requiredPerDay = daysLeft > 0 ? Math.ceil(remainingMinutes / daysLeft) : remainingMinutes;
    // How much of what is left you have actually put in the diary.
    coverage = remainingMinutes > 0
      ? Math.min(1, plannedMinutes / remainingMinutes)
      : 1;
    behind = remainingMinutes > 0 && plannedMinutes < remainingMinutes;
  }

  return {
    doneMinutes,
    plannedMinutes,
    targetMinutes: target,
    remainingMinutes,
    requiredPerDay,
    coverage,
    behind,
    daysLeft,
    overdue,
    percent: target ? Math.min(100, Math.round((doneMinutes / target) * 100)) : null,
  };
}

export function listGoals({ includeArchived = false } = {}) {
  const rows = db
    .prepare(
      `SELECT * FROM goals
        WHERE (? = 1 OR status != 'archived')
        ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, due_at`
    )
    .all(includeArchived ? 1 : 0);

  return rows.map((goal) => ({ ...goal, progress: goalProgress(goal) }));
}

export function goalById(id) {
  const goal = db.prepare('SELECT * FROM goals WHERE id = ?').get(id);
  if (!goal) return null;
  return { ...goal, progress: goalProgress(goal) };
}

/** A short, honest status line for the UI. */
export function goalStatusLine(goal, progress = goalProgress(goal)) {
  if (goal.status === 'done') return 'Finished.';
  if (progress.overdue) return 'Past its deadline.';

  const days = progress.daysLeft;
  const when = days === 0 ? 'due today' : days === 1 ? 'due tomorrow' : `${days} days left`;

  if (!progress.targetMinutes) return when.charAt(0).toUpperCase() + when.slice(1);

  if (progress.remainingMinutes === 0) return `All ${fmtHours(progress.targetMinutes)} done.`;

  const perDay = fmtHours(progress.requiredPerDay);
  if (progress.behind) {
    const gap = progress.remainingMinutes - progress.plannedMinutes;
    return `${when} · ${perDay}/day needed · ${fmtHours(gap)} still unscheduled`;
  }
  return `${when} · ${perDay}/day needed · fully scheduled`;
}

function fmtHours(minutes) {
  if (minutes == null) return '—';
  const hours = minutes / 60;
  if (hours >= 1) return `${Number(hours.toFixed(hours % 1 === 0 ? 0 : 1))}h`;
  return `${Math.round(minutes)}m`;
}
