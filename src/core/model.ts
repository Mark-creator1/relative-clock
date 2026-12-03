export const SCHEMA_VERSION = 2 as const;
export const APP_VERSION = '1.0.0';
export const MAX_BACKUP_BYTES = 8_000_000;
export const STORAGE_KEY = 'relative-clock.state';
export const BACKUP_KEY = 'relative-clock.previous';
export const CHECKPOINT_KEY = 'relative-clock.last-seen';
export type Theme = 'system' | 'light' | 'dark';
export interface Task { id: string; name: string; durationMinutes: number }
export interface Template { id: string; name: string; tasks: Task[]; createdAt: number; updatedAt: number }
export interface Settings { theme: Theme; showSeconds: boolean; plannedSleepMinutes: number; activeTemplateId: string }
export interface ActiveDay { id: string; wakeAt: number; templateId: string; tasks: Task[]; plannedSleepMinutes: number; updatedAt: number }
export interface WakeRecord { id: string; wakeAt: number }
export interface AppData {
  schemaVersion: typeof SCHEMA_VERSION;
  revision: number;
  updatedAt: number;
  settings: Settings;
  templates: Template[];
  activeDay: ActiveDay | null;
  wakeHistory: WakeRecord[];
}
export const newId = () => crypto.randomUUID();
export const copyTasks = (tasks: Task[]) => tasks.map(t => ({ ...t }));
export function createDefaults(now = Date.now()): AppData {
  const template: Template = {
    id: newId(), name: '日常', createdAt: now, updatedAt: now,
    tasks: [['洗漱、早餐', 60], ['粤语词汇、听力', 180], ['健身、午餐', 120], ['阅读、休息', 60], ['粤语词汇、听力', 180], ['晚餐、休息', 120], ['粤语打字、听力', 60], ['自由娱乐', 180]].map(([name, duration]) => ({ id: newId(), name: String(name), durationMinutes: Number(duration) })),
  };
  return { schemaVersion: SCHEMA_VERSION, revision: 0, updatedAt: now,
    settings: { theme: 'system', showSeconds: true, plannedSleepMinutes: 480, activeTemplateId: template.id },
    templates: [template], activeDay: null, wakeHistory: [] };
}
export function startDay(data: AppData, wakeAt: number, now = Date.now()): AppData {
  if (!Number.isFinite(wakeAt) || wakeAt > now || wakeAt < Date.UTC(2000, 0, 1)) throw new Error('请选择有效的起床日期和时间，不能晚于现在。');
  const template = data.templates.find(t => t.id === data.settings.activeTemplateId) || data.templates[0];
  const previous = data.activeDay;
  return { ...data, activeDay: { id: newId(), wakeAt, templateId: template.id, tasks: copyTasks(template.tasks), plannedSleepMinutes: data.settings.plannedSleepMinutes, updatedAt: now },
    wakeHistory: previous ? [{ id: previous.id, wakeAt: previous.wakeAt }, ...data.wakeHistory].slice(0, 30) : data.wakeHistory };
}

