import { describe, expect, it } from 'vitest';
import { BACKUP_KEY, createDefaults, exportData, LEGACY_KEY, LEGACY_STORAGE_KEY, migrateData, parseImport, replaceSchedule, setCompleted, startDay, STORAGE_KEY, validateData } from '../src/core/model';
import { DataStore, type StoragePort } from '../src/core/storage';
import { legacyV1 } from './fixtures';
const now = Date.parse('2026-12-04T21:00:00+08:00');
class MemoryStorage implements StoragePort {
  values = new Map<string,string>(); fail = false;
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { if (this.fail) throw new Error('quota'); this.values.set(key,value); }
  removeItem(key: string) { this.values.delete(key); }
}
describe('independent completion states', () => {
  it('completes any task, undoes it and never changes the clock', () => {
    const data = createDefaults(now), day = structuredClone(data.day), last = data.tasks.at(-1)!;
    expect(setCompleted(data, data.day.id, last.id, true)).toBe(false); expect(data.day.completedTaskIds).toEqual([last.id]);
    expect(data.day.wakeAt).toBe(day.wakeAt); expect(data.day.startMinutes).toBe(420);
    setCompleted(data, data.day.id, last.id, false); expect(data.day.completedTaskIds).toEqual([]);
  });
  it('celebrates at most once per personal day, even after undo and redo', () => {
    const data = createDefaults(now); const events = data.tasks.map(task => setCompleted(data, data.day.id, task.id, true));
    expect(events.filter(Boolean)).toHaveLength(1); expect(data.day.celebrated).toBe(true);
    const task = data.tasks[0]; setCompleted(data,data.day.id,task.id,false); expect(setCompleted(data,data.day.id,task.id,true)).toBe(false);
  });
  it('preserves completion when a task is renamed, moved or its time is edited', () => {
    const data = createDefaults(now), id = data.tasks[0].id; setCompleted(data,data.day.id,id,true);
    const tasks = structuredClone(data.tasks); tasks[0].name = '新的名称'; tasks[0].endMinute = 470; tasks.reverse();
    replaceSchedule(data,tasks,data.rest); expect(data.day.completedTaskIds).toEqual([id]);
  });
  it('cleans deleted task ids and creates new tasks as incomplete', () => {
    const data = createDefaults(now); setCompleted(data,data.day.id,data.tasks[0].id,true);
    const next = data.tasks.slice(1); next.push({id:'new',name:'散步',startMinute:420,endMinute:450});
    replaceSchedule(data,next,data.rest); expect(data.day.completedTaskIds).toEqual([]);
  });
  it('starts a new personal day using next-start settings without moving tasks', () => {
    const data = createDefaults(now); data.tasks.forEach(task => setCompleted(data,data.day.id,task.id,true));
    const originalTasks = structuredClone(data.tasks), id = data.day.id; data.settings.personalStartMinutes = 540;
    expect(data.day.startMinutes).toBe(420); startDay(data,now,now);
    expect(data.day.startMinutes).toBe(540); expect(data.day.id).not.toBe(id); expect(data.day.completedTaskIds).toEqual([]); expect(data.day.celebrated).toBe(false); expect(data.tasks).toEqual(originalTasks);
  });
  it('rejects a stale action from a previous personal day', () => {
    const data = createDefaults(now), id = data.day.id; startDay(data,now,now);
    expect(() => setCompleted(data,id,data.tasks[0].id,true)).toThrow();
  });
});
describe('schema and known legacy migration', () => {
  it('round-trips all V2 settings, explicit times, ids and completed states', () => {
    const data = createDefaults(now); setCompleted(data,data.day.id,data.tasks[0].id,true);
    expect(parseImport(exportData(data),now)).toEqual(data);
  });
  it('migrates duration semantics once, preserving custom names, ids, theme and wake time', () => {
    const old = legacyV1(now), migrated = migrateData(old,now);
    expect(migrated.tasks[1]).toMatchObject({id:'legacy-1',name:'自定义粤语',startMinute:480,endMinute:660});
    expect(migrated.day.wakeAt).toBe(old.activeDay.wakeAt); expect(migrated.settings.theme).toBe('dark');
    expect(migrateData(migrated,now)).toEqual(migrated);
  });
  it('also understands schema 1 independentTaskSnapshot', () => {
    const old = legacyV1(now); const active = { ...old.activeDay, tasks: undefined, independentTaskSnapshot: old.activeDay.tasks };
    expect(migrateData({...old,schemaVersion:1,activeDay:active},now).tasks[1].startMinute).toBe(480);
  });
  it('never shifts explicit V2 custom wall-clock times', () => {
    const data = createDefaults(now); data.settings.personalStartMinutes = 429;
    expect(migrateData(data,now).settings.personalStartMinutes).toBe(429); expect(migrateData(data,now).tasks).toEqual(data.tasks);
  });
  it('rejects ambiguous, overlong and unknown legacy formats instead of guessing', () => {
    const old = legacyV1(now); old.activeDay.tasks[0].durationMinutes = 600;
    expect(() => migrateData(old,now)).toThrow();
    expect(() => migrateData({schemaVersion:2,settings:{startTime:'07:09'},tasks:[]},now)).toThrow();
    expect(() => parseImport('{"schemaVersion":99}',now)).toThrow();
  });
  it.each(['{broken','null','[]','{}'])('rejects invalid import %s without mutating data', raw => expect(() => parseImport(raw,now)).toThrow());
  it('rejects invalid ids, completion references, zero intervals and malformed settings', () => {
    const duplicate = createDefaults(now); duplicate.tasks[1].id = duplicate.tasks[0].id;
    const completed = createDefaults(now); completed.day.completedTaskIds = ['missing'];
    const zero = createDefaults(now); zero.tasks[0].endMinute = zero.tasks[0].startMinute;
    const settings = createDefaults(now); settings.settings.personalStartMinutes = 1440;
    for (const value of [duplicate,completed,zero,settings]) expect(() => validateData(value)).toThrow();
  });
});
describe('local safety and migration backup', () => {
  it('persists first launch immediately and keeps the same clock after reload', () => {
    const storage = new MemoryStorage(), first = new DataStore(storage), second = new DataStore(storage);
    expect(second.getSnapshot().data.day).toEqual(first.getSnapshot().data.day);
  });
  it('backs up all old templates before migration and isolates V1 tabs from V2 writes', () => {
    const storage = new MemoryStorage(), old = legacyV1(now), raw = JSON.stringify(old); storage.setItem(LEGACY_STORAGE_KEY,raw);
    const store = new DataStore(storage);
    expect(storage.getItem(LEGACY_KEY)).toBe(raw); expect(storage.getItem(LEGACY_STORAGE_KEY)).toBe(raw); expect(JSON.parse(storage.getItem(STORAGE_KEY)!).schemaVersion).toBe(3);
    expect(JSON.parse(store.legacyRaw()!).templates).toHaveLength(2);
    storage.setItem(LEGACY_STORAGE_KEY,'old tab changed');
    expect(new DataStore(storage).getSnapshot().data).toEqual(store.getSnapshot().data);
  });
  it('retains ambiguous source bytes and requires explicit recovery', async () => {
    const storage = new MemoryStorage(), old = legacyV1(now); old.activeDay.tasks[0].durationMinutes = 1000;
    const raw = JSON.stringify(old); storage.setItem(LEGACY_STORAGE_KEY,raw);
    const store = new DataStore(storage); expect(store.getSnapshot().recovery).toBe(true); expect(storage.getItem(STORAGE_KEY)).toBeNull();
    await expect(store.commit(draft => { draft.settings.theme='light'; })).rejects.toThrow();
    expect(store.legacyRaw()).toBe(raw); await store.replace(createDefaults(now),0); expect(store.getSnapshot().recovery).toBe(false);
  });
  it('serializes rapid complete/undo operations without losing unrelated ids', async () => {
    const store = new DataStore(new MemoryStorage()), data = store.getSnapshot().data, [a,b] = data.tasks;
    await Promise.all([store.commit(d=>setCompleted(d,data.day.id,a.id,true)),store.commit(d=>setCompleted(d,data.day.id,b.id,true)),store.commit(d=>setCompleted(d,data.day.id,a.id,false))]);
    expect(store.getSnapshot().data.day.completedTaskIds).toEqual([b.id]);
  });
  it('merges changes from two tabs and rejects stale schedule editors', async () => {
    const storage = new MemoryStorage(), a = new DataStore(storage), b = new DataStore(storage), data = a.getSnapshot().data;
    await a.commit(d=>setCompleted(d,data.day.id,data.tasks[0].id,true)); await b.commit(d=>setCompleted(d,data.day.id,data.tasks[1].id,true));
    a.refresh(); expect(a.getSnapshot().data.day.completedTaskIds).toHaveLength(2);
    await expect(a.commit(d=>{d.tasks=[];},{expectedRevision:0})).rejects.toThrow('另一个页面');
  });
  it('takes a backup before replacement and supports restoration', async () => {
    const storage = new MemoryStorage(), store = new DataStore(storage), before = store.getSnapshot().data;
    await store.replace(createDefaults(now),before.revision); expect(JSON.parse(storage.getItem(BACKUP_KEY)!)).toEqual(before);
    await store.restoreBackup(store.getSnapshot().data.revision); expect(store.getSnapshot().data.day.id).toBe(before.day.id);
  });
  it('keeps in-memory changes with a warning when saves fail, but blocks protected overwrites', async () => {
    const storage = new MemoryStorage(), store = new DataStore(storage); storage.fail=true;
    await store.commit(d=>setCompleted(d,d.day.id,d.tasks[0].id,true)); expect(store.getSnapshot().data.day.completedTaskIds).toHaveLength(1); expect(store.getSnapshot().warning).toContain('本地保存');
    await expect(store.replace(createDefaults(now),store.getSnapshot().data.revision)).rejects.toThrow('尚未执行');
  });
});

