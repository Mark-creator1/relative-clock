import { createDefaults, validateData, type AppData } from '../core/model';
export type Stamp = [number, string];
type Register<T> = { stamp: Stamp; value: T };
type Day = Pick<AppData['day'], 'id' | 'wakeAt' | 'startMinutes'> & Pick<AppData, 'wakeHistory'>;
export interface SyncDocument {
  version: 1;
  clock: number;
  day: Register<Day>;
  schedule: Register<Pick<AppData, 'tasks' | 'rest'>>;
  start: Register<number>;
  templates: Register<AppData['templates']>;
  checks: Record<string, Register<boolean>>;
  celebrated: boolean;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const key = (day: string, task: string) => JSON.stringify([day, task]);
const dayOf = (data: AppData): Day => ({ id: data.day.id, wakeAt: data.day.wakeAt, startMinutes: data.day.startMinutes, wakeHistory: data.wakeHistory });
export function compare(a: Stamp, b: Stamp) { return a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0); }
const winner = <T>(a: Register<T>, b: Register<T>) => compare(a.stamp, b.stamp) >= 0 ? a : b;
export function canonical(doc: SyncDocument): string {
  return JSON.stringify({ ...doc, checks: Object.fromEntries(Object.entries(doc.checks).sort(([a], [b]) => a.localeCompare(b))) });
}
export function fromData(data: AppData, actor: string): SyncDocument {
  const stamp: Stamp = [1, actor], reg = <T>(value: T): Register<T> => ({ stamp, value });
  return { version: 1, clock: 1, day: reg(dayOf(data)), schedule: reg({ tasks: data.tasks, rest: data.rest }), start: reg(data.settings.personalStartMinutes), templates: reg(data.templates),
    checks: Object.fromEntries(data.day.completedTaskIds.map(id => [key(data.day.id, id), reg(true)])), celebrated: data.day.celebrated };
}
export function applyDocument(data: AppData, doc: SyncDocument): AppData {
  return validateData({ ...data, ...doc.schedule.value, templates: doc.templates.value, wakeHistory: doc.day.value.wakeHistory, settings: { ...data.settings, personalStartMinutes: doc.start.value },
    day: { ...doc.day.value, completedTaskIds: doc.schedule.value.tasks.filter(t => doc.checks[key(doc.day.value.id, t.id)]?.value).map(t => t.id), celebrated: doc.celebrated } });
}
export function editDocument(doc: SyncDocument, before: AppData, after: AppData, actor: string): SyncDocument {
  const next = structuredClone(doc);
  const counter = doc.clock + 1;
  const reg = <T>(value: T): Register<T> => ({ stamp: [counter, actor], value });
  if (!same(dayOf(before), dayOf(after))) next.day = reg(dayOf(after));
  if (!same([before.tasks, before.rest], [after.tasks, after.rest])) next.schedule = reg({ tasks: after.tasks, rest: after.rest });
  if (before.settings.personalStartMinutes !== after.settings.personalStartMinutes) next.start = reg(after.settings.personalStartMinutes);
  if (!same(before.templates, after.templates)) next.templates = reg(after.templates);
  if (before.day.id !== after.day.id) { next.checks = {}; next.celebrated = after.day.celebrated; }
  for (const task of after.tasks) {
    const added = !before.tasks.some(previous => previous.id === task.id);
    const previous = before.day.id === after.day.id && before.day.completedTaskIds.includes(task.id);
    const completed = after.day.completedTaskIds.includes(task.id);
    if (added || previous !== completed) next.checks[key(after.day.id, task.id)] = reg(completed);
  }
  next.celebrated ||= after.day.celebrated;
  if (!same(next, doc)) next.clock = counter;
  return compact(next);
}
function compact(doc: SyncDocument): SyncDocument {
  const keys = new Set(doc.schedule.value.tasks.map(t => key(doc.day.value.id, t.id)));
  doc.checks = Object.fromEntries(Object.entries(doc.checks).filter(([k]) => keys.has(k)));
  return doc;
}
export function mergeDocuments(a: SyncDocument, b: SyncDocument): SyncDocument {
  const day = winner(a.day, b.day), sameDay = a.day.value.id === b.day.value.id;
  const checks: SyncDocument['checks'] = {};
  for (const k of new Set([...Object.keys(a.checks), ...Object.keys(b.checks)])) checks[k] = a.checks[k] && b.checks[k] ? winner(a.checks[k], b.checks[k]) : a.checks[k] || b.checks[k];
  return compact({ version: 1, clock: Math.max(a.clock, b.clock), day, schedule: winner(a.schedule, b.schedule), start: winner(a.start, b.start), templates: winner(a.templates, b.templates), checks,
    celebrated: sameDay ? a.celebrated || b.celebrated : (day === a.day ? a.celebrated : b.celebrated) });
}
export function parseDocument(input: unknown): SyncDocument {
  const doc = input as SyncDocument;
  if (!doc || doc.version !== 1 || typeof doc.celebrated !== 'boolean' || !doc.checks || Array.isArray(doc.checks) || Object.keys(doc.checks).length > 200) throw new Error('同步数据格式不兼容，请先更新应用。');
  const registers = [doc.day, doc.schedule, doc.start, doc.templates, ...Object.values(doc.checks)];
  for (const r of registers) if (!r || !Array.isArray(r.stamp) || r.stamp.length !== 2 || !Number.isSafeInteger(r.stamp[0]) || r.stamp[0] < 1 || r.stamp[0] > Number.MAX_SAFE_INTEGER - 1000 || typeof r.stamp[1] !== 'string' || !/^[\w-]{1,80}$/.test(r.stamp[1])) throw new Error('同步记录损坏，已保留本机数据。');
  for (const r of Object.values(doc.checks)) if (typeof r.value !== 'boolean') throw new Error('同步勾选记录损坏。');
  if (!Number.isSafeInteger(doc.clock) || doc.clock < Math.max(...registers.map(r => r.stamp[0])) || doc.clock > Number.MAX_SAFE_INTEGER - 1000) throw new Error('同步逻辑版本不合法。');
  applyDocument(createDefaults(), doc);
  return compact(structuredClone(doc));
}
