/** Week starts Monday — it reads better for a study week than a Sunday split. */
export function startOfWeek(date: Date): Date {
  const d = new Date(date);
  const offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export const isSameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

export const isToday = (d: Date) => isSameDay(d, new Date());

export const fmtTime = (value: string | Date) =>
  new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export const fmtTimeShort = (value: string | Date) => {
  const d = new Date(value);
  return d.getMinutes() === 0
    ? d.toLocaleTimeString([], { hour: 'numeric' })
    : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

export const fmtDayLong = (value: string | Date) =>
  new Date(value).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });

export const fmtDayShort = (value: string | Date) =>
  new Date(value).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });

export function relativeDay(value: string | Date): string {
  const d = startOfDay(new Date(value));
  const today = startOfDay(new Date());
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff < 7) return new Date(value).toLocaleDateString([], { weekday: 'long' });
  if (diff < -1 && diff > -7) return `${Math.abs(diff)} days ago`;
  return new Date(value).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/** Minutes from local midnight — the unit the week grid positions everything in. */
export const minutesIntoDay = (value: string | Date) => {
  const d = new Date(value);
  return d.getHours() * 60 + d.getMinutes();
};

export const durationMinutes = (start: string | Date, end: string | Date) =>
  Math.max(0, (new Date(end).getTime() - new Date(start).getTime()) / 60000);

export function fmtDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/** `2026-08-12T14:30` for datetime-local inputs, in local time. */
export function toLocalInput(value: string | Date): string {
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const fromLocalInput = (value: string) => new Date(value).toISOString();

export function weekLabel(weekStart: Date): string {
  const end = addDays(weekStart, 6);
  const sameMonth = weekStart.getMonth() === end.getMonth();
  const left = weekStart.toLocaleDateString([], { month: 'short', day: 'numeric' });
  const right = end.toLocaleDateString([],
    sameMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' });
  return `${left} – ${right}`;
}

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** JS getDay() index for each column, Monday-first. */
export const DAY_INDEX = [1, 2, 3, 4, 5, 6, 0];
