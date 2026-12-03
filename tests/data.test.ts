import { describe, expect, it } from 'vitest';
import { BACKUP_KEY, createDefaults, exportData, migrateData, parseImport, startDay, STORAGE_KEY, validateData } from '../src/core/model';
import { DataStore, type StoragePort } from '../src/core/storage';
const now = Date.parse('2026-04-11T07:00:00Z');
class MemoryStorage implements StoragePort {
  values = new Map<string, string>(); fail = false;
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { if (this.fail) throw new Error('quota'); this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}
describe('schema, migration and import', () => {
  it('round-trips a backup at the supported template and task limits with Unicode names', () => {
    const data = createDefaults(now), original = data.templates[0];
    data.templates = Array.from({ length: 50 }, (_, i) => ({ ...original, id: `template-${i}`, name: `模板${i}`, tasks: Array.from({ length: 200 }, (_, j) => ({ id: `task-${i}-${j}`, name: '学'.repeat(80), durationMinutes: 30 })) }));
    data.settings.activeTemplateId = data.templates[0].id;
    data.activeDay = startDay(data, now, now).activeDay;
    expect(parseImport(exportData(data), now)).toEqual(data);
  });

  it('exports and imports the complete state without losing independent tasks', () => {
    let data = startDay(createDefaults(now), now, now);
    data = startDay(data, now + 86_400_000, now + 86_400_000);
    data.activeDay!.tasks[0].name = '仅今天';
    expect(parseImport(exportData(data), now + 86_400_000)).toEqual(data);
  });
  it('migrates version 1 while preserving wake timestamps and task snapshots', () => {
    const current = startDay(createDefaults(now), now, now);
    const legacy = { ...current, schemaVersion: 1, revision: undefined, activeDay: { ...current.activeDay, tasks: undefined, independentTaskSnapshot: current.activeDay!.tasks } };
    const migrated = migrateData(legacy);
    expect(migrated.schemaVersion).toBe(2); expect(migrated.activeDay).toEqual(current.activeDay);
  });
  it('rejects corrupt JSON, unsupported versions and invalid shapes', () => {
    for (const raw of ['{broken', 'null', '[]', '{}', '{"schemaVersion":99}', '{"format":"other"}']) expect(() => parseImport(raw, now)).toThrow();
  });
  it.each([0, -10, 1.5, '60', NaN, Infinity, 10081])('rejects invalid task duration %s', duration => {
    const data = createDefaults(now); (data.templates[0].tasks[0] as unknown as {durationMinutes: unknown}).durationMinutes = duration;
    expect(() => validateData(data)).toThrow();
  });
  it('rejects blank names, duplicate ids, impossible settings and missing template references', () => {
    const blank = createDefaults(now); blank.templates[0].tasks[0].name = ' ';
    const duplicate = createDefaults(now); duplicate.templates[0].tasks[1].id = duplicate.templates[0].tasks[0].id;
    const sleep = createDefaults(now); sleep.settings.plannedSleepMinutes = 1440;
    const reference = createDefaults(now); reference.settings.activeTemplateId = 'missing';
    for (const data of [blank, duplicate, sleep, reference]) expect(() => validateData(data)).toThrow();
  });
  it('rejects oversized files and future wake times without changing the original', () => {
    expect(() => parseImport(' '.repeat(8_000_001), now)).toThrow();
    const data = startDay(createDefaults(now), now + 1000, now + 1000);
    expect(() => parseImport(exportData(data), now)).toThrow();
    expect(data.activeDay!.wakeAt).toBe(now + 1000);
  });
  it('retains at most the 30 most recent previous wake records', () => {
    let data = createDefaults(now);
    for (let n = 0; n < 40; n++) data = startDay(data, now + n * 86_400_000, now + n * 86_400_000);
    expect(data.wakeHistory).toHaveLength(30); expect(data.wakeHistory[0].wakeAt).toBe(now + 38 * 86_400_000);
  });
});
describe('safe local persistence', () => {
  it('persists across fresh store instances', async () => {
    const storage = new MemoryStorage(), first = new DataStore(storage);
    await first.commit(draft => Object.assign(draft, startDay(draft, now)));
    expect(new DataStore(storage).getSnapshot().data).toEqual(first.getSnapshot().data);
  });
  it('takes a backup before import and can undo the replacement', async () => {
    const storage = new MemoryStorage(), store = new DataStore(storage), original = store.getSnapshot().data;
    const imported = startDay(createDefaults(now), now, now);
    await store.replace(imported, 0);
    expect(JSON.parse(storage.getItem(BACKUP_KEY)!)).toEqual(original);
    await store.restoreBackup(); expect(store.getSnapshot().data.activeDay).toBeNull();
    expect(JSON.parse(storage.getItem(BACKUP_KEY)!).activeDay.wakeAt).toBe(now);
  });
  it('keeps existing persisted state if protected overwrite cannot create a backup', async () => {
    const storage = new MemoryStorage(), store = new DataStore(storage);
    await store.commit(draft => { draft.settings.theme = 'dark'; });
    const before = storage.getItem(STORAGE_KEY); storage.fail = true;
    await expect(store.replace(createDefaults(now), 1)).rejects.toThrow('覆盖未执行');
    expect(storage.getItem(STORAGE_KEY)).toBe(before); expect(store.getSnapshot().data.settings.theme).toBe('dark');
  });
  it('preserves edits in memory and warns when ordinary local saves fail', async () => {
    const storage = new MemoryStorage(), store = new DataStore(storage); storage.fail = true;
    await store.commit(draft => { draft.settings.showSeconds = false; });
    expect(store.getSnapshot().data.settings.showSeconds).toBe(false); expect(store.getSnapshot().warning).toContain('保存失败');
  });
  it('recovers a valid backup while retaining damaged source bytes', () => {
    const storage = new MemoryStorage(), backup = createDefaults(now); backup.settings.theme = 'dark';
    storage.setItem(STORAGE_KEY, '{broken'); storage.setItem(BACKUP_KEY, JSON.stringify(backup));
    const store = new DataStore(storage);
    expect(store.getSnapshot().data.settings.theme).toBe('dark'); expect(store.getSnapshot().warning).toContain('恢复');
    expect(storage.getItem('relative-clock.damaged')).toBe('{broken');
  });
  it('falls back safely when no backup or storage is available', () => {
    const storage = new MemoryStorage(); storage.setItem(STORAGE_KEY, 'bad');
    expect(new DataStore(storage).getSnapshot().warning).toContain('损坏');
    expect(new DataStore(null).getSnapshot().warning).toContain('无法读取');
  });
  it('merges independent settings changes from two tabs and rejects stale full edits', async () => {
    const storage = new MemoryStorage(), first = new DataStore(storage);
    await first.commit(() => {}); const second = new DataStore(storage);
    const oldRevision = second.getSnapshot().data.revision;
    await first.commit(draft => { draft.settings.theme = 'dark'; });
    await second.commit(draft => { draft.settings.showSeconds = false; });
    first.refresh(); expect(first.getSnapshot().data.settings).toMatchObject({ theme: 'dark', showSeconds: false });
    await expect(second.commit(draft => { draft.templates[0].tasks = []; }, { expectedRevision: oldRevision })).rejects.toThrow('另一个页面');
    expect(second.getSnapshot().data.templates[0].tasks.length).toBe(8);
  });
  it('serializes rapid edits from the same tab', async () => {
    const store = new DataStore(new MemoryStorage());
    await Promise.all([store.commit(draft => { draft.settings.theme = 'dark'; }), store.commit(draft => { draft.settings.showSeconds = false; })]);
    expect(store.getSnapshot().data.revision).toBe(2); expect(store.getSnapshot().data.settings).toMatchObject({ theme: 'dark', showSeconds: false });
  });
  it('keeps the existing in-memory state if a destructive clear cannot persist', async () => {
    const storage = new MemoryStorage(), store = new DataStore(storage);
    await store.commit(draft => Object.assign(draft, startDay(draft, now)));
    const before = structuredClone(store.getSnapshot().data); storage.fail = true;
    await expect(store.clearAll(before.revision)).rejects.toThrow('清除未执行');
    expect(store.getSnapshot().data).toEqual(before);
  });
  it('refreshes to a safe initial state after data is removed outside the app', async () => {
    const storage = new MemoryStorage(), store = new DataStore(storage);
    await store.commit(draft => Object.assign(draft, startDay(draft, now)));
    storage.removeItem(STORAGE_KEY); store.refresh();
    expect(store.getSnapshot().data.activeDay).toBeNull(); expect(store.getSnapshot().warning).toContain('清除');
  });
  it('clears records, backup, checkpoint and retained damaged bytes', async () => {
    const storage = new MemoryStorage(), store = new DataStore(storage);
    await store.replace(startDay(createDefaults(now), now, now), 0);
    storage.setItem('relative-clock.last-seen', '123'); storage.setItem('relative-clock.damaged', 'bad');
    await store.clearAll(store.getSnapshot().data.revision);
    expect(store.getSnapshot().data.activeDay).toBeNull(); expect(storage.getItem(BACKUP_KEY)).toBeNull(); expect(storage.getItem('relative-clock.last-seen')).toBeNull(); expect(storage.getItem('relative-clock.damaged')).toBeNull();
  });
});
