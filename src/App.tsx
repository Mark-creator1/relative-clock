import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { APP_VERSION, MAX_BACKUP_BYTES, copyTasks, exportData, newId, parseImport, startDay, type AppData, type Settings, type Task, type Template } from './core/model';
import { browserStorage, DataStore } from './core/storage';
import { durationText, parseWakeInput, timeText, toLocalInput, wakeCandidates } from './core/time';
import { useClock, usePwa } from './hooks';
import { Icon, type IconName } from './components/Icon';
import { Modal } from './components/Modal';
import { TaskEditor } from './components/TaskEditor';
import { ClockPage } from './components/ClockPage';
import { SchedulePage } from './components/SchedulePage';
import { SettingsPage } from './components/SettingsPage';

const store = new DataStore(browserStorage());
type Page = 'clock' | 'schedule' | 'settings';
type ModalState = null | { kind: 'wake'; revision: number; day: AppData['activeDay'] } | { kind: 'new-day'; revision: number } | { kind: 'edit-day'; revision: number; tasks: Task[] }
  | { kind: 'template'; revision: number; template: Template; isNew: boolean } | { kind: 'delete-template'; template: Template }
  | { kind: 'switch-template'; revision: number } | { kind: 'import'; data: AppData; revision: number }
  | { kind: 'clear'; revision: number } | { kind: 'restore'; revision: number } | { kind: 'install' };
const tabs: { key: Page; name: string; icon: IconName }[] = [{ key: 'clock', name: '时钟', icon: 'clock' }, { key: 'schedule', name: '时间表', icon: 'schedule' }, { key: 'settings', name: '设置', icon: 'settings' }];

