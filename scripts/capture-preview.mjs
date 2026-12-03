import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { createDefaults, STORAGE_KEY } from '../src/core/model.ts';
const url = process.env.PREVIEW_URL || 'http://127.0.0.1:4173/';
const now = Date.parse('2026-12-04T23:36:00+08:00'), data = createDefaults(now);
data.day.wakeAt = Date.parse('2026-12-04T21:00:00+08:00'); data.day.completedTaskIds = [data.tasks[0].id];
const browser = await chromium.launch(); await mkdir('docs', { recursive: true });
try {
  for (const [name,width,height] of [['desktop',1440,1000],['mobile',393,852]]) {
    const context = await browser.newContext({ viewport:{width,height},locale:'zh-CN',timezoneId:'Asia/Shanghai',deviceScaleFactor:1 });
    const page = await context.newPage(); await page.clock.setFixedTime(new Date(now));
    await page.addInitScript(({key,data})=>{if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(data));},{key:STORAGE_KEY,data});
    await page.goto(url); await page.getByTestId('personal-clock').waitFor(); await page.screenshot({path:`docs/preview-${name}.png`,fullPage:true});
    console.log(name,await page.evaluate(()=>({width:innerWidth,personalClock:document.querySelector('.personal-clock').textContent,clockFont:getComputedStyle(document.querySelector('.personal-clock')).fontSize,overflow:document.documentElement.scrollWidth>innerWidth})));
    if(name==='desktop') {
      await page.getByRole('button',{name:'设置',exact:true}).click(); await page.screenshot({path:'docs/preview-settings.png',fullPage:true});
      await page.getByRole('button',{name:'编辑时间表',exact:true}).click(); await page.screenshot({path:'docs/preview-editor.png',fullPage:true});
      await page.getByRole('button',{name:'返回设置',exact:true}).click(); await page.getByRole('button',{name:'深色',exact:true}).click(); await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
      await page.getByRole('button',{name:'返回首页',exact:true}).click(); await page.screenshot({path:'docs/preview-dark.png',fullPage:true});
      await page.getByRole('button',{name:'切换浅色模式',exact:true}).click(); await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
      for(let i=1;i<8;i++)await page.locator('.task-row').nth(i).click();
      await page.getByTestId('celebration').waitFor(); await page.waitForFunction(()=>document.querySelector('[data-testid=celebration]').getAttribute('data-animating')==='true'); await page.waitForFunction(()=>document.querySelector('[data-testid=celebration]').getAttribute('data-animating')==='false'); await page.screenshot({path:'docs/preview-done.png',fullPage:true});
      await page.getByRole('button',{name:'开始新的一天',exact:true}).click(); await page.getByRole('dialog').waitFor(); await page.screenshot({path:'docs/preview-new-day.png',fullPage:true});
      await page.getByRole('button',{name:'取消',exact:true}).click();
      await page.getByRole('button',{name:'设置',exact:true}).click(); await page.getByRole('button',{name:'编辑时间表',exact:true}).click();
      await page.getByRole('button',{name:'全部不设时间',exact:true}).click(); await page.getByRole('button',{name:'完成编辑',exact:true}).click(); await page.getByTestId('personal-clock').waitFor();
      await page.getByRole('button',{name:'开始新的一天',exact:true}).click(); await page.getByRole('dialog').getByRole('button',{name:'开始',exact:true}).click(); await page.getByRole('dialog').waitFor({state:'detached'});
      await page.evaluate(async()=>{await Promise.allSettled(document.getAnimations().map(animation=>animation.finished));});
      await page.screenshot({path:'docs/preview-task-only.png',fullPage:true});
    }
    await context.close();
  }
} finally { await browser.close(); }
