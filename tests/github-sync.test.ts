import { describe, expect, it, vi } from 'vitest';
import { BACKUP_KEY, createDefaults, exportData, LEGACY_KEY, parseImport, setCompleted, startDay, STORAGE_KEY, validateData } from '../src/core/model';
import { DataStore, type StoragePort } from '../src/core/storage';
import { CREDENTIALS_KEY, GitHubSyncEngine, SNAPSHOTS_KEY, SYNC_STATE_KEY } from '../src/sync/github-engine';
import { compareVersions, documentOf, MAX_SYNC_BYTES, mergeHeads, newVersion, parseGitHubDocument, sameData, type GitHubDocument } from '../src/sync/github-protocol';
import { decodeContent, encodeContent, GitHubTransport, SyncRequestError, validateConfig, type GitHubConfig, type GitHubTransportPort, type RemoteRecord } from '../src/sync/github';
import { legacyV1 } from './fixtures';
const config: GitHubConfig = { owner: 'test-user', repo: 'private-clock', token: ['github', 'pat', 'synthetic_test_value_only'].join('_') };
class MemoryStorage implements StoragePort {
  values = new Map<string, string>(); failKey = ''; failRemove = false;
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { if (key === this.failKey) throw new Error('quota'); this.values.set(key, value); }
  removeItem(key: string) { if (this.failRemove) throw new Error('denied'); this.values.delete(key); }
}
class Cloud implements GitHubTransportPort {
  record: RemoteRecord = { branch: 'main', sha: null, document: null }; offline = false; writes = 0; collisions = 0; reads = 0;
  async read() { this.reads++; if (this.offline) throw new SyncRequestError('网络不可用'); return structuredClone(this.record); }
  async write(_config: GitHubConfig, previous: RemoteRecord, document: GitHubDocument) {
    if (this.offline) throw new SyncRequestError('网络不可用');
    if (previous.sha !== this.record.sha) { this.collisions++; return false; }
    this.writes++; this.record = { branch: 'main', sha: String(this.writes), document: structuredClone(document) }; return true;
  }
}
function device(cloud = new Cloud(), storage = new MemoryStorage(), interval = 0) {
  const store = new DataStore(storage), engine = new GitHubSyncEngine(store, storage, cloud, interval);
  return { cloud, storage, store, engine };
}
const change = (d: ReturnType<typeof device>, name: string) => d.store.commit(data => { data.tasks[0].name = name; });
async function pair() { const cloud = new Cloud(), a = device(cloud), b = device(cloud); await a.engine.connect(config, 'local'); await b.engine.connect(config, 'remote'); return { cloud, a, b }; }

describe('complete backup payload', () => {
  it('retains all legacy templates and the latest 30 wake records through import/export', () => {
    const old = legacyV1(Date.now());
    const history = Array.from({ length: 30 }, (_, i) => ({ id: `day-${i}`, wakeAt: Date.now() - i * 86400_000 }));
    const migrated = parseImport(JSON.stringify({ ...old, wakeHistory: history }));
    expect(migrated.templates).toEqual(old.templates); expect(migrated.wakeHistory).toEqual(history);
    expect(parseImport(exportData(migrated))).toEqual(migrated);
    startDay(migrated); expect(migrated.wakeHistory).toHaveLength(30); expect(migrated.wakeHistory[0].id).toBe(old.activeDay.id);
  });
  it('recovers libraries from the untouched V2 upgrade archive exactly once', async () => {
    const storage = new MemoryStorage(), old = legacyV1(Date.now());
    const { templates: _templates, wakeHistory: _wakeHistory, ...earlier } = createDefaults();
    storage.setItem(STORAGE_KEY, JSON.stringify(earlier)); storage.setItem(LEGACY_KEY, JSON.stringify(old));
    const store = new DataStore(storage);
    expect(store.getSnapshot().data.templates).toEqual(old.templates);
    await store.commit(d => { d.settings.theme = 'light'; });
    expect(new DataStore(storage).getSnapshot().data.templates).toEqual(old.templates);
    expect(storage.getItem(LEGACY_KEY)).toBe(JSON.stringify(old));
  });
  it('accepts earlier V2 backups and rejects malformed library/history without dropping them', () => {
    const { templates: _templates, wakeHistory: _wakeHistory, ...old } = createDefaults();
    expect(validateData(old).templates).toEqual([]); expect(validateData(old).wakeHistory).toEqual([]);
    expect(() => validateData({ ...old, templates: null })).toThrow();
    expect(() => validateData({ ...old, wakeHistory: [{ id: 'a', wakeAt: 1 }] })).toThrow();
  });
});

