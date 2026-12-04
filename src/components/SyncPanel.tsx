import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { SyncEngine } from '../sync/engine';
import type { GitHubSyncEngine } from '../sync/github-engine';
import { GitHubSyncPanel } from './GitHubSyncPanel';
import { Modal } from './Modal';
import { Icon } from './Icon';
export function SyncPanel({ engine, legacy, invite = '', onDismissInvite }: { engine: SyncEngine; legacy: GitHubSyncEngine; invite?: string; onDismissInvite: () => void }) {
  const status = useSyncExternalStore(engine.subscribe, engine.getSnapshot), old = useSyncExternalStore(legacy.subscribe, legacy.getSnapshot);
  const [open, setOpen] = useState(false), [code, setCode] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [copied, setCopied] = useState(false), [showLegacy, setShowLegacy] = useState(false);
  const [preview, setPreview] = useState<Awaited<ReturnType<SyncEngine['inspect']>> | null>(null), [disconnect, setDisconnect] = useState(false);
  useEffect(() => {
    if (!invite) return;
    let active = true; setBusy(true); setError('');
    void engine.inspect(invite).then(value => { if (active) setPreview(value); }).catch(error => { if (active) setError(error.message); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [invite, engine]);
  const close = () => { if (busy) return; setOpen(false); setPreview(null); setError(''); setDisconnect(false); onDismissInvite(); };
  async function inspect() {
    setBusy(true); setError('');
    try { setPreview(await engine.inspect(invite || code)); } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  function downloadConflict() {
    const url = URL.createObjectURL(new Blob([engine.conflictBackup()], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'relative-clock-backup-sync-conflict.json'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return <>
    <button className="setting-row setting-link" onClick={() => setOpen(true)}><span>跨设备同步<small className="sync-row-status">{status.connected ? status.message : old.connected ? `原 GitHub 方式：${old.message}` : '手机、Mac 与另一半共用'}</small></span><Icon name="chevron" size={18}/></button>
    {showLegacy && <GitHubSyncPanel engine={legacy} onBack={() => setShowLegacy(false)} beforeConnect={() => engine.disconnect()}/>}
    {(open || invite) && !showLegacy && createPortal(<Modal title="跨设备同步" onClose={close}>
      <p className="modal-copy">所有设备共用起床时间、任务和勾选状态。打开或回到应用时自动同步，离线更改联网后补传。</p>
      {status.connected && !invite ? <>
        <p className={status.error ? 'form-error' : 'sync-status'} role="status">{status.message}</p>
        <div className="backup-actions"><button disabled={busy || status.busy} onClick={() => { void engine.sync(); }}>立即同步</button><button onClick={() => { void navigator.clipboard.writeText(`${location.origin}${location.pathname}#sync=${engine.code()}`).then(() => setCopied(true)).catch(() => setError('复制失败，请手动复制下方同步码。')); }}>{copied ? '已复制邀请链接' : '复制邀请链接'}</button></div>
        <details className="sync-code"><summary>查看私密同步码</summary><p className="modal-copy">持有码的人可查看和修改全部共享数据，请只发给可信任的人。</p><input aria-label="私密同步码" readOnly value={engine.code()} onFocus={event => event.target.select()}/></details>
        {status.hasConflict && <button className="plain-link" onClick={downloadConflict}>下载被替换的本机时间表备份</button>}
        {disconnect ? <><p className="modal-copy">只断开本设备，当前任务会保留；其他设备继续同步。</p><div className="modal-actions"><button className="solid-button" onClick={() => { try { engine.disconnect(); setDisconnect(false); close(); } catch { setError('无法移除本机连接，请检查浏览器存储。'); } }}>确认断开</button><button className="quiet-button" onClick={() => setDisconnect(false)}>取消</button></div></> : <button className="plain-link" onClick={() => setDisconnect(true)}>断开本设备</button>}
      </> : <>
        {preview ? <>
          <p className="modal-copy">{preview.tasks === null ? '共享空间尚未初始化，将使用本机当前的起床时间、任务与勾选状态作为第一份数据。' : `共享空间已有 ${preview.tasks} 项任务。连接后会使用这份共享数据，本机当前内容会先保留为备份。`}</p>
          {old.connected && <p className="modal-copy">确认后会停用本设备原有 GitHub 同步，当前数据和恢复快照会保留。</p>}
          <div className="modal-actions"><button className="solid-button" disabled={busy} onClick={() => {
            setBusy(true); setError('');
            void (async () => { legacy.disconnect(); await engine.connect(preview.code); })().then(() => { setBusy(false); setOpen(false); setPreview(null); onDismissInvite(); }).catch(error => { setError(error.message); setBusy(false); });
          }}>{busy ? '正在连接…' : preview.tasks === null ? '用本机数据开始同步' : '使用共享数据并连接'}</button><button className="quiet-button" disabled={busy} onClick={() => setPreview(null)}>返回</button></div>
        </> : <form onSubmit={event => { event.preventDefault(); void inspect(); }}>
          <label className="modal-field">私密同步码或邀请链接<input autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label="同步码或邀请链接" value={invite || code} onChange={event => { onDismissInvite(); setCode(event.target.value); }}/></label>
          <p className="modal-copy">首次连接需要输入一次；以后自动同步。同步码同时用于加密，请妥善保存。</p>
          <div className="modal-actions"><button className="solid-button" disabled={busy || !engine.available()}>{busy ? '正在读取…' : '下一步'}</button><button className="quiet-button" type="button" disabled={busy} onClick={close}>取消</button></div>
        </form>}
      </>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <p className="privacy-note">云端只保存加密内容。同步码保存在本设备，外观、音效与触觉设置各自独立。应用完全关闭期间不会实时更新，下次打开会补同步。</p>
      <details className="sync-code"><summary>其他连接方式</summary><p className="privacy-note">切换后本设备仅保留一种同步方式。</p><button className="plain-link" disabled={busy} onClick={() => { close(); setShowLegacy(true); }}>GitHub 同步（原方式）</button></details>
    </Modal>, document.body)}
  </>;
}
