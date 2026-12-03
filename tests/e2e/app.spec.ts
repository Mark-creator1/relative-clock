import { expect, test, type Page } from '@playwright/test';
import { createDefaults, exportData, LEGACY_KEY, LEGACY_STORAGE_KEY, STORAGE_KEY, type AppData } from '../../src/core/model';
import { legacyV1 } from '../fixtures';
const NOW = Date.parse('2026-12-04T23:36:00+08:00'), WAKE = Date.parse('2026-12-04T21:00:00+08:00'), HOUR = 3600_000;
async function seed(page: Page, change?: (data: AppData) => void) {
  const data = createDefaults(NOW); data.day.wakeAt = WAKE; change?.(data);
  await page.addInitScript(({key,data}) => { if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(data)); }, {key:STORAGE_KEY,data}); return data;
}
const state = (page: Page): Promise<AppData> => page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),STORAGE_KEY);
async function settings(page: Page) { await page.getByRole('button',{name:'设置',exact:true}).click(); await expect(page.locator('.settings-page')).toBeVisible(); }
async function editor(page: Page) { await settings(page); await page.getByRole('button',{name:'编辑时间表',exact:true}).click(); await expect(page.locator('.editor-page')).toBeVisible(); }
async function saveEditor(page: Page) { await page.getByRole('button',{name:'完成编辑',exact:true}).click(); await expect(page.locator('.home-layout')).toBeVisible(); }
async function home(page: Page) { await page.getByRole('button',{name:'返回首页',exact:true}).click(); await expect(page.getByTestId('personal-clock')).toBeVisible(); }
async function noOverflow(page: Page) { expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true); }
async function audioSpy(page: Page) {
  await page.addInitScript(()=>{
    const target = window as unknown as {audioNotes:number}; target.audioNotes=0;
    if (!window.AudioContext) return;
    const original=AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator=function(){target.audioNotes++;return original.call(this);};
  });
}
const notes = (page: Page) => page.evaluate(()=>(window as unknown as {audioNotes:number}).audioNotes);
test.beforeEach(async({page})=>{await page.clock.setFixedTime(new Date(NOW));});