describe('conservative timestamp/device protocol', () => {
  it('preserves concurrent heads regardless of clock skew and converges in either order', () => {
    const data = createDefaults(), root = newVersion(data, 'root'), a = newVersion(data, 'a', [root], Date.now() + 100000), b = newVersion(data, 'b', [root]);
    expect(mergeHeads([a], [b])).toHaveLength(2); expect(mergeHeads([a], [b])).toEqual(mergeHeads([b], [a]));
    expect(mergeHeads([root], [a, b])).toHaveLength(2);
    const resolution = newVersion(data, 'c', [a, b]); expect(mergeHeads([resolution], [a, b])).toEqual([resolution]);
    expect(compareVersions({ ...a, updatedAt: b.updatedAt }, b)).toBeLessThan(0);
  });
  it('treats uncertain long-offline ancestry as a conflict instead of guessing', () => {
    const data = createDefaults(), root = newVersion(data, 'a'); let latest = root;
    for (let i = 0; i < 140; i++) latest = newVersion(data, 'a', [latest]);
    expect(latest.ancestors).toHaveLength(128); expect(mergeHeads([root], [latest])).toHaveLength(2);
  });
  it('rejects unknown schema, conflicting IDs, ancestry cycles and too many heads', () => {
    const v = newVersion(createDefaults(), 'a');
    expect(() => parseGitHubDocument({ format: 'wrong', version: 2, heads: [v] })).toThrow();
    expect(() => mergeHeads([v], [{ ...v, updatedAt: v.updatedAt + 1 }])).toThrow();
    const w = newVersion(v.data, 'b'); expect(() => mergeHeads([{ ...v, ancestors: [w.id] }, { ...w, ancestors: [v.id] }])).toThrow();
    expect(() => mergeHeads(Array.from({ length: 9 }, () => newVersion(v.data, 'b')))).toThrow();
  });
});

