import { MAX_SYNC_BYTES, parseGitHubDocument, type GitHubDocument } from './github-protocol';

export const SYNC_FILE = 'relative-clock-sync.json';
export interface GitHubConfig { owner: string; repo: string; token: string }
export interface RemoteRecord { sha: string | null; branch: string; document: GitHubDocument | null }
export interface GitHubTransportPort {
  read(config: GitHubConfig, signal: AbortSignal): Promise<RemoteRecord>;
  write(config: GitHubConfig, previous: RemoteRecord, document: GitHubDocument, signal: AbortSignal): Promise<boolean>;
}
export class SyncRequestError extends Error {
  constructor(message: string, public retryAfterMs = 0) { super(message); }
}
export function validateConfig(input: GitHubConfig): GitHubConfig {
  const owner = input.owner.trim(), repo = input.repo.trim(), token = input.token.trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}$/.test(owner) || !/^[\w.-]{1,100}$/.test(repo) || repo === '.' || repo === '..') throw new Error('请填写 GitHub 用户名和仓库名称，不要填写网址。');
  if (!/^github_pat_[A-Za-z0-9_]{10,240}$/.test(token)) throw new Error('请输入 fine-grained PAT；仅授予该私有仓库 Contents 读写权限。');
  return { owner, repo, token };
}
export function encodeContent(raw: string): string {
  const bytes = new TextEncoder().encode(raw); let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
export function decodeContent(raw: string): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(raw.replace(/\s/g, '')), c => c.charCodeAt(0)));
}
export class GitHubTransport implements GitHubTransportPort {
  constructor(private fetcher: typeof fetch = globalThis.fetch.bind(globalThis)) {}
  private root(config: GitHubConfig) { return `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`; }
  private async request(config: GitHubConfig, path: string, signal: AbortSignal, body?: unknown) {
    const controller = new AbortController(), abort = () => controller.abort();
    if (signal.aborted) controller.abort(); else signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 15_000);
    try {
      const response = await this.fetcher(this.root(config) + path, {
        method: body ? 'PUT' : 'GET', headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${config.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined, signal: controller.signal, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      });
      if (response.status === 401) throw new SyncRequestError('Token 无效或已过期，请断开后使用新 Token 连接。', 300_000);
      if (response.status === 429 || (response.status === 403 && (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')))) {
        const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000 - Date.now();
        const retry = Number(response.headers.get('retry-after')) * 1000;
        throw new SyncRequestError('GitHub 请求达到频率限制，已保留本机更改，将在限流结束后自动重试。', Math.max(60_000, reset || 0, retry || 0));
      }
      if (response.status === 403) throw new SyncRequestError('GitHub 拒绝访问：请检查 Token 的仓库范围和 Contents 读写权限；也可能是临时限流。', 300_000);
      if (!response.ok && ![404, 409, 422].includes(response.status)) throw new SyncRequestError(`GitHub 服务暂不可用（HTTP ${response.status}），本机更改已保留。`);
      // Keep the deadline active while downloading the body, not just response headers.
      const raw = await response.text();
      if (raw.length > 1_500_000) throw new SyncRequestError('GitHub 响应过大，已停止同步，本机数据未覆盖。');
      let data: any = null;
      try { data = raw ? JSON.parse(raw) : null; } catch { throw new SyncRequestError('GitHub 返回无法识别的响应，本机数据未覆盖。'); }
      return { status: response.status, ok: response.ok, data };
    } catch (error) {
      if (error instanceof SyncRequestError) throw error;
      // Never reflect URLs, Authorization headers, response bodies, or raw fetch errors.
      throw new SyncRequestError('网络连接失败或请求超时，本机更改已保留，联网后会自动重试。');
    } finally { clearTimeout(timer); signal.removeEventListener('abort', abort); }
  }
  private async privateRepository(config: GitHubConfig, signal: AbortSignal): Promise<string> {
    const response = await this.request(config, '', signal);
    if (response.status === 404) throw new SyncRequestError('仓库不存在或 Token 无权访问，请检查用户名、私有仓库名和 Token 的仓库范围。', 300_000);
    if (!response.ok) throw new SyncRequestError('无法确认仓库隐私，已停止同步。');
    const repo = response.data;
    if (!repo || repo.private !== true || repo.visibility !== 'private') throw new SyncRequestError('只允许连接私有（Private）仓库。已停止同步，没有上传数据。', 300_000);
    if (repo.archived || repo.disabled || typeof repo.default_branch !== 'string' || !repo.default_branch) throw new SyncRequestError('同步仓库不可写或没有默认分支，请检查仓库状态。', 300_000);
    return repo.default_branch;
  }
  async read(config: GitHubConfig, signal: AbortSignal): Promise<RemoteRecord> {
    const branch = await this.privateRepository(config, signal);
    const response = await this.request(config, `/contents/${SYNC_FILE}?ref=${encodeURIComponent(branch)}`, signal);
    if (response.status === 404) return { sha: null, branch, document: null };
    if (!response.ok) throw new SyncRequestError('无法读取同步文件，本机更改已保留。');
    const file = response.data;
    if (!file || file.type !== 'file' || !/^[a-f\d]{40,64}$/i.test(file.sha) || file.encoding !== 'base64' || typeof file.content !== 'string'
      || !Number.isSafeInteger(file.size) || file.size > MAX_SYNC_BYTES || file.content.length > MAX_SYNC_BYTES * 1.4) throw new SyncRequestError('同步文件过大或格式异常，已停止读取，本机数据未覆盖。');
    try {
      const raw = decodeContent(file.content);
      if (new TextEncoder().encode(raw).byteLength > MAX_SYNC_BYTES) throw new Error();
      return { branch, sha: file.sha, document: parseGitHubDocument(JSON.parse(raw)) };
    } catch { throw new SyncRequestError('远端同步文件损坏或版本不兼容，请检查私有仓库历史。本机数据未覆盖。'); }
  }
  async write(config: GitHubConfig, previous: RemoteRecord, document: GitHubDocument, signal: AbortSignal): Promise<boolean> {
    const raw = JSON.stringify(document);
    if (new TextEncoder().encode(raw).byteLength > MAX_SYNC_BYTES) throw new SyncRequestError('同步内容超过 900KB 安全上限，已暂停上传。请导出备份并处理冲突，本机数据完整保留。');
    // Recheck immediately before every write, including CAS retries.
    if (await this.privateRepository(config, signal) !== previous.branch) return false;
    const response = await this.request(config, `/contents/${SYNC_FILE}`, signal, { message: 'Sync relative clock data', branch: previous.branch, content: encodeContent(raw), ...(previous.sha ? { sha: previous.sha } : {}) });
    if ([409, 422].includes(response.status)) return false;
    if (!response.ok) throw new SyncRequestError('同步文件未能保存，请检查 Token 的 Contents 读写权限，本机更改已保留。');
    return true;
  }
}