test('first launch is immediately useful at 07:00 with exactly the specified default schedule',async({page})=>{
  await page.goto('./'); await expect(page.getByTestId('personal-clock')).toHaveText('07:00'); await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.locator('.task-row')).toHaveCount(8); await expect(page.getByTestId('completion-count')).toHaveText('0 / 8 已完成');
  await expect(page.locator('.rest-row')).toContainText('23:00 — 次日 07:00'); await expect(page.locator('.navigation')).toHaveCount(0);
  expect((await state(page)).day.startMinutes).toBe(420); await noOverflow(page);
});
test('a real timestamp drives the two clocks and completing early never advances either clock',async({page})=>{
  await seed(page); await page.goto('./'); await expect(page.getByTestId('personal-clock')).toHaveText('09:36'); await expect(page.locator('.real-time')).toContainText('23:36');
  const id=(await state(page)).day.id; await page.getByTestId('complete-current').click();
  await expect(page.getByTestId('complete-current')).toHaveText('漂亮，已完成！'); await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成');
  await expect(page.getByTestId('current-task')).toHaveText('粤语 · 词汇、听力'); await expect(page.getByTestId('personal-clock')).toHaveText('09:36');
  expect((await state(page)).day.id).toBe(id); await page.getByTestId('complete-current').click(); await expect(page.getByTestId('completion-count')).toHaveText('0 / 8 已完成');
});
test('tasks can be checked in any order and persist across both midnights, reload and a new page',async({page,context})=>{
  await seed(page); await page.goto('./'); await page.locator('.task-row').first().click(); await page.locator('.task-row').last().click();
  await expect.poll(async()=>(await state(page)).day.completedTaskIds.length).toBe(2); const before=(await state(page)).day;
  await page.clock.setFixedTime(new Date(WAKE+4*HOUR)); await page.reload(); await expect(page.getByTestId('personal-clock')).toHaveText('11:00');
  await page.clock.setFixedTime(new Date(WAKE+17*HOUR)); await page.reload(); await expect(page.getByTestId('personal-clock')).toHaveText('00:00');
  await expect(page.getByTestId('current-task')).toHaveText('计划休息'); await expect(page.getByTestId('complete-current')).not.toBeVisible();
  await page.clock.setFixedTime(new Date(WAKE+26*HOUR)); await page.reload(); await expect(page.getByTestId('personal-clock')).toHaveText('09:00');
  expect((await state(page)).day).toEqual(before);
  const fresh=await context.newPage(); await fresh.clock.setFixedTime(new Date(WAKE+26*HOUR)); await fresh.goto('./'); await expect(fresh.getByTestId('completion-count')).toHaveText('2 / 8 已完成'); await fresh.close();
});
test('new day has a minimal confirmation and keeps the schedule when completion resets',async({page})=>{
  const original=await seed(page); await page.goto('./'); await page.locator('.task-row').first().click(); await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成');
  await page.getByRole('button',{name:'开始新的一天',exact:true}).click(); await expect(page.getByRole('dialog')).toHaveAccessibleName('新的一天'); await expect(page.getByRole('dialog')).toContainText('07:00');
  await page.getByRole('button',{name:'取消',exact:true}).click(); await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成');
  await page.getByRole('button',{name:'开始新的一天',exact:true}).click(); await page.getByRole('button',{name:'开始',exact:true}).click(); await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.getByTestId('personal-clock')).toHaveText('07:00'); await expect(page.getByTestId('completion-count')).toHaveText('0 / 8 已完成');
  const current=await state(page); expect(current.tasks).toEqual(original.tasks); expect(current.day.id).not.toBe(original.day.id); expect(current.day.celebrated).toBe(false);
});
test('custom start applies next day and wake correction preserves completed ids',async({page})=>{
  await seed(page); await page.goto('./'); await page.getByTestId('complete-current').click(); await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成');
  await expect.poll(async()=>(await state(page)).day.completedTaskIds.length).toBe(1);
  const before=await state(page); await settings(page); await page.getByLabel('个人起始时间',{exact:true}).fill('09:30'); await expect.poll(async()=>(await state(page)).settings.personalStartMinutes).toBe(570);
  await home(page); await expect(page.getByTestId('personal-clock')).toHaveText('09:36'); expect((await state(page)).tasks).toEqual(before.tasks);
  await settings(page); await page.getByText('高级选项',{exact:true}).click(); await page.getByRole('button',{name:'补录实际起床时间',exact:true}).click(); await page.getByLabel('实际起床日期与时间').fill('2026-12-04T20:00');
  await page.getByRole('dialog').getByRole('button',{name:'保存',exact:true}).click(); await expect(page.getByRole('dialog')).not.toBeVisible(); await home(page);
  await expect(page.getByTestId('personal-clock')).toHaveText('10:36'); expect((await state(page)).day.completedTaskIds).toEqual(before.day.completedTaskIds);
  await page.getByRole('button',{name:'开始新的一天',exact:true}).click(); await expect(page.getByRole('dialog')).toContainText('09:30'); await page.getByRole('button',{name:'开始',exact:true}).click(); await expect(page.getByRole('dialog')).not.toBeVisible(); await expect(page.getByTestId('personal-clock')).toHaveText('09:30');
});
test('edit, add and delete preserve only the matching stable completion ids',async({page})=>{
  const data=await seed(page); await page.goto('./'); await page.locator('.task-row').first().click(); await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成');
  await editor(page); await page.getByLabel('任务 1 名称').fill('慢慢吃早餐'); await page.getByLabel('任务 1 结束').fill('07:50'); await saveEditor(page);
  expect((await state(page)).day.completedTaskIds).toEqual([data.tasks[0].id]); await expect(page.locator('.task-row').first()).toContainText('慢慢吃早餐');
  await editor(page); await page.getByRole('button',{name:'添加任务',exact:true}).click(); await page.getByLabel('任务 9 名称').fill('散步'); await page.getByLabel('任务 9 开始').fill('07:50'); await page.getByLabel('任务 9 结束').fill('08:00'); await saveEditor(page);
  await expect(page.getByTestId('completion-count')).toHaveText('1 / 9 已完成');
  await editor(page); await page.getByRole('button',{name:'删除任务 1',exact:true}).click(); await saveEditor(page); await expect(page.getByTestId('completion-count')).toHaveText('0 / 8 已完成');
});
test('reorder keeps completion attached to task ids and retains each duration',async({page})=>{
  const data=await seed(page); await page.goto('./'); await page.locator('.task-row').first().click(); await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成');
  await editor(page); await page.getByRole('button',{name:'上移任务 2',exact:true}).click(); await saveEditor(page);
  const saved=await state(page); expect(saved.tasks[0].id).toBe(data.tasks[1].id); expect(saved.tasks[0].startMinute).toBe(420); expect(saved.tasks[0].endMinute).toBe(600); expect(saved.day.completedTaskIds).toEqual([data.tasks[0].id]);
  await expect(page.locator('.task-row').nth(1)).toHaveAttribute('aria-pressed','true');
});
test('cross-midnight editing and custom rest work with no automatic reset',async({page})=>{
  await seed(page); await page.goto('./'); await editor(page); await page.getByLabel('休息开始').fill('01:00'); await page.getByRole('button',{name:'添加任务',exact:true}).click();
  await page.getByLabel('任务 9 名称').fill('夜间阅读'); await page.getByLabel('任务 9 开始').fill('23:00'); await page.getByLabel('任务 9 结束').fill('01:00'); await saveEditor(page);
  await expect(page.locator('.rest-row')).toContainText('01:00 — 07:00'); await expect(page.locator('.task-row').last()).toContainText('23:00 — 次日 01:00');
  await page.clock.setFixedTime(new Date(NOW+14.5*HOUR)); await page.reload(); await expect(page.getByTestId('personal-clock')).toHaveText('00:06'); await expect(page.getByTestId('current-task')).toHaveText('夜间阅读');
});
test('invalid and overlapping times never overwrite the schedule',async({page})=>{
  await seed(page); await page.goto('./'); const before=await state(page); await editor(page);
  await page.getByLabel('任务 1 结束').fill('07:00'); await page.getByRole('button',{name:'完成编辑',exact:true}).click(); await expect(page.getByRole('alert')).toContainText('不能相同'); expect(await state(page)).toEqual(before);
  await page.getByLabel('任务 1 结束').fill('08:30'); await page.getByRole('button',{name:'完成编辑',exact:true}).click(); await expect(page.getByRole('alert')).toContainText('重叠'); expect(await state(page)).toEqual(before);
});
test('empty plan is valid and has no meaningless completion control',async({page})=>{
  await seed(page,data=>{data.tasks=[];}); await page.goto('./'); await expect(page.getByTestId('completion-count')).toHaveText('0 / 0 已完成'); await expect(page.getByTestId('current-task')).toHaveText('自由时间'); await expect(page.getByTestId('complete-current')).not.toBeVisible(); await expect(page.getByTestId('celebration')).not.toBeVisible();
});
test('rapid toggles cannot drop independent completion state',async({page})=>{
  await seed(page,data=>{data.settings.soundEnabled=false;}); await page.goto('./');
  await page.evaluate(()=>{const buttons=document.querySelectorAll<HTMLButtonElement>('.task-row'); for(let n=0;n<20;n++)buttons[0].click();buttons[7].click();buttons[2].click();});
  await expect(page.getByTestId('completion-count')).toHaveText('2 / 8 已完成'); await expect.poll(async()=>(await state(page)).day.completedTaskIds.length).toBe(2); await page.reload(); await expect(page.getByTestId('completion-count')).toHaveText('2 / 8 已完成');
});
test('sound only follows completion gestures and respects off and undo',async({page})=>{
  await audioSpy(page); await seed(page); await page.goto('./'); expect(await notes(page)).toBe(0);
  await page.getByTestId('complete-current').click(); await expect.poll(()=>notes(page)).toBe(3); await page.getByTestId('complete-current').click(); expect(await notes(page)).toBe(3);
  await settings(page); await page.getByRole('switch',{name:'完成音效',exact:true}).click(); await expect(page.getByRole('switch',{name:'完成音效',exact:true})).toHaveAttribute('aria-checked','false'); await home(page);
  await page.locator('.task-row').first().click(); await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成'); expect(await notes(page)).toBe(3); await page.reload(); expect(await notes(page)).toBe(0);
});
test('all-done celebration is persisted, plays once and does not replay on reload or redo',async({page})=>{
  await audioSpy(page); await seed(page); await page.goto('./');
  for(let i=0;i<8;i++)await page.locator('.task-row').nth(i).click();
  await expect(page.getByTestId('completion-count')).toHaveText('8 / 8 已完成'); await expect(page.getByTestId('celebration')).toHaveAttribute('data-animating','true'); await expect.poll(async()=>(await state(page)).day.celebrated).toBe(true);
  await page.reload(); await expect(page.getByTestId('celebration')).toHaveAttribute('data-animating','false'); expect(await notes(page)).toBe(0);
  await page.locator('.task-row').first().click(); await expect(page.getByTestId('celebration')).not.toBeVisible(); expect(await notes(page)).toBe(0);
  await page.locator('.task-row').first().click(); await expect(page.getByTestId('celebration')).toHaveAttribute('data-animating','false'); await expect.poll(()=>notes(page)).toBe(3);
});
test('reduced motion and unsupported haptics degrade honestly',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.addInitScript(()=>Object.defineProperty(Navigator.prototype,'vibrate',{value:undefined,configurable:true}));
  await seed(page,data=>{data.settings.soundEnabled=false;data.day.completedTaskIds=data.tasks.slice(0,7).map(t=>t.id);}); await page.goto('./'); await page.locator('.task-row').last().click();
  await expect(page.getByTestId('celebration')).toHaveAttribute('data-animating','false'); await expect(page.locator('.particle')).toHaveCount(0); await settings(page);
  await expect(page.getByRole('switch',{name:'触觉反馈',exact:true})).toBeDisabled(); await expect(page.getByText('当前浏览器不支持，将使用视觉与声音反馈')).toBeVisible();
});
test('theme follows the system and quick switch persists with readable geometry',async({page})=>{
  await seed(page); await page.goto('./'); await page.emulateMedia({colorScheme:'dark'}); await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.getByRole('button',{name:'切换浅色模式',exact:true}).click(); await expect(page.locator('html')).toHaveAttribute('data-theme','light'); await page.reload(); await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await settings(page); await page.getByRole('button',{name:'跟随系统',exact:true}).click(); await expect(page.locator('html')).toHaveAttribute('data-theme','dark'); await page.emulateMedia({colorScheme:'light'}); await expect(page.locator('html')).toHaveAttribute('data-theme','light'); await noOverflow(page);
});
test('imports validate before confirmation, export full data and support restoration',async({page})=>{
  await seed(page); await page.goto('./'); const before=await state(page); await settings(page); await page.getByText('高级选项',{exact:true}).click();
  await page.getByLabel('选择 JSON 备份').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{broken')}); await expect(page.getByRole('alert')).toContainText('无法读取 JSON'); expect(await state(page)).toEqual(before);
  const imported=createDefaults(NOW); imported.day.completedTaskIds=[imported.tasks[3].id];
  await page.getByLabel('选择 JSON 备份').setInputFiles({name:'valid.json',mimeType:'application/json',buffer:Buffer.from(exportData(imported))}); await expect(page.getByRole('dialog')).toBeVisible(); expect(await state(page)).toEqual(before);
  await page.getByRole('button',{name:'确认导入',exact:true}).click(); await expect(page.getByRole('dialog')).not.toBeVisible(); await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成');
  await settings(page); await page.getByText('高级选项',{exact:true}).click();
  const downloaded=page.waitForEvent('download'); await page.getByRole('button',{name:'导出备份',exact:true}).click(); const file=await downloaded; const fs=await import('node:fs/promises'); expect(JSON.parse(await fs.readFile((await file.path())!,'utf8')).data.day).toEqual(imported.day);
  await page.getByRole('button',{name:'恢复上次覆盖前的数据',exact:true}).click(); await page.getByRole('dialog').getByRole('button',{name:'恢复',exact:true}).click(); await expect(page.getByRole('dialog')).not.toBeVisible(); expect((await state(page)).day).toEqual(before.day);
});
test('known V1 migration preserves all source data, custom tasks and clock identity',async({page})=>{
  const old=legacyV1(NOW), raw=JSON.stringify(old);
  await page.addInitScript(({key,raw})=>{if(!localStorage.getItem(key))localStorage.setItem(key,raw);},{key:LEGACY_STORAGE_KEY,raw});
  await page.goto('./'); await expect(page.getByTestId('personal-clock')).toHaveText('09:00'); await expect(page.getByTestId('current-task')).toHaveText('自定义粤语');
  expect((await state(page)).day.id).toBe(old.activeDay.id); expect(await page.evaluate(key=>localStorage.getItem(key),LEGACY_KEY)).toBe(raw);
  await page.reload(); await expect(page.getByTestId('personal-clock')).toHaveText('09:00'); expect((await state(page)).tasks[1].startMinute).toBe(480);
});
test('offline startup preserves checked tasks and allows completion and editing',async({page,context})=>{
  await seed(page); await page.goto('./'); await page.locator('.task-row').first().click(); await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成');
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;}); await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true); await context.setOffline(true); await page.reload();
  await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成'); await page.getByTestId('complete-current').click(); await expect(page.getByTestId('completion-count')).toHaveText('2 / 8 已完成');
  await editor(page); await page.getByLabel('任务 1 名称').fill('离线早餐'); await saveEditor(page); await page.reload(); await expect(page.locator('.task-row').first()).toContainText('离线早餐'); await expect(page.getByTestId('completion-count')).toHaveText('2 / 8 已完成'); await context.setOffline(false);
});
test('cross-tab edits refresh and stale editors cannot overwrite completion',async({page,context})=>{
  await seed(page); await page.goto('./'); const second=await context.newPage(); await second.clock.setFixedTime(new Date(NOW)); await second.goto('./');
  await page.locator('.task-row').first().click(); await expect(second.getByTestId('completion-count')).toHaveText('1 / 8 已完成'); await editor(page);
  await second.locator('.task-row').last().click(); await expect(second.getByTestId('completion-count')).toHaveText('2 / 8 已完成');
  await page.getByLabel('任务 1 名称').fill('过期编辑'); await page.getByRole('button',{name:'完成编辑',exact:true}).click(); await expect(page.getByRole('alert')).toContainText('另一个页面'); expect((await state(second)).tasks[0].name).toBe('洗漱、早餐'); await second.close();
});
test('all requested widths have the correct layout, no overflow and comfortable touch targets',async({page})=>{
  await seed(page); await page.goto('./');
  for(const width of [375,393,430,768,1280,1440]){
    await page.setViewportSize({width,height:900}); await noOverflow(page);
    expect(await page.locator('.home-layout').evaluate(e=>getComputedStyle(e).display)).toBe(width<=800?'flex':'grid');
    expect(await page.getByTestId('complete-current').evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight)).toBe(true);
  }
  const small=await page.getByRole('button').evaluateAll(buttons=>buttons.filter(button=>{const r=button.getBoundingClientRect();return r.width>0&&r.height>0&&(r.width<43.9||r.height<43.9);}).map(button=>button.getAttribute('aria-label')||button.textContent)); expect(small).toEqual([]);
  await settings(page); await noOverflow(page); await page.getByRole('button',{name:'编辑时间表',exact:true}).click(); await page.setViewportSize({width:375,height:812}); await noOverflow(page);
});
test('keyboard completion and confirmation focus work without blocking other controls',async({page})=>{
  await seed(page); await page.goto('./'); await page.getByTestId('complete-current').focus(); await page.keyboard.press('Space'); await expect(page.getByTestId('complete-current')).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'开始新的一天',exact:true}).click(); for(let n=0;n<6;n++){await page.keyboard.press('Tab');expect(await page.evaluate(()=>document.querySelector('dialog')!.contains(document.activeElement))).toBe(true);}
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).not.toBeVisible(); await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成');
});

