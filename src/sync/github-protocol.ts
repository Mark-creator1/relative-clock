import { validateData, type AppData } from '../core/model';

export const MAX_SYNC_BYTES = 900_000; // Stay below the GitHub Contents API's 1 MB inline limit.
export const MAX_HEADS = 8;
const MAX_ANCESTORS = 128;
export interface SyncVersion {
  id: string;
  deviceId: string;
  updatedAt: number;
  ancestors: string[];
  data: AppData;
}
export interface GitHubDocument { format: 'relative-clock-sync'; version: 1; heads: SyncVersion[] }
const record = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const id = (x: unknown): x is string => typeof x === 'string' && /^[\w-]{1,80}$/.test(x);
export const sameData = (a: AppData, b: AppData) => {
  // Revision and save time are local bookkeeping, not user edits.
  const payload = ({ revision: _revision, updatedAt: _updatedAt, ...data }: AppData) => data;
  return JSON.stringify(payload(a)) === JSON.stringify(payload(b));
};
export const compareVersions = (a: SyncVersion, b: SyncVersion) => a.updatedAt - b.updatedAt || a.deviceId.localeCompare(b.deviceId, 'en') || a.id.localeCompare(b.id, 'en');
export function newVersion(data: AppData, deviceId: string, parents: SyncVersion[] = [], now = Date.now()): SyncVersion {
  const ancestors = [...new Set([...parents.map(p => p.id), ...parents.flatMap(p => p.ancestors)])].slice(0, MAX_ANCESTORS);
  return { id: crypto.randomUUID(), deviceId, updatedAt: Math.max(now, ...parents.filter(p => p.deviceId === deviceId).map(p => p.updatedAt + 1)), ancestors, data: validateData(data) };
}
export function parseVersion(input: unknown): SyncVersion {
  if (!record(input) || !id(input.id) || !id(input.deviceId) || !Number.isSafeInteger(input.updatedAt) || Number(input.updatedAt) < Date.UTC(2000, 0, 1) || Number(input.updatedAt) > Date.UTC(2100, 0, 1)
    || !Array.isArray(input.ancestors) || input.ancestors.length > MAX_ANCESTORS || !input.ancestors.every(id) || input.ancestors.includes(input.id) || new Set(input.ancestors).size !== input.ancestors.length) {
    throw new Error('同步版本记录损坏，已保留本机数据。');
  }
  return { id: input.id, deviceId: input.deviceId, updatedAt: input.updatedAt as number, ancestors: [...input.ancestors], data: validateData(input.data) };
}
export function mergeHeads(...groups: SyncVersion[][]): SyncVersion[] {
  const byId = new Map<string, SyncVersion>();
  for (const head of groups.flat()) {
    const previous = byId.get(head.id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(head)) throw new Error('相同同步版本出现不同内容，已暂停以保护数据。');
    byId.set(head.id, head);
  }
  const all = [...byId.values()];
  const heads = all.filter(head => !all.some(other => other.id !== head.id && other.ancestors.includes(head.id)));
  if (!heads.length && all.length) throw new Error('同步版本的因果关系损坏，已暂停以保护数据。');
  if (heads.length > MAX_HEADS) throw new Error('并发版本过多，已暂停同步。请导出本机备份后处理现有冲突。');
  // Time and device ID provide a stable order, never permission to discard a branch.
  return heads.sort((a, b) => -compareVersions(a, b));
}
export function documentOf(heads: SyncVersion[]): GitHubDocument { return { format: 'relative-clock-sync', version: 1, heads: mergeHeads(heads) }; }
export function parseGitHubDocument(input: unknown): GitHubDocument {
  if (!record(input) || input.format !== 'relative-clock-sync' || input.version !== 1 || !Array.isArray(input.heads) || !input.heads.length || input.heads.length > MAX_HEADS) {
    throw new Error('远端同步文件格式不兼容，请更新应用；本机数据未覆盖。');
  }
  const heads = input.heads.map(parseVersion);
  if (new Set(heads.map(h => h.id)).size !== heads.length) throw new Error('远端同步版本编号重复。');
  return documentOf(heads);
}
export const sameDocument = (a: GitHubDocument | null, b: GitHubDocument) => !!a && JSON.stringify(documentOf(a.heads)) === JSON.stringify(documentOf(b.heads));
