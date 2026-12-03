import { useEffect, useState } from 'react';
import { APP_VERSION, type AppData, type Settings } from '../core/model';
import { formatClock, parseClock } from '../core/time';
import { supportsHaptics } from '../core/feedback';
import { Icon } from './Icon';
export function Toggle({ label, checked, disabled, onToggle }: { label: string; checked: boolean; disabled?: boolean; onToggle: () => void }) {
  return <button className={`toggle ${checked ? 'on' : ''}`} role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={onToggle}><span/></button>;
}
export function SettingsPage({ data, onSetting, onEdit, onWake, onExport, onImport, onRestore, onLegacy, hasBackup, hasLegacy, pwa, syncPanel }: {
  data: AppData; onSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void; onEdit: () => void; onWake: () => void; onExport: () => void; onImport: () => void; onRestore: () => void; onLegacy: () => void; hasBackup: boolean; hasLegacy: boolean; pwa: { ready: boolean; waiting: boolean; applyUpdate: () => void }; syncPanel: React.ReactNode;
}) {
  const [start, setStart] = useState(formatClock(data.settings.personalStartMinutes)), [error, setError] = useState('');
  useEffect(() => { setStart(formatClock(data.settings.personalStartMinutes)); }, [data.settings.personalStartMinutes]);
  const haptics = supportsHaptics();
  return <main className="settings-page narrow-page" id="main" tabIndex={-1}>
    <div className="setting-section">
      <div className="setting-row start-setting"><div><label htmlFor="personal-start">个人起始时间</label><p>下次开始新的一天时生效</p></div><input id="personal-start" aria-label="个人起始时间" type="time" required value={start} onChange={e => { setStart(e.target.value); try { onSetting('personalStartMinutes', parseClock(e.target.value)); setError(''); } catch (error) { setError((error as Error).message); } }}/></div>
      {error && <p role="alert" className="form-error">{error}</p>}
      <button className="setting-row setting-link" onClick={onEdit}><span>编辑时间表</span><Icon name="chevron" size={18}/></button>
    </div>
    <div className="setting-section">
      <div className="setting-row"><span>完成音效</span><Toggle label="完成音效" checked={data.settings.soundEnabled} onToggle={() => onSetting('soundEnabled', !data.settings.soundEnabled)}/></div>
      <div className="setting-row"><div><span>触觉反馈</span>{!haptics && <p>当前浏览器不支持，将使用视觉与声音反馈</p>}</div><Toggle label="触觉反馈" checked={haptics && data.settings.hapticsEnabled} disabled={!haptics} onToggle={() => onSetting('hapticsEnabled', !data.settings.hapticsEnabled)}/></div>
    </div>
    <div className="setting-section appearance-section"><h2>外观</h2><div className="appearance-options" role="group" aria-label="外观">{(['system', 'light', 'dark'] as const).map((theme, index) => <button key={theme} className={data.settings.theme === theme ? 'selected' : ''} aria-pressed={data.settings.theme === theme} onClick={() => onSetting('theme', theme)}>{['跟随系统', '浅色', '深色'][index]}</button>)}</div></div>
    <div className="setting-section">{syncPanel}</div>
    <details className="advanced-options"><summary>高级选项<Icon name="chevron" size={17}/></summary><div className="advanced-content">
      <button className="setting-row setting-link" onClick={onWake}><span>补录实际起床时间</span><Icon name="chevron" size={18}/></button>
      <h2 className="advanced-label">数据备份与恢复</h2><div className="backup-actions"><button onClick={onExport}><Icon name="download" size={18}/>导出备份</button><button onClick={onImport}><Icon name="upload" size={18}/>导入备份</button></div>
      {hasBackup && <button className="plain-link" onClick={onRestore}>恢复上次覆盖前的数据</button>}
      {hasLegacy && <button className="plain-link" onClick={onLegacy}>下载升级前的原始数据</button>}
      <p className="privacy-note">数据优先保存在本机。连接后通过 HTTPS 同步到你的私有 GitHub 仓库。清除网站数据会移除本设备的 Token 和恢复快照，请保留外部备份。</p>
      <div className="version-row"><span>相对时钟</span><span>V{APP_VERSION}</span></div><p className="cache-status">{pwa.ready ? '离线缓存已就绪' : import.meta.env.DEV ? '开发预览，离线需使用生产版本' : '正在准备离线缓存'}</p>
      {pwa.waiting && <button className="plain-link" onClick={pwa.applyUpdate}>更新到最新版本</button>}
    </div></details>
  </main>;
}
