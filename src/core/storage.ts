import { BACKUP_KEY, createDefaults, LEGACY_KEY, LEGACY_STORAGE_KEY, migrateData, retainedLegacyData, SCHEMA_VERSION, STORAGE_KEY, validateData, type AppData } from './model';
export interface StoragePort { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
export interface StoreSnapshot { data: AppData; warning: string; hasBackup: boolean; hasLegacy: boolean; recovery: boolean }
export interface CommitOptions { backup?: boolean; expectedRevision?: number; allowRecovery?: boolean; origin?: 'sync'; skipUnchanged?: boolean; afterPersist?: (data: AppData) => void }
export class DataStore {
  private snapshot: StoreSnapshot;
  private listeners = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private memoryOnly = false;
  private recoverySource: string | null = null;
  private changes = new Set<(before: AppData, after: AppData) => void>();
  onLocalCommit = (listener: (before: AppData, after: AppData) => void) => { this.changes.add(listener); return () => { this.changes.delete(listener); }; };
  constructor(private storage: StoragePort | null) {
    let data = createDefaults(), warning = '', hasBackup = false, hasLegacy = false, recovery = false;
    try {
      if (!storage) throw new Error();
      const raw = storage.getItem(STORAGE_KEY) || storage.getItem(LEGACY_STORAGE_KEY);
      hasBackup = !!storage.getItem(BACKUP_KEY); hasLegacy = !!storage.getItem(LEGACY_KEY);
      if (raw) {
        try {
          const parsed = JSON.parse(raw); data = migrateData(parsed);
          // Earlier V2 retained the library only in the untouched upgrade archive.
          // Enrich once, before sync can read it; never replace an existing library.
          const legacy = storage.getItem(LEGACY_KEY);
          if (parsed.schemaVersion === SCHEMA_VERSION && legacy && (parsed.templates === undefined || parsed.wakeHistory === undefined)) {
            try {
              const archive = retainedLegacyData(JSON.parse(legacy));
              data = validateData({ ...data, templates: parsed.templates ?? archive.templates, wakeHistory: parsed.wakeHistory ?? archive.wakeHistory });
              if (!hasBackup) { storage.setItem(BACKUP_KEY, raw); hasBackup = true; }
              storage.setItem(STORAGE_KEY, JSON.stringify(data));
            } catch { warning = '升级前模板或历史暂时无法恢复，原始备份仍保留。请先下载原数据。'; }
          }
          if (parsed.schemaVersion !== SCHEMA_VERSION) {
            if (!hasLegacy) storage.setItem(LEGACY_KEY, raw);
            storage.setItem(BACKUP_KEY, raw); hasLegacy = true; hasBackup = true;
            storage.setItem(STORAGE_KEY, JSON.stringify(data));
            warning = '已将旧时间表转换为 07:00 起始，原数据完整保存在高级选项的升级前备份中。';
          }
        } catch {
          // Never overwrite an unrecognized or ambiguous source record.
          recovery = true; this.recoverySource = raw;
          try { if (!hasLegacy) storage.setItem(LEGACY_KEY, raw); hasLegacy = true; } catch { /* Source remains at STORAGE_KEY. */ }
          warning = '旧数据无法安全转换，原记录尚未覆盖。请先下载原数据，再导入备份或手动校正时间表。';
        }
      } else {
        storage.setItem(STORAGE_KEY, JSON.stringify(data));
      }
    } catch { this.memoryOnly = true; warning = '本地存储暂不可用。更改仅留在此页面，请在高级选项中导出备份。'; }
    this.snapshot = { data, warning, hasBackup, hasLegacy, recovery };
  }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private emit() { this.listeners.forEach(listener => listener()); }
  dismissWarning = () => { if (this.memoryOnly || this.snapshot.recovery) return; this.snapshot = { ...this.snapshot, warning: '' }; this.emit(); };
  legacyRaw(): string | null { try { return this.recoverySource || this.storage?.getItem(LEGACY_KEY) || (this.snapshot.recovery ? this.storage?.getItem(STORAGE_KEY) : null) || null; } catch { return null; } }
  refresh = () => {
    if (this.memoryOnly) return;
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed.schemaVersion !== SCHEMA_VERSION) return;
      const data = validateData(parsed);
      if (JSON.stringify(data) !== JSON.stringify(this.snapshot.data)) {
        this.snapshot = { ...this.snapshot, data, recovery: false, hasBackup: !!this.storage?.getItem(BACKUP_KEY) }; this.emit();
      }
    } catch { this.snapshot = { ...this.snapshot, warning: '本地数据暂时无法读取，当前内容仍保留。请导出备份后检查。' }; this.emit(); }
  };
  commit<T>(recipe: (draft: AppData) => T, options: CommitOptions = {}): Promise<T> {
    const run = async () => {
      if (options.origin === 'sync' && this.memoryOnly) throw new Error('本地保存暂不可用，已暂停接收同步，请先导出本机备份。');
      if (this.snapshot.recovery && !options.allowRecovery) throw new Error('请先保留旧数据备份，再手动校正时间表或导入有效备份。');
      let current = this.snapshot.data, raw: string | null = null;
      if (!this.memoryOnly) {
        try {
          raw = this.storage?.getItem(STORAGE_KEY) || null;
          if (raw && !this.snapshot.recovery) current = validateData(JSON.parse(raw));
        } catch { if (!this.snapshot.recovery) throw new Error('已有记录无法读取，本次修改没有覆盖它。请先恢复备份。'); }
      }
      if (options.expectedRevision !== undefined && current.revision !== options.expectedRevision) {
        this.refresh(); throw new Error('另一个页面已修改数据。请重新打开编辑，保留最新的安排。');
      }
      const draft = structuredClone(current), result = recipe(draft);
      if (options.skipUnchanged && JSON.stringify(draft) === JSON.stringify(current)) {
        options.afterPersist?.(current);
        if (JSON.stringify(this.snapshot.data) !== JSON.stringify(current)) { this.snapshot = { ...this.snapshot, data: current }; this.emit(); }
        return result;
      }
      draft.revision = current.revision + 1; draft.updatedAt = Date.now();
      const next = validateData(draft);
      let warning = this.snapshot.warning, hasBackup = this.snapshot.hasBackup;
      try {
        if (!this.storage || this.memoryOnly) throw new Error();
        if (options.backup || this.snapshot.recovery) {
          this.storage.setItem(BACKUP_KEY, this.snapshot.recovery && raw ? raw : JSON.stringify(current)); hasBackup = true;
          if (this.snapshot.recovery && raw && !this.storage.getItem(LEGACY_KEY)) this.storage.setItem(LEGACY_KEY, raw);
        }
        this.storage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        if (options.backup || this.snapshot.recovery || options.origin === 'sync') throw new Error('本地数据或覆盖前备份未能写入，操作尚未执行。请先导出数据并检查存储空间。');
        this.memoryOnly = true; warning = '本地保存暂不可用。当前修改仅在此页面保留，请在高级选项导出备份。';
      }
      this.snapshot = { ...this.snapshot, data: next, warning: this.snapshot.recovery ? '' : warning, hasBackup, recovery: false };
      let persistError: unknown;
      try { options.afterPersist?.(next); } catch (error) { persistError = error; }
      if (options.origin !== 'sync') this.changes.forEach(listener => listener(current, next));
      this.emit();
      if (persistError) throw persistError;
      return result;
    };
    const locked = () => typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('relative-clock-v2-write', run) : Promise.resolve().then(run);
    const result = this.queue.then(locked, locked); this.queue = result.catch(() => {}); return result;
  }
  replace(data: AppData, revision: number): Promise<void> {
    const next = validateData(data);
    return this.commit(draft => { Object.assign(draft, next); }, { backup: true, expectedRevision: revision, allowRecovery: true });
  }
  async restoreBackup(revision: number): Promise<void> {
    const raw = this.storage?.getItem(BACKUP_KEY);
    if (!raw) throw new Error('没有可恢复的本地备份。');
    await this.replace(migrateData(JSON.parse(raw)), revision);
  }
}
export function browserStorage(): Storage | null { try { return localStorage; } catch { return null; } }
