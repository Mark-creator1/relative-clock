import { useState } from 'react';
import { copyTasks, newId, type Task } from '../core/model';
import { durationText } from '../core/time';
import { Icon } from './Icon';
import { Modal } from './Modal';
export function TaskEditor({ title, tasks, templateName, sleepMinutes, onSave, onClose }: { title: string; tasks: Task[]; templateName?: string; sleepMinutes: number; onSave: (tasks: Task[], name: string) => Promise<void>; onClose: () => void }) {
  const [rows, setRows] = useState(() => copyTasks(tasks).map(t => ({ ...t, duration: String(t.durationMinutes) })));
  const [name, setName] = useState(templateName || '');
  const [error, setError] = useState(''); const [saving, setSaving] = useState(false);
  const total = rows.reduce((sum, t) => sum + (Number(t.duration) || 0), 0), budget = 1440 - sleepMinutes;
  function move(i: number, delta: number) {
    setRows(old => { const result = [...old]; [result[i], result[i + delta]] = [result[i + delta], result[i]]; return result; });
  }
  async function save() {
    setError('');
    if (templateName !== undefined && (!name.trim() || name.trim().length > 40)) { setError('请填写 1–40 字的模板名称。'); return; }
    if (rows.some(t => !t.name.trim() || t.name.length > 80 || !/^\d+$/.test(t.duration) || Number(t.duration) < 1 || Number(t.duration) > 10080)) { setError('每项任务需要名称，时长须为 1–10080 的整数分钟。'); return; }
    setSaving(true);
    try { await onSave(rows.map(t => ({ id: t.id, name: t.name.trim(), durationMinutes: Number(t.duration) })), name.trim()); onClose(); }
    catch (e) { setError((e as Error).message); setSaving(false); }
  }
  return <Modal title={title} onClose={onClose} wide>
    <form onSubmit={e => { e.preventDefault(); void save(); }}>
      {templateName !== undefined ? <label className="field">模板名称<input autoComplete="off" maxLength={40} value={name} onChange={e => setName(e.target.value)}/></label> : <p className="muted editor-intro">修改仅用于这一天，原始模板会保留。</p>}
      <div className="editor-labels"><span>任务名称</span><span>分钟</span><span>顺序 / 删除</span></div>
      <div className="task-editor-list">{rows.map((task, index) => <div className="task-editor-row" key={task.id}>
        <input aria-label={`任务 ${index + 1} 名称`} placeholder="任务名称" maxLength={80} value={task.name} onChange={e => setRows(old => old.map((t, i) => i === index ? { ...t, name: e.target.value } : t))}/>
        <input aria-label={`任务 ${index + 1} 分钟`} type="number" min="1" max="10080" step="1" inputMode="numeric" value={task.duration} onChange={e => setRows(old => old.map((t, i) => i === index ? { ...t, duration: e.target.value } : t))}/>
        <div className="row-tools"><button type="button" className="icon-button" aria-label={`上移任务 ${index + 1}`} disabled={index === 0} onClick={() => move(index, -1)}><Icon name="up" size={18}/></button><button type="button" className="icon-button" aria-label={`下移任务 ${index + 1}`} disabled={index === rows.length - 1} onClick={() => move(index, 1)}><Icon name="down" size={18}/></button><button type="button" className="icon-button danger-text" aria-label={`删除任务 ${index + 1}`} onClick={() => setRows(old => old.filter((_, i) => i !== index))}><Icon name="trash" size={17}/></button></div>
      </div>)}</div>
      {rows.length === 0 && <p className="empty-small">时间表是空的。可以添加任务，或保留自由安排。</p>}
      <button type="button" className="text-button" disabled={rows.length >= 200} onClick={() => setRows(old => [...old, { id: newId(), name: '', durationMinutes: 30, duration: '30' }])}><Icon name="plus" size={18}/>添加任务</button>
      <div className="editor-summary"><span>任务共 <strong>{durationText(total)}</strong></span><span>清醒预算 {durationText(budget)}</span></div>
      {total > budget && <p className="notice">超出清醒预算 {durationText(total - budget)}。你可以照常保存，计划就寝时间不变。</p>}
      {total < budget && <p className="muted small">剩余 {durationText(budget - total)} 为未安排时间。</p>}
      {error && <p role="alert" className="error-text">{error}</p>}
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>取消</button><button className="button primary" disabled={saving}>{saving ? '正在保存…' : '保存时间表'}</button></div>
    </form>
  </Modal>;
}