test('a task can have no time while keeping its completion and previous slot',async({page})=>{
  await seed(page); await page.goto('./'); await page.getByTestId('complete-current').click(); await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成');
  await editor(page); await page.getByRole('button',{name:'任务 2 不设时间',exact:true}).click(); await expect(page.getByLabel('任务 2 开始')).not.toBeVisible(); await saveEditor(page);
  await expect(page.getByTestId('current-task')).toHaveText('自由时间'); await expect(page.getByTestId('personal-clock')).toHaveText('09:36');
  await expect(page.locator('.task-row').nth(1)).toHaveAttribute('aria-pressed','true'); await expect(page.locator('.task-row').nth(1).locator('.task-hours')).toHaveCount(0);
  await page.reload(); expect((await state(page)).tasks[1].timed).toBe(false); await editor(page);
  await page.getByRole('button',{name:'任务 2 不设时间',exact:true}).click(); await expect(page.getByLabel('任务 2 开始')).toHaveValue('08:00'); await expect(page.getByLabel('任务 2 结束')).toHaveValue('11:00'); await saveEditor(page);
  await expect(page.getByTestId('current-task')).toHaveText('粤语 · 词汇、听力'); await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成');
});
test('all times can be removed for a pure task list, with reorder and celebration intact',async({page})=>{
  await seed(page,data=>{data.settings.soundEnabled=false;}); await page.goto('./'); await editor(page);
  await page.getByRole('button',{name:'全部不设时间',exact:true}).click(); await expect(page.locator('input[type=time]')).toHaveCount(0);
  await page.getByRole('button',{name:'添加任务',exact:true}).click(); await page.getByLabel('任务 9 名称').fill('随手写作'); await expect(page.getByLabel('任务 9 开始')).not.toBeVisible(); await saveEditor(page);
  await expect(page.locator('.task-row')).toHaveCount(9); await expect(page.locator('.task-hours')).toHaveCount(0); await expect(page.locator('.rest-row')).toHaveCount(0); await expect(page.getByTestId('complete-current')).not.toBeVisible();
  await page.locator('.task-row').last().click(); await expect(page.getByTestId('completion-count')).toHaveText('1 / 9 已完成');
  await editor(page); await page.getByRole('button',{name:'上移任务 9',exact:true}).click(); await saveEditor(page); await expect(page.locator('.task-row').nth(7)).toContainText('随手写作'); await expect(page.locator('.task-row').nth(7)).toHaveAttribute('aria-pressed','true');
  await page.reload(); await expect(page.getByTestId('completion-count')).toHaveText('1 / 9 已完成');
  for(let i=0;i<9;i++)if(await page.locator('.task-row').nth(i).getAttribute('aria-pressed')==='false')await page.locator('.task-row').nth(i).click();
  await expect(page.getByTestId('completion-count')).toHaveText('9 / 9 已完成'); await expect(page.getByTestId('celebration')).toBeVisible(); await noOverflow(page);
});
