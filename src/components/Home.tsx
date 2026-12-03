import { memo, useMemo } from 'react';
import type { AppData, Task } from '../core/model';
import { containsMinute, currentTask, formatClock, personalMinute, rangeLabel, sortTasks, timeText } from '../core/time';
import { useClock } from '../hooks';
import { Celebration, CheckMark, Particles } from './Completion';
import { Icon } from './Icon';
interface Props { data: AppData; onToggle: (id: string) => void; onStart: () => void; flashes: Record<string, number>; celebrationBurst: number; reducedMotion: boolean; onCorrectWake: () => void }
const TaskList = memo(function TaskList({ tasks, currentId, completed, onToggle, flashes, reducedMotion }: { tasks: Task[]; currentId: string | null; completed: Set<string>; onToggle: (id: string) => void; flashes: Record<string, number>; reducedMotion: boolean }) {
  return <div className="task-list" data-testid="task-list">{tasks.map(task => {
    const done = completed.has(task.id), flashing = !!flashes[task.id] && !reducedMotion;
    return <button key={task.id} className={`task-row ${done ? 'is-done' : ''} ${task.id === currentId ? 'is-current' : ''} ${flashing ? 'just-completed' : ''}`} aria-pressed={done} aria-label={`${done ? '撤销完成' : '完成'} ${task.name} ${rangeLabel(task)}`} onClick={() => onToggle(task.id)} data-task-id={task.id}>
      <span className="check-circle" key={`${task.id}-${flashes[task.id] || 0}`}><CheckMark/>{flashing && <><span className="success-ring"/><Particles/></>}</span>
      <span className="task-copy"><span className="task-name">{task.name}</span>{task.timed !== false && <span className="task-hours">{rangeLabel(task)}</span>}</span>
      {task.id === currentId && !done && <span className="current-dot" aria-label="当前计划"/>}
    </button>;
  })}</div>;
});
export function Home({ data, onToggle, onStart, flashes, celebrationBurst, reducedMotion, onCorrectWake }: Props) {
  const { now, clockWarning, dismissClockWarning } = useClock();
  const task = currentTask(data.tasks, data.day, now), minute = personalMinute(data.day, now);
  const ordered = useMemo(() => sortTasks(data.tasks, data.day.startMinutes), [data.tasks, data.day.startMinutes]);
  const completed = useMemo(() => new Set(data.day.completedTaskIds), [data.day.completedTaskIds]);
  const done = task ? completed.has(task.id) : false;
  const allDone = data.tasks.length > 0 && completed.size === data.tasks.length;
  const flashing = task && !!flashes[task.id] && !reducedMotion;
  return <>
    {(clockWarning || data.day.wakeAt > now) && <div className="inline-notice" role="alert"><span>{data.day.wakeAt > now ? '起床记录晚于设备时间，请校正。' : clockWarning}</span><button onClick={onCorrectWake}>校正</button><button aria-label="关闭时间提示" onClick={dismissClockWarning}><Icon name="close" size={16}/></button></div>}
    <main id="main" className="home-layout" tabIndex={-1}>
      <section className="clock-column" aria-label="个人时钟与当前计划">
        <div className="clock-block"><p className="soft-label">个人时间</p><div className="personal-clock" role="timer" data-testid="personal-clock" aria-label={`个人时间 ${formatClock(minute)}`}>{formatClock(minute)}</div><p className="real-time">现实时间 <span>{timeText(now)}</span></p></div>
        <div className="current-plan"><p className="soft-label">当前计划</p><h1 data-testid="current-task">{task?.name ?? (containsMinute(data.rest, minute) ? '计划休息' : '自由时间')}</h1>{task && <p className="current-hours">{rangeLabel(task)}</p>}
          {task && <button className={`complete-button ${done ? 'is-done' : ''} ${flashing ? 'just-completed' : ''}`} aria-pressed={done} onClick={() => onToggle(task.id)} data-testid="complete-current"><span className="button-check" key={flashes[task.id] || 'still'}><CheckMark/>{flashing && <><span className="success-ring"/><Particles/></>}</span><span>{done ? '漂亮，已完成！' : '完成任务'}</span></button>}
        </div>
      </section>
      <section className="day-column" aria-label="我的一天">
        <div className="day-heading"><h2>我的一天</h2><span className="completed-count" data-testid="completion-count" aria-live="polite">{completed.size} / {data.tasks.length} 已完成</span></div>
        <div className="segment-progress" style={{ gap: `min(4px, ${100 / Math.max(1, data.tasks.length) / 3}%)` }} role="img" aria-label={`${data.tasks.length} 项任务中已完成 ${completed.size} 项`}>{data.tasks.map((task, index) => <span key={task.id} className={index < completed.size ? 'lit' : ''}/>)}</div>
        {ordered.length ? <TaskList tasks={ordered} currentId={task?.id ?? null} completed={completed} onToggle={onToggle} flashes={flashes} reducedMotion={reducedMotion}/> : <p className="empty-plan">今天留给自由安排。</p>}
        {data.rest.enabled !== false && <div className="rest-row"><Icon name="moon" size={18}/><span>计划休息</span><span>{rangeLabel(data.rest)}</span></div>}
        {allDone && <Celebration animate={celebrationBurst > 0} reducedMotion={reducedMotion}/>}
      </section>
      <div className="new-day-wrap"><button className="new-day-button" onClick={onStart}><Icon name="wake" size={21}/>开始新的一天</button></div>
    </main>
  </>;
}