describe('optional task times', () => {
  it('keeps untimed tasks completable without assigning them to the clock', async () => {
    const { currentTask } = await import('../src/core/time');
    const data = createDefaults(now); data.tasks[1].timed = false;
    expect(currentTask(data.tasks,data.day,now+2*3600_000)).toBeNull();
    setCompleted(data,data.day.id,data.tasks[1].id,true);
    expect(data.day.completedTaskIds).toEqual([data.tasks[1].id]); expect(validateData(data).tasks[1].timed).toBe(false);
  });
  it('round-trips a task-only schedule and retains hidden times for later reuse', () => {
    const data = createDefaults(now), original = structuredClone(data.tasks[1]);
    data.tasks.forEach(task=>{task.timed=false;}); data.rest.enabled=false;
    data.tasks.forEach(task=>setCompleted(data,data.day.id,task.id,true));
    const imported = parseImport(exportData(data),now);
    expect(imported.tasks.every(task=>task.timed===false)).toBe(true); expect(imported.rest.enabled).toBe(false);
    expect(imported.tasks[1].startMinute).toBe(original.startMinute); expect(imported.tasks[1].endMinute).toBe(original.endMinute);
    expect(imported.day.completedTaskIds).toHaveLength(8); expect(imported.day.celebrated).toBe(true);
  });
  it('reorders untimed tasks without moving timed slots or losing identity', async () => {
    const { moveTask } = await import('../src/core/time');
    const data=createDefaults(now); data.tasks[2].timed=false;
    const moved=moveTask(data.tasks,data.tasks[2].id,-1,420);
    expect(moved[1].id).toBe(data.tasks[2].id); expect(moved[2].id).toBe(data.tasks[1].id);
    expect(moved[2].startMinute).toBe(480); expect(moved[2].endMinute).toBe(660);
    expect(moved[1].timed).toBe(false);
  });
  it('reads earlier V2 records without time flags as timed, without changing clock values', () => {
    const data=createDefaults(now); data.tasks.forEach(task=>{delete task.timed;}); delete data.rest.enabled;
    const parsed=validateData(data); expect(parsed.tasks.every(task=>task.timed===true)).toBe(true); expect(parsed.rest.enabled).toBe(true); expect(parsed.tasks[1].startMinute).toBe(480);
  });
});
