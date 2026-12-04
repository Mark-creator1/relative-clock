import { describe, expect, it } from 'vitest';
import { createDefaults, setCompleted, startDay, BACKUP_KEY, STORAGE_KEY } from '../src/core/model';
import { DataStore, type StoragePort } from '../src/core/storage';
import { canonical, editDocument, fromData, mergeDocuments, applyDocument, parseDocument } from '../src/sync/protocol';
import { decrypt, deriveKeys, encode, encrypt } from '../src/sync/crypto';
import { CONFLICT_KEY, SYNC_KEY, SyncEngine, type CloudRecord, type Transport } from '../src/sync/engine';
const code = encode(new Uint8Array(32).fill(17));
class MemoryStorage implements StoragePort {
  values = new Map<string, string>(); failKey = '';
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { if (key === this.failKey) throw new Error('quota'); this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}
class Cloud implements Transport {
  record: CloudRecord = { revision: 0, envelope: null }; offline = false; conflicts = 0; reads = 0;
  async read() { if (this.offline) throw new Error('offline'); this.reads++; return structuredClone(this.record); }
  async write(_token: string, revision: number, envelope: NonNullable<CloudRecord['envelope']>) {
    if (this.offline) throw new Error('offline');
    if (revision !== this.record.revision) { this.conflicts++; return false; }
    this.record = { revision: revision + 1, envelope: structuredClone(envelope) }; return true;
  }
}
function device(cloud: Transport) { const storage = new MemoryStorage(), store = new DataStore(storage); return { storage, store, engine: new SyncEngine(store, storage, cloud) }; }
describe('encrypted shared document', () => {
  it('encrypts with randomized nonces, authenticates ciphertext and domain separates auth from encryption', async () => {
    const keys = await deriveKeys(code), doc = fromData(createDefaults(), 'a');
    const a = await encrypt(doc, keys.key), b = await encrypt(doc, keys.key);
    expect(a).not.toEqual(b); expect(JSON.stringify(a)).not.toContain('洗漱');
    expect(await decrypt(a, keys.key)).toEqual(doc);
    const other = await deriveKeys(encode(new Uint8Array(32).fill(22)));
    expect(other.token).not.toBe(keys.token); await expect(decrypt(a, other.key)).rejects.toThrow('解密');
    await expect(decrypt({ ...a, ciphertext: a.ciphertext.slice(1) }, keys.key)).rejects.toThrow();
  });
  it('merges independent checkbox edits and converges regardless of arrival order', () => {
    const base = createDefaults(), original = fromData(base, 'base');
    const a = structuredClone(base), b = structuredClone(base);
    setCompleted(a, a.day.id, a.tasks[0].id, true); setCompleted(b, b.day.id, b.tasks[1].id, true);
    const left = editDocument(original, base, a, 'a'), right = editDocument(original, base, b, 'b');
    const merged = mergeDocuments(left, right);
    expect(canonical(merged)).toBe(canonical(mergeDocuments(right, left)));
    expect(applyDocument(base, merged).day.completedTaskIds).toHaveLength(2);
    expect(canonical(mergeDocuments(merged, merged))).toBe(canonical(merged));
  });
  it('never resurrects a previous day checkbox and retains device appearance', () => {
    const base = createDefaults(), original = fromData(base, 'base');
    const checked = structuredClone(base), fresh = structuredClone(base); setCompleted(checked, base.day.id, base.tasks[0].id, true); startDay(fresh);
    const merged = mergeDocuments(editDocument(original, base, checked, 'a'), editDocument(original, base, fresh, 'z'));
    base.settings.theme = 'dark'; base.settings.soundEnabled = false;
    const next = applyDocument(base, merged);
    expect(next.day.id).toBe(fresh.day.id); expect(next.day.completedTaskIds).toEqual([]);
    expect(next.settings.theme).toBe('dark'); expect(next.settings.soundEnabled).toBe(false);
  });
  it('treats task order, untimed tasks and rest as one valid schedule', () => {
    const base = createDefaults(), a = structuredClone(base), b = structuredClone(base), original = fromData(base, 'base');
    a.tasks = [{ id: 'untimed', name: '一起散步', timed: false, startMinute: 0, endMinute: 1 }]; a.rest.enabled = false;
    b.tasks[0].name = '早餐';
    const merged = mergeDocuments(editDocument(original, base, a, 'z'), editDocument(original, base, b, 'a'));
    expect(applyDocument(base, merged).tasks).toEqual(a.tasks); expect(merged.schedule.value.rest.enabled).toBe(false);
    expect(() => parseDocument({ ...merged, checks: { bad: { stamp: [-1, 'a'], value: true } } })).toThrow();
  });
  it('retains the logical clock after pruning checks for a deleted task', () => {
    const base = createDefaults(), initial = fromData(base, 'base'); let checked = initial, state = structuredClone(base);
    for (let i = 0; i < 20; i++) { const before = structuredClone(state); setCompleted(state, state.day.id, state.tasks[0].id, i % 2 === 0); checked = editDocument(checked, before, state, 'a'); }
    const deleted = structuredClone(base); deleted.tasks.shift();
    const merged = mergeDocuments(checked, editDocument(initial, base, deleted, 'z'));
    expect(Object.keys(merged.checks)).toHaveLength(0); expect(merged.clock).toBe(21);
    const current = applyDocument(base, merged), next = structuredClone(current); startDay(next);
    expect(editDocument(merged, current, next, 'b').day.stamp[0]).toBe(22);
  });
});
describe('sync engine integration', () => {
  it('initializes once, previews joining, backs up the second device and syncs a third', async () => {
    const cloud = new Cloud(), a = device(cloud), b = device(cloud), c = device(cloud);
    await a.store.commit(d => { d.tasks[0].name = '共同早餐'; });
    expect((await a.engine.inspect(code)).tasks).toBeNull();
    await a.engine.connect(code);
    expect((await b.engine.inspect(code)).tasks).toBe(8);
    const oldDay = b.store.getSnapshot().data.day.id;
    await b.engine.connect(code); await c.engine.connect(code);
    expect(b.store.getSnapshot().data.tasks[0].name).toBe('共同早餐');
    expect(JSON.parse(b.storage.getItem(BACKUP_KEY)!).day.id).toBe(oldDay);
    expect(c.store.getSnapshot().data.day).toEqual(a.store.getSnapshot().data.day);
  });
  it('queues offline edits durably and merges simultaneous completions after restart', async () => {
    const cloud = new Cloud(), a = device(cloud), b = device(cloud);
    await a.engine.connect(code); await b.engine.connect(code); cloud.offline = true;
    await a.store.commit(d => { setCompleted(d, d.day.id, d.tasks[0].id, true); });
    await b.store.commit(d => { setCompleted(d, d.day.id, d.tasks[1].id, true); });
    await a.engine.sync(); expect(a.engine.getSnapshot().error).toBe(true);
    const resumed = new SyncEngine(new DataStore(b.storage), b.storage, cloud);
    cloud.offline = false; await Promise.all([a.engine.sync(), resumed.sync()]); await a.engine.sync(); await b.engine.sync();
    expect(a.store.getSnapshot().data.day.completedTaskIds).toHaveLength(2);
    expect(b.store.getSnapshot().data.day.completedTaskIds).toHaveLength(2); expect(cloud.conflicts).toBeGreaterThan(0);
  });
  it('syncs undo, wake correction, new day, next start and untimed schedule', async () => {
    const cloud = new Cloud(), a = device(cloud), b = device(cloud); await a.engine.connect(code); await b.engine.connect(code);
    await a.store.commit(d => { setCompleted(d, d.day.id, d.tasks[0].id, true); d.day.wakeAt -= 3600000; d.settings.personalStartMinutes = 540; });
    await a.engine.sync(); await b.engine.sync(); expect(b.store.getSnapshot().data.day.wakeAt).toBe(a.store.getSnapshot().data.day.wakeAt);
    await b.store.commit(d => { setCompleted(d, d.day.id, d.tasks[0].id, false); }); await b.engine.sync(); await a.engine.sync(); expect(a.store.getSnapshot().data.day.completedTaskIds).toEqual([]);
    await a.store.commit(d => { startDay(d); d.tasks = [{ id: 'walk', name: '散步', timed: false, startMinute: 0, endMinute: 1 }]; d.rest.enabled = false; });
    await a.engine.sync(); await b.engine.sync(); expect(b.store.getSnapshot().data.day.startMinutes).toBe(540); expect(b.store.getSnapshot().data.tasks[0].timed).toBe(false);
  });
  it('preserves a losing concurrent schedule locally and leaves theme/sound local', async () => {
    const cloud = new Cloud(), a = device(cloud), b = device(cloud); await a.engine.connect(code); await b.engine.connect(code);
    await a.store.commit(d => { d.tasks[0].name = 'a'; d.settings.theme = 'dark'; });
    await b.store.commit(d => { d.tasks[0].name = 'b'; d.settings.soundEnabled = false; });
    await Promise.all([a.engine.sync(), b.engine.sync()]); await a.engine.sync(); await b.engine.sync();
    expect(a.store.getSnapshot().data.tasks).toEqual(b.store.getSnapshot().data.tasks);
    expect(a.storage.getItem(CONFLICT_KEY) || b.storage.getItem(CONFLICT_KEY)).toBeTruthy();
    expect(a.store.getSnapshot().data.settings.theme).toBe('dark'); expect(b.store.getSnapshot().data.settings.theme).toBe('system');
    expect(a.store.getSnapshot().data.settings.soundEnabled).toBe(true); expect(b.store.getSnapshot().data.settings.soundEnabled).toBe(false);
  });
  it('does not advance local revisions for idle polling or sync-only metadata writes', async () => {
    const a = device(new Cloud()); await a.engine.connect(code); const revision = a.store.getSnapshot().data.revision;
    await a.engine.sync(); await a.engine.sync(); expect(a.store.getSnapshot().data.revision).toBe(revision);
  });
  it('recovers a failed queue write from the durable app snapshot', async () => {
    const cloud = new Cloud(), a = device(cloud), b = device(cloud); await a.engine.connect(code); await b.engine.connect(code);
    a.storage.failKey = SYNC_KEY;
    await a.store.commit(d => { setCompleted(d, d.day.id, d.tasks[2].id, true); });
    expect(a.engine.getSnapshot().error).toBe(true); a.storage.failKey = '';
    const resumed = new SyncEngine(new DataStore(a.storage), a.storage, cloud); await resumed.sync(); await b.engine.sync();
    expect(b.store.getSnapshot().data.day.completedTaskIds).toContain(b.store.getSnapshot().data.tasks[2].id);
  });
  it('blocks joining if the overwrite backup fails, and disconnect preserves local data', async () => {
    const cloud = new Cloud(), a = device(cloud), b = device(cloud); await a.engine.connect(code); b.storage.failKey = BACKUP_KEY;
    const old = b.store.getSnapshot().data; await expect(b.engine.connect(code)).rejects.toThrow('备份');
    expect(b.storage.getItem(SYNC_KEY)).toBeNull(); expect(b.store.getSnapshot().data).toEqual(old);
    const current = a.store.getSnapshot().data; a.engine.disconnect(); await a.engine.sync();
    expect(a.store.getSnapshot().data).toEqual(current); expect(a.engine.getSnapshot().connected).toBe(false);
  });
  it('does not apply cloud data when local persistence fails', async () => {
    const cloud = new Cloud(), a = device(cloud), b = device(cloud); await a.engine.connect(code); await b.engine.connect(code);
    await a.store.commit(d => { setCompleted(d, d.day.id, d.tasks[0].id, true); }); await a.engine.sync();
    const previous = b.store.getSnapshot().data; b.storage.failKey = STORAGE_KEY; await b.engine.sync();
    expect(b.engine.getSnapshot().error).toBe(true); expect(b.store.getSnapshot().data).toEqual(previous);
    b.storage.failKey = ''; await b.engine.sync(); expect(b.store.getSnapshot().data.day.completedTaskIds).toHaveLength(1);
  });
  it('retains legacy template archives and recent wake history across devices', async () => {
    const cloud = new Cloud(), a = device(cloud), b = device(cloud); const now = Date.now();
    await a.store.commit(d => { d.templates = [{ id: 'old-template', name: '原有模板', tasks: [], createdAt: now, updatedAt: now }]; startDay(d); });
    await a.engine.connect(code); await b.engine.connect(code);
    expect(b.store.getSnapshot().data.templates).toEqual(a.store.getSnapshot().data.templates);
    expect(b.store.getSnapshot().data.wakeHistory).toEqual(a.store.getSnapshot().data.wakeHistory);
  });
  it('disconnect during pairing cannot recreate the connection or replace local data', async () => {
    let release!: (record: CloudRecord) => void, entered!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const cloud: Transport = { read: async () => { entered(); return new Promise<CloudRecord>(resolve => { release = resolve; }); }, write: async () => true };
    const a = device(cloud), before = a.store.getSnapshot().data, pending = a.engine.connect(code);
    await ready; a.engine.disconnect(); release({ revision: 0, envelope: null }); await expect(pending).rejects.toThrow('取消');
    expect(a.storage.getItem(SYNC_KEY)).toBeNull(); expect(a.store.getSnapshot().data).toEqual(before);
  });
  it('reopening the same invitation preserves unsent offline edits', async () => {
    const cloud = new Cloud(), a = device(cloud); await a.engine.connect(code); cloud.offline = true;
    await a.store.commit(d => { setCompleted(d, d.day.id, d.tasks[0].id, true); });
    await a.engine.connect(code); expect(a.store.getSnapshot().data.day.completedTaskIds).toHaveLength(1);
    cloud.offline = false; await a.engine.sync(); expect(a.store.getSnapshot().data.day.completedTaskIds).toHaveLength(1);
  });
});
