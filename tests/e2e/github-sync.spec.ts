import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { STORAGE_KEY } from '../../src/core/model';
import { CREDENTIALS_KEY, SNAPSHOTS_KEY } from '../../src/sync/github-engine';
import { decodeContent, encodeContent } from '../../src/sync/github';
import type { GitHubDocument } from '../../src/sync/github-protocol';
const token = ['github', 'pat', 'synthetic_browser_test_value'].join('_');
const now = new Date('2026-12-04T08:00:00Z');
function cloud() {
  let document: GitHubDocument | null = null, revision = 0, privateRepo = true;
  const offline = new Set<BrowserContext>();
  const writes: string[] = [];
  return {
    offline, writes, get document() { return document; }, setPrivate(value: boolean) { privateRepo = value; },
    async intercept(ctx: BrowserContext) {
      await ctx.route('https://api.github.com/repos/**', async route => {
        const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-GitHub-Api-Version', 'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS', 'Cache-Control': 'no-store' };
        const request = route.request();
        if (offline.has(ctx)) return route.abort();
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        if (request.headers().authorization !== `Bearer ${token}`) return route.fulfill({ status: 401, headers, json: {} });
        if (!request.url().includes('/contents/')) return route.fulfill({ headers, json: { private: privateRepo, visibility: privateRepo ? 'private' : 'public', default_branch: 'main' } });
        if (request.method() === 'PUT') {
          const body = request.postDataJSON(), expected = revision ? revision.toString(16).padStart(40, '0') : undefined;
          if (body.sha !== expected) return route.fulfill({ status: 409, headers, json: {} });
          document = JSON.parse(decodeContent(body.content)); revision++; writes.push(request.postData()!);
          return route.fulfill({ headers, json: {} });
        }
        if (!document) return route.fulfill({ status: 404, headers, json: {} });
        const raw = JSON.stringify(document);
        return route.fulfill({ headers, json: { type: 'file', encoding: 'base64', size: new TextEncoder().encode(raw).length, sha: revision.toString(16).padStart(40, '0'), content: encodeContent(raw) } });
      });
    },
  };
}
async function openPanel(page: Page) {
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: /^跨设备同步/ }).click();
  await page.getByText('其他连接方式', {exact:true}).click();
  await page.getByRole('button', { name: 'GitHub 同步（原方式）', exact: true }).click();
}
async function closePanel(page: Page) {
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: '返回首页', exact: true }).click();
}
async function join(page: Page, first: boolean) {
  await page.goto('./'); await openPanel(page);
  await page.getByLabel('Fine-grained PAT', { exact: true }).fill(token);
  await page.getByRole('button', { name: '检查私有仓库', exact: true }).click();
  await page.getByRole('button', { name: first ? '用本机数据开始同步' : '保留本机快照并连接远端', exact: true }).click();
  await expect(page.getByRole('button', { name: '断开并清除 Token', exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('同步成功'); await closePanel(page);
}
async function tick(page: Page) { await page.clock.fastForward(31_000); await page.evaluate(() => window.dispatchEvent(new Event('online'))); }
async function setup(page: Page, ctx: BrowserContext, service: ReturnType<typeof cloud>) {
  await service.intercept(ctx); await page.clock.install({ time: now });
  await ctx.addInitScript(() => {
    (window as any).audioNotes = 0;
    if (window.AudioContext) { const original = AudioContext.prototype.createOscillator; AudioContext.prototype.createOscillator = function () { (window as any).audioNotes++; return original.call(this); }; }
  });
}

test('two isolated devices automatically sync completion, settings, wake time and new day without remote sounds', async ({ page, context, browser, baseURL }) => {
  test.setTimeout(60_000);
  const service = cloud(), bContext = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  const b = await bContext.newPage();
  try {
    await setup(page, context, service); await setup(b, bContext, service); await join(page, true); await join(b, false);
    service.offline.add(context); await page.locator('.task-row').first().click(); await expect(page.getByTestId('completion-count')).toHaveText('1 / 8 已完成');
    await tick(page); service.offline.clear(); await tick(page);
    await expect.poll(() => service.document?.heads[0].data.day.completedTaskIds.length).toBe(1);
    await tick(b); await expect(b.getByTestId('completion-count')).toHaveText('1 / 8 已完成');
    expect(await b.evaluate(() => (window as any).audioNotes)).toBe(0);
    await page.getByRole('button', { name: '切换深色模式', exact: true }).click(); await tick(page);
    await expect.poll(() => service.document?.heads[0].data.settings.theme).toBe('dark'); await tick(b);
    await expect(b.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: '开始新的一天', exact: true }).click(); await page.getByRole('button', { name: '开始', exact: true }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible(); await tick(page);
    await expect.poll(() => service.document?.heads[0].data.wakeHistory.length).toBe(1); await tick(b);
    await expect(b.getByTestId('completion-count')).toHaveText('0 / 8 已完成');
    const getData = (p: Page) => p.evaluate(key => JSON.parse(localStorage.getItem(key)!), STORAGE_KEY);
    const aData = await getData(page), bData = await getData(b); expect(bData.day).toEqual(aData.day); expect(bData.wakeHistory).toEqual(aData.wakeHistory);
    expect(service.writes.join('')).not.toContain(token);
    await openPanel(b); await expect(b.getByRole('dialog')).toContainText('上次成功：');
    expect(await b.evaluate(() => caches.keys())).toEqual([]);
  } finally { await bContext.close(); }
});

test('simultaneous offline edits keep both versions until an explicit choice with recoverable snapshots', async ({ page, context, browser, baseURL }) => {
  test.setTimeout(60_000);
  const service = cloud(), bContext = await browser.newContext({ baseURL, serviceWorkers: 'block' }), b = await bContext.newPage();
  try {
    await setup(page, context, service); await setup(b, bContext, service); await join(page, true); await join(b, false);
    service.offline.add(context); service.offline.add(bContext);
    await page.locator('.task-row').nth(0).click(); await b.locator('.task-row').nth(1).click();
    service.offline.clear(); await tick(page); await expect.poll(() => service.document?.heads[0].data.day.completedTaskIds.length).toBe(1);
    await tick(b); await expect.poll(() => service.document?.heads.length).toBe(2); await tick(page);
    await openPanel(page); await expect(page.getByRole('region', { name: '同步冲突' })).toBeVisible();
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).day.completedTaskIds, STORAGE_KEY)).toHaveLength(1);
    await page.getByRole('button', { name: '使用版本 1', exact: true }).click();
    await page.getByRole('button', { name: '确认使用所选版本', exact: true }).click(); await page.clock.fastForward(31_000);
    await expect(page.getByRole('button', { name: '确认使用所选版本', exact: true })).not.toBeVisible();
    await tick(page); await expect.poll(() => service.document?.heads.length).toBe(1); await tick(b);
    const aChecks = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).day.completedTaskIds, STORAGE_KEY);
    expect(await b.evaluate(key => JSON.parse(localStorage.getItem(key)!).day.completedTaskIds, STORAGE_KEY)).toEqual(aChecks);
    const snapshots = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), SNAPSHOTS_KEY);
    expect(snapshots.filter((s: any) => s.data.day.completedTaskIds.length === 1).length).toBeGreaterThanOrEqual(2);
    await page.getByText(/^恢复快照（/).click(); await expect(page.getByRole('button', { name: '下载快照', exact: true }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await bContext.close(); }
});

