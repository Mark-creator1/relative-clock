import { exportData, type AppData } from '../core/model';
import { DataStore, type StoragePort } from '../core/storage';
import { decrypt, deriveKeys, encrypt, normalizeCode, type Envelope } from './crypto';
import { applyDocument, canonical, editDocument, fromData, mergeDocuments, parseDocument, type SyncDocument } from './protocol';
export const SYNC_KEY = 'relative-clock.sync.v1';
export const CONFLICT_KEY = 'relative-clock.sync-backup.v1';
interface Pairing { code: string; actor: string; doc: SyncDocument; observed: AppData }
export interface CloudRecord { revision: number; envelope: Envelope | null }
export interface Transport { read(token: string): Promise<CloudRecord>; write(token: string, revision: number, envelope: Envelope): Promise<boolean> }
export interface SyncStatus { connected: boolean; busy: boolean; message: string; error: boolean; hasConflict: boolean }
export class HttpTransport implements Transport {
  constructor(private endpoint: string) {}
  private async request(token: string, body?: unknown) {
    const response = await fetch(this.endpoint, { method: body ? 'PUT' : 'GET', cache: 'no-store', credentials: 'omit', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000) });
    if (response.status === 401) throw new Error('同步码不正确，请重新连接。');
    if (response.status !== 409 && !response.ok) throw new Error('同步服务暂不可用。更改已留在本机，稍后自动重试。');
    return response;
  }
  async read(token: string): Promise<CloudRecord> {
    const data = await (await this.request(token)).json();
    if (!Number.isSafeInteger(data.revision) || data.revision < 0 || (data.revision > 0 && !data.envelope)) throw new Error('同步服务返回无效记录。');
    return data;
  }
  async write(token: string, revision: number, envelope: Envelope) { return (await this.request(token, { revision, envelope })).status !== 409; }
}
export class SyncEngine {
  private status: SyncStatus = { connected: false, busy: false, message: '尚未连接', error: false, hasConflict: false };
  private listeners = new Set<() => void>();
  private working: Promise<void> | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = true;
  private generation = 0;
  private failures = 0;
  constructor(private store: DataStore, private storage: StoragePort | null, private transport: Transport | null) {
    try { const connected = !!this.pairing(); this.status = { ...this.status, connected, message: connected ? '正在检查同步…' : '尚未连接', hasConflict: !!storage?.getItem(CONFLICT_KEY) }; }
    catch { this.status = { ...this.status, error: true, message: '同步连接记录无法读取，请重新连接；本机任务仍保留。' }; }
    store.onLocalCommit((before, after) => {
      try {
        const pair = this.pairing(); if (!pair) return;
        const doc = editDocument(pair.doc, pair.observed || before, after, pair.actor);
        if (canonical(doc) === canonical(pair.doc)) return;
        this.save({ ...pair, doc, observed: after }); this.update({ message: '有更改等待同步', error: false }); this.schedule(300);
      } catch { this.update({ error: true, message: '同步队列未能保存，请导出本机备份并检查存储空间。' }); }
    });
  }
  available = () => !!this.transport;
  getSnapshot = () => this.status;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private update(patch: Partial<SyncStatus>) { this.status = { ...this.status, ...patch }; this.listeners.forEach(f => f()); }
  private pairing(): Pairing | null {
    const raw = this.storage?.getItem(SYNC_KEY); if (!raw) return null;
    const pair = JSON.parse(raw) as Pairing;
    normalizeCode(pair.code); pair.doc = parseDocument(pair.doc);
    if (!/^[\w-]{1,80}$/.test(pair.actor)) throw new Error('invalid pairing');
    return pair;
  }
  private save(pair: Pairing) { if (!this.storage) throw new Error('本机存储不可用，暂时不能连接同步。'); const raw = JSON.stringify(pair); if (this.storage.getItem(SYNC_KEY) !== raw) this.storage.setItem(SYNC_KEY, raw); }
  code() { try { return this.pairing()?.code || ''; } catch { return ''; } }
  conflictBackup() { return this.storage?.getItem(CONFLICT_KEY) || ''; }
  async inspect(input: string) {
    if (!this.transport) throw new Error('同步服务尚未配置。');
    const code = normalizeCode(input), keys = await deriveKeys(code), cloud = await this.transport.read(keys.token);
    const doc = cloud.envelope ? await decrypt(cloud.envelope, keys.key) : null;
    return { code, tasks: doc?.schedule.value.tasks.length ?? null, wakeAt: doc?.day.value.wakeAt ?? null };
  }
  async connect(input: string) {
    if (!this.transport) throw new Error('同步服务尚未配置。');
    if (this.pairing()?.code === normalizeCode(input)) { await this.sync(); return; }
    const generation = ++this.generation;
    const code = normalizeCode(input), keys = await deriveKeys(code), cloud = await this.transport.read(keys.token);
    const remote = cloud.envelope ? await decrypt(cloud.envelope, keys.key) : null;
    const check = () => { if (generation !== this.generation) throw new Error('连接已取消，本机数据保留。'); };
    check();
    const actor = crypto.randomUUID();
    // This commit shares the app write lock with task edits and other tabs.
    let doc: SyncDocument;
    await this.store.commit(draft => {
      check();
      doc = remote || fromData(draft, actor);
      Object.assign(draft, applyDocument(draft, doc));
    }, { backup: true, origin: 'sync', afterPersist: next => { check(); this.save({ code, actor, doc, observed: next }); } });
    this.update({ connected: true, error: false, message: '正在连接…' });
    await this.working; check();
    await this.sync();
  }
  disconnect() {
    this.generation++; this.storage?.removeItem(SYNC_KEY); clearTimeout(this.timer);
    this.update({ connected: false, busy: false, message: '已断开，本机任务保留', error: false });
  }
  private schedule(delay = 5000) {
    clearTimeout(this.timer);
    if (this.stopped) return;
    this.timer = setTimeout(() => { if (typeof document === 'undefined' || document.visibilityState === 'visible') void this.sync(); else this.schedule(); }, delay);
  }
  start() {
    this.stopped = false;
    const resume = () => { if (document.visibilityState === 'visible') void this.sync(); };
    window.addEventListener('online', resume); window.addEventListener('focus', resume); window.addEventListener('pageshow', resume); document.addEventListener('visibilitychange', resume);
    void this.sync();
    return () => { this.stopped = true; clearTimeout(this.timer); window.removeEventListener('online', resume); window.removeEventListener('focus', resume); window.removeEventListener('pageshow', resume); document.removeEventListener('visibilitychange', resume); };
  }
  sync = (): Promise<void> => {
    if (this.working) return this.working;
    this.working = this.cycle().catch(error => {
      this.failures++; this.update({ error: true, message: typeof navigator !== 'undefined' && !navigator.onLine ? '当前离线，更改已保存在本机，联网后自动同步' : (error as Error).message });
    }).finally(() => { this.working = null; this.update({ busy: false }); this.schedule(Math.min(60_000, 5000 * 2 ** Math.min(this.failures, 4))); });
    return this.working;
  };
  private async cycle() {
    let pair = this.pairing(); if (!pair || !this.transport) { if (this.status.connected && !pair) this.update({ connected: false, message: '尚未连接' }); return; }
    const generation = this.generation, code = pair.code, keys = await deriveKeys(code);
    this.update({ connected: true, busy: true });
    const active = () => generation === this.generation && this.pairing()?.code === code;
    for (let attempt = 0; attempt < 5; attempt++) {
      const cloud = await this.transport.read(keys.token);
      const remote = cloud.envelope ? await decrypt(cloud.envelope, keys.key) : null;
      if (!active()) return;
      let prepared: Pairing | null = null;
      await this.store.commit(draft => {
        pair = this.pairing(); if (!pair || !active()) return;
        // Recover a root write whose queue write was interrupted (quota/crash).
        pair.doc = editDocument(pair.doc, pair.observed || draft, draft, pair.actor);
        const doc = remote ? mergeDocuments(pair.doc, remote) : pair.doc;
        // Preserve the local schedule before a concurrent schedule edit wins.
        if (JSON.stringify(doc.schedule.value) !== JSON.stringify(pair.doc.schedule.value)) {
          if (!this.storage) throw new Error('无法保存冲突备份，尚未覆盖本机任务。');
          this.storage.setItem(CONFLICT_KEY, exportData(draft));
          this.update({ hasConflict: true });
        }
        prepared = { ...pair, doc }; Object.assign(draft, applyDocument(draft, doc));
      }, { origin: 'sync', skipUnchanged: true, afterPersist: next => { if (prepared && active()) this.save({ ...prepared, observed: next }); } });
      if (!active()) return;
      pair = this.pairing()!; const outgoing = pair.doc, signature = canonical(outgoing);
      if (!remote || signature !== canonical(remote)) {
        const encrypted = await encrypt(outgoing, keys.key);
        if (!active()) return;
        if (!await this.transport.write(keys.token, cloud.revision, encrypted)) continue;
      }
      if (!active()) return;
      // A task may have been toggled during the HTTP request. Send that too.
      if (canonical(this.pairing()!.doc) !== signature) continue;
      this.failures = 0; this.update({ error: false, message: this.status.hasConflict ? '已同步；被替换的本机时间表已保留备份' : '已同步，其他设备会自动更新' }); return;
    }
    throw new Error('正在合并其他设备的更改，稍后自动重试。');
  }
}
