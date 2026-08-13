import { useEffect, useMemo, useRef, useState } from 'react';
import type { ExternalEvent, Settings, StudySession } from '../api';
import {
  DAY_NAMES,
  addDays,
  durationMinutes,
  fmtTimeShort,
  isSameDay,
  isToday,
  minutesIntoDay,
} from '../lib/time';

const PX_PER_MIN = 1.15;
const SNAP = 15;

interface Props {
  weekStart: Date;
  sessions: StudySession[];
  events: ExternalEvent[];
  settings: Settings;
  onCreate: (start: Date, end: Date) => void;
  onOpenSession: (session: StudySession) => void;
}

type Positioned = {
  key: string;
  kind: 'session' | 'external';
  session?: StudySession;
  event?: ExternalEvent;
  top: number;
  height: number;
  lane: number;
  lanes: number;
};

/** Pack overlapping blocks into side-by-side lanes so nothing hides behind anything else. */
function assignLanes<T extends { start: number; end: number }>(items: T[]) {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const laneEnds: number[] = [];
  const placed = sorted.map((item) => {
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(item.end);
    } else {
      laneEnds[lane] = item.end;
    }
    return { item, lane };
  });

  // Anything that overlaps shares the same lane count, so widths line up.
  return placed.map(({ item, lane }) => {
    const overlapping = placed.filter(
      (o) => o.item.start < item.end && o.item.end > item.start
    );
    const lanes = Math.max(...overlapping.map((o) => o.lane)) + 1;
    return { item, lane, lanes };
  });
}