describe('private GitHub synchronization', () => {
  it('initializes, protects the second device and syncs every backup field including settings', async () => {
    const { a, b } = await pair(), before = b.engine.snapshots()[0].data;
    expect(a.engine.getSnapshot().lastSyncedAt).not.toBeNull(); expect(sameData(a.store.getSnapshot().data, b.store.getSnapshot().data)).toBe(true);
    expect(before.day.id).not.toBe(b.store.getSnapshot().data.day.id);
    await a.store.commit(d => {
      d.settings = { personalStartMinutes: 540, theme: 'dark', soundEnabled: false, hapticsEnabled: false };
      d.templates = parseImport(JSON.stringify(legacyV1(Date.now()))).templates;
      setCompleted(d, d.day.id, d.tasks[0].id, true); startDay(d); setCompleted(d, d.day.id, d.tasks[1].id, true);
      d.day.wakeAt -= 10000;
    });
    await a.engine.sync(); await b.engine.sync();
    expect(sameData(a.store.getSnapshot().data, b.store.getSnapshot().data)).toBe(true);
    expect(b.store.getSnapshot().data.templates).toHaveLength(2); expect(b.store.getSnapshot().data.wakeHistory).toHaveLength(1);
    expect(b.storage.getItem(BACKUP_KEY)).toBeTruthy();
    expect(exportData(a.store.getSnapshot().data)).not.toContain(config.token);
    expect(JSON.stringify(a.cloud.record)).not.toContain(config.token);
  });
  it('retains both offline edits across restart, publishes conflict and never overwrites local state', async () => {
    const { cloud, a, b } = await pair(); cloud.offline = true;
    await change(a, 'phone edit'); await change(b, 'mac edit'); await a.engine.sync(); expect(a.engine.getSnapshot().error).toBe(true);
    cloud.offline = false;
    const resumedA = device(cloud, a.storage), resumedB = device(cloud, b.storage);
    await Promise.all([resumedA.engine.sync(), resumedB.engine.sync()]); await resumedA.engine.sync(); await resumedB.engine.sync();
    expect(cloud.record.document?.heads).toHaveLength(2);
    expect(resumedA.store.getSnapshot().data.tasks[0].name).toBe('phone edit'); expect(resumedB.store.getSnapshot().data.tasks[0].name).toBe('mac edit');
    expect(resumedA.engine.getSnapshot().hasConflict).toBe(true); expect(resumedB.engine.getSnapshot().hasConflict).toBe(true);
    expect(resumedB.engine.snapshots().some(s => s.data.tasks[0].name === 'phone edit')).toBe(true);
  });
  it('resolves only by explicit choice, converges, and can restore either retained copy', async () => {
    const { cloud, a, b } = await pair(); await change(a, 'keep phone'); await change(b, 'keep mac');
    await a.engine.sync(); await b.engine.sync(); await a.engine.sync();
    const chosen = a.engine.conflicts().find(v => v.data.tasks[0].name === 'keep phone')!;
    await a.engine.resolve(chosen.id); await b.engine.sync();
    expect(cloud.record.document?.heads).toHaveLength(1); expect(b.store.getSnapshot().data.tasks[0].name).toBe('keep phone');
    expect(b.engine.getSnapshot().hasConflict).toBe(false);
    const lost = a.engine.snapshots().find(s => s.data.tasks[0].name === 'keep mac')!;
    expect(parseImport(a.engine.exportSnapshot(lost.id)).tasks[0].name).toBe('keep mac');
    await a.engine.restoreSnapshot(lost.id); await a.engine.sync(); await b.engine.sync(); expect(b.store.getSnapshot().data.tasks[0].name).toBe('keep mac');
  });
  it('keeps edits made while a PUT is in flight queued for the next sync', async () => {
    const { cloud, a, b } = await pair(); await change(a, 'first');
    const write = cloud.write.bind(cloud); let changed = false;
    cloud.write = async (...args) => { if (!changed) { changed = true; await change(a, 'second'); } return write(...args); };
    await a.engine.sync(); await a.engine.sync(); await b.engine.sync();
    expect(b.store.getSnapshot().data.tasks[0].name).toBe('second'); expect(a.engine.getSnapshot().error).toBe(false);
  });
  it('recovers a failed queue write from the authoritative durable app state', async () => {
    const { cloud, a, b } = await pair(); a.storage.failKey = SYNC_STATE_KEY; await change(a, 'durable task');
    expect(a.engine.getSnapshot().error).toBe(true); a.storage.failKey = '';
    const resumed = device(cloud, a.storage); await resumed.engine.sync(); await b.engine.sync();
    expect(b.store.getSnapshot().data.tasks[0].name).toBe('durable task');
  });
  it('recovers an upload whose successful response was lost', async () => {
    const { cloud, a, b } = await pair(); await change(a, 'lost acknowledgement');
    const write = cloud.write.bind(cloud); cloud.write = async (...args) => { await write(...args); throw new SyncRequestError('network'); };
    await a.engine.sync(); cloud.write = write;
    const resumed = device(cloud, a.storage); await resumed.engine.sync(); await b.engine.sync();
    expect(cloud.record.document?.heads).toHaveLength(1); expect(resumed.engine.getSnapshot().hasConflict).toBe(false);
    expect(b.store.getSnapshot().data.tasks[0].name).toBe('lost acknowledgement');
  });
  it('rereads and retries after a compare-and-swap rejection', async () => {
    const { cloud, a, b } = await pair(); await change(a, 'local branch');
    const write = cloud.write.bind(cloud), reads = cloud.reads; let rejected = false;
    cloud.write = async (...args) => { if (!rejected) { rejected = true; return false; } return write(...args); };
    await a.engine.sync(); await b.engine.sync();
    expect(rejected).toBe(true); expect(cloud.reads - reads).toBeGreaterThanOrEqual(3); expect(b.store.getSnapshot().data.tasks[0].name).toBe('local branch');
  });
  it.each([SNAPSHOTS_KEY, BACKUP_KEY, STORAGE_KEY])('stops a remote replacement if %s cannot be saved', async failKey => {
    const { a, b } = await pair(); const before = b.store.getSnapshot().data;
    await change(a, 'remote'); await a.engine.sync(); b.storage.failKey = failKey; await b.engine.sync();
    expect(b.engine.getSnapshot().error).toBe(true); expect(b.store.getSnapshot().data).toEqual(before);
    b.storage.failKey = ''; await b.engine.sync(true); expect(b.store.getSnapshot().data.tasks[0].name).toBe('remote');
  });
  it('does not connect if initial snapshots or credential persistence fail', async () => {
    for (const failKey of [SNAPSHOTS_KEY, CREDENTIALS_KEY]) {
      const d = device(); const before = d.store.getSnapshot().data; d.storage.failKey = failKey;
      await expect(d.engine.connect(config, 'local')).rejects.toThrow();
      expect(d.storage.getItem(CREDENTIALS_KEY)).toBeNull(); expect(d.store.getSnapshot().data).toEqual(before); expect(d.cloud.writes).toBe(0);
    }
  });
  it('stops if the remote file is deleted or malformed rather than resetting it', async () => {
    const { cloud, a } = await pair(); const before = a.store.getSnapshot().data, writes = cloud.writes;
    cloud.record = { branch: 'main', sha: null, document: null }; await a.engine.sync();
    expect(a.engine.getSnapshot().message).toContain('删除'); expect(cloud.writes).toBe(writes); expect(a.store.getSnapshot().data).toEqual(before);
  });
  it('keeps a concurrent local edit when another device selects a conflict version', async () => {
    const { a, b } = await pair(); await change(a, 'a'); await change(b, 'b'); await a.engine.sync(); await b.engine.sync(); await a.engine.sync();
    const chosen = a.engine.conflicts()[0].id;
    await change(b, 'new offline edit'); await a.engine.resolve(chosen); await b.engine.sync();
    expect(b.engine.getSnapshot().hasConflict).toBe(true); expect(b.store.getSnapshot().data.tasks[0].name).toBe('new offline edit');
    expect(b.cloud.record.document?.heads.some(h => h.data.tasks[0].name === 'new offline edit')).toBe(true);
  });
  it('does not increase revisions or create commits during idle polls, and restores the last success time', async () => {
    const a = device(); await a.engine.connect(config, 'local'); const revision = a.store.getSnapshot().data.revision, writes = a.cloud.writes;
    await a.engine.sync(); await a.engine.sync(); expect(a.store.getSnapshot().data.revision).toBe(revision); expect(a.cloud.writes).toBe(writes);
    expect(device(a.cloud, a.storage).engine.getSnapshot().lastSyncedAt).not.toBeNull();
  });
  it('debounces uploads without dropping a newer local version', async () => {
    const cloud = new Cloud(), a = device(cloud, new MemoryStorage(), 30_000); await a.engine.connect(config, 'local');
    await change(a, 'queued'); await a.engine.sync(); expect(cloud.writes).toBe(1); expect(a.engine.getSnapshot().message).toContain('等待');
    expect(a.store.getSnapshot().data.tasks[0].name).toBe('queued');
  });
  it('disconnect aborts an in-flight read and removes only credentials and sync queue', async () => {
    const { cloud, a } = await pair(); const before = a.store.getSnapshot().data;
    let unblock!: () => void, started!: () => void;
    const ready = new Promise<void>(r => { started = r; }), gate = new Promise<void>(r => { unblock = r; });
    cloud.read = async () => { started(); await gate; return structuredClone(cloud.record); };
    const running = a.engine.sync(); await ready; a.engine.disconnect(); unblock(); await running;
    expect(a.storage.getItem(CREDENTIALS_KEY)).toBeNull(); expect(a.storage.getItem(SYNC_STATE_KEY)).toBeNull();
    expect(a.store.getSnapshot().data).toEqual(before); expect(a.engine.snapshots().length).toBeGreaterThan(0); expect(a.engine.getSnapshot().connected).toBe(false);
    expect(a.engine.getSnapshot().error).toBe(false);
  });
  it('disconnect during the connection check cannot recreate the deleted credential', async () => {
    const a = device(), before = a.store.getSnapshot().data;
    let unblock!: () => void, started!: () => void;
    const ready = new Promise<void>(r => { started = r; }), gate = new Promise<void>(r => { unblock = r; });
    const read = a.cloud.read.bind(a.cloud);
    a.cloud.read = async () => { started(); await gate; return read(); };
    const connecting = a.engine.connect(config, 'local');
    const assertion = expect(connecting).rejects.toThrow('取消');
    await ready; a.engine.disconnect(); unblock(); await assertion;
    expect(a.storage.getItem(CREDENTIALS_KEY)).toBeNull(); expect(a.cloud.writes).toBe(0);
    expect(a.store.getSnapshot().data).toEqual(before);
  });
  it('keeps a reused snapshot among the most recent 30 when a new conflict version is archived', async () => {
    const { a, b } = await pair(); await change(a, 'phone edit'); await change(b, 'mac edit'); await b.engine.sync();
    const local = a.store.getSnapshot().data;
    const snapshots = Array.from({ length: 29 }, (_, i) => {
      const data = structuredClone(local); data.tasks[0].name = `older version ${i}`;
      return { id: `older-${i}`, at: Date.now() - i, reason: '旧快照', data };
    });
    snapshots.push({ id: 'reused-local', at: Date.now() - 1000, reason: '旧快照', data: local });
    a.storage.setItem(SNAPSHOTS_KEY, JSON.stringify(snapshots));
    await a.engine.sync();
    expect(a.engine.getSnapshot().hasConflict).toBe(true);
    expect(a.engine.snapshots()).toHaveLength(30);
    expect(a.engine.snapshots().some(s => s.data.tasks[0].name === 'phone edit')).toBe(true);
    expect(a.engine.snapshots().some(s => s.data.tasks[0].name === 'mac edit')).toBe(true);
  });
  it('does not claim credential deletion succeeded if browser storage refuses it', async () => {
    const a = device(); await a.engine.connect(config, 'local'); a.storage.failRemove = true;
    expect(() => a.engine.disconnect()).toThrow('未能清除'); expect(a.storage.getItem(CREDENTIALS_KEY)).not.toBeNull();
  });
  it('never uploads memory-only edits after durable local storage has failed', async () => {
    const a = device(); await a.engine.connect(config, 'local'); const writes = a.cloud.writes;
    a.storage.failKey = STORAGE_KEY; await change(a, 'memory only'); await a.engine.sync();
    expect(a.engine.getSnapshot().error).toBe(true); expect(a.cloud.writes).toBe(writes);
  });
});

