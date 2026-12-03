import { useState } from 'react';
import { newId, type RestPlan, type Task } from '../core/model';
import { containsMinute, formatClock, mod, moveTask, parseClock, sortTasks, validateSchedule } from '../core/time';
import { Icon } from './Icon';
type Row = { id: string; name: string; start: string; end: string; timed: boolean };
const toRow = (task: Task): Row => ({ id: task.id, name: task.name, start: formatClock(task.startMinute), end: formatClock(task.endMinute), timed: task.timed !== false });
const savedClock = (value: string, fallback: number) => { try { return parseClock(value); } catch { return fallback; } };
export function ScheduleEditor({ tasks, rest, anchor, recovering, onSave }: { tasks: Task[]; rest: RestPlan; anchor: number; recovering: boolean; onSave: (tasks: Task[], rest: RestPlan) => Promise<void> }) {
  const [rows, setRows] = useState(() => sortTasks(tasks, anchor).map(toRow));
  const [restStart, setRestStart] = useState(formatClock(rest.startMinute)), [restEnd, setRestEnd] = useState(formatClock(rest.endMinute)), [restEnabled, setRestEnabled] = useState(rest.enabled !== false);
  const [error, setError] = useState(''), [saving, setSaving] = useState(false);
  const parseRows = () => rows.map(row => {
    if (!row.name.trim()) throw new Error('请填写每项任务的名称。');
    return { id: row.id, name: row.name.trim(), timed: row.timed,
      startMinute: row.timed ? parseClock(row.start) : savedClock(row.start, anchor),
      endMinute: row.timed ? parseClock(row.end) : savedClock(row.end, mod(anchor + 30)) };
  });
  const parseRest = (): RestPlan => ({ startMinute: restEnabled ? parseClock(restStart) : savedClock(restStart, 1380), endMinute: restEnabled ? parseClock(restEnd) : savedClock(restEnd, 420), enabled: restEnabled });
  function update<K extends keyof Row>(index: number, field: K, value: Row[K]) { setRows(previous => previous.map((row, i) => i === index ? { ...row, [field]: value } : row)); setError(''); }
  function move(id: string, direction: -1 | 1) {
    try { const next = parseRows(); validateSchedule(next, parseRest()); setRows(moveTask(next, id, direction, anchor).map(toRow)); setError(''); }
    catch (error) { setError((error as Error).message); }
  }
  function add() {
    let start = anchor;
    try {
      start = rows.length ? parseClock(rows.at(-1)!.end || formatClock(anchor)) : anchor;
      const current = parseRows(), rest = parseRest();
      for (let offset = 0; offset < 1440; offset++) {
        const candidate = mod(anchor + offset);
        if (Array.from({ length: 30 }, (_, i) => mod(candidate + i)).every(minute => !current.some(task => containsMinute(task, minute)) && !containsMinute(rest, minute))) { start = candidate; break; }
      }
    } catch { /* Incomplete rows remain editable. */ }
    const timed = restEnabled || rows.some(row => row.timed);
    setRows(previous => [...previous, { id: newId(), name: '', start: formatClock(start), end: formatClock(start + 30), timed }]);
  }
  async function save() {
    setError('');
    try { const tasks = parseRows(), rest = parseRest(); validateSchedule(tasks, rest); setSaving(true); await onSave(sortTasks(tasks, anchor), rest); }
    catch (error) { setError((error as Error).message); setSaving(false); }
  }
  const ordering = (row: Row, index: number) => <div className="reorder-tools"><button type="button" className="icon-button" aria-label={`上移任务 ${index + 1}`} disabled={index === 0} onClick={() => move(row.id, -1)}><Icon name="up" size={18}/></button><button type="button" className="icon-button" aria-label={`下移任务 ${index + 1}`} disabled={index === rows.length - 1} onClick={() => move(row.id, 1)}><Icon name="down" size={18}/></button></div>;
  return <main className="editor-page narrow-page" id="main" tabIndex={-1}><form onSubmit={e => { e.preventDefault(); void save(); }}>
    {recovering && <p className="editor-note">保存后将使用这份校正后的时间表，升级前的原始数据会保留在高级选项。</p>}
    <div className="schedule-time-options"><button type="button" className="plain-link" onClick={() => { setRows(previous => previous.map(row => ({ ...row, timed: false }))); setRestEnabled(false); setError(''); }}>全部不设时间</button></div>
    <div className="editor-tasks">{rows.map((row, index) => <div className={`editor-task ${row.timed ? '' : 'untimed'}`} key={row.id}>
      <div className="editor-name-row"><input className="task-name-input" aria-label={`任务 ${index + 1} 名称`} placeholder="任务名称" value={row.name} maxLength={80} required onChange={e => update(index, 'name', e.target.value)}/><button type="button" className={`time-option ${row.timed ? '' : 'selected'}`} aria-pressed={!row.timed} aria-label={`任务 ${index + 1} 不设时间`} onClick={() => update(index, 'timed', !row.timed)}>不设时间</button><button type="button" className="icon-button delete-task" aria-label={`删除任务 ${index + 1}`} onClick={() => setRows(previous => previous.filter(task => task.id !== row.id))}><Icon name="trash" size={18}/></button></div>
      {row.timed ? <div className="editor-time-row"><label>开始<input aria-label={`任务 ${index + 1} 开始`} type="time" required value={row.start} onChange={e => update(index, 'start', e.target.value)}/></label><span className="time-dash" aria-hidden="true">—</span><label>结束<input aria-label={`任务 ${index + 1} 结束`} type="time" required value={row.end} onChange={e => update(index, 'end', e.target.value)}/></label>{ordering(row,index)}</div> : <div className="untimed-order">{ordering(row,index)}</div>}
      {row.timed && row.start && row.end && row.end < row.start && <span className="cross-midnight">结束于次日</span>}
    </div>)}</div>
    {!rows.length && <p className="empty-plan">还没有任务，可以留给自由安排。</p>}
    <button type="button" className="add-task" onClick={add} disabled={rows.length >= 200}><Icon name="plus" size={19}/>添加任务</button>
    <div className="editor-rest"><div className="editor-rest-heading"><h2><Icon name="moon" size={18}/>计划休息</h2><button type="button" className={`time-option ${restEnabled ? '' : 'selected'}`} aria-label="休息不设时间" aria-pressed={!restEnabled} onClick={() => { setRestEnabled(old => !old); setError(''); }}>不设时间</button></div>{restEnabled && <div className="rest-inputs"><label>开始<input aria-label="休息开始" type="time" required value={restStart} onChange={e => setRestStart(e.target.value)}/></label><span aria-hidden="true">—</span><label>结束<input aria-label="休息结束" type="time" required value={restEnd} onChange={e => setRestEnd(e.target.value)}/></label></div>}</div>
    <p className="editor-note">未设时间的任务只保留名称和勾选。设定时间时，结束早于开始按次日计算；修改安排不会清空完成状态。</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="save-schedule" disabled={saving}>{saving ? '正在保存…' : '完成编辑'}</button>
  </form></main>;
}