function download(content: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
const backupFileName = () => `relative-clock-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;

function WakeDialog({ day, onClose, onSave }: { day: AppData['activeDay']; onClose: () => void; onSave: (at: number) => Promise<void> }) {
  const [value, setValue] = useState(toLocalInput(day?.wakeAt || Date.now())); const [error, setError] = useState(''); const [saving, setSaving] = useState(false);
  const [occurrence, setOccurrence] = useState<'earlier' | 'later'>(() => { const candidates = wakeCandidates(toLocalInput(day?.wakeAt || Date.now())); return day && candidates.length > 1 && day.wakeAt >= candidates[1] ? 'later' : 'earlier'; });
  const candidates = wakeCandidates(value);
  async function save(at?: number) {
    setError(''); setSaving(true);
    try { await onSave(at ?? parseWakeInput(value, Date.now(), occurrence)); onClose(); } catch (e) { setError((e as Error).message); setSaving(false); }
  }
  return <Modal title={day ? '修改实际起床时间' : '从醒来的时刻开始'} onClose={onClose}>
    <p className="muted modal-copy">{day ? '个人时钟和现实计划时间会一起更新，今天调整过的任务会保留。' : '无论几点起床，都可以拥有完整的一天。选择你实际醒来的日期和时间。'}</p>
    <form onSubmit={e => { e.preventDefault(); void save(); }}>
      <label className="field">实际起床日期与时间<input type="datetime-local" required min="2000-01-01T00:00" value={value} onChange={e => { setValue(e.target.value); setOccurrence('earlier'); }}/></label>
      {candidates.length > 1 && <fieldset className="dst-options"><legend>这一天因夏令时出现两次此刻，请选择</legend>{candidates.map((candidate, index) => { const offset = -new Date(candidate).getTimezoneOffset(); return <label key={candidate}><input type="radio" name="occurrence" checked={occurrence === (index === 0 ? 'earlier' : 'later')} onChange={() => setOccurrence(index === 0 ? 'earlier' : 'later')}/>{index === 0 ? '较早的一次' : '较晚的一次'}（UTC{offset >= 0 ? '+' : ''}{offset / 60}）</label>; })}</fieldset>}
      <p className="muted small">按设备当前时区记录；个人时间始终按实际经过的时长计算。</p>
      {error && <p role="alert" className="error-text">{error}</p>}
      <div className="modal-actions">{!day && <button type="button" className="button secondary" disabled={saving} onClick={() => void save(Date.now())}>我刚起床</button>}<button className="button primary" disabled={saving}>{saving ? '正在保存…' : day ? '保存起床时间' : '以此时间开始'}</button></div>
    </form>
  </Modal>;
}
function ConfirmDialog({ title, copy, label, danger, onConfirm, onClose, children }: { title: string; copy: string; label: string; danger?: boolean; onConfirm: () => Promise<void>; onClose: () => void; children?: React.ReactNode }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function confirm() { setBusy(true); try { await onConfirm(); onClose(); } catch (e) { setError((e as Error).message); setBusy(false); } }
  return <Modal title={title} onClose={onClose}><p className="muted modal-copy">{copy}</p>{children}{error && <p role="alert" className="error-text">{error}</p>}<div className="modal-actions"><button className="button secondary" onClick={onClose} disabled={busy}>取消</button><button className={`button ${danger ? 'danger' : 'primary'}`} onClick={() => void confirm()} disabled={busy}>{busy ? '正在处理…' : label}</button></div></Modal>;
}

export default function App() {
  const { data, warning, hasBackup } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [page, setPage] = useState<Page>('clock');
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => data.settings.theme === 'dark' || (data.settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light');
  const [modal, setModal] = useState<ModalState>(() => data.activeDay ? null : { kind: 'wake', revision: data.revision, day: null });
  const [toast, setToast] = useState(''), [actionError, setActionError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null), main = useRef<HTMLElement>(null);
  const { now, clockWarning, dismissClockWarning } = useClock(); const pwa = usePwa();
  useEffect(() => {
    const refresh = () => store.refresh();
    window.addEventListener('storage', refresh); window.addEventListener('focus', refresh); window.addEventListener('pageshow', refresh);
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', visible);
    return () => { window.removeEventListener('storage', refresh); window.removeEventListener('focus', refresh); window.removeEventListener('pageshow', refresh); document.removeEventListener('visibilitychange', visible); };
  }, []);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { const dark = data.settings.theme === 'dark' || (data.settings.theme === 'system' && media.matches); document.documentElement.dataset.theme = dark ? 'dark' : 'light'; setResolvedTheme(dark ? 'dark' : 'light'); document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#151817' : '#f7f8fa'); };
    apply(); media.addEventListener('change', apply); return () => media.removeEventListener('change', apply);
  }, [data.settings.theme]);
  useEffect(() => { if (!toast) return; const id = setTimeout(() => setToast(''), 4500); return () => clearTimeout(id); }, [toast]);
  function navigate(next: Page) { setPage(next); window.scrollTo({ top: 0 }); requestAnimationFrame(() => main.current?.focus({ preventScroll: true })); }
  async function run(action: () => Promise<void>, message?: string) { try { await action(); if (message) setToast(message); } catch (e) { setActionError((e as Error).message); } }
  async function setting<K extends keyof Settings>(key: K, value: Settings[K]) {
    try { await store.commit(draft => { draft.settings[key] = value; if (key === 'plannedSleepMinutes' && draft.activeDay) { draft.activeDay.plannedSleepMinutes = value as number; draft.activeDay.updatedAt = Date.now(); } }); }
    catch (e) { setActionError((e as Error).message); throw e; }
  }
  function templateAction(action: 'new' | 'edit' | 'copy' | 'delete' | 'default', template?: Template) {
    if (action === 'default' && template) { void run(() => setting('activeTemplateId', template.id), '默认模板已更新'); return; }
    if (action === 'delete' && template) { setModal({ kind: 'delete-template', template }); return; }
    const time = Date.now();
    const next = action === 'edit' && template ? structuredClone(template) : { id: newId(), name: template ? `${template.name.slice(0, 35)} 副本` : '新时间表', tasks: template ? copyTasks(template.tasks).map(t => ({ ...t, id: newId() })) : [], createdAt: time, updatedAt: time };
    setModal({ kind: 'template', template: next, isNew: action !== 'edit', revision: data.revision });
  }
  function exportBackup() { try { download(exportData(store.getSnapshot().data), backupFileName()); setToast('备份已导出，可通过 AirDrop 传到另一台设备'); } catch { setActionError('导出失败，请检查浏览器是否允许下载文件。'); } }
  async function shareBackup() {
    try { const file = new File([exportData(store.getSnapshot().data)], backupFileName(), { type: 'application/json' }); if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: '相对时钟备份' }); else exportBackup(); }
    catch (e) { if ((e as Error).name !== 'AbortError') setActionError('系统分享未完成，请尝试导出 JSON。'); }
  }
  async function importFile(file?: File) {
    if (!file) return;
    try { if (file.size > MAX_BACKUP_BYTES) throw new Error('文件过大，请选择小于 8MB 的 JSON 备份。'); const imported = parseImport(await file.text()); setModal({ kind: 'import', data: imported, revision: store.getSnapshot().data.revision }); }
    catch (e) { setActionError((e as Error).message); }
  }
  const close = () => setModal(null);
  const wake = () => setModal({ kind: 'wake', revision: data.revision, day: data.activeDay });
  const editDay = () => { if (data.activeDay) setModal({ kind: 'edit-day', revision: data.revision, tasks: copyTasks(data.activeDay.tasks) }); };
  const futureWake = data.activeDay && data.activeDay.wakeAt > now;
  return <>
    <a className="skip-link" href="#main">跳至主要内容</a>
    <header className="app-header"><button className="brand" onClick={() => navigate('clock')} aria-label="相对时钟首页"><span className="brand-mark"><Icon name="clock" size={25}/></span><span><strong>相对时钟</strong><span className="brand-english">RELATIVE CLOCK</span></span></button><nav className="navigation" aria-label="主要导航">{tabs.map(tab => <button key={tab.key} className={page === tab.key ? 'active' : ''} aria-current={page === tab.key ? 'page' : undefined} onClick={() => navigate(tab.key)}><Icon name={tab.icon} size={21}/><span>{tab.name}</span></button>)}</nav><button className="icon-button header-theme" aria-label={resolvedTheme === 'dark' ? '切换浅色模式' : '切换深色模式'} onClick={() => void run(() => setting('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'))}><Icon name={resolvedTheme === 'dark' ? 'sun' : 'moon'} size={21}/></button></header>
    <main id="main" ref={main} tabIndex={-1}>
      {(warning || clockWarning || futureWake || actionError || pwa.error || pwa.waiting) && <div className="banner-stack">
        {warning && <div className="notice" role="alert">{warning}<button className="text-button" onClick={exportBackup}>导出当前数据</button></div>}
        {(clockWarning || futureWake) && <div className="notice" role="alert">{futureWake ? '起床记录晚于设备当前时间，个人时钟暂显示 00:00。请检查设备时间或修正起床记录。' : clockWarning}<button className="text-button" onClick={wake}>修改起床时间</button>{!futureWake && <button className="text-button" onClick={dismissClockWarning}>知道了</button>}</div>}
        {actionError && <div className="error-banner" role="alert">{actionError}<button className="icon-button" aria-label="关闭错误提示" onClick={() => setActionError('')}><Icon name="close" size={18}/></button></div>}
        {pwa.error && <div className="notice" role="alert">{pwa.error}</div>}
        {pwa.waiting && <div className="notice">新版本已准备好。保存并关闭编辑后，可更新应用。<button className="text-button" disabled={!!modal} onClick={pwa.applyUpdate}>更新应用</button></div>}
      </div>}
      {pwa.offline && <p className="connection-status">{pwa.ready ? '离线中 · 核心功能可正常使用' : '离线中 · 此页面可用，离线启动缓存尚未确认'}</p>}
      {page === 'clock' && <ClockPage data={data} now={now} onWake={wake} onStart={() => setModal({ kind: 'new-day', revision: data.revision })} onSchedule={() => navigate('schedule')}/>}
      {page === 'schedule' && <SchedulePage data={data} now={now} onWake={wake} onEdit={editDay} onSwitch={() => setModal({ kind: 'switch-template', revision: data.revision })} onSaveTemplate={() => { if (data.activeDay) { const time = Date.now(); setModal({ kind: 'template', revision: data.revision, isNew: true, template: { id: newId(), name: '我的时间表', tasks: copyTasks(data.activeDay.tasks), createdAt: time, updatedAt: time } }); } }}/>}
      {page === 'settings' && <SettingsPage data={data} hasBackup={hasBackup} offlineReady={pwa.ready} onWake={wake} onSetting={setting} onTemplate={templateAction} onExport={exportBackup} onShare={() => void shareBackup()} canShare={typeof navigator.share === 'function'} onImport={() => fileInput.current?.click()} onRestore={() => setModal({ kind: 'restore', revision: data.revision })} onClear={() => setModal({ kind: 'clear', revision: data.revision })} onInstall={() => setModal({ kind: 'install' })}/>}
    </main>
    <input ref={fileInput} type="file" accept=".json,application/json" hidden aria-label="选择 JSON 备份文件" onChange={e => { void importFile(e.target.files?.[0]); e.target.value = ''; }}/>
    {toast && <div className="toast" role="status"><Icon name="check" size={18}/>{toast}</div>}
    {modal?.kind === 'wake' && <WakeDialog day={modal.day} onClose={close} onSave={async at => { const revision = modal.revision; await store.commit(draft => { if (draft.activeDay) { draft.activeDay.wakeAt = at; draft.activeDay.updatedAt = Date.now(); } else Object.assign(draft, startDay(draft, at)); }, { expectedRevision: revision }); setToast('起床时间已保存'); }}/>}
    {modal?.kind === 'new-day' && <ConfirmDialog title="开始新的一天？" copy={`把现在（${timeText(now)}）设为 00:00，并按默认模板「${data.templates.find(t => t.id === data.settings.activeTemplateId)?.name}」展开新计划。上次起床记录会保留；本次操作可在设置中恢复。`} label="确认开始" onClose={close} onConfirm={async () => { await store.commit(draft => Object.assign(draft, startDay(draft, Date.now())), { backup: true, expectedRevision: modal.revision }); setToast('新的一天开始了'); }}/>}
    {modal?.kind === 'edit-day' && <TaskEditor title="编辑当天时间表" tasks={modal.tasks} sleepMinutes={data.activeDay?.plannedSleepMinutes || 480} onClose={close} onSave={async tasks => { await store.commit(draft => { if (!draft.activeDay) throw new Error('当前没有起床记录。'); draft.activeDay.tasks = tasks; draft.activeDay.updatedAt = Date.now(); }, { expectedRevision: modal.revision }); setToast('当天时间表已保存，模板未改动'); }}/>}
    {modal?.kind === 'template' && <TaskEditor title={modal.isNew ? '新建时间表模板' : '编辑时间表模板'} tasks={modal.template.tasks} templateName={modal.template.name} sleepMinutes={data.settings.plannedSleepMinutes} onClose={close} onSave={async (tasks, name) => { await store.commit(draft => { const template = { ...modal.template, tasks, name, updatedAt: Date.now() }; if (modal.isNew) draft.templates.push(template); else { const i = draft.templates.findIndex(t => t.id === template.id); if (i < 0) throw new Error('模板已被其他页面删除，请重新打开编辑。'); draft.templates[i] = template; } }, { expectedRevision: modal.revision }); setToast('模板已保存'); }}/>}
    {modal?.kind === 'delete-template' && <ConfirmDialog title={`删除「${modal.template.name}」？`} copy="当天已生成的时间表会保留。如果这是默认模板，会改用剩余的第一套模板。" label="删除模板" danger onClose={close} onConfirm={async () => { await store.commit(draft => { if (draft.templates.length <= 1) throw new Error('请至少保留一套模板。'); draft.templates = draft.templates.filter(t => t.id !== modal.template.id); if (draft.settings.activeTemplateId === modal.template.id) draft.settings.activeTemplateId = draft.templates[0].id; }); setToast('模板已删除'); }}/>}
    {modal?.kind === 'switch-template' && <SwitchTemplate data={data} onClose={close} onSelect={async id => { await store.commit(draft => { const template = draft.templates.find(t => t.id === id); if (!template || !draft.activeDay) throw new Error('当天记录或模板已变化，请重新打开。'); draft.activeDay.tasks = copyTasks(template.tasks); draft.activeDay.templateId = id; draft.activeDay.updatedAt = Date.now(); }, { backup: true, expectedRevision: modal.revision }); setToast('当天时间表已切换，起床时间保持不变'); }}/>}
    {modal?.kind === 'import' && <ConfirmDialog title="导入这份备份？" copy={`包含 ${modal.data.templates.length} 套模板、${modal.data.wakeHistory.length} 次历史记录${modal.data.activeDay ? `，起床时间为 ${new Date(modal.data.activeDay.wakeAt).toLocaleString('zh-CN')}` : '，尚未设置起床时间'}。确认后将完整覆盖当前数据；覆盖前自动保存一份本地备份。`} label="确认覆盖并导入" onClose={close} onConfirm={async () => { await store.replace(modal.data, modal.revision); setToast('备份已导入'); }}/>}
    {modal?.kind === 'clear' && <ConfirmDialog title="清除所有本地数据？" copy="这会删除起床记录、当天计划、自定义模板和本地备份，恢复初始设置。此操作无法撤销，建议先导出 JSON 备份。" label="确认清除" danger onClose={close} onConfirm={async () => { await store.clearAll(modal.revision); setToast('本地数据已清除'); }}><button className="text-button" onClick={exportBackup}><Icon name="download" size={17}/>先导出备份</button></ConfirmDialog>}
    {modal?.kind === 'restore' && <ConfirmDialog title="恢复覆盖前的数据？" copy="将完整恢复上一次开始新一天、切换模板或导入前的本地快照。当前内容也会备份，之后仍可切换回来。" label="恢复备份" onClose={close} onConfirm={async () => { await store.restoreBackup(modal.revision); setToast('已恢复上一次备份'); }}/>}
    {modal?.kind === 'install' && <Modal title="把时钟留在身边" onClose={close}><div className="install-guide"><h3>iPhone</h3><p>用 Safari 打开正式网页，点“分享”，选择“添加到主屏幕”，再点“添加”。</p><h3>Mac</h3><p>用 Safari 打开网页。在支持网页应用的 macOS / Safari 版本中，选择“文件 → 添加到程序坞”。也可以直接在浏览器中使用。</p><h3>离线使用</h3><p>{pwa.ready ? '本机离线缓存已就绪。' : '首次安装请保持联网，等待设置页显示“离线缓存已就绪”。'}之后可断网启动、计时及编辑。应用不需要 Mac 持续开机。</p><p className="muted small">Safari 浏览器与安装后的应用可能使用独立存储。请在常用入口设置起床时间；设备之间通过导入导出手动传输。清除网站数据或卸载可能导致本地记录丢失。</p><p className="muted small">相对时钟 V{APP_VERSION} · 无后台通知或闹钟</p></div><div className="modal-actions"><button className="button primary" onClick={close}>知道了</button></div></Modal>}
  </>;
}
function SwitchTemplate({ data, onClose, onSelect }: { data: AppData; onClose: () => void; onSelect: (id: string) => Promise<void> }) {
  const [selected, setSelected] = useState(data.settings.activeTemplateId), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  return <Modal title="切换当天模板" onClose={onClose}><p className="muted modal-copy">将替换今天的任务，起床时间保持不变。替换前会自动备份当天计划。</p><div className="template-choices">{data.templates.map(t => <label key={t.id}><input type="radio" name="template" value={t.id} checked={selected === t.id} onChange={() => setSelected(t.id)}/><span><strong>{t.name}</strong><span className="small muted">{t.tasks.length} 项 · {durationText(t.tasks.reduce((sum, task) => sum + task.durationMinutes, 0))}</span></span></label>)}</div>{error && <p className="error-text" role="alert">{error}</p>}<div className="modal-actions"><button className="button secondary" onClick={onClose}>取消</button><button className="button primary" disabled={busy} onClick={() => { setBusy(true); void onSelect(selected).then(onClose).catch(e => { setBusy(false); setError((e as Error).message); }); }}>{busy ? '正在切换…' : '应用到今天'}</button></div></Modal>;
}