function response(data: unknown, status = 200, headers?: Record<string, string>) { return new Response(JSON.stringify(data), { status, headers }); }
const privateRepo = { private: true, visibility: 'private', default_branch: 'main' };
const signal = () => new AbortController().signal;
describe('GitHub transport privacy, CAS and safe errors', () => {
  it('round trips Unicode with large payloads without overflowing the argument stack', () => {
    const text = '早餐🌅'.repeat(20000); expect(decodeContent(encodeContent(text))).toBe(text);
  });
  it('only accepts fine-grained PATs and plain repository names', () => {
    expect(validateConfig(config)).toEqual(config);
    for (const value of [{ ...config, owner: 'https://evil.test' }, { ...config, repo: '../public' }, { ...config, token: 'classic-token' }]) expect(() => validateConfig(value)).toThrow();
  });
  it('refuses to read or upload data to a public repository', async () => {
    const fetcher = vi.fn(async () => response({ ...privateRepo, private: false, visibility: 'public' }));
    const transport = new GitHubTransport(fetcher as typeof fetch);
    await expect(transport.read(config, signal())).rejects.toThrow('私有'); expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('rechecks privacy immediately before every upload', async () => {
    const fetcher = vi.fn(async () => response({ ...privateRepo, private: false, visibility: 'public' }));
    const transport = new GitHubTransport(fetcher as typeof fetch);
    await expect(transport.write(config, { sha: null, branch: 'main', document: null }, documentOf([newVersion(createDefaults(), 'a')]), signal())).rejects.toThrow('私有');
    expect(fetcher.mock.calls).toHaveLength(1);
  });
  it('treats a missing file as empty only after verifying access to a private repository', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response(privateRepo)).mockResolvedValueOnce(response({}, 404));
    expect(await new GitHubTransport(fetcher).read(config, signal())).toEqual({ sha: null, branch: 'main', document: null });
    const inaccessible = vi.fn().mockResolvedValue(response({}, 404));
    await expect(new GitHubTransport(inaccessible).read(config, signal())).rejects.toThrow('无权访问'); expect(inaccessible).toHaveBeenCalledTimes(1);
  });
  it('uses the SHA for CAS and sends the token only in an HTTPS Authorization header', async () => {
    const doc = documentOf([newVersion(createDefaults(), 'a')]);
    const fetcher = vi.fn().mockResolvedValueOnce(response(privateRepo)).mockResolvedValueOnce(response({}, 409));
    const transport = new GitHubTransport(fetcher);
    expect(await transport.write(config, { branch: 'main', sha: 'old-sha', document: doc }, doc, signal())).toBe(false);
    const [url, init] = fetcher.mock.calls[1]; const body = JSON.parse(init.body);
    expect(url).toBe('https://api.github.com/repos/test-user/private-clock/contents/relative-clock-sync.json');
    expect(url).not.toContain(config.token); expect(init.body).not.toContain(config.token); expect(init.headers.Authorization).toBe(`Bearer ${config.token}`);
    expect(init.redirect).toBe('error'); expect(init.cache).toBe('no-store'); expect(body.sha).toBe('old-sha'); expect(JSON.parse(decodeContent(body.content))).toEqual(doc);
  });
  it('reads and validates complete Unicode content using the default branch', async () => {
    const doc = documentOf([newVersion(createDefaults(), 'a')]), raw = JSON.stringify(doc);
    const fetcher = vi.fn().mockResolvedValueOnce(response({ ...privateRepo, default_branch: 'data/clock' })).mockResolvedValueOnce(response({ type: 'file', size: new TextEncoder().encode(raw).length, sha: 'a'.repeat(40), encoding: 'base64', content: encodeContent(raw) }));
    expect((await new GitHubTransport(fetcher).read(config, signal())).document).toEqual(doc);
    expect(fetcher.mock.calls[1][0]).toContain('ref=data%2Fclock');
  });
  it.each([401, 403, 429, 500])('redacts server error bodies for HTTP %s', async status => {
    const fetcher = vi.fn().mockResolvedValue(response({ message: config.token }, status));
    const result = new GitHubTransport(fetcher).read(config, signal());
    await expect(result).rejects.toThrow(); try { await result; } catch (error) { expect(String(error)).not.toContain(config.token); }
  });
  it('redacts malformed JSON and fetch errors that could contain secrets', async () => {
    for (const fetcher of [vi.fn().mockResolvedValue(new Response(config.token)), vi.fn().mockRejectedValue(new Error(config.token))]) {
      try { await new GitHubTransport(fetcher).read(config, signal()); throw new Error('should reject'); } catch (error) { expect(String(error)).not.toContain(config.token); }
    }
  });
  it('rejects oversized, corrupt and unknown-version data without attempting an upload', async () => {
    for (const file of [{ size: MAX_SYNC_BYTES + 1, content: '' }, { size: 10, content: encodeContent('not json') }, { size: 10, content: encodeContent('{"version":99}') }]) {
      const fetcher = vi.fn().mockResolvedValueOnce(response(privateRepo)).mockResolvedValueOnce(response({ type: 'file', encoding: 'base64', sha: 'a'.repeat(40), ...file }));
      await expect(new GitHubTransport(fetcher).read(config, signal())).rejects.toThrow(); expect(fetcher).toHaveBeenCalledTimes(2);
    }
  });
  it('times out even if a response body stalls after headers', async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn(async (_url: unknown, init: RequestInit | undefined) => ({ ok: true, status: 200, headers: new Headers(), text: () => new Promise<string>((_resolve, reject) => { init!.signal!.addEventListener('abort', () => reject(new Error('timeout'))); }) } as Response));
      const result = new GitHubTransport(fetcher as typeof fetch).read(config, signal());
      const assertion = expect(result).rejects.toThrow('超时'); await vi.advanceTimersByTimeAsync(15001); await assertion;
    } finally { vi.useRealTimers(); }
  });
});
