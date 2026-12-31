import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const browser = await chromium.launch();
try {
  for (const width of [390, 1200]) {
    const page = await browser.newPage({ viewport: { width, height: 840 }, permissions: ['clipboard-write', 'clipboard-read'] });
    page.setDefaultTimeout(5000);
    await page.route('**/*', async route => {
      const { pathname, hostname } = new URL(route.request().url());
      if (hostname !== 'campus.test') return route.abort();
      const json = data => route.fulfill({ json: data });
      if (pathname.includes('/session/')) return json({ authenticated: true, email: 'test@example.test', universityConfirmed: true });
      if (pathname.includes('/classes/config')) return json({authenticated:true,owner:'test',enabled:false});
      if (pathname.includes('/classes/courses')) return json({status:'available',courses:Array.from({length:12},(_,i)=>({id:String(i+1),name:'Arquitecturas de Software Emergentes '+(i+1)+' - Virtual'}))});
      if (pathname.startsWith('/api/')) return json({});
      const file = resolve('dist', '.' + pathname + (pathname.endsWith('/') ? 'index.html' : ''));
      return route.fulfill({ path: file }).catch(() => route.abort());
    });
    await page.goto('https://campus.test/app/clases/');
    const list = page.locator('ul.cq-courses');
    await list.locator('button').nth(10).waitFor();
    if(width>900){
      assert.ok(await list.evaluate(n=>n.clientHeight<=480 && n.scrollHeight>n.clientHeight));
      await list.hover();
      await page.mouse.wheel(0,550);
      await page.waitForFunction(()=>document.querySelector('ul.cq-courses').scrollTop>0);
      assert.equal(await page.evaluate(()=>window.scrollY),0);
    } else {
      assert.equal(await list.evaluate(n=>getComputedStyle(n).overflowY),'visible');
      await list.locator('button').first().click();
    }
    await page.getByRole('button',{name:'Probar micrófono'}).waitFor();
    await page.getByLabel('Nombre de la clase').fill('Modelado de sistemas');
    const picker = page.waitForEvent('filechooser');
    await page.getByRole('button',{name:'Subir audio'}).click();
    await (await picker).setFiles({name:'prueba.webm', mimeType:'audio/webm',buffer:Buffer.from('fixture')});
    await page.getByLabel(/Cuántos minutos/).fill('15');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.close();
    console.log('Mis clases OK', width);
  }
} finally { await browser.close(); }
