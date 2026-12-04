import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { deriveKeys, encode } from '../../src/sync/crypto';
import { STORAGE_KEY } from '../../src/core/model';
import type { CloudRecord } from '../../src/sync/engine';
const code = encode(new Uint8Array(32).fill(21));
async function join(page: Page, first = false) {
  await page.goto('./'); await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: /^跨设备同步/ }).click();
  await page.getByLabel('同步码或邀请链接', { exact: true }).fill(code);
  await page.getByRole('button', { name: '下一步', exact: true }).click();
  await page.getByRole('button', { name: first ? '用本机数据开始同步' : '使用共享数据并连接', exact: true }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible(); await page.getByRole('button', { name: '返回首页', exact: true }).click();
}
test('three isolated devices merge offline checks, share wake/new days and never play remote audio', async ({ browser, context, page, baseURL }) => {
  test.setTimeout(60_000);
  const bc = await browser.newContext({ baseURL, viewport: { width: 393, height: 852 }, serviceWorkers: 'block' }), cc = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  const b = await bc.newPage(), c = await cc.newPage(); let cloud: CloudRecord = { revision: 0, envelope: null };
  const offline = new Set<BrowserContext>(), requests: string[] = [], { token } = await deriveKeys(code);
  for (const ctx of [context, bc, cc]) {
    await ctx.route('**/sync', async route => {
      if (offline.has(ctx)) return route.abort();
      const req = route.request(), headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS', 'Cache-Control': 'no-store' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (req.headers().authorization !== `Bearer ${token}`) return route.fulfill({ status: 401, headers, json: {} });
      if (req.method() === 'PUT') { const body = req.postDataJSON(); requests.push(req.postData()!); if (body.revision !== cloud.revision) return route.fulfill({ status: 409, headers, json: {} }); cloud = { revision: cloud.revision + 1, envelope: body.envelope }; }
      await route.fulfill({ status: 200, headers, json: cloud });
    });
    await ctx.addInitScript(() => { (window as any).audioNotes = 0; if (window.AudioContext) { const original = AudioContext.prototype.createOscillator; AudioContext.prototype.createOscillator = function () { (window as any).audioNotes++; return original.call(this); }; } });
  }
  try {
    await join(page, true); await join(b); await join(c);
    offline.add(context); offline.add(bc); await page.locator('.task-row').nth(0).click(); await b.locator('.task-row').nth(1).click();
    await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成'); await expect(b.getByTestId('completion-count')).toHaveText('1 / 8 已完成'); offline.clear();
    for (const p of [page, b, c]) await p.evaluate(() => window.dispatchEvent(new Event('online')));
    for (const p of [page, b, c]) await expect(p.getByTestId('completion-count')).toHaveText('2 / 8 已完成', { timeout: 20_000 });
    expect(await c.evaluate(() => (window as any).audioNotes)).toBe(0); expect(requests.join('')).not.toContain('洗漱'); expect(requests.join('')).not.toContain(code);
    await page.getByRole('button', { name: '开始新的一天', exact: true }).click(); await page.getByRole('button', { name: '开始', exact: true }).click();
    for (const p of [b, c]) await expect(p.getByTestId('completion-count')).toHaveText('0 / 8 已完成', { timeout: 15_000 });
    const get = (p: Page) => p.evaluate(key => JSON.parse(localStorage.getItem(key)!), STORAGE_KEY);
    expect((await get(b)).day).toEqual((await get(page)).day); expect((await get(c)).wakeHistory).toEqual((await get(page)).wakeHistory);
    expect(await c.evaluate(() => (window as any).audioNotes)).toBe(0); await c.reload(); await expect(c.getByTestId('completion-count')).toHaveText('0 / 8 已完成');
  } finally { await bc.close(); await cc.close(); }
});
test('invitation previews without uploading, clears URL fragment and cancellation keeps local data', async ({ page }) => {
  await page.route('**/sync', async route => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    expect(route.request().method()).toBe('GET'); await route.fulfill({ headers, json: { revision: 0, envelope: null } });
  });
  await page.goto(`./#sync=${code}`); await expect(page.getByRole('dialog')).toHaveAccessibleName('跨设备同步'); await expect.poll(() => page.evaluate(() => location.hash)).toBe('');
  await expect(page.getByRole('button', { name: '用本机数据开始同步', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '返回', exact: true }).click(); await page.getByRole('button', { name: '取消', exact: true }).click();
  expect(await page.evaluate(() => localStorage.getItem('relative-clock.sync.v1'))).toBeNull();
  await page.getByRole('button', { name: '返回首页', exact: true }).click();
  await page.goto(`./#sync=${code}`);
  await expect(page.getByRole('button', { name: '用本机数据开始同步', exact: true })).toBeVisible();
});
