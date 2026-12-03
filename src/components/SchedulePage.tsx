import type { AppData } from '../core/model';
import { durationText, formatElapsed, getDayView, MINUTE, realTimeLabel } from '../core/time';
import { Icon } from './Icon';
export function SchedulePage({ data, now, onEdit, onSwitch, onSaveTemplate, onWake }: { data: AppData; now: number; onEdit: () => void; onSwitch: () => void; onSaveTemplate: () => void; onWake: () => void }) {
  const day = data.activeDay, view = day ? getDayView(day, now) : null;
  const templateName = data.templates.find(t => t.id === day?.templateId)?.name || '自定义时间表';
  return <section className="schedule-page">
    <div className="page-heading"><div><p className="eyebrow">从 00:00 开始，自然展开</p><h1>一天的安排</h1></div>{day && <button className="button secondary" onClick={onEdit}><Icon name="edit" size={17}/>编辑当天</button>}</div>
    {!day || !view ? <div className="empty-panel"><Icon name="schedule" size={36}/><h2>先为今天定一个起点</h2><p className="muted">设置实际起床时间后，时间表会自动换算现实时间。</p><button className="button primary" onClick={onWake}>设置起床时间</button></div> : <>
      <div className="schedule-toolbar"><div><span className="muted small">当天时间表</span><strong>{templateName}</strong><span className="small muted">今天的修改独立保存</span></div><button className="text-button" onClick={onSwitch}>切换模板<Icon name="chevron" size={16}/></button></div>
      <div className="budget-summary"><span>任务 <strong>{durationText(view.total / MINUTE)}</strong></span><span>清醒预算 <strong>{durationText(view.budget / MINUTE)}</strong></span><span>睡眠 <strong>{durationText(day.plannedSleepMinutes)}</strong></span><span>合计 <strong>{durationText((view.total / MINUTE) + day.plannedSleepMinutes)}</strong></span></div>
      {view.overplanned > 0 && <p className="notice">当前任务共 {durationText(view.total / MINUTE)}，超出清醒预算 {durationText(view.overplanned / MINUTE)}。计划就寝时间保持不变，可按需要调整。</p>}
      <div className="timeline-card"><div className="timeline-table-head"><span>个人时间 / 现实时间</span><span>计划内容</span></div>
        {view.schedule.map(slot => <div className={`timeline-row ${slot.status}`} key={slot.task.id}>
          <div className="timeline-time"><strong>{formatElapsed(slot.startMs, false)}</strong><span>{realTimeLabel(slot.realStart, day.wakeAt)}</span></div>
          <div className="timeline-rail"><span/></div>
          <div className="timeline-task"><div><h2>{slot.task.name}</h2>{slot.status === 'current' && <span className="status-pill">当前时段</span>}{slot.status === 'past' && <span className="past-label">时段已过</span>}</div><p>{formatElapsed(slot.startMs, false)} — {formatElapsed(slot.endMs, false)}<span className="duration-tag">{durationText(slot.task.durationMinutes)}</span></p><span className="real-range">现实 {realTimeLabel(slot.realStart, day.wakeAt)} — {realTimeLabel(slot.realEnd, day.wakeAt)}</span></div>
        </div>)}
        {view.unplanned > 0 && <div className={`timeline-row unplanned ${view.elapsed >= view.total && view.elapsed < view.budget ? 'current' : ''}`}><div className="timeline-time"><strong>{formatElapsed(view.total, false)}</strong><span>{realTimeLabel(day.wakeAt + view.total, day.wakeAt)}</span></div><div className="timeline-rail"><span/></div><div className="timeline-task"><h2>未安排时间</h2><p>{durationText(view.unplanned / MINUTE)}，留给自己</p></div></div>}
        <div className="timeline-bedtime"><Icon name="moon" size={20}/><span>计划就寝</span><strong>{realTimeLabel(view.bedtime, day.wakeAt)}</strong><span className="muted small">个人 {formatElapsed(view.budget, false)}</span></div>
      </div>
      <div className="schedule-footer"><p className="muted small">“时段已过”只表示时间经过，不代表任务已实际完成。</p><button className="text-button" onClick={onSaveTemplate}><Icon name="copy" size={16}/>另存为模板</button></div>
    </>}
  </section>;
}