test('public storage is refused and disconnect clears the PAT while keeping app data and snapshots', async ({ page, context }) => {
  const service = cloud(); await setup(page, context, service); service.setPrivate(false);
  await page.goto('./'); await openPanel(page); await page.getByLabel('Fine-grained PAT').fill(token);
  await page.getByRole('button', { name: '检查私有仓库', exact: true }).click(); await expect(page.getByRole('alert')).toContainText('只允许连接私有');
  expect(service.writes).toHaveLength(0); expect(await page.evaluate(key => localStorage.getItem(key), CREDENTIALS_KEY)).toBeNull();
  service.setPrivate(true); await page.getByRole('button', { name: '检查私有仓库', exact: true }).click();
  await page.getByRole('button', { name: '用本机数据开始同步', exact: true }).click(); await expect(page.getByRole('button', { name: '断开并清除 Token' })).toBeVisible();
  const before = await page.evaluate(key => localStorage.getItem(key), STORAGE_KEY);
  await page.getByRole('button', { name: '断开并清除 Token', exact: true }).click(); await page.getByRole('button', { name: '确认断开', exact: true }).click();
  expect(await page.evaluate(key => localStorage.getItem(key), CREDENTIALS_KEY)).toBeNull(); expect(await page.evaluate(key => localStorage.getItem(key), STORAGE_KEY)).toBe(before);
  await expect(page.getByLabel('Fine-grained PAT')).toHaveValue('');
  expect(await page.evaluate(key => localStorage.getItem(key), SNAPSHOTS_KEY)).not.toBeNull();
});


test('tabs on the same device settle without a storage-event polling loop and share disconnect', async ({ page, context }) => {
  const service = cloud(); await setup(page, context, service); await join(page, true);
  const second = await context.newPage();
  try {
    await second.clock.install({ time: now }); await second.goto('./');
    // This assertion specifically requires network quiescence, including background sync.
    await second.waitForLoadState('networkidle');
    await page.locator('.task-row').first().click();
    await expect(second.getByTestId('completion-count')).toHaveText('1 / 8 已完成');
    await tick(page); await expect.poll(() => service.document?.heads[0].data.day.completedTaskIds.length).toBe(1);
    await second.waitForLoadState('networkidle');
    await openPanel(page); await page.getByRole('button', { name: '断开并清除 Token', exact: true }).click();
    await page.getByRole('button', { name: '确认断开', exact: true }).click();
    await openPanel(second); await expect(second.getByLabel('Fine-grained PAT')).toBeVisible();
    expect(await second.evaluate(key => localStorage.getItem(key), CREDENTIALS_KEY)).toBeNull();
  } finally { await second.close(); }
});
