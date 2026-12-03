import type { AppData } from '../core/model';
import { durationText, formatElapsed, fullDateText, getDayView, MINUTE, realTimeLabel, timeText } from '../core/time';
import { Icon } from './Icon';
export function ClockPage({ data, now, onWake, onStart, onSchedule }: { data: AppData; now: number; onWake: () => void; onStart: () => void; onSchedule: () => void }) {
  const day = data.activeDay, view = day ? getDayView(day, now) : null;
  const remaining = view ? durationText(Math.ceil(view.remaining / MINUTE)) : '';
  const clock = view ? formatElapsed(view.elapsed, data.settings.showSeconds) : data.settings.showSeconds ? '00:00:00' : '00:00';
  return <section className="clock-page" aria-label="时钟">
    <div className="page-heading clock-heading"><div><p className="eyebrow">{fullDateText(now)}</p><h1>按自己的节奏。</h1></div><span className="quiet-caption desktop-only">每一天，从你醒来开始</span></div>
    <div className="clock-layout">
      <div className={`clock-card ${!day ? 'clock-welcome' : ''}`}>
        <div className="clock-label"><span className="accent-icon"><Icon name="wake" size={20}/></span><span>个人时间</span>{day && <span className="live-label">正在流逝</span>}</div>
        <div className={`personal-clock ${clock.length > 9 ? 'long-clock' : ''}`} role="timer" aria-label={`个人时间 ${clock}`} data-testid="personal-clock">{clock}</div>
        {day ? <div className="clock-meta"><span>现实时间 <strong>{timeText(now)}</strong></span><span className="meta-divider" aria-hidden="true"/><button className="inline-button" onClick={onWake}>起床于 {realTimeLabel(day.wakeAt, now)}<Icon name="edit" size={14}/></button></div> : <p className="clock-meta">把醒来的这一刻，设为一天的起点。</p>}
        {view && day ? <>
          <div className="awake-progress"><div className="progress-copy"><span>清醒时间</span><span>{durationText(Math.floor(view.elapsed / MINUTE))}<span className="muted"> / {durationText(view.budget / MINUTE)}</span></span></div><div className="progress-track" role="progressbar" aria-label="清醒时间进度" aria-valuenow={Math.round(view.awakeProgress * 100)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${view.awakeProgress * 100}%` }}/></div><div className="progress-ends"><span>00:00</span><span>{formatElapsed(view.budget, false)}</span></div></div>
          {view.overtime > 0 && <p className="overtime-note">已超出计划清醒时长 {durationText(Math.ceil(view.overtime / MINUTE))}，可以按自己的需要休息。</p>}
          <div className="bedtime-row"><span className="bedtime-icon"><Icon name="moon" size={22}/></span><div><span className="muted small">计划就寝</span><strong>{realTimeLabel(view.bedtime, day.wakeAt)}</strong></div><span className="bedtime-caption">为自己留出 {durationText(day.plannedSleepMinutes)}睡眠</span></div>
        </> : <div className="welcome-note"><p>什么时候起床，<br/>什么时候开始新的一天。</p><button className="button primary" onClick={onWake}><Icon name="wake" size={20}/>设置实际起床时间</button><span className="muted small">刚刚起床或忘记打开，都可以从这里开始。</span></div>}
      </div>
      <div className="activity-column">
        <div className="current-card">
          <div className="card-topline"><span className="section-label">此刻的计划</span>{view?.current && <span className="status-pill">当前时段</span>}</div>
          <h2 className="current-task" data-testid="current-task">{view?.current?.task.name || (day ? '自由安排' : '一天，尚未开始')}</h2>
          <p className="task-range">{view?.current ? `${formatElapsed(view.current.startMs, false)} — ${formatElapsed(view.current.endMs, false)}` : day ? '任务时段已结束，接下来由你决定。' : '设置起床时间后，计划会自动展开。'}</p>
          {view?.current ? <div className="task-progress-block"><div className="progress-copy"><span>剩余</span><strong data-testid="remaining">{remaining}</strong></div><div className="progress-track task-progress" role="progressbar" aria-label="当前任务时段进度" aria-valuenow={Math.round(view.taskProgress * 100)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${view.taskProgress * 100}%` }}/></div></div> : <p className="muted free-copy">{day ? '时间照常流逝，无需打卡。' : '不用追赶现实时间，只需感知自己的时间。'}</p>}
          <div className="next-task"><span className="muted small">接下来</span><div><strong>{view?.next?.task.name || (day ? '留给自己' : '从日常模板开始')}</strong>{view?.next && day ? <span>{realTimeLabel(view.next.realStart, day.wakeAt)}<span className="small muted"> 开始</span></span> : <span className="small muted">{day ? '自由安排' : '可随时修改'}</span>}</div></div>
          <button className="text-button schedule-link" onClick={onSchedule}>查看完整时间表<Icon name="chevron" size={17}/></button>
        </div>
        {day && <button className="button new-day-button" onClick={onStart}><Icon name="wake" size={20}/>开始新的一天</button>}
      </div>
    </div>
    <p className="page-footnote">{day ? '计划只是时间的参照，不是需要完成的考卷。' : '无需登录 · 数据留在本机 · 没有催促，只有时间'}</p>
  </section>;
}
