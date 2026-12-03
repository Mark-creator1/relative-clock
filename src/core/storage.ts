import { BACKUP_KEY, createDefaults, migrateData, STORAGE_KEY, validateData, type AppData } from './model';
export interface StoragePort { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
export interface StoreSnapshot { data: AppData; warning: string; hasBackup: boolean }
export interface CommitOptions { backup?: boolean; expectedRevision?: number; requirePersistence?: boolean }
export class DataStore {
  private snapshot: StoreSnapshot;
  private listeners = new Set<() => void>();
  private memoryOnly = false;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private storage: StoragePort | null) {
    let data = createDefaults(), warning = '', hasBackup = false;
    try {
      if (!storage) throw new Error('unavailable');
      const raw = storage.getItem(STORAGE_KEY);
      hasBackup = !!storage.getItem(BACKUP_KEY);
      if (raw) {
        try { data = migrateData(JSON.parse(raw)); }
        catch {
          // Retain the damaged bytes before allowing recovery writes.
          storage.setItem('relative-clock.damaged', raw);
          const backup = storage.getItem(BACKUP_KEY);
          try { if (!backup) throw new Error(); data = migrateData(JSON.parse(backup)); warning = '本地记录损坏，已从上一次备份恢复。原始记录仍保留在本机。'; }
          catch { warning = '本地记录损坏，原始内容已保留在本机。请导入备份，或重新设置起床时间。'; }
        }
      }
    } catch { this.memoryOnly = true; warning = '浏览器无法读取本地存储。当前更改仅在此页面保留，请及时导出备份。'; }
    this.snapshot = { data, warning, hasBackup };
  }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private emit() { this.listeners.forEach(l => l()); }
  refresh = () => {
    if (this.memoryOnly) return;
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      if (raw) {
        const data = migrateData(JSON.parse(raw));
        if (JSON.stringify(data) !== JSON.stringify(this.snapshot.data)) {
          this.snapshot = { ...this.snapshot, data, hasBackup: !!this.storage?.getItem(BACKUP_KEY) }; this.emit();
        }
      } else if (this.snapshot.data.revision > 0 || this.snapshot.data.activeDay) {
        this.snapshot = { data: createDefaults(), warning: '本地记录已在其他页面或浏览器设置中清除。可以重新设置，或导入备份。', hasBackup: !!this.storage?.getItem(BACKUP_KEY) }; this.emit();
      }
    } catch { this.snapshot = { ...this.snapshot, warning: '其他页面的存储更新无法读取，当前显示仍保留。请导出备份后检查。' }; this.emit(); }
  };
  commit(recipe: (draft: AppData) => void, options: CommitOptions = {}): Promise<void> {
    const run = async () => {
      let current = this.snapshot.data;
      if (!this.memoryOnly) {
        try {
          const raw = this.storage?.getItem(STORAGE_KEY);
          if (raw) { try { current = migrateData(JSON.parse(raw)); } catch { /* Keep recovered state. */ } }
        } catch { this.memoryOnly = true; }
      }
      if (options.expectedRevision !== undefined && current.revision !== options.expectedRevision) {
        this.refresh(); throw new Error('数据已在另一个页面中更新。请关闭编辑并重新打开，避免覆盖新的修改。');
      }
      const draft = structuredClone(current); recipe(draft);
      draft.revision = current.revision + 1; draft.updatedAt = Date.now();
      const next = validateData(draft);
      let warning = this.snapshot.warning;
      let hasBackup = this.snapshot.hasBackup;
      try {
        if (!this.storage || this.memoryOnly) throw new Error('unavailable');
        if (options.backup) { this.storage.setItem(BACKUP_KEY, JSON.stringify(current)); hasBackup = true; }
        this.storage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        if (options.backup) throw new Error('本地备份未能安全写入，本次覆盖未执行。请先导出当前数据，再检查浏览器存储空间。');
        if (options.requirePersistence) throw new Error('本地存储无法写入，清除未执行。请通过浏览器的网站数据设置清除。');
        this.memoryOnly = true; warning = '本地保存失败。当前更改仅在此页面保留，请立即导出备份，避免关闭后丢失。';
      }
      this.snapshot = { data: next, warning, hasBackup }; this.emit();
    };
    const locked = () => typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('relative-clock-write', run) : run();
    const result = this.queue.then(locked, locked); this.queue = result.catch(() => {}); return result;
  }
  replace(data: AppData, expectedRevision: number): Promise<void> {
    const valid = validateData(data);
    return this.commit(draft => Object.assign(draft, valid), { backup: true, expectedRevision });
  }
  async restoreBackup(expectedRevision = this.snapshot.data.revision): Promise<void> {
    const raw = this.storage?.getItem(BACKUP_KEY);
    if (!raw) throw new Error('没有可恢复的本地备份。');
    const backup = migrateData(JSON.parse(raw));
    await this.replace(backup, expectedRevision);
  }
  async clearAll(expectedRevision: number): Promise<void> {
    // Clear is intentionally destructive; the UI requires a separate explicit confirmation.
    await this.commit(draft => Object.assign(draft, createDefaults()), { expectedRevision, requirePersistence: true });
    try {
      for (const key of [BACKUP_KEY, 'relative-clock.damaged', 'relative-clock.last-seen']) this.storage?.removeItem(key);
      this.snapshot = { ...this.snapshot, hasBackup: false, warning: '' }; this.emit();
    } catch { throw new Error('主要记录已清除，但备份未能删除，请检查浏览器的网站数据设置。'); }
  }
}
export function browserStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}
