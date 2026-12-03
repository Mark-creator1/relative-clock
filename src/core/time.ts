import type { PersonalDay, RestPeriod, Task } from './model';
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const mod = (value: number, base = 1440) => ((value % base) + base) % base;
export const elapsedMs = (wakeAt: number, now: number) => Math.max(0, now - wakeAt);
export const formatClock = (minutes: number) => `${String(Math.floor(mod(minutes) / 60)).padStart(2, '0')}:${String(Math.floor(mod(minutes) % 60)).padStart(2, '0')}`;
export function parseClock(value: string): number {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error('请选择有效的 24 小时时间。');
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}
export function personalMinute(day: PersonalDay, now: number): number {
  return mod(day.startMinutes + Math.floor(elapsedMs(day.wakeAt, now) / MINUTE));
}
export const timeText = (at: number) => new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
export const intervalDuration = (period: RestPeriod) => mod(period.endMinute - period.startMinute);
export function containsMinute(period: RestPeriod & { timed?: boolean; enabled?: boolean }, minute: number): boolean {
  if (period.timed === false || period.enabled === false) return false;
  const duration = intervalDuration(period);
  return duration > 0 && mod(minute - period.startMinute) < duration;
}
export function currentTask(tasks: Task[], day: PersonalDay, now: number): Task | null {
  return tasks.find(task => containsMinute(task, personalMinute(day, now))) ?? null;
}
export function rangeLabel(period: RestPeriod & { timed?: boolean; enabled?: boolean }): string {
  if (period.timed === false || period.enabled === false) return '';
  return `${formatClock(period.startMinute)} — ${period.endMinute <= period.startMinute ? '次日 ' : ''}${formatClock(period.endMinute)}`;
}
export function sortTasks(tasks: Task[], anchor: number): Task[] {
  const timed = tasks.filter(task => task.timed !== false).sort((a, b) => mod(a.startMinute - anchor) - mod(b.startMinute - anchor));
  let index = 0;
  return tasks.map(task => task.timed === false ? task : timed[index++]);
}
function segments(period: RestPeriod): [number, number][] {
  if (period.startMinute < period.endMinute) return [[period.startMinute, period.endMinute]];
  return [[period.startMinute, 1440], [0, period.endMinute]].filter(([a, b]) => a < b) as [number, number][];
}
export function validateSchedule(tasks: Task[], rest: RestPeriod & { enabled?: boolean }): void {
  const periods = [...tasks.filter(task => task.timed !== false).map(task => ({ ...task, name: `「${task.name}」` })), ...(rest.enabled === false ? [] : [{ ...rest, name: '计划休息' }])];
  for (const period of periods) {
    if (![period.startMinute, period.endMinute].every(n => Number.isInteger(n) && n >= 0 && n < 1440) || !intervalDuration(period)) throw new Error(`${period.name}的开始和结束时间不能相同，请选择有效时间。`);
  }
  for (let i = 0; i < periods.length; i++) for (let j = i + 1; j < periods.length; j++) {
    if (segments(periods[i]).some(([a, b]) => segments(periods[j]).some(([c, d]) => a < d && c < b))) throw new Error(`${periods[i].name}与${periods[j].name}的时间重叠，请调整。`);
  }
}
/** Swap neighboring tasks while retaining both durations and the gap between them. */
export function moveTask(tasks: Task[], id: string, direction: -1 | 1, anchor: number): Task[] {
  const ordered = sortTasks(tasks, anchor), index = ordered.findIndex(t => t.id === id), other = index + direction;
  if (index < 0 || other < 0 || other >= ordered.length) return ordered;
  const first = Math.min(index, other), a = ordered[first], b = ordered[first + 1];
  if (a.timed === false || b.timed === false) { ordered[first] = b; ordered[first + 1] = a; return ordered; }
  const offsetA = mod(a.startMinute - anchor), offsetB = mod(b.startMinute - anchor);
  const aLength = intervalDuration(a), bLength = intervalDuration(b), gap = offsetB - offsetA - aLength;
  if (gap < 0) throw new Error('请先修正重叠时间，再调整顺序。');
  ordered[first] = { ...b, startMinute: a.startMinute, endMinute: mod(a.startMinute + bLength) };
  ordered[first + 1] = { ...a, startMinute: mod(a.startMinute + bLength + gap), endMinute: b.endMinute };
  return sortTasks(ordered, anchor);
}
export function toLocalInput(at: number): string {
  const d = new Date(at), p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function wakeCandidates(value: string): number[] {
  const at = new Date(value).getTime();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Number.isFinite(at) || toLocalInput(at) !== value) return [];
  const candidates = [at];
  for (let offset = 1; offset <= 180; offset++) if (toLocalInput(at + offset * MINUTE) === value) candidates.push(at + offset * MINUTE);
  return candidates;
}
export function parseWakeInput(value: string, now: number, occurrence: 'earlier' | 'later' = 'earlier'): number {
  const candidates = wakeCandidates(value), at = occurrence === 'later' ? candidates.at(-1) : candidates[0];
  if (at === undefined || at > now || at < Date.UTC(2000, 0, 1)) throw new Error('请选择有效的实际起床时间，不能晚于现在。');
  return at;
}
export function hasClockJump(previousWall: number, wall: number, previousMonotonic: number, monotonic: number): boolean {
  return Math.abs((wall - previousWall) - (monotonic - previousMonotonic)) > 120_000;
}
