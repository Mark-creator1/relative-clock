import { useEffect, useState, type ReactNode } from 'react';
import { APP_VERSION, type AppData, type Settings, type Template } from '../core/model';
import { durationText, fullDateText, timeText } from '../core/time';
import { Icon } from './Icon';
function Group({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) { return <section className={`settings-group ${className}`}><h2>{title}</h2><div className="settings-card">{children}</div></section>; }
export function SettingsPage({ data, hasBackup, offlineReady, onWake, onSetting, onTemplate, onExport, onShare, canShare, onImport, onRestore, onClear, onInstall }: {
  data: AppData; hasBackup: boolean; offlineReady: boolean; onWake: () => void;
  onSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => Promise<void>;
  onTemplate: (action: 'new' | 'edit' | 'copy' | 'delete' | 'default', template?: Template) => void;
  onExport: () => void; onShare: () => void; canShare: boolean; onImport: () => void; onRestore: () => void; onClear: () => void; onInstall: () => void;
}) {
  const [sleep, setSleep] = useState(String(data.settings.plannedSleepMinutes / 60)); const [sleepError, setSleepError] = useState(''); const [saved, setSaved] = useState(false);
  useEffect(() => { setSleep(String(data.settings.plannedSleepMinutes / 60)); }, [data.settings.plannedSleepMinutes]);
  async function saveSleep() {
    const hours = Number(sleep), minutes = Math.round(hours * 60);
    if (!Number.isFinite(hours) || minutes < 1 || minutes > 1439 || Math.abs(hours * 60 - minutes) > 0.001) { setSleepError('请输入大于 0、小于 24 小时的时长，最小单位为 1 分钟。'); return; }
    setSleepError('');
    try { await onSetting('plannedSleepMinutes', minutes); setSaved(true); } catch (e) { setSleepError((e as Error).message); }
  }
  return <section className="settings-page">
    <div className="page-heading"><div><p className="eyebrow">简单一点，刚刚好</p><h1>设置</h1></div><span className="version-tag">V{APP_VERSION}</span></div>
    <div className="settings-grid">
      <div>
        <Group title="起点与休息">
          <button className="settings-row row-button" onClick={onWake}><div><strong>实际起床时间</strong><span>{data.activeDay ? `${fullDateText(data.activeDay.wakeAt)} ${timeText(data.activeDay.wakeAt)}` : '尚未设置'}</span></div><Icon name="chevron" size={18}/></button>
          <form className="sleep-setting" onSubmit={e => { e.preventDefault(); void saveSleep(); }}><div><strong>计划睡眠时长</strong><p className="muted small">用于今天及之后的新一天</p></div><div className="sleep-input"><input aria-label="计划睡眠小时" type="number" min="0" max="24" step="any" inputMode="decimal" value={sleep} onChange={e => { setSleep(e.target.value); setSaved(false); }}/><span>小时</span><button className="text-button" type="submit">保存</button></div>{sleepError && <p className="error-text" role="alert">{sleepError}</p>}{saved && <p className="success-text small" role="status">已保存，清醒预算为 {durationText(1440 - data.settings.plannedSleepMinutes)}</p>}</form>
        </Group>
        <Group title="外观与时钟">
          <div className="appearance-setting"><strong>外观</strong><div className="segmented" aria-label="外观模式" role="group">{(['system', 'light', 'dark'] as const).map((theme, i) => <button key={theme} className={data.settings.theme === theme ? 'selected' : ''} aria-pressed={data.settings.theme === theme} onClick={() => void onSetting('theme', theme)}>{['跟随系统', '浅色', '深色'][i]}</button>)}</div></div>
          <div className="settings-row"><div><strong>显示秒数</strong><span>让时间的流动更清晰</span></div><button className={`switch ${data.settings.showSeconds ? 'on' : ''}`} role="switch" aria-checked={data.settings.showSeconds} aria-label="显示秒数" onClick={() => void onSetting('showSeconds', !data.settings.showSeconds)}><span/></button></div>
        </Group>
        <Group title="最近起床记录">
          <details className="history-details"><summary>查看最近 {data.wakeHistory.length} 次记录<span className="muted small">仅记录起床时刻</span></summary>{data.wakeHistory.length ? <ol className="history-list">{data.wakeHistory.map(h => <li key={h.id}><span>{fullDateText(h.wakeAt)}</span><strong>{timeText(h.wakeAt)}</strong></li>)}</ol> : <p className="muted small">开始下一天后，这次起床时间就会保存在这里。</p>}</details>
        </Group>
      </div>
      <div>
        <Group title="时间表模板">
          <p className="group-intro muted small">模板用于开始新的一天；编辑模板不会改动今天。</p>
          {data.templates.map(template => <div className="template-row" key={template.id}><div className="template-info"><strong>{template.name}{data.settings.activeTemplateId === template.id && <span className="default-label">默认</span>}</strong><span>{template.tasks.length} 项 · {durationText(template.tasks.reduce((n, t) => n + t.durationMinutes, 0))}</span></div><div className="template-tools"><button className="icon-button" aria-label={`编辑模板 ${template.name}`} onClick={() => onTemplate('edit', template)}><Icon name="edit" size={17}/></button><button className="icon-button" aria-label={`复制模板 ${template.name}`} onClick={() => onTemplate('copy', template)} disabled={data.templates.length >= 50}><Icon name="copy" size={17}/></button><button className="icon-button danger-text" aria-label={`删除模板 ${template.name}`} disabled={data.templates.length === 1} onClick={() => onTemplate('delete', template)}><Icon name="trash" size={17}/></button></div>{data.settings.activeTemplateId !== template.id && <button className="template-default text-button" onClick={() => onTemplate('default', template)}>设为默认</button>}</div>)}
          <button className="text-button add-template" disabled={data.templates.length >= 50} onClick={() => onTemplate('new')}><Icon name="plus" size={18}/>新建模板</button>
        </Group>
        <Group title="数据与备份">
          <div className="data-buttons"><button className="data-button" onClick={onExport}><Icon name="download"/><span>导出 JSON</span></button><button className="data-button" onClick={onImport}><Icon name="upload"/><span>导入备份</span></button></div>
          {canShare && <button className="settings-row row-button" onClick={onShare}><strong>通过系统分享备份</strong><Icon name="chevron" size={18}/></button>}
          {hasBackup && <button className="settings-row row-button" onClick={onRestore}><div><strong>恢复上次覆盖前的数据</strong><span>恢复前，也会备份当前内容</span></div><Icon name="chevron" size={18}/></button>}
          <p className="privacy-note muted small">数据仅保存在本机。清除网站数据或卸载应用可能使记录丢失，请定期导出。两台设备可通过 AirDrop 手动传输备份。</p>
          <button className="settings-row row-button danger-text" onClick={onClear}><strong>清除本地数据</strong><Icon name="trash" size={18}/></button>
        </Group>
        <Group title="关于相对时钟">
          <button className="settings-row row-button" onClick={onInstall}><div><strong>安装到 iPhone 或 Mac</strong><span>{offlineReady ? '离线缓存已就绪' : import.meta.env.DEV ? '开发预览 · 离线需使用生产构建' : '正在准备离线缓存'}</span></div><Icon name="chevron" size={18}/></button>
          <div className="about-copy"><span className="brand-english">RELATIVE CLOCK</span><p>什么时候起床，什么时候开始新的一天。</p><span className="muted small">V{APP_VERSION} · 无需账号 · 没有追踪</span></div>
        </Group>
      </div>
    </div>
  </section>;
}