export default function WeekGrid({
  weekStart,
  sessions,
  events,
  settings,
  onCreate,
  onOpenSession,
}: Props) {
  const dayStart = settings.dayStartHour;
  const dayEnd = settings.dayEndHour;
  const totalMinutes = (dayEnd - dayStart) * 60;
  const gridHeight = totalMinutes * PX_PER_MIN;

  const [nowMinutes, setNowMinutes] = useState(() => minutesIntoDay(new Date()));
  const [drag, setDrag] = useState<{ day: number; from: number; to: number } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const columnsRef = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const id = setInterval(() => setNowMinutes(minutesIntoDay(new Date())), 60000);
    return () => clearInterval(id);
  }, []);

  // Open the grid near the current hour rather than at 7am.
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const target = (nowMinutes - dayStart * 60 - 120) * PX_PER_MIN;
    body.scrollTop = Math.max(0, target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart]
  );

  const perDay = useMemo(() => {
    return days.map((day) => {
      const daySessions = sessions.filter((s) => isSameDay(new Date(s.start_at), day));
      const dayEvents = events.filter(
        (e) => !e.all_day && isSameDay(new Date(e.start_at), day)
      );
      const allDay = events.filter((e) => e.all_day && isSameDay(new Date(e.start_at), day));

      const raw = [
        ...daySessions.map((s) => ({
          key: `s-${s.id}`,
          kind: 'session' as const,
          session: s,
          start: minutesIntoDay(s.start_at),
          end: minutesIntoDay(s.start_at) + durationMinutes(s.start_at, s.end_at),
        })),
        ...dayEvents.map((e) => ({
          key: `e-${e.id}`,
          kind: 'external' as const,
          event: e,
          start: minutesIntoDay(e.start_at),
          end: minutesIntoDay(e.start_at) + durationMinutes(e.start_at, e.end_at),
        })),
      ];

      const positioned: Positioned[] = assignLanes(raw).map(({ item, lane, lanes }) => {
        const top = (item.start - dayStart * 60) * PX_PER_MIN;
        const height = (item.end - item.start) * PX_PER_MIN;
        return {
          key: item.key,
          kind: item.kind,
          session: (item as any).session,
          event: (item as any).event,
          top: Math.max(0, top),
          height: Math.max(19, Math.min(height, gridHeight - Math.max(0, top))),
          lane,
          lanes,
        };
      });

      return { day, blocks: positioned, allDay, sessions: daySessions };
    });
  }, [days, sessions, events, dayStart, gridHeight]);

  /* ------------------------- drag to create ------------------------- */

  const minuteFromEvent = (dayIdx: number, clientY: number) => {
    const col = columnsRef.current[dayIdx];
    if (!col) return dayStart * 60;
    const rect = col.getBoundingClientRect();
    const raw = (clientY - rect.top) / PX_PER_MIN + dayStart * 60;
    return Math.max(dayStart * 60, Math.min(dayEnd * 60, Math.round(raw / SNAP) * SNAP));
  };

  const beginDrag = (dayIdx: number) => (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('.block')) return;
    const from = minuteFromEvent(dayIdx, e.clientY);
    setDrag({ day: dayIdx, from, to: from + settings.defaultSessionMinutes });

    const move = (ev: MouseEvent) => {
      const to = minuteFromEvent(dayIdx, ev.clientY);
      setDrag((d) => (d ? { ...d, to } : d));
    };

    const up = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      const to = minuteFromEvent(dayIdx, ev.clientY);
      const startMin = Math.min(from, to);
      // A plain click means "start here" at the default length.
      const endMin = Math.abs(to - from) < SNAP ? startMin + settings.defaultSessionMinutes : Math.max(from, to);

      const day = days[dayIdx];
      const startDate = new Date(day);
      startDate.setHours(0, startMin, 0, 0);
      const endDate = new Date(day);
      endDate.setHours(0, Math.min(endMin, dayEnd * 60), 0, 0);

      setDrag(null);
      onCreate(startDate, endDate);
    };

    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const hours = Array.from({ length: dayEnd - dayStart + 1 }, (_, i) => dayStart + i);

  return (
    <div className="week-wrap">
      <div className="week-head">
        <div className="corner" />
        {perDay.map(({ day, sessions: ds, allDay }, i) => {
          const done = ds.filter((s) => s.status === 'done').length;
          return (
            <div key={i} className={`day-head${isToday(day) ? ' today' : ''}`}>
              <div className="dow">{DAY_NAMES[i]}</div>
              <div className="dnum num">{day.getDate()}</div>
              <div className="dmeta">
                {ds.length > 0 && (
                  <span className={done === ds.length ? 'ok' : ''}>
                    {done}/{ds.length} done
                  </span>
                )}
                {allDay.length > 0 && ds.length === 0 && (
                  <span title={allDay.map((e) => e.title).join(', ')}>
                    {allDay.length} all-day
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="week-body" ref={bodyRef}>
        <div className="week-grid" style={{ height: gridHeight }}>
          <div className="time-gutter" style={{ height: gridHeight }}>
            {hours.map((h) => (
              <div
                key={h}
                className="time-label num"
                style={{ top: (h - dayStart) * 60 * PX_PER_MIN }}
              >
                {h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`}
              </div>
            ))}
          </div>

          {perDay.map(({ day, blocks }, dayIdx) => {
            const weekend = day.getDay() === 0 || day.getDay() === 6;
            const showNow = isToday(day) && nowMinutes >= dayStart * 60 && nowMinutes <= dayEnd * 60;

            return (
              <div
                key={dayIdx}
                ref={(el) => { columnsRef.current[dayIdx] = el; }}
                className={`day-col${isToday(day) ? ' is-today' : ''}${weekend ? ' weekend' : ''}`}
                style={{ height: gridHeight }}
                onMouseDown={beginDrag(dayIdx)}
              >
                {hours.map((h) => (
                  <div key={h} className="hour-line" style={{ top: (h - dayStart) * 60 * PX_PER_MIN }} />
                ))}
                {hours.slice(0, -1).map((h) => (
                  <div
                    key={`${h}h`}
                    className="hour-line half"
                    style={{ top: (h - dayStart + 0.5) * 60 * PX_PER_MIN }}
                  />
                ))}

                {showNow && (
                  <div
                    className="now-line"
                    style={{ top: (nowMinutes - dayStart * 60) * PX_PER_MIN }}
                  />
                )}

                {blocks.map((b) => {
                  const widthPct = 100 / b.lanes;
                  const style: React.CSSProperties = {
                    top: b.top,
                    height: b.height,
                    left: `calc(${b.lane * widthPct}% + 4px)`,
                    width: `calc(${widthPct}% - 8px)`,
                    right: 'auto',
                  };

                  if (b.kind === 'external' && b.event) {
                    return (
                      <div
                        key={b.key}
                        className="block external"
                        style={{ ...style, ['--block-color' as any]: b.event.feed_color }}
                        title={`${b.event.title}\n${fmtTimeShort(b.event.start_at)} – ${fmtTimeShort(b.event.end_at)}${b.event.location ? `\n${b.event.location}` : ''}\n${b.event.feed_label}`}
                      >
                        <div className={b.height < 36 ? 'b-title' : 'b-time'}>
                          {b.height < 36 ? b.event.title : `${fmtTimeShort(b.event.start_at)}`}
                        </div>
                        {b.height >= 36 && <div className="b-title">{b.event.title}</div>}
                      </div>
                    );
                  }

                  const s = b.session!;
                  const color =
                    s.color ||
                    settings.subjects.find((x) => x.name === s.subject)?.color ||
                    'var(--accent)';

                  return (
                    <div
                      key={b.key}
                      className={`block session ${s.status}${s.is_makeup ? ' makeup' : ''}${b.height < 34 ? ' compact' : ''}${b.lanes > 1 ? ' narrow' : ''}${s.priority === 'high' ? ' mandatory' : ''}`}
                      style={{ ...style, ['--block-color' as any]: color }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenSession(s);
                      }}
                      title={`${s.title}${s.goal ? ` — ${s.goal}` : ''}`}
                    >
                      {b.height >= 34 && (
                        <div className="b-time num">
                          {b.lanes > 1
                            ? fmtTimeShort(s.start_at)
                            : `${fmtTimeShort(s.start_at)} – ${fmtTimeShort(s.end_at)}`}
                        </div>
                      )}
                      <div className="b-title">
                        {s.priority === 'high' && <span className="b-prio">!</span>}
                        {s.title}
                      </div>
                      {b.height > 88 && s.goal && <div className="b-goal">{s.goal}</div>}
                      {Boolean(s.break_minutes) && b.height >= 34 && (
                        <span className="b-breaks" title={s.breakSummary ?? 'Includes breaks'}>
                          ☕️ {s.break_every_minutes ? `/${s.break_every_minutes}m` : ''}
                        </span>
                      )}
                      {s.status === 'done' && <span className="b-flag">✓</span>}
                      {s.status === 'active' && <span className="b-flag">▶</span>}
                      {s.status === 'missed' && <span className="b-flag">!</span>}
                      {Boolean(s.is_makeup) && s.status === 'planned' && (
                        <span className="b-flag">🔄</span>
                      )}
                    </div>
                  );
                })}

                {drag && drag.day === dayIdx && (
                  <div
                    className="drag-ghost"
                    style={{
                      top: (Math.min(drag.from, drag.to) - dayStart * 60) * PX_PER_MIN,
                      height: Math.max(
                        18,
                        (Math.abs(drag.to - drag.from) || settings.defaultSessionMinutes) * PX_PER_MIN
                      ),
                    }}
                  >
                    {Math.abs(drag.to - drag.from) >= SNAP
                      ? `${Math.abs(drag.to - drag.from)} min`
                      : 'New session'}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
