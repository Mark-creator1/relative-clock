import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { APP_VERSION, exportData, MAX_BACKUP_BYTES, parseImport, replaceSchedule, setCompleted, startDay, type AppData, type RestPlan, type Settings, type Task } from './core/model';
import { DataStore, browserStorage } from './core/storage';
import { formatClock, parseWakeInput, toLocalInput, wakeCandidates } from './core/time';
import { CompletionFeedback } from './core/feedback';
import { usePwa, useReducedMotion } from './hooks';
import { Home } from './components/Home';
import { Icon } from './components/Icon';
import { Modal } from './components/Modal';
import { SettingsPage } from './components/SettingsPage';
import { ScheduleEditor } from './components/ScheduleEditor';
import { SyncPanel } from './components/SyncPanel';
import { GitHubSyncEngine } from './sync/github-engine';
import { HttpTransport, SyncEngine } from './sync/engine';
import { SYNC_ENDPOINT } from './sync/config';
const store = new DataStore(browserStorage());
const legacySync = new GitHubSyncEngine(store, browserStorage());
const sync = new SyncEngine(store, browserStorage(), SYNC_ENDPOINT ? new HttpTransport(SYNC_ENDPOINT) : null);
type Page = 'home' | 'settings' | 'editor';
type Dialog = null | { kind: 'new-day'; dayId: string } | { kind: 'wake'; revision: number; day: AppData['day'] } | { kind: 'import'; data: AppData; revision: number } | { kind: 'restore'; revision: number };
interface Pending { dayId: string; completed: boolean; token: number }
function download(content: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' })), anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
function WakeDialog({ day, onSave, onClose }: { day: AppData['day']; onSave: (at: number) => Promise<void>; onClose: () => void }) {
  const [value, setValue] = useState(toLocalInput(day.wakeAt)), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [occurrence, setOccurrence] = useState<'earlier' | 'later'>(() => { const candidates = wakeCandidates(toLocalInput(day.wakeAt)); return candidates.length > 1 && day.wakeAt >= candidates[1] ? 'later' : 'earlier'; });
  const candidates = wakeCandidates(value);
  return <Modal title="补录实际起床时间" onClose={onClose}><form onSubmit={event => {
    event.preventDefault(); setError('');
    try { const at = parseWakeInput(value, Date.now(), occurrence); setBusy(true); void onSave(at).then(onClose).catch(error => { setBusy(false); setError(error.message); }); }
    catch (error) { setError((error as Error).message); }
  }}><p className="modal-copy">重新校准个人时钟，今天的任务勾选会保留。</p><label className="modal-field">日期与时间<input type="datetime-local" aria-label="实际起床日期与时间" required value={value} min="2000-01-01T00:00" onChange={event => { setValue(event.target.value); setOccurrence('earlier'); }}/></label>
    {candidates.length > 1 && <fieldset className="dst-options"><legend>此刻出现两次，请选择</legend>{candidates.map((at, index) => <label key={at}><input type="radio" name="occurrence" checked={occurrence === (index ? 'later' : 'earlier')} onChange={() => setOccurrence(index ? 'later' : 'earlier')}/>{index ? '较晚的一次' : '较早的一次'}（UTC{-new Date(at).getTimezoneOffset() / 60}）</label>)}</fieldset>}
    {error && <p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="quiet-button" onClick={onClose}>取消</button><button className="solid-button" disabled={busy}>{busy ? '正在保存…' : '保存'}</button></div>
  </form></Modal>;
}
function ConfirmDialog({ title, children, onClose, onConfirm, label = '确认', sunrise = false }: { title: string; children: React.ReactNode; onClose: () => void; onConfirm: () => Promise<void>; label?: string; sunrise?: boolean }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  return <Modal title={title} onClose={onClose} sunrise={sunrise}>{children}{error && <p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><button className="solid-button" disabled={busy} onClick={() => { setBusy(true); void onConfirm().then(onClose).catch(error => { setError(error.message); setBusy(false); }); }}>{busy ? '正在处理…' : label}</button><button className="quiet-button" disabled={busy} onClick={onClose}>取消</button></div></Modal>;
}
export default function App() {
  const [invite, setInvite] = useState(() => location.hash.startsWith('#sync=') ? location.hash.slice(6) : '');
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot), { data } = snapshot;
  const [page, setPage] = useState<Page>('home'), [dialog, setDialog] = useState<Dialog>(null), [error, setError] = useState('');
  const [editor, setEditor] = useState<{ tasks: Task[]; rest: RestPlan; anchor: number; revision: number } | null>(null);
  const [pending, setPending] = useState<Record<string, Pending>>({}), pendingRef = useRef<Record<string, Pending>>({});
  const [flashes, setFlashes] = useState<Record<string, number>>({}), [celebrationBurst, setCelebrationBurst] = useState(0);
  const token = useRef(0), timers = useRef(new Set<ReturnType<typeof setTimeout>>()), fileInput = useRef<HTMLInputElement>(null);
  const [feedback] = useState(() => new CompletionFeedback()); const reducedMotion = useReducedMotion(), pwa = usePwa();
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => data.settings.theme === 'dark' || (data.settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light');
  useEffect(() => { const a = sync.start(), b = legacySync.start(); return () => { a(); b(); }; }, []);
  useEffect(() => { if (invite) { setPage('settings'); history.replaceState(null, '', location.pathname + location.search); } }, [invite]);
  useEffect(() => {
    const receive = () => { if (location.hash.startsWith('#sync=')) setInvite(location.hash.slice(6)); };
    window.addEventListener('hashchange', receive); return () => window.removeEventListener('hashchange', receive);
  }, []);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { const dark = data.settings.theme === 'dark' || (data.settings.theme === 'system' && media.matches); const theme = dark ? 'dark' : 'light'; setResolvedTheme(theme); document.documentElement.dataset.theme = theme; document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#151714' : '#F7F7F2'); };
    apply(); media.addEventListener('change', apply); return () => media.removeEventListener('change', apply);
  }, [data.settings.theme]);
  useEffect(() => {
    const refresh = () => store.refresh(), visible = () => { if (document.visibilityState === 'visible') refresh(); else feedback.suspend(); };
    window.addEventListener('storage', refresh); window.addEventListener('focus', refresh); window.addEventListener('pageshow', refresh); document.addEventListener('visibilitychange', visible);
    return () => { window.removeEventListener('storage', refresh); window.removeEventListener('focus', refresh); window.removeEventListener('pageshow', refresh); document.removeEventListener('visibilitychange', visible); feedback.dispose(); timers.current.forEach(clearTimeout); };
  }, [feedback]);
  useEffect(() => { if (!data.settings.soundEnabled) feedback.suspend(); }, [data.settings.soundEnabled, feedback]);
  useEffect(() => { pendingRef.current = {}; setPending({}); setFlashes({}); setCelebrationBurst(0); }, [data.day.id]);
  const visibleData = useMemo(() => {
    const completed = new Set(data.day.completedTaskIds);
    Object.entries(pending).forEach(([id, action]) => { if (action.dayId === data.day.id && data.tasks.some(task => task.id === id)) { if (action.completed) completed.add(id); else completed.delete(id); } });
    return { ...data, day: { ...data.day, completedTaskIds: [...completed] } };
  }, [data, pending]);
  const later = useCallback((action: () => void, delay: number) => { const id = setTimeout(() => { action(); timers.current.delete(id); }, delay); timers.current.add(id); }, []);
  const toggle = useCallback((id: string) => {
    const current = store.getSnapshot();
    if (current.recovery) { setError('请先保留原数据，再校正时间表。'); return; }
    const dayId = current.data.day.id;
    const previous = pendingRef.current[id];
    const completed = !(previous?.dayId === dayId ? previous.completed : current.data.day.completedTaskIds.includes(id));
    const actionToken = ++token.current;
    pendingRef.current = { ...pendingRef.current, [id]: { dayId, completed, token: actionToken } }; setPending(pendingRef.current);
    if (completed) {
      setFlashes(old => ({ ...old, [id]: actionToken })); feedback.complete(current.data.settings);
      later(() => setFlashes(old => { if (old[id] !== actionToken) return old; const next = { ...old }; delete next[id]; return next; }), 680);
    } else setFlashes(old => { const next = { ...old }; delete next[id]; return next; });
    const finish = () => { if (pendingRef.current[id]?.token === actionToken) { const next = { ...pendingRef.current }; delete next[id]; pendingRef.current = next; setPending(next); } };
    void store.commit(draft => setCompleted(draft, dayId, id, completed)).then(celebrate => {
      finish();
      if (celebrate && store.getSnapshot().data.day.id === dayId && document.visibilityState === 'visible') {
        setCelebrationBurst(actionToken); feedback.celebrate(current.data.settings.soundEnabled && store.getSnapshot().data.settings.soundEnabled);
        later(() => setCelebrationBurst(0), 1650);
      }
    }).catch(error => { finish(); setError(error.message); });
  }, [feedback, later]);
  function navigate(next: Page) { setPage(next); window.scrollTo({ top: 0 }); requestAnimationFrame(() => document.getElementById('main')?.focus({ preventScroll: true })); }
  function edit() { const latest = store.getSnapshot().data; setEditor({ tasks: latest.tasks.map(task => ({ ...task })), rest: { ...latest.rest }, anchor: latest.day.startMinutes, revision: latest.revision }); navigate('editor'); }
  function setting<K extends keyof Settings>(key: K, value: Settings[K]) { void store.commit(draft => { draft.settings[key] = value; }).catch(error => setError(error.message)); }
  function exportBackup() { download(exportData(store.getSnapshot().data), `relative-clock-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`); }
  function exportLegacy() { const raw = store.legacyRaw(); if (raw) download(raw, 'relative-clock-before-v2.json'); else setError('当前没有可下载的升级前备份。'); }
  async function importFile(file?: File) {
    if (!file) return;
    try { if (file.size > MAX_BACKUP_BYTES) throw new Error('请选择小于 8MB 的 JSON 备份。'); const imported = parseImport(await file.text()); setDialog({ kind: 'import', data: imported, revision: store.getSnapshot().data.revision }); }
    catch (error) { setError((error as Error).message); }
  }
  const close = () => setDialog(null);
  const wake = () => { const latest = store.getSnapshot().data; setDialog({ kind: 'wake', revision: latest.revision, day: { ...latest.day } }); };
  return <>
    <a className="skip-link" href="#main">跳至主要内容</a>
    <header className={`topbar ${page === 'home' ? '' : 'subpage-topbar'}`}>
      {page === 'home' ? <button className="icon-button theme-button" aria-label={resolvedTheme === 'dark' ? '切换浅色模式' : '切换深色模式'} onClick={() => setting('theme', resolvedTheme === 'dark' ? 'light' : 'dark')}><Icon name={resolvedTheme === 'dark' ? 'sun' : 'moon'} size={23}/></button> : <button className="icon-button back-button" aria-label={page === 'editor' ? '返回设置' : '返回首页'} onClick={() => navigate(page === 'editor' ? 'settings' : 'home')}><Icon name="back" size={23}/></button>}
      <span className="topbar-title">{page === 'home' ? '相对时钟' : page === 'settings' ? '设置' : '编辑时间表'}</span>
      {page === 'home' ? <button className="icon-button settings-button" aria-label="设置" onClick={() => navigate('settings')}><Icon name="settings" size={23}/></button> : <span className="topbar-spacer"/>}
    </header>
    {(error || snapshot.warning || pwa.error) && <div className="app-notice" role="alert"><span>{error || snapshot.warning || pwa.error}</span><div>{snapshot.recovery && <><button onClick={exportLegacy}>下载原数据</button><button onClick={edit}>手动校正</button></>}{!snapshot.recovery && <button className="icon-button" aria-label="关闭提示" onClick={() => { setError(''); store.dismissWarning(); }}><Icon name="close" size={17}/></button>}</div></div>}
    {pwa.waiting && <div className="update-notice">新版本已就绪<button disabled={page === 'editor' || !!dialog} onClick={pwa.applyUpdate}>更新</button></div>}
    {page === 'home' && <Home data={visibleData} onToggle={toggle} onStart={() => setDialog({ kind: 'new-day', dayId: data.day.id })} flashes={flashes} celebrationBurst={celebrationBurst} reducedMotion={reducedMotion} onCorrectWake={wake}/>}
    {page === 'settings' && <SettingsPage data={data} onSetting={setting} onEdit={edit} onWake={wake} onExport={exportBackup} onImport={() => fileInput.current?.click()} onRestore={() => setDialog({ kind: 'restore', revision: data.revision })} onLegacy={exportLegacy} hasBackup={snapshot.hasBackup} hasLegacy={snapshot.hasLegacy || snapshot.recovery} pwa={pwa} syncPanel={<SyncPanel engine={sync} legacy={legacySync} invite={invite} onDismissInvite={() => setInvite('')}/>}/>}
    {page === 'editor' && editor && <ScheduleEditor key={editor.revision} tasks={editor.tasks} rest={editor.rest} anchor={editor.anchor} recovering={snapshot.recovery} onSave={async (tasks, rest) => { await store.commit(draft => replaceSchedule(draft, tasks, rest), { expectedRevision: editor.revision, allowRecovery: true, backup: true }); navigate('home'); }}/>}
    <input ref={fileInput} hidden type="file" accept=".json,application/json" aria-label="选择 JSON 备份" onChange={event => { void importFile(event.target.files?.[0]); event.target.value = ''; }}/>
    {dialog?.kind === 'new-day' && <ConfirmDialog title="新的一天" sunrise label="开始" onClose={close} onConfirm={async () => { await store.commit(draft => { if (draft.day.id !== dialog.dayId) throw new Error('另一个页面已开始新的一天，请重新查看。'); startDay(draft); }, { backup: true }); navigate('home'); }}><p className="modal-copy">个人时间将重置为 <strong>{formatClock(data.settings.personalStartMinutes)}</strong>，<br/>任务勾选状态将清空。</p></ConfirmDialog>}
    {dialog?.kind === 'wake' && <WakeDialog day={dialog.day} onClose={close} onSave={async at => { await store.commit(draft => { draft.day.wakeAt = at; }, { expectedRevision: dialog.revision }); }}/>}
    {dialog?.kind === 'import' && <ConfirmDialog title="恢复这份备份？" label="确认导入" onClose={close} onConfirm={async () => { await store.replace(dialog.data, dialog.revision); navigate('home'); }}><p className="modal-copy">将导入 {dialog.data.tasks.length} 项任务和此个人日的勾选状态。覆盖前会备份当前数据，取消不会改动任何内容。</p></ConfirmDialog>}
    {dialog?.kind === 'restore' && <ConfirmDialog title="恢复上次覆盖前的数据？" label="恢复" onClose={close} onConfirm={async () => { await store.restoreBackup(dialog.revision); navigate('home'); }}><p className="modal-copy">恢复后，当前数据也会保留为备份，可再次切换回来。</p></ConfirmDialog>}
  </>;
}
