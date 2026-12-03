import type { ActiveDay, Task } from './model';
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const elapsedMs = (wakeAt: number, now: number) => Math.max(0, now - wakeAt);
export function formatElapsed(ms: number, seconds = true): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, ...(seconds ? [total % 60] : [])].map(n => String(n).padStart(2, '0')).join(':');
}
export function durationText(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60), rest = m % 60;
  return `${h ? `${h}小时` : ''}${rest || !h ? `${rest}分` : ''}`;
}
export const timeText = (at: number) => new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
export const fullDateText = (at: number) => new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }).format(at);
export function calendarDayDistance(at: number, reference: number): number {
  const a = new Date(at), r = new Date(reference);
  return Math.round((Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()) - Date.UTC(r.getFullYear(), r.getMonth(), r.getDate())) / (24 * HOUR));
}
export function realTimeLabel(at: number, reference: number): string {
  const days = calendarDayDistance(at, reference);
  const d = new Date(at), r = new Date(reference);
  const date = days === 0 ? '' : days === 1 ? '次日 ' : days === -1 ? '昨日 ' : `${d.getFullYear() !== r.getFullYear() ? `${d.getFullYear()}年` : ''}${d.getMonth() + 1}月${d.getDate()}日 `;
  return date + timeText(at);
}
export function toLocalInput(at: number): string {
  const d = new Date(at), p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
/** A local wall time can occur twice when daylight saving time ends. */
export function wakeCandidates(value: string): number[] {
  const at = new Date(value).getTime();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Number.isFinite(at) || toLocalInput(at) !== value) return [];
  const candidates = [at];
  for (let offset = 1; offset <= 180; offset++) {
    const candidate = at + offset * MINUTE;
    if (toLocalInput(candidate) === value) candidates.push(candidate);
  }
  return candidates;
}
/** Reject normalized dates, future values and nonexistent local DST times. */
export function parseWakeInput(value: string, now: number, occurrence: 'earlier' | 'later' = 'earlier'): number {
  const candidates = wakeCandidates(value);
  const at = occurrence === 'later' ? candidates.at(-1) : candidates[0];
  if (at === undefined || at > now || at < Date.UTC(2000, 0, 1)) throw new Error('请选择有效的起床日期和时间，不能晚于现在。');
  return at;
}
export interface ScheduleSlot { task: Task; startMs: number; endMs: number; realStart: number; realEnd: number; status: 'past' | 'current' | 'future' }
export function getSchedule(day: ActiveDay, now: number): ScheduleSlot[] {
  const elapsed = elapsedMs(day.wakeAt, now); let cursor = 0;
  return day.tasks.map(task => {
    const startMs = cursor; cursor += task.durationMinutes * MINUTE;
    return { task, startMs, endMs: cursor, realStart: day.wakeAt + startMs, realEnd: day.wakeAt + cursor,
      status: elapsed >= cursor ? 'past' : elapsed >= startMs ? 'current' : 'future' };
  });
}
export function getDayView(day: ActiveDay, now: number) {
  const elapsed = elapsedMs(day.wakeAt, now), schedule = getSchedule(day, now);
  const currentIndex = schedule.findIndex(s => s.status === 'current');
  const current = schedule[currentIndex] ?? null;
  const next = current ? schedule[currentIndex + 1] ?? null : null;
  const budget = (1440 - day.plannedSleepMinutes) * MINUTE;
  const total = schedule.at(-1)?.endMs ?? 0;
  return { elapsed, schedule, current, next, budget, total,
    bedtime: day.wakeAt + budget,
    awakeProgress: Math.min(1, elapsed / budget),
    taskProgress: current ? Math.min(1, (elapsed - current.startMs) / (current.endMs - current.startMs)) : 0,
    remaining: current ? Math.max(0, current.endMs - elapsed) : 0,
    overtime: Math.max(0, elapsed - budget), unplanned: Math.max(0, budget - total), overplanned: Math.max(0, total - budget) };
}
export function hasClockJump(previousWall: number, wall: number, previousMonotonic: number, monotonic: number): boolean {
  return Math.abs((wall - previousWall) - (monotonic - previousMonotonic)) > 120_000;
}
