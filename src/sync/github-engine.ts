import { exportData, validateData, type AppData } from '../core/model';
import { DataStore, type StoragePort } from '../core/storage';
import { documentOf, mergeHeads, newVersion, parseVersion, sameData, sameDocument, type GitHubDocument, type SyncVersion } from './github-protocol';
import { GitHubTransport, SyncRequestError, validateConfig, type GitHubConfig, type GitHubTransportPort } from './github';

export const CREDENTIALS_KEY = 'relative-clock.github.credentials.v1';
export const SYNC_STATE_KEY = 'relative-clock.github.state.v1';
export const SNAPSHOTS_KEY = 'relative-clock.github.snapshots.v1';
const DEVICE_KEY = 'relative-clock.github.device.v1';
const POLL_MS = 30_000, WRITE_INTERVAL_MS = 30_000;
interface SyncState {
  base: SyncVersion | null;
  pending: SyncVersion | null;
  observed: AppData;
  conflicts: SyncVersion[];
  lastSyncedAt: number | null;
  lastUploadedAt: number | null;
  lastError: string;
}
export interface RecoverySnapshot { id: string; at: number; reason: string; data: AppData }
export interface GitHubSyncStatus {
  connected: boolean; busy: boolean; error: boolean; message: string;
  lastSyncedAt: number | null; lastAttemptAt: number | null; hasConflict: boolean; snapshotCount: number;
}
export class GitHubSyncEngine {
  private status: GitHubSyncStatus = { connected: false, busy: false, error: false, message: '尚未连接', lastSyncedAt: null, lastAttemptAt: null, hasConflict: false, snapshotCount: 0 };
  private listeners = new Set<() => void>();
  private working: Promise<void> | null = null;
  private controller: AbortController | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = true;
  private generation = 0;
  private failures = 0;
  private retryAt = 0;
  private hardRetryAt = 0;
  private writeAt = 0;
  constructor(private store: DataStore, private storage: StoragePort | null, private transport: GitHubTransportPort = new GitHubTransport(), private writeIntervalMs = WRITE_INTERVAL_MS) {
    try {
      const connected = !!this.credentials(), state = connected ? this.state() : null;
      this.status = { ...this.status, connected, lastSyncedAt: state?.lastSyncedAt ?? null, hasConflict: !!state?.conflicts.length,
        snapshotCount: this.snapshots().length, error: !!state?.lastError, message: state?.lastError || (connected ? (state?.conflicts.length ? '发现同时修改，已保留双方版本，等待选择' : '等待自动同步') : '尚未连接') };
    } catch { this.status = { ...this.status, error: true, message: '同步连接记录无法读取，请断开并重新连接。本机任务仍保留。' }; }
    store.onLocalCommit((_before, after) => {
      try {
        if (!this.credentials()) return;
        const state = this.recover(this.state(), after);
        this.save(state);
        this.update({ message: state.conflicts.length ? '发现同时修改，已保留双方版本，等待选择' : '本机更改已保存，等待同步', error: false });
        this.schedule(2000);
      } catch { this.update({ error: true, message: '同步队列暂时无法保存，本机数据仍保留；请检查存储空间或导出备份。' }); }
    });
  }
  getSnapshot = () => this.status;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private update(patch: Partial<GitHubSyncStatus>) { this.status = { ...this.status, ...patch }; this.listeners.forEach(listener => listener()); }
  private credentials(): GitHubConfig | null {
    const raw = this.storage?.getItem(CREDENTIALS_KEY);
    try { return raw ? validateConfig(JSON.parse(raw)) : null; }
    catch { throw new Error('同步凭据无法读取，请断开并重新连接。'); }
  }
  configuration(): Pick<GitHubConfig, 'owner' | 'repo'> | null {
    try { const config = this.credentials(); return config ? { owner: config.owner, repo: config.repo } : null; } catch { return null; }
  }
  private state(): SyncState {
    const raw = this.storage?.getItem(SYNC_STATE_KEY);
    if (!raw) throw new Error('同步队列缺失，请断开并重新连接；本机数据仍保留。');
    try {
      const s = JSON.parse(raw);
      if (!Array.isArray(s.conflicts) || s.conflicts.length > 8 || (s.lastSyncedAt !== null && (!Number.isSafeInteger(s.lastSyncedAt) || s.lastSyncedAt < 0))) throw new Error();
      if (s.lastUploadedAt !== undefined && s.lastUploadedAt !== null && (!Number.isSafeInteger(s.lastUploadedAt) || s.lastUploadedAt < 0)) throw new Error();
      return { base: s.base ? parseVersion(s.base) : null, pending: s.pending ? parseVersion(s.pending) : null, observed: validateData(s.observed), conflicts: s.conflicts.map(parseVersion), lastSyncedAt: s.lastSyncedAt, lastUploadedAt: s.lastUploadedAt ?? null, lastError: '' };
      // Error text is deliberately not deserialized: it could contain an old credential.
    } catch { throw new Error('同步队列格式异常，请先导出备份，再断开并重新连接。'); }
  }
  private save(state: SyncState) {
    if (!this.storage) throw new Error('本机存储不可用，不能保存同步连接。');
    this.storage.setItem(SYNC_STATE_KEY, JSON.stringify(state));
  }
  private deviceId() {
    if (!this.storage) throw new Error('本机存储不可用。');
    let actor = this.storage.getItem(DEVICE_KEY);
    if (!actor || !/^[\w-]{1,80}$/.test(actor)) { actor = crypto.randomUUID(); this.storage.setItem(DEVICE_KEY, actor); }
    return actor;
  }
  private recover(state: SyncState, current: AppData): SyncState {
    if (!sameData(state.observed, current)) state.pending = newVersion(current, this.deviceId(), [state.pending || state.base].filter((v): v is SyncVersion => !!v));
    state.observed = current;
    return state;
  }
  snapshots(): RecoverySnapshot[] {
    const raw = this.storage?.getItem(SNAPSHOTS_KEY); if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length > 30) throw new Error('同步快照记录无法读取，请先导出本机备份。');
    return parsed.map(s => {
      if (typeof s.id !== 'string' || !Number.isSafeInteger(s.at) || typeof s.reason !== 'string') throw new Error('同步快照格式异常。');
      return { id: s.id, at: s.at, reason: s.reason, data: validateData(s.data) };
    });
  }
  private archive(entries: { data: AppData; reason: string }[]) {
    if (!this.storage) throw new Error('无法保存覆盖前快照，已停止同步。');
    try {
      let snapshots = this.snapshots();
      for (const entry of entries) {
        const previous = snapshots.find(s => sameData(s.data, entry.data));
        // A reused recovery point is recent again; don't evict it behind older entries.
        snapshots = [{ id: previous?.id ?? crypto.randomUUID(), at: Date.now(), reason: entry.reason, data: validateData(entry.data) }, ...snapshots.filter(s => s.id !== previous?.id)];
      }
      this.storage.setItem(SNAPSHOTS_KEY, JSON.stringify(snapshots.slice(0, 30)));
      this.update({ snapshotCount: Math.min(30, snapshots.length) });
    } catch { throw new Error('覆盖前快照未能保存，操作尚未执行。请导出数据并检查存储空间。'); }
  }
  conflicts(): SyncVersion[] { try { return this.state().conflicts; } catch { return []; } }
  exportSnapshot(id: string) {
    const snapshot = this.snapshots().find(s => s.id === id);
    if (!snapshot) throw new Error('找不到这份快照，请刷新列表。');
    return exportData(snapshot.data);
  }
  async restoreSnapshot(id: string) {
    const snapshot = this.snapshots().find(s => s.id === id);
    if (!snapshot) throw new Error('找不到这份快照，请刷新列表。');
    await this.store.commit(draft => {
      this.archive([{ data: draft, reason: '恢复快照前' }]); Object.assign(draft, snapshot.data);
    }, { backup: true });
  }
  async inspect(input: GitHubConfig) {
    const config = validateConfig(input), remote = await this.transport.read(config, new AbortController().signal);
    return { owner: config.owner, repo: config.repo, versions: remote.document?.heads.length ?? 0, tasks: remote.document?.heads[0].data.tasks.length ?? null };
  }
  async connect(input: GitHubConfig, use: 'local' | 'remote') {
    if (this.credentials()) throw new Error('请先断开现有连接。');
    const config = validateConfig(input);
    const generation = ++this.generation, controller = new AbortController(); this.controller = controller;
    // Verify privacy before storing a credential or enabling any upload.
    await this.transport.read(config, controller.signal);
    if (generation !== this.generation || controller.signal.aborted) throw new Error('连接已取消。');
    await this.store.commit(draft => {
      if (generation !== this.generation || controller.signal.aborted) throw new Error('连接已取消。');
      if (this.credentials()) throw new Error('另一个页面已建立同步连接，请先断开现有连接。');
      this.archive([{ data: draft, reason: '连接同步前' }]);
    }, { origin: 'sync', skipUnchanged: true, afterPersist: current => {
      const state: SyncState = { base: null, pending: use === 'local' ? newVersion(current, this.deviceId()) : null, observed: current, conflicts: [], lastSyncedAt: null, lastUploadedAt: null, lastError: '' };
      this.save(state);
      try { this.storage!.setItem(CREDENTIALS_KEY, JSON.stringify(config)); }
      catch { this.storage?.removeItem(SYNC_STATE_KEY); throw new Error('Token 未能保存在本机，连接尚未建立。'); }
    } });
    this.retryAt = 0; this.hardRetryAt = 0; this.failures = 0; this.writeAt = 0;
    this.update({ connected: true, lastSyncedAt: null, error: false, message: '正在连接…' });
    await this.sync();
  }
  disconnect() {
    // Erase credentials first. A failed deletion must not be reported as success.
    try { this.storage?.removeItem(CREDENTIALS_KEY); }
    catch { throw new Error('Token 未能清除，请检查浏览器存储权限。'); }
    this.generation++; this.controller?.abort(); clearTimeout(this.timer);
    try { this.storage?.removeItem(SYNC_STATE_KEY); } catch { /* Contains only data; credential already erased. */ }
    this.update({ connected: false, busy: false, error: false, hasConflict: false, lastSyncedAt: null, message: '已断开并清除本设备 Token，本机数据和恢复快照保留' });
  }
  private schedule(delay = POLL_MS) {
    clearTimeout(this.timer);
    if (this.stopped || !this.status.connected) return;
    this.timer = setTimeout(() => {
      if (document.visibilityState === 'visible') void this.sync(); else this.schedule();
    }, Math.max(delay, this.retryAt - Date.now()));
  }
  start() {
    this.stopped = false;
    const resume = () => { if (document.visibilityState === 'visible') void this.sync(true); };
    const changed = (event: StorageEvent) => {
      if (event.key === CREDENTIALS_KEY || event.key === null) {
        this.generation++; this.controller?.abort();
        try {
          if (this.credentials()) { this.publishStatus(); resume(); }
          else this.update({ connected: false, busy: false, hasConflict: false, message: '已断开并清除 Token，本机数据保留' });
        } catch { this.update({ error: true, message: '同步连接记录无法读取，请清除凭据后重新连接。' }); }
      } else if (event.key === SYNC_STATE_KEY) {
        try {
          if (!this.credentials()) return;
          const state = this.state(); this.publishStatus();
          // A success timestamp from another tab must not trigger a polling echo.
          const previous = event.oldValue ? JSON.parse(event.oldValue) : null;
          if (state.pending && state.pending.id !== previous?.pending?.id) this.schedule(2000);
        } catch { this.update({ error: true, message: '同步队列暂时无法读取，本机数据保留。' }); }
      } else if (event.key === SNAPSHOTS_KEY) {
        try { this.update({ snapshotCount: this.snapshots().length }); } catch { /* Reported when recovery is opened. */ }
      }
    };
    window.addEventListener('online', resume); window.addEventListener('focus', resume); window.addEventListener('pageshow', resume); window.addEventListener('storage', changed); document.addEventListener('visibilitychange', resume);
    void this.sync();
    return () => { this.stopped = true; clearTimeout(this.timer); this.controller?.abort(); window.removeEventListener('online', resume); window.removeEventListener('focus', resume); window.removeEventListener('pageshow', resume); window.removeEventListener('storage', changed); document.removeEventListener('visibilitychange', resume); };
  }
  sync = (retryNetworkError = false): Promise<void> => {
    if (this.working) return this.working;
    if (retryNetworkError && Date.now() >= this.hardRetryAt) this.retryAt = 0;
    if (Date.now() < this.retryAt) { this.schedule(); return Promise.resolve(); }
    const generation = this.generation;
    const run = () => this.cycle();
    const locked = () => typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('relative-clock-github-sync', run) : run();
    this.working = Promise.resolve().then(locked).catch(error => {
      if (generation !== this.generation) return;
      this.failures++;
      const delay = Math.max(error instanceof SyncRequestError ? error.retryAfterMs : 0, Math.min(300_000, POLL_MS * 2 ** Math.min(this.failures - 1, 4)));
      this.retryAt = Date.now() + delay;
      this.hardRetryAt = Date.now() + (error instanceof SyncRequestError ? error.retryAfterMs : 0);
      // Application and protocol errors are authored locally, never API response text.
      const message = typeof navigator !== 'undefined' && navigator.onLine === false ? '当前离线，更改已保存在本机，联网后自动重试' : (error instanceof Error ? error.message : '同步失败，本机数据已保留。');
      this.update({ error: true, message });
    }).finally(() => { this.working = null; if (generation === this.generation) this.update({ busy: false }); this.schedule(); });
    return this.working;
  };
  private async cycle() {
    const config = this.credentials();
    if (!config) { this.update({ connected: false, busy: false, hasConflict: false, message: '尚未连接' }); return; }
    const generation = this.generation, credential = JSON.stringify(config), controller = new AbortController(); this.controller = controller;
    const active = () => generation === this.generation && !controller.signal.aborted && JSON.stringify(this.credentials()) === credential;
    this.update({ connected: true, busy: true, lastAttemptAt: Date.now() });
    for (let attempt = 0; attempt < 3; attempt++) {
      const remote = await this.transport.read(config, controller.signal);
      if (!active()) return;
      let outgoing: GitHubDocument | null = null;
      let prepared: SyncState | null = null;
      await this.store.commit(draft => {
        if (!active()) return;
        const state = this.recover(this.state(), draft);
        if (state.base && !remote.document) throw new Error('远端同步文件已被删除，已暂停以保护数据。请检查私有仓库历史，或断开后重新连接。');
        if (!remote.document && !state.pending) state.pending = newVersion(draft, this.deviceId());
        const local = state.pending || state.base;
        const heads = mergeHeads(remote.document?.heads ?? [], local ? [local] : []);
        outgoing = documentOf(heads);
        state.conflicts = heads.length > 1 ? heads : [];
        if (heads.length > 1) {
          this.archive([{ data: draft, reason: '同步冲突：本机' }, ...heads.map(h => ({ data: h.data, reason: `同步冲突：设备 ${h.deviceId.slice(0, 8)}` }))]);
        } else if (sameDocument(remote.document, outgoing)) {
          if (!sameData(draft, heads[0].data)) { this.archive([{ data: draft, reason: '接收远端前' }]); Object.assign(draft, heads[0].data); }
          state.base = heads[0]; state.pending = null;
        }
        // This synchronous callback runs under the same write lock as local edits.
        prepared = state;
      }, { origin: 'sync', backup: true, skipUnchanged: true, afterPersist: current => {
        if (prepared && active()) this.save({ ...prepared, observed: current });
      } });
      if (!active() || !outgoing) return;
      const document: GitHubDocument = outgoing;
      if (!sameDocument(remote.document, document)) {
        const nextWriteAt = Math.max(this.writeAt, (this.state().lastUploadedAt ?? 0) + this.writeIntervalMs);
        if (Date.now() < nextWriteAt) { this.publishStatus('本机更改已保存，等待下次同步'); return; }
        if (!await this.transport.write(config, remote, document, controller.signal)) continue;
        this.writeAt = Date.now() + this.writeIntervalMs;
        if (!active()) return;
        await this.store.commit(draft => {
          const state = this.recover(this.state(), draft);
          state.lastUploadedAt = Date.now();
          if (document.heads.length === 1) {
            state.base = document.heads[0];
            if (state.pending?.id === document.heads[0].id) state.pending = null;
            // A remote resolution can only clear conflicts it actually descends from.
            state.conflicts = state.conflicts.filter(h => !document.heads[0].ancestors.includes(h.id));
            if (state.conflicts.length < 2) state.conflicts = [];
          }
          this.save(state);
        }, { origin: 'sync', skipUnchanged: true });
      }
      if (!active()) return;
      this.failures = 0; this.retryAt = 0; this.hardRetryAt = 0;
      const latest = this.state();
      if (!latest.pending && !latest.conflicts.length) {
        latest.lastSyncedAt = Date.now(); this.save(latest);
      }
      this.publishStatus(); return;
    }
    throw new Error('其他设备正在保存，已保留所有版本，稍后自动重试。');
  }
  private publishStatus(pendingMessage = '本机更改已保存，等待同步') {
    const state = this.state();
    this.update({ connected: true, hasConflict: state.conflicts.length > 1, lastSyncedAt: state.lastSyncedAt, error: false,
      message: state.conflicts.length > 1 ? '发现同时修改，已保留双方版本，等待选择' : state.pending ? pendingMessage : '同步成功，其他设备打开应用后会自动更新' });
  }
  async resolve(versionId: string) {
    if (!this.credentials()) throw new Error('请先连接同步。');
    // Refresh before choosing so a stale dialog cannot erase an unseen branch.
    await this.sync();
    let resolution: SyncVersion[] = [];
    await this.store.commit(draft => {
      const state = this.recover(this.state(), draft), heads = mergeHeads(state.conflicts, state.pending ? [state.pending] : []);
      const selected = heads.find(h => h.id === versionId);
      if (heads.length < 2 || !selected) throw new Error('冲突版本已变化，请重新查看并选择。');
      this.archive([{ data: draft, reason: '处理冲突前：本机' }, ...heads.map(h => ({ data: h.data, reason: '处理冲突前：保留版本' }))]);
      Object.assign(draft, selected.data); resolution = heads;
    }, { origin: 'sync', backup: true, afterPersist: current => {
      const state = this.state(); this.save({ ...state, observed: current, pending: newVersion(current, this.deviceId(), resolution), conflicts: [] });
    } });
    this.update({ hasConflict: false, error: false, message: '选择已保存在本机，等待同步' });
    await this.sync();
  }
}
