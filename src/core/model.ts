import { intervalDuration, mod, validateSchedule } from './time.ts';
export const SCHEMA_VERSION = 3 as const;
export const APP_VERSION = '2.3.0';
export const MAX_BACKUP_BYTES = 8_000_000;
export const STORAGE_KEY = 'relative-clock.state.v2';
export const LEGACY_STORAGE_KEY = 'relative-clock.state';
export const BACKUP_KEY = 'relative-clock.previous.v2';
export const LEGACY_KEY = 'relative-clock.before-v2';
export const CHECKPOINT_KEY = 'relative-clock.last-seen';
export type Theme = 'system' | 'light' | 'dark';
export interface RestPeriod { startMinute: number; endMinute: number }
export interface RestPlan extends RestPeriod { enabled?: boolean }
export interface Task extends RestPeriod { id: string; name: string; timed?: boolean }
export interface Settings { personalStartMinutes: number; theme: Theme; soundEnabled: boolean; hapticsEnabled: boolean }
export interface PersonalDay { id: string; wakeAt: number; startMinutes: number; completedTaskIds: string[]; celebrated: boolean }
// V2 keeps the complete V1 template library for backup/sync without bringing back its editor.
export interface Template { id: string; name: string; tasks: { id: string; name: string; durationMinutes: number }[]; createdAt: number; updatedAt: number }
export interface WakeRecord { id: string; wakeAt: number }
export interface AppData { schemaVersion: typeof SCHEMA_VERSION; revision: number; updatedAt: number; settings: Settings; tasks: Task[]; rest: RestPlan; day: PersonalDay; templates: Template[]; wakeHistory: WakeRecord[] }
export const newId = () => crypto.randomUUID();
const defaults: [string, number, number][] = [
  ['洗漱、早餐', 420, 480], ['粤语 · 词汇、听力', 480, 660], ['健身、午餐', 660, 780], ['阅读、休息', 780, 840],
  ['粤语 · 词汇、听力', 840, 1020], ['晚餐、休息', 1020, 1140], ['粤语 · 打字、听力', 1140, 1200], ['自由娱乐', 1200, 1380],
];
export function createDefaults(now = Date.now()): AppData {
  return { schemaVersion: SCHEMA_VERSION, revision: 0, updatedAt: now,
    settings: { personalStartMinutes: 420, theme: 'system', soundEnabled: true, hapticsEnabled: true },
    tasks: defaults.map(([name, startMinute, endMinute]) => ({ id: newId(), name, startMinute, endMinute, timed: true })),
    rest: { startMinute: 1380, endMinute: 420, enabled: true },
    day: { id: newId(), wakeAt: now, startMinutes: 420, completedTaskIds: [], celebrated: false }, templates: [], wakeHistory: [] };
}
export function startDay(data: AppData, wakeAt = Date.now(), now = Date.now()): void {
  if (!Number.isFinite(wakeAt) || wakeAt > now || wakeAt < Date.UTC(2000, 0, 1)) throw new Error('请选择有效的实际起床时间。');
  data.wakeHistory = [{ id: data.day.id, wakeAt: data.day.wakeAt }, ...data.wakeHistory.filter(h => h.id !== data.day.id)].slice(0, 30);
  data.day = { id: newId(), wakeAt, startMinutes: data.settings.personalStartMinutes, completedTaskIds: [], celebrated: false };
}
export function setCompleted(data: AppData, dayId: string, taskId: string, completed: boolean): boolean {
  if (data.day.id !== dayId) throw new Error('另一个页面已开始新的一天，请重新查看当前计划。');
  if (!data.tasks.some(t => t.id === taskId)) throw new Error('这项任务已被修改或删除，请重新查看时间表。');
  const ids = new Set(data.day.completedTaskIds);
  if (completed) ids.add(taskId); else ids.delete(taskId);
  data.day.completedTaskIds = [...ids];
  const celebrate = completed && data.tasks.length > 0 && ids.size === data.tasks.length && !data.day.celebrated;
  if (celebrate) data.day.celebrated = true;
  return celebrate;
}
export function replaceSchedule(data: AppData, tasks: Task[], rest: RestPlan): void {
  validateSchedule(tasks, rest);
  data.tasks = tasks.map(t => ({ ...t, name: t.name.trim() })); data.rest = { ...rest };
  const ids = new Set(tasks.map(t => t.id)); data.day.completedTaskIds = data.day.completedTaskIds.filter(id => ids.has(id));
  // Editing a plan never synthesizes a completion action or a celebration.
}
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
function requireValue(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
const integer = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
const text = (value: unknown, max = 80): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const timestamp = (value: unknown): value is number => integer(value, Date.UTC(2000, 0, 1), Date.UTC(2100, 0, 1));
function period(value: unknown): RestPeriod {
  requireValue(record(value) && integer(value.startMinute, 0, 1439) && integer(value.endMinute, 0, 1439), '时间表需要有效的开始和结束时间。');
  return { startMinute: value.startMinute, endMinute: value.endMinute };
}
export function retainedLegacyData(input: unknown): Pick<AppData, 'templates' | 'wakeHistory'> {
  requireValue(record(input), '模板和起床记录格式不合法。');
  const templateInput = input.templates === undefined ? [] : input.templates, historyInput = input.wakeHistory === undefined ? [] : input.wakeHistory;
  requireValue(Array.isArray(templateInput) && templateInput.length <= 50, '最多支持 50 套备份模板。');
  const templateIds = new Set<string>();
  const templates = templateInput.map(t => {
    requireValue(record(t) && text(t.id) && text(t.name) && timestamp(t.createdAt) && timestamp(t.updatedAt) && !templateIds.has(t.id), '模板记录不合法。');
    templateIds.add(t.id);
    requireValue(Array.isArray(t.tasks) && t.tasks.length <= 200, '模板任务不合法。');
    const ids = new Set<string>();
    const tasks = t.tasks.map(task => {
      requireValue(record(task) && text(task.id) && text(task.name) && integer(task.durationMinutes, 1, 10080) && !ids.has(task.id), '模板任务记录不合法。');
      ids.add(task.id); return { id: task.id, name: task.name, durationMinutes: task.durationMinutes };
    });
    return { id: t.id, name: t.name, tasks, createdAt: t.createdAt, updatedAt: t.updatedAt };
  });
  requireValue(Array.isArray(historyInput) && historyInput.length <= 30, '起床记录不合法，最多保留 30 次。');
  const historyIds = new Set<string>();
  const wakeHistory = historyInput.map(h => {
    requireValue(record(h) && text(h.id) && timestamp(h.wakeAt) && !historyIds.has(h.id), '起床记录格式不合法。');
    historyIds.add(h.id); return { id: h.id, wakeAt: h.wakeAt };
  });
  return { templates, wakeHistory };
}
export function validateData(input: unknown): AppData {
  requireValue(record(input), '备份内容不是有效数据。');
  requireValue(input.schemaVersion === SCHEMA_VERSION, '不支持此数据版本。请保留原文件，并使用对应版本恢复。');
  requireValue(integer(input.revision, 0, Number.MAX_SAFE_INTEGER) && timestamp(input.updatedAt), '数据修订记录不合法。');
  const s = input.settings;
  requireValue(record(s) && integer(s.personalStartMinutes, 0, 1439) && ['system', 'light', 'dark'].includes(String(s.theme)) && typeof s.soundEnabled === 'boolean' && typeof s.hapticsEnabled === 'boolean', '设置数据不合法。');
  requireValue(Array.isArray(input.tasks) && input.tasks.length <= 200, '任务列表不合法，最多支持 200 项任务。');
  const ids = new Set<string>();
  const tasks = input.tasks.map(t => {
    requireValue(record(t) && text(t.id) && text(t.name) && !ids.has(t.id), '任务名称或编号不合法。'); ids.add(t.id);
    requireValue(t.timed === undefined || typeof t.timed === 'boolean', '任务时间选项不合法。');
    return { id: t.id, name: t.name.trim(), ...period(t), timed: t.timed !== false };
  });
  requireValue(record(input.rest) && (input.rest.enabled === undefined || typeof input.rest.enabled === 'boolean'), '休息时间选项不合法。');
  const rest = { ...period(input.rest), enabled: input.rest.enabled !== false }; validateSchedule(tasks, rest);
  const d = input.day;
  requireValue(record(d) && text(d.id) && timestamp(d.wakeAt) && integer(d.startMinutes, 0, 1439) && typeof d.celebrated === 'boolean' && Array.isArray(d.completedTaskIds) && d.completedTaskIds.every(id => typeof id === 'string' && ids.has(id)) && new Set(d.completedTaskIds).size === d.completedTaskIds.length, '个人日或任务完成状态不合法。');
  return { schemaVersion: SCHEMA_VERSION, revision: input.revision, updatedAt: input.updatedAt,
    settings: { personalStartMinutes: s.personalStartMinutes, theme: s.theme as Theme, soundEnabled: s.soundEnabled, hapticsEnabled: s.hapticsEnabled },
    tasks, rest, day: { id: d.id, wakeAt: d.wakeAt, startMinutes: d.startMinutes, completedTaskIds: [...d.completedTaskIds] as string[], celebrated: d.celebrated }, ...retainedLegacyData(input) };
}
/** Only migrate the known V1 elapsed-duration schema. Never guess the semantics of unknown wall-clock data. */
export function migrateData(value: unknown, now = Date.now()): AppData {
  requireValue(record(value), '数据不是有效对象。');
  if (value.schemaVersion === SCHEMA_VERSION) return validateData(value);
  requireValue(value.schemaVersion === 1 || value.schemaVersion === 2, '无法识别旧数据版本，请保留原文件后手动校正。');
  requireValue(record(value.settings) && Array.isArray(value.templates) && value.templates.length > 0, '无法可靠识别旧时间表，请保留原文件后手动校正。');
  const s = value.settings, active = record(value.activeDay) ? value.activeDay : null;
  const template = value.templates.find(t => record(t) && t.id === s.activeTemplateId);
  const legacyTasks = active?.tasks ?? active?.independentTaskSnapshot ?? (record(template) ? template.tasks : undefined);
  requireValue(Array.isArray(legacyTasks) && legacyTasks.length <= 200, '旧时间表需要手动校正，原始备份仍会保留。');
  const next = createDefaults(now); let cursor = 420;
  next.tasks = legacyTasks.map(t => {
    requireValue(record(t) && text(t.id) && text(t.name) && integer(t.durationMinutes, 1, 1439), '旧任务时长无法转换为一天内的时段，请手动校正。');
    const task = { id: t.id, name: t.name, startMinute: mod(cursor), endMinute: mod(cursor + t.durationMinutes) };
    cursor += t.durationMinutes; return task;
  });
  requireValue(cursor - 420 < 1440, '旧时间表达到或超过 24 小时，需要手动校正，原始安排没有被覆盖。');
  const sleep = active?.plannedSleepMinutes ?? s.plannedSleepMinutes;
  requireValue(integer(sleep, 1, 1439), '旧休息时长不合法，请手动校正。');
  next.rest = { startMinute: mod(420 + 1440 - sleep), endMinute: 420 };
  if (['system', 'light', 'dark'].includes(String(s.theme))) next.settings.theme = s.theme as Theme;
  if (active) {
    requireValue(timestamp(active.wakeAt) && text(active.id), '旧起床记录不合法，请手动校正。');
    next.day.id = active.id; next.day.wakeAt = active.wakeAt;
  }
  next.revision = integer(value.revision, 0, Number.MAX_SAFE_INTEGER) ? value.revision : 0;
  Object.assign(next, retainedLegacyData(value));
  return validateData(next);
}
export function parseImport(raw: string, now = Date.now()): AppData {
  requireValue(new TextEncoder().encode(raw).byteLength <= MAX_BACKUP_BYTES, '文件过大，请选择小于 8MB 的相对时钟 JSON 备份。');
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error('无法读取 JSON，请检查备份是否完整。'); }
  requireValue(record(value), '备份格式不正确。');
  if ('format' in value) {
    requireValue(value.format === 'relative-clock-backup' && value.exportVersion === 1, '不是受支持的相对时钟备份。'); value = value.data;
  }
  const data = migrateData(value, now);
  requireValue(data.day.wakeAt <= now, '备份中的起床时间晚于现在，请检查设备日期和时间。');
  return data;
}
export const exportData = (data: AppData) => JSON.stringify({ format: 'relative-clock-backup', exportVersion: 1, exportedAt: Date.now(), data: validateData(data) }, null, 2);
