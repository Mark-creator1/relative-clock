import { expect, test, type Page } from '@playwright/test';
import { createDefaults, exportData, startDay, STORAGE_KEY } from '../../src/core/model';
const NOW = Date.parse('2026-12-04T17:36:00+08:00');
const MINUTE = 60_000, HOUR = 60 * MINUTE;
async function seed(page: Page, elapsed = 156 * MINUTE) {
  const data = startDay(createDefaults(NOW), NOW - elapsed, NOW);
  await page.addInitScript(({ key, data }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data)); }, { key: STORAGE_KEY, data });
  return data;
}
async function state(page: Page) { return page.evaluate(key => JSON.parse(localStorage.getItem(key)!), STORAGE_KEY); }
async function nav(page: Page, label: string) { await page.getByRole('navigation').getByRole('button', { name: label, exact: true }).click(); await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => done()))); expect(await page.evaluate(() => scrollY)).toBe(0); }
async function noOverflow(page: Page) { expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); }
test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date(NOW)); });

test('first launch sets an actual wake time and immediately locates the current task', async ({ page, isMobile }) => {
  await page.goto('./');
  const dialog = page.getByRole('dialog'); await expect(dialog).toHaveAccessibleName('从醒来的时刻开始');
  await dialog.getByLabel('实际起床日期与时间').fill('2026-12-04T15:00');
  await dialog.getByRole('button', { name: '以此时间开始' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByTestId('personal-clock')).toHaveText('02:36:00');
  await expect(page.getByTestId('current-task')).toHaveText('粤语词汇、听力');
  await expect(page.getByTestId('remaining')).toHaveText('1小时24分');
  await expect(page.getByText('次日 07:00', { exact: true })).toBeVisible();
  await noOverflow(page);
  if (isMobile) expect(await page.evaluate(() => document.querySelector('.new-day-button')!.getBoundingClientRect().bottom <= document.querySelector('.navigation')!.getBoundingClientRect().top)).toBe(true);
});
test('survives closure, midnight and more than 24 hours without wrapping', async ({ page }) => {
  await seed(page, 26 * HOUR); await page.goto('./');
  await expect(page.getByTestId('personal-clock')).toHaveText('26:00:00');
  await page.clock.setFixedTime(new Date(NOW + 3 * HOUR));
  await page.reload();
  await expect(page.getByTestId('personal-clock')).toHaveText('29:00:00');
  await page.clock.setFixedTime(new Date('2026-12-05T00:01:00+08:00'));
  await page.reload();
  await expect(page.getByTestId('personal-clock')).toHaveText('32:25:00');
});
test('editing the day recalculates times and never changes the original template', async ({ page }) => {
  const original = await seed(page); await page.goto('./'); await nav(page, '时间表');
  await page.getByRole('button', { name: '编辑当天' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('任务 1 名称').fill('临时早餐'); await dialog.getByLabel('任务 1 分钟').fill('90');
  await dialog.getByRole('button', { name: '下移任务 1', exact: true }).click();
  await dialog.getByRole('button', { name: '添加任务' }).click();
  await dialog.getByLabel('任务 9 名称').fill('散步');
  await dialog.getByRole('button', { name: '保存时间表' }).click();
  await expect(dialog).not.toBeVisible();
  const saved = await state(page);
  expect(saved.templates[0]).toEqual(original.templates[0]); expect(saved.activeDay.tasks[1].name).toBe('临时早餐'); expect(saved.activeDay.tasks).toHaveLength(9);
  await expect(page.getByText(/超出清醒预算/)).toBeVisible();
  await expect(page.getByRole('heading', { name: '临时早餐' })).toBeVisible();
  await noOverflow(page);
  await nav(page, '时钟'); await page.getByRole('button', { name: /起床于/ }).click();
  await page.getByLabel('实际起床日期与时间').fill('2026-12-04T14:00');
  await page.getByRole('button', { name: '保存起床时间' }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.getByTestId('personal-clock')).toHaveText('03:36:00');
  expect((await state(page)).activeDay.tasks).toEqual(saved.activeDay.tasks);
});
test('rejects zero and negative task durations and supports an empty schedule', async ({ page }) => {
  await seed(page); await page.goto('./'); await nav(page, '时间表'); await page.getByRole('button', { name: '编辑当天' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('任务 1 分钟').fill('0'); await dialog.getByRole('button', { name: '保存时间表' }).click();
  await expect(dialog).toBeVisible(); expect((await state(page)).activeDay.tasks[0].durationMinutes).toBe(60);
  await dialog.getByLabel('任务 1 分钟').fill('-10'); await dialog.getByRole('button', { name: '保存时间表' }).click(); await expect(dialog).toBeVisible();
  for (let n = 8; n > 0; n--) await dialog.getByRole('button', { name: `删除任务 ${n}`, exact: true }).click();
  await dialog.getByRole('button', { name: '保存时间表' }).click();
  await expect(page.getByRole('heading', { name: '未安排时间' })).toBeVisible();
  await nav(page, '时钟'); await expect(page.getByTestId('current-task')).toHaveText('自由安排');
});
test('new day requires confirmation and the previous state can be restored', async ({ page }) => {
  const original = await seed(page); await page.goto('./');
  await page.getByRole('button', { name: '开始新的一天', exact: true }).click();
  await page.getByRole('button', { name: '取消', exact: true }).click(); expect((await state(page)).activeDay).toEqual(original.activeDay);
  await page.getByRole('button', { name: '开始新的一天', exact: true }).click(); await page.getByRole('button', { name: '确认开始' }).click();
  await expect(page.getByTestId('personal-clock')).toHaveText('00:00:00'); expect((await state(page)).wakeHistory).toHaveLength(1);
  await nav(page, '设置'); await page.getByRole('button', { name: /恢复上次覆盖前的数据/ }).click(); await page.getByRole('button', { name: '恢复备份', exact: true }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  expect((await state(page)).activeDay).toEqual(original.activeDay);
});
test('templates can be created, copied, reordered, applied and deleted independently', async ({ page }) => {
  await seed(page); await page.goto('./'); await nav(page, '设置');
  await page.getByRole('button', { name: '新建模板' }).click(); const dialog = page.getByRole('dialog');
  await dialog.getByLabel('模板名称').fill('休息日'); await dialog.getByRole('button', { name: '添加任务' }).click(); await dialog.getByLabel('任务 1 名称').fill('阅读'); await dialog.getByRole('button', { name: '保存时间表' }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole('button', { name: '复制模板 休息日', exact: true }).click(); await page.getByRole('button', { name: '保存时间表' }).click();
  await expect(dialog).not.toBeVisible();
  expect((await state(page)).templates).toHaveLength(3);
  await nav(page, '时间表'); await page.getByRole('button', { name: '切换模板' }).click(); await page.getByRole('radio', { name: /休息日 1 项/ }).check(); await page.getByRole('button', { name: '应用到今天' }).click();
  await expect(page.getByRole('heading', { name: '阅读', exact: true })).toBeVisible();
  await nav(page, '设置'); await page.getByRole('button', { name: '删除模板 休息日', exact: true }).click(); await page.getByRole('button', { name: '删除模板', exact: true }).click();
  expect((await state(page)).activeDay.tasks[0].name).toBe('阅读');
});
test('themes, seconds and planned sleep persist after reload', async ({ page }) => {
  await seed(page); await page.goto('./'); await nav(page, '设置');
  await page.getByRole('button', { name: '深色', exact: true }).click(); await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('switch', { name: '显示秒数' }).click();
  await page.getByLabel('计划睡眠小时').fill('9'); await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByText('已保存，清醒预算为 15小时')).toBeVisible();
  await page.getByRole('button', { name: '跟随系统', exact: true }).click();
  await page.emulateMedia({ colorScheme: 'dark' }); await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: '切换浅色模式' })).toBeVisible();
  await page.emulateMedia({ colorScheme: 'light' }); await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: '深色', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await noOverflow(page); await page.reload(); await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark'); await expect(page.getByTestId('personal-clock')).toHaveText('02:36');
  await expect(page.getByText('次日 06:00', { exact: true })).toBeVisible();
});
test('validates imports before overwrite, exports full data and backs up the previous state', async ({ page }) => {
  await seed(page); await page.goto('./'); await nav(page, '设置'); const before = await state(page);
  await page.getByLabel('选择 JSON 备份文件').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{broken') });
  await expect(page.getByRole('alert')).toContainText('无法读取 JSON'); expect(await state(page)).toEqual(before);
  const imported = startDay(createDefaults(NOW), NOW - HOUR, NOW); imported.settings.theme = 'dark';
  await page.getByLabel('选择 JSON 备份文件').setInputFiles({ name: 'valid.json', mimeType: 'application/json', buffer: Buffer.from(exportData(imported)) });
  await expect(page.getByRole('dialog')).toHaveAccessibleName('导入这份备份？'); expect(await state(page)).toEqual(before);
  await page.getByRole('button', { name: '确认覆盖并导入' }).click(); await expect(page.getByRole('dialog')).not.toBeVisible(); expect((await state(page)).activeDay.wakeAt).toBe(NOW - HOUR);
  const downloadPromise = page.waitForEvent('download'); await page.getByRole('button', { name: '导出 JSON', exact: true }).click(); const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^relative-clock-backup.*\.json$/);
  const path = await download.path(); const fs = await import('node:fs/promises'); const backup = JSON.parse(await fs.readFile(path!, 'utf8')); expect(backup.data.activeDay).toEqual(imported.activeDay);
  await page.getByRole('button', { name: /恢复上次覆盖前的数据/ }).click(); await page.getByRole('button', { name: '恢复备份', exact: true }).click(); await expect(page.getByRole('dialog')).not.toBeVisible(); expect((await state(page)).activeDay).toEqual(before.activeDay);
});
test('cross-tab edits refresh promptly and stale schedule edits cannot overwrite new data', async ({ page, context }) => {
  await seed(page); await page.goto('./'); const second = await context.newPage(); await second.clock.setFixedTime(new Date(NOW)); await second.goto('./');
  await nav(page, '时间表'); await page.getByRole('button', { name: '编辑当天' }).click();
  await nav(second, '设置'); await second.getByRole('button', { name: '深色', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByLabel('任务 1 名称').fill('过期编辑'); await page.getByRole('button', { name: '保存时间表' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('另一个页面'); expect((await state(second)).activeDay.tasks[0].name).toBe('洗漱、早餐');
  await second.close();
});
test('the installed shell starts offline and saves edits across an offline reload', async ({ page, context }) => {
  await seed(page); await page.goto('./');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true); await page.reload(); await expect(page.getByTestId('personal-clock')).toHaveText('02:36:00');
  await nav(page, '设置'); await page.getByRole('button', { name: '深色', exact: true }).click();
  await nav(page, '时间表'); await page.getByRole('button', { name: '编辑当天' }).click(); await page.getByLabel('任务 1 名称').fill('离线早餐'); await page.getByRole('button', { name: '保存时间表' }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.reload(); await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark'); expect((await state(page)).activeDay.tasks[0].name).toBe('离线早餐');
  const fresh = await context.newPage(); await fresh.goto('./'); await expect(fresh.getByTestId('personal-clock')).toBeVisible(); await fresh.close();
  await context.setOffline(false);
});
test('clearing data requires confirmation and removes personal records and local backups', async ({ page }) => {
  await seed(page); await page.goto('./'); await nav(page, '设置'); await page.getByRole('button', { name: '清除本地数据' }).click();
  await page.getByRole('button', { name: '取消', exact: true }).click(); expect((await state(page)).activeDay).not.toBeNull();
  await page.getByRole('button', { name: '清除本地数据' }).click(); await page.getByRole('button', { name: '确认清除', exact: true }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  const data = await state(page); expect(data.activeDay).toBeNull(); expect(data.wakeHistory).toHaveLength(0); expect(data.templates).toHaveLength(1);
});
test('layouts fit small portrait and landscape windows and all controls have names', async ({ page }) => {
  await seed(page); await page.goto('./');
  for (const size of [{ width: 320, height: 740 }, { width: 844, height: 390 }, { width: 1024, height: 768 }]) {
    await page.setViewportSize(size);
    for (const label of ['时钟', '时间表', '设置']) { await nav(page, label); await noOverflow(page); }
  }
  expect(await page.getByRole('button').evaluateAll(buttons => buttons.filter(b => !b.textContent?.trim() && !b.getAttribute('aria-label')).length)).toBe(0);
});
test('wall-clock adjustments show a warning and never reset the wake record', async ({ page }) => {
  const original = await seed(page); await page.goto('./');
  await page.clock.setFixedTime(new Date(NOW + HOUR));
  await expect(page.getByRole('alert')).toContainText('设备时间发生变化');
  expect((await state(page)).activeDay.wakeAt).toBe(original.activeDay!.wakeAt);
  await page.clock.setFixedTime(new Date(original.activeDay!.wakeAt - 60_000));
  await expect(page.getByTestId('personal-clock')).toHaveText('00:00:00');
  await expect(page.getByText(/起床记录晚于设备当前时间/)).toBeVisible();
});
test('unavailable storage stays usable in memory and blocks unsafe overwrites', async ({ page }) => {
  const data = startDay(createDefaults(NOW), NOW - 156 * MINUTE, NOW);
  await page.addInitScript(({ key, data }) => {
    localStorage.setItem(key, JSON.stringify(data));
    Storage.prototype.setItem = function() { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
  }, { key: STORAGE_KEY, data });
  await page.goto('./'); await nav(page, '设置'); await page.getByRole('button', { name: '深色', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('本地保存失败');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect((await state(page)).settings.theme).toBe('system');
  await nav(page, '时钟'); await page.getByRole('button', { name: '开始新的一天', exact: true }).click(); await page.getByRole('button', { name: '确认开始' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('覆盖未执行'); expect((await state(page)).activeDay.wakeAt).toBe(data.activeDay!.wakeAt);
});
test('dialogs trap keyboard focus and touch buttons are at least 44 pixels', async ({ page }) => {
  await seed(page); await page.goto('./'); await page.getByRole('button', { name: /起床于/ }).click();
  for (let n = 0; n < 8; n++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => document.querySelector('dialog')!.contains(document.activeElement))).toBe(true); }
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).not.toBeVisible();
  for (const label of ['时钟', '设置']) {
    await nav(page, label);
    const undersized = await page.getByRole('button').evaluateAll(buttons => buttons.filter(b => {
      const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.width < 43.9 || r.height < 43.9);
    }).map(b => b.getAttribute('aria-label') || b.textContent));
    expect(undersized).toEqual([]);
  }
});
test.describe('repeated daylight-saving local time', () => {
  test.use({ timezoneId: 'America/New_York' });
  test('allows the later occurrence and preserves it when editing', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-02T08:00:00Z')); await page.goto('./');
    await page.getByLabel('实际起床日期与时间').fill('2026-11-01T01:30');
    await page.getByRole('radio', { name: /较晚的一次/ }).check(); await page.getByRole('button', { name: '以此时间开始' }).click(); await expect(page.getByRole('dialog')).not.toBeVisible();
    expect((await state(page)).activeDay.wakeAt).toBe(Date.parse('2026-11-01T01:30:00-05:00'));
    await expect(page.getByTestId('personal-clock')).toHaveText('25:30:00');
    await page.getByRole('button', { name: /起床于/ }).click(); await expect(page.getByRole('radio', { name: /较晚的一次/ })).toBeChecked();
  });
});