function record(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function requireValue(ok: unknown, message: string): asserts ok { if (!ok) throw new Error(message); }
const validText = (x: unknown, max = 80): x is string => typeof x === 'string' && x.trim().length > 0 && x.length <= max;
const integer = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
const timestamp = (x: unknown): x is number => integer(x, Date.UTC(2000, 0, 1), Date.UTC(2100, 0, 1));
function parseTasks(input: unknown): Task[] {
  requireValue(Array.isArray(input) && input.length <= 200, '任务列表不合法，最多支持 200 项任务。');
  const ids = new Set<string>();
  return input.map(t => {
    requireValue(record(t) && validText(t.id) && validText(t.name) && integer(t.durationMinutes, 1, 10080), '任务需有名称，时长须为 1–10080 的整数分钟。');
    requireValue(!ids.has(t.id), '任务编号重复。'); ids.add(t.id);
    return { id: t.id, name: t.name.trim(), durationMinutes: t.durationMinutes };
  });
}

/** Strictly project known properties; imported objects never enter application state directly. */
export function validateData(input: unknown): AppData {
  requireValue(record(input), '数据不是有效的对象。');
  requireValue(input.schemaVersion === SCHEMA_VERSION, '不支持此数据版本，请使用对应版本的相对时钟。');
  requireValue(integer(input.revision, 0, Number.MAX_SAFE_INTEGER) && timestamp(input.updatedAt), '数据版本记录无效。');
  const s = input.settings;
  requireValue(record(s) && ['system', 'light', 'dark'].includes(String(s.theme)) && typeof s.showSeconds === 'boolean' && integer(s.plannedSleepMinutes, 1, 1439) && validText(s.activeTemplateId), '设置数据不合法。');
  requireValue(Array.isArray(input.templates) && input.templates.length > 0 && input.templates.length <= 50, '需要 1–50 套时间表模板。');
  const templateIds = new Set<string>();
  const templates = input.templates.map(t => {
    requireValue(record(t) && validText(t.id) && validText(t.name, 40) && timestamp(t.createdAt) && timestamp(t.updatedAt), '时间表模板格式不合法。');
    requireValue(!templateIds.has(t.id), '模板编号重复。'); templateIds.add(t.id);
    return { id: t.id, name: t.name.trim(), tasks: parseTasks(t.tasks), createdAt: t.createdAt, updatedAt: t.updatedAt };
  });
  requireValue(templateIds.has(s.activeTemplateId), '默认模板不存在。');
  let activeDay: ActiveDay | null = null;
  if (input.activeDay !== null) {
    const d = input.activeDay;
    requireValue(record(d) && validText(d.id) && timestamp(d.wakeAt) && validText(d.templateId) && integer(d.plannedSleepMinutes, 1, 1439) && timestamp(d.updatedAt), '当天记录格式不合法。');
    activeDay = { id: d.id, wakeAt: d.wakeAt, templateId: d.templateId, tasks: parseTasks(d.tasks), plannedSleepMinutes: d.plannedSleepMinutes, updatedAt: d.updatedAt };
  }
  requireValue(Array.isArray(input.wakeHistory) && input.wakeHistory.length <= 30, '起床记录不合法，最多保留 30 次。');
  const historyIds = new Set<string>();
  const wakeHistory = input.wakeHistory.map(h => {
    requireValue(record(h) && validText(h.id) && timestamp(h.wakeAt) && !historyIds.has(h.id), '起床记录格式不合法。');
    historyIds.add(h.id); return { id: h.id, wakeAt: h.wakeAt };
  });
  return { schemaVersion: SCHEMA_VERSION, revision: input.revision, updatedAt: input.updatedAt,
    settings: { theme: s.theme as Theme, showSeconds: s.showSeconds, plannedSleepMinutes: s.plannedSleepMinutes, activeTemplateId: s.activeTemplateId }, templates, activeDay, wakeHistory };
}

/** Version 1 used independentTaskSnapshot and did not persist revision metadata. */
export function migrateData(value: unknown): AppData {
  requireValue(record(value), '文件内容不是有效数据。');
  if (value.schemaVersion === 1) {
    const input = structuredClone(value);
    const settings = record(input.settings) ? input.settings : {};
    const day = record(input.activeDay) ? input.activeDay : null;
    return validateData({ ...input, schemaVersion: SCHEMA_VERSION, revision: input.revision ?? 0,
      updatedAt: input.updatedAt ?? Date.now(), settings,
      activeDay: day ? { ...day, tasks: day.tasks ?? day.independentTaskSnapshot } : null });
  }
  return validateData(value);
}
export function parseImport(text: string, now = Date.now()): AppData {
  requireValue(new TextEncoder().encode(text).byteLength <= MAX_BACKUP_BYTES, '文件过大，请选择相对时钟导出的 JSON 备份。');
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error('无法读取 JSON，请检查文件是否完整。'); }
  requireValue(record(value), '文件格式不正确。');
  if ('format' in value) {
    requireValue(value.format === 'relative-clock-backup' && value.exportVersion === 1, '不是受支持的相对时钟备份文件。');
    value = value.data;
  }
  const data = migrateData(value);
  requireValue(!data.activeDay || data.activeDay.wakeAt <= now, '备份中的起床时间晚于现在，请先检查两台设备的日期和时间。');
  return data;
}
export function exportData(data: AppData): string {
  return JSON.stringify({ format: 'relative-clock-backup', exportVersion: 1, exportedAt: Date.now(), data: validateData(data) }, null, 2);
}
