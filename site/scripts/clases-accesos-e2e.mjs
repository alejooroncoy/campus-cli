import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const browser = await chromium.launch();
try {
  for (const width of [390, 1200, 375]) {
    const ios = width === 375;
    const page = await browser.newPage({ ...(ios ? {userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'} : {}), viewport: { width, height: 840 }, permissions: ['clipboard-write', 'clipboard-read'] });
    page.setDefaultTimeout(5000);
    await page.route('**/*', async route => {
      const { pathname, hostname } = new URL(route.request().url());
      if (hostname !== 'campus.test') return route.abort();
      const json = data => route.fulfill({ json: data });
      if (pathname.includes('/session/')) return json({ authenticated: true, email: 'test@example.test', universityConfirmed: true });
      if (pathname.includes('/classes/config')) return json({authenticated:true,owner:'test',enabled:false});
      if (pathname.includes('/classes/courses')) return json({status:'available',courses:Array.from({length:12},(_,i)=>({id:String(i+1),source:'blackboard',name:'Arquitecturas de Software Emergentes '+(i+1)+' - Virtual'}))});
      if (pathname.startsWith('/api/')) return json({});
      const file = resolve('dist', '.' + pathname + (pathname.endsWith('/') ? 'index.html' : ''));
      return route.fulfill({ path: file }).catch(() => route.abort());
    });
    await page.goto('https://campus.test/app/clases/');
    const list = page.locator('ul.cq-courses');
    await list.locator('button').nth(10).waitFor();
    const upload = ios ? page.locator('.classes-ios-upload input') : page.getByRole('button',{name:'Subir audio'});
    if(width>900){
      assert.ok(await upload.isDisabled());
      assert.ok(await page.locator('.cq-quick-actions input').isDisabled());
      assert.ok(await page.getByRole('button',{name:'Probar micrófono'}).isEnabled());
      await page.getByText('Elige un curso para subir el audio.').waitFor();
      assert.ok(await list.evaluate(n=>n.clientHeight<=480 && n.scrollHeight>n.clientHeight));
      await list.hover();
      await page.mouse.wheel(0,550);
      await page.waitForFunction(()=>document.querySelector('ul.cq-courses').scrollTop>0);
      assert.equal(await page.evaluate(()=>window.scrollY),0);
    } else {
      assert.equal(await list.evaluate(n=>getComputedStyle(n).overflowY),'visible');
    }
    await list.locator('button').last().click();
    assert.ok(await upload.isDisabled());
    const change = page.getByRole('button',{name:/Cambiar curso/});
    await change.click();
    await list.locator('button').first().click();
    assert.ok(await upload.isEnabled());
    await page.getByLabel('Nombre de la clase').fill('Modelado de sistemas');
    const audio = {name:'prueba.webm', mimeType:'audio/webm',buffer:Buffer.from('fixture')};
    if (ios) {
      await page.getByLabel(/Duración en minutos/).fill('15');
      await upload.setInputFiles(audio);
    } else {
      const picker = page.waitForEvent('filechooser');
      await upload.click();
      await (await picker).setFiles(audio);
      const minutes = page.getByLabel(/Cuántos minutos/);
      await minutes.fill('15');
      await change.click();
      await list.locator('button').nth(1).click();
      assert.equal(await minutes.count(),0);
      await page.locator('.cq-quick-actions input').setInputFiles(audio);
      await minutes.fill('15');
      await page.getByRole('button',{name:'Guardar audio'}).click();
    }
    await page.getByText('Tu clase quedó guardada').waitFor();
    const saved = await page.evaluate(() => new Promise((resolve,reject) => {
      const db = indexedDB.open('campus-private-classes-v1');
      db.onerror = () => reject(db.error);
      db.onsuccess = () => {
        const all = db.result.transaction('classes').objectStore('classes').getAll();
        all.onsuccess = () => resolve(all.result);
        all.onerror = () => reject(all.error);
      };
    }));
    assert.equal(saved.length,1);
    assert.equal(saved[0].courseId,ios ? '1' : '2');
    assert.equal(saved[0].courseSource,'blackboard');
    assert.equal(saved[0].course,'Arquitecturas de Software Emergentes '+(ios ? 1 : 2)+' - Virtual');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.close();
    console.log('Mis clases OK', width);
  }
} finally { await browser.close(); }
