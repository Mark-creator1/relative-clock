import { useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { GitHubSyncEngine } from '../sync/github-engine';
import { Modal } from './Modal';
import { Icon } from './Icon';

const date = (at: number | null) => at === null ? '尚未成功同步' : new Date(at).toLocaleString();
function download(content: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export function SyncPanel({ engine }: { engine: GitHubSyncEngine }) {
  const status = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const [open, setOpen] = useState(false), [owner, setOwner] = useState('Mark-creator1'), [repo, setRepo] = useState('relative-clock-data');
  const [token, setToken] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [disconnect, setDisconnect] = useState(false);
  const [preview, setPreview] = useState<Awaited<ReturnType<GitHubSyncEngine['inspect']>> | null>(null), [selected, setSelected] = useState(''), [restore, setRestore] = useState('');
  const config = engine.configuration();
  const close = () => { if (busy) return; setOpen(false); setPreview(null); setError(''); setToken(''); setDisconnect(false); setSelected(''); setRestore(''); };
  async function run(action: () => Promise<unknown>) {
    setBusy(true); setError(''); try { await action(); } catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  }
  const conflicts = engine.conflicts();
  let snapshots: ReturnType<GitHubSyncEngine['snapshots']> = [];
  try { if (open) snapshots = engine.snapshots(); } catch { /* The engine reports corrupt storage through its status. */ }
  return <>
    <button className="setting-row setting-link" onClick={() => setOpen(true)}><span>跨设备同步<small className="sync-row-status">{status.message}</small><small className="sync-row-status">上次成功：{date(status.lastSyncedAt)}</small></span><Icon name="chevron" size={18}/></button>
    {open && createPortal(<Modal title="跨设备同步" onClose={close}>
      <p className="modal-copy">设置、全部备份模板、起床时间、当天计划和完成状态、最近 30 次起床记录，自动保持一致。离线照常使用，打开应用或恢复联网时补同步。</p>
      <p className={status.error ? 'form-error' : 'sync-status'} role="status">{status.busy ? '正在同步…' : status.message}</p>
      <p className="privacy-note">上次成功：{date(status.lastSyncedAt)}</p>
      {status.connected ? <>
        <p className="modal-copy">私有仓库：{config?.owner}/{config?.repo}</p>
        <div className="backup-actions"><button disabled={busy || status.busy} onClick={() => { void engine.sync(true); }}>立即同步</button><button disabled={busy} onClick={() => setDisconnect(true)}>断开并清除 Token</button></div>
        {disconnect && <><p className="modal-copy">将清除本设备保存的 Token，保留本机数据和恢复快照。其他设备继续同步。若要撤销该 Token，请同时到 GitHub 删除它。</p><div className="modal-actions"><button className="solid-button" onClick={() => { try { engine.disconnect(); setToken(''); setDisconnect(false); } catch (error) { setError((error as Error).message); } }}>确认断开</button><button className="quiet-button" onClick={() => setDisconnect(false)}>取消</button></div></>}
        {status.hasConflict && <section className="sync-conflicts" aria-label="同步冲突">
          <h3>两边都改了，选择要继续使用的版本</h3><p className="modal-copy">双方内容均已保留，不会按时间自动覆盖。以下按时间和设备编号排序；选择前会再次保存快照。</p>
          {conflicts.map((version, index) => <div className="sync-version" key={version.id}>
            <p>{date(version.updatedAt)} · 设备 {version.deviceId.slice(0, 8)}{index === 0 ? ' · 时间较新' : ''}</p>
            <p>{version.data.tasks.length} 项任务，已完成 {version.data.day.completedTaskIds.length} 项；起床 {date(version.data.day.wakeAt)}</p>
            <p>{version.data.tasks.slice(0, 3).map(task => `${version.data.day.completedTaskIds.includes(task.id) ? '✓ ' : ''}${task.name}`).join(' / ')}{version.data.tasks.length > 3 ? ' …' : ''}</p>
            <div className="backup-actions"><button disabled={busy} onClick={() => setSelected(version.id)}>使用版本 {index + 1}</button><button onClick={() => download(JSON.stringify({ format: 'relative-clock-backup', exportVersion: 1, data: version.data }, null, 2), `relative-clock-backup-conflict-${index + 1}.json`)}>下载版本 {index + 1}</button></div>
          </div>)}
          {selected && <><p className="modal-copy">确认使用所选版本？其他版本保留在恢复快照和私有仓库的文件历史中。同步期间出现的新修改会再次作为冲突保留。</p><div className="modal-actions"><button className="solid-button" disabled={busy} onClick={() => { void run(async () => { await engine.resolve(selected); setSelected(''); }); }}>确认使用所选版本</button><button className="quiet-button" disabled={busy} onClick={() => setSelected('')}>取消选择</button></div></>}
        </section>}
      </> : <>
        {preview ? <>
          <p className="modal-copy">已确认是私有仓库。{preview.versions ? `已有 ${preview.versions} 个同步版本。使用远端时会先保存本机快照；双方不同的修改会保留为冲突。` : '还没有同步文件，将以本机数据开始。'}</p>
          <div className="modal-actions"><button className="solid-button" disabled={busy} onClick={() => { void run(async () => { await engine.connect({ owner, repo, token }, preview.versions ? 'remote' : 'local'); setToken(''); setPreview(null); }); }}>{busy ? '正在连接…' : preview.versions ? '保留本机快照并连接远端' : '用本机数据开始同步'}</button><button className="quiet-button" disabled={busy} onClick={() => setPreview(null)}>返回</button></div>
          {!!preview.versions && <button className="plain-link" disabled={busy} onClick={() => { void run(async () => { await engine.connect({ owner, repo, token }, 'local'); setToken(''); setPreview(null); }); }}>保留本机版本并连接（不同内容交由冲突处理）</button>}
        </> : <form onSubmit={event => { event.preventDefault(); void run(async () => setPreview(await engine.inspect({ owner, repo, token }))); }}>
          <label className="modal-field">GitHub 用户名<input aria-label="GitHub 用户名" value={owner} autoComplete="off" spellCheck={false} required onChange={event => setOwner(event.target.value)}/></label>
          <label className="modal-field">私有仓库名称<input aria-label="私有仓库名称" value={repo} autoComplete="off" spellCheck={false} required onChange={event => setRepo(event.target.value)}/></label>
          <label className="modal-field">Fine-grained PAT<input aria-label="Fine-grained PAT" type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} required value={token} onChange={event => setToken(event.target.value)}/></label>
          <p className="modal-copy">先在 GitHub 创建 Private 仓库（无需 Actions、Pages 或付费服务），再创建仅允许该仓库 Contents → Read and write 的 fine-grained PAT。每台设备输入一次即可。</p>
          <p className="privacy-note"><a href="https://github.com/new" target="_blank" rel="noreferrer">创建私有仓库</a> · <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">创建 Token</a></p>
          <div className="modal-actions"><button className="solid-button" disabled={busy}>{busy ? '正在检查…' : '检查私有仓库'}</button><button className="quiet-button" type="button" disabled={busy} onClick={close}>取消</button></div>
        </form>}
        <button className="plain-link" disabled={busy} onClick={() => { try { engine.disconnect(); setToken(''); setPreview(null); setError(''); } catch (error) { setError((error as Error).message); } }}>清除本设备同步凭据</button>
      </>}
      {!!snapshots.length && <details className="sync-snapshots"><summary>恢复快照（最近 {snapshots.length} 份）</summary><p className="modal-copy">恢复会先备份当前数据；连接期间恢复的内容也会同步。可先下载各版本比较。</p>{snapshots.map(snapshot => <div className="sync-version" key={snapshot.id}>
        <p>{date(snapshot.at)} · {snapshot.reason}</p><p>{snapshot.data.tasks.length} 项任务，已完成 {snapshot.data.day.completedTaskIds.length} 项</p>
        <div className="backup-actions"><button disabled={busy} onClick={() => { try { download(engine.exportSnapshot(snapshot.id), `relative-clock-backup-snapshot-${snapshot.id}.json`); } catch (error) { setError((error as Error).message); } }}>下载快照</button><button disabled={busy} onClick={() => setRestore(snapshot.id)}>恢复这份快照</button></div>
        {restore === snapshot.id && <div className="modal-actions"><button className="solid-button" disabled={busy} onClick={() => { void run(async () => { await engine.restoreSnapshot(snapshot.id); setRestore(''); }); }}>确认恢复快照</button><button className="quiet-button" onClick={() => setRestore('')}>取消</button></div>}
      </div>)}</details>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <p className="privacy-note">Token 仅存在此设备的网站存储，不进入备份。数据通过 HTTPS 以 JSON 存在私有仓库，GitHub 和有仓库权限的人可读取。不要把仓库改为公开。应用关闭或处于后台时会暂停，下次打开自动补同步。</p>
    </Modal>, document.body)}
  </>;
}
