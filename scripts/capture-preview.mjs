import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { createDefaults, startDay, STORAGE_KEY } from '../src/core/model.ts';
const url = process.env.PREVIEW_URL || 'http://127.0.0.1:4173/';
const now = Date.parse('2026-12-04T17:36:18+08:00');
const data = startDay(createDefaults(now), now - (2 * 3600 + 36 * 60 + 18) * 1000, now);
const browser = await chromium.launch();
await mkdir('docs', { recursive: true });
try {
  for (const [name, width, height] of [['desktop',1440,1000], ['mobile',393,852]]) {
    const context = await browser.newContext({ viewport: { width, height }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', deviceScaleFactor: 1 });
    const page = await context.newPage(); await page.clock.setFixedTime(new Date(now));
    await page.addInitScript(({ key, data }) => localStorage.setItem(key, JSON.stringify(data)), { key: STORAGE_KEY, data });
    await page.goto(url); await page.getByTestId('personal-clock').waitFor();
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.screenshot({ path: `docs/preview-${name}.png`, fullPage: true });
    console.log(name, await page.evaluate(() => ({ width: innerWidth, height: innerHeight, content: document.documentElement.scrollHeight, newDayBottom: document.querySelector('.new-day-button').getBoundingClientRect().bottom, navTop: document.querySelector('.navigation').getBoundingClientRect().top })));
    if (name === 'desktop') {
      await page.getByRole('navigation').getByRole('button', { name: '时间表', exact: true }).click(); await page.screenshot({ path: 'docs/preview-schedule.png', fullPage: true });
      await page.getByRole('navigation').getByRole('button', { name: '设置', exact: true }).click(); await page.screenshot({ path: 'docs/preview-settings.png', fullPage: true });
      await page.getByRole('button', { name: '深色', exact: true }).click(); await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
      await page.getByRole('navigation').getByRole('button', { name: '时钟', exact: true }).click(); await page.screenshot({ path: 'docs/preview-dark.png', fullPage: true });
    }
    await context.close();
  }
} finally { await browser.close(); }
