import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createDefaults, startDay, STORAGE_KEY } from '../../src/core/model';

async function versionedServer() {
  const base = process.env.BASE_PATH || '/'; let generation = 0, failAssets = false;
  const server = createServer(async (request, response) => {
    const path = new URL(request.url!, 'http://localhost').pathname;
    if (!path.startsWith(base)) { response.writeHead(404).end(); return; }
    const local = path.slice(base.length) || 'index.html';
    if (local.includes('..') || (failAssets && local.startsWith('assets/') && local.endsWith('.js'))) { response.writeHead(503).end(); return; }
    try {
      let bytes: Buffer | string = await readFile(resolve('dist', local));
      if (local === 'sw.js') bytes = bytes.toString().replace(/const CACHE = PREFIX \+ "[^"]+";/, `const CACHE = PREFIX + "qa-${generation}";`);
      const type = local.endsWith('.js') ? 'text/javascript' : local.endsWith('.css') ? 'text/css' : local.endsWith('.webmanifest') ? 'application/manifest+json' : local.endsWith('.svg') ? 'image/svg+xml' : local.endsWith('.png') ? 'image/png' : 'text/html';
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(bytes);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const address = server.address() as { port: number };
  return { url: `http://127.0.0.1:${address.port}${base}`, next: (fail = false) => { generation++; failAssets = fail; }, close: () => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()); }) };
}
test('PWA updates only after approval and keeps all local user data', async ({ page, context }) => {
  const server = await versionedServer();
  try {
    const now = Date.now(), data = startDay(createDefaults(now), now - 156 * 60_000, now);
    data.activeDay!.tasks[0].name = '保留这份当天调整'; data.settings.theme = 'dark';
    await page.clock.setFixedTime(new Date(now));
    await page.addInitScript(({ key, data }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data)); }, { key: STORAGE_KEY, data });
    await page.goto(server.url); await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await expect(page.getByRole('button', { name: '更新应用', exact: true })).not.toBeVisible();
    server.next();
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update(); });
    await expect(page.getByRole('button', { name: '更新应用', exact: true })).toBeVisible();
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), STORAGE_KEY)).toEqual(data);
    await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: '更新应用', exact: true }).click()]);
    await expect(page.getByTestId('personal-clock')).toHaveText('02:36:00'); await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), STORAGE_KEY)).toEqual(data);
    await context.setOffline(true); await page.reload(); await expect(page.getByTestId('personal-clock')).toBeVisible();
    expect((await page.evaluate(() => caches.keys())).filter(k => k.includes('qa-'))).toHaveLength(1);
  } finally { await context.setOffline(false); await server.close(); }
});
test('an incomplete new cache cannot replace a working offline version', async ({ page, context }) => {
  const server = await versionedServer();
  try {
    await page.goto(server.url); await page.getByRole('button', { name: '我刚起床' }).click(); await expect(page.getByRole('dialog')).not.toBeVisible();
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    server.next(true);
    const state = await page.evaluate(async () => {
      const reg = (await navigator.serviceWorker.getRegistration())!;
      const status = new Promise<string>(done => reg.addEventListener('updatefound', () => {
        const worker = reg.installing!;
        worker.addEventListener('statechange', () => { if (worker.state === 'redundant' || worker.state === 'installed') done(worker.state); });
      }, { once: true }));
      await reg.update(); return status;
    });
    expect(state).toBe('redundant'); await expect(page.getByRole('button', { name: '更新应用' })).not.toBeVisible();
    await context.setOffline(true); await page.reload(); await expect(page.getByTestId('personal-clock')).toBeVisible();
  } finally { await context.setOffline(false); await server.close(); }
});
