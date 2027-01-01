import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const browser = await chromium.launch();
try {
  for (const width of [390, 1200, 375]) {
    const ios = width === 375;
    const page = await browser.newPage({ ...(ios ? {userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'} : {}), viewport: { width, height: 840 }, permissions: ['clipboard-write', 'clipboard-read'] });
    page.setDefaultTimeout(5000);
    let owner = 'test';
    const courses = Array.from({length:12},(_,i)=>({id:String(i+1),source:'blackboard',name:'Arquitecturas de Software Emergentes '+(i+1)+' - Virtual'}));
    const recordings = [];
    const assignments = [];
    await page.route('**/*', async route => {
      const { pathname, hostname } = new URL(route.request().url());
      if (hostname !== 'campus.test') return route.abort();
      const json = data => route.fulfill({ json: data });
      if (pathname.includes('/session/')) return json({ authenticated: true, email: 'test@example.test', universityConfirmed: true });
      if (pathname.includes('/classes/config')) return json({authenticated:true,owner,enabled:!!recordings.length,readable:true});
      if (pathname === '/api/app/classes/') return json({recordings});
      if (pathname === '/api/app/classes/old/course/' && route.request().method() === 'POST') {
        assignments.push(route.request().postDataJSON());
        if (assignments.length === 1) return route.fulfill({status:409,json:{error:'Vuelve a intentarlo.'}});
        Object.assign(recordings[0], assignments.at(-1));
        return json({assigned:true});
      }
      if (pathname.includes('/classes/courses')) return json({status:'available',courses});
      if (pathname.startsWith('/api/')) return json({});
      const file = resolve('dist', '.' + pathname + (pathname.endsWith('/') ? 'index.html' : ''));
      return route.fulfill({ path: file }).catch(() => route.abort());
    });
    await page.goto('https://campus.test/app/clases/');
    const list = page.locator('ul.cq-courses');
    await list.locator('button').nth(10).waitFor();
    const warning = page.locator('.cq-audio-warning,.cq-audio-tip');
    assert.equal(await warning.count(), 0);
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
    assert.equal(await list.locator('button').count(), courses.length);
    assert.equal(await page.getByText('Otro curso').count(), 0);
    assert.equal(await page.getByRole('button',{name:/sin curso/i}).count(), 0);
    const change = page.getByRole('button',{name:/Cambiar curso/});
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
    await warning.getByText('Tienes audio pendiente de guardar').waitFor();
    const savedClasses = () => page.evaluate(() => new Promise((resolve,reject) => {
      const db = indexedDB.open('campus-private-classes-v1');
      db.onerror = () => reject(db.error);
      db.onsuccess = () => {
        const all = db.result.transaction('classes').objectStore('classes').getAll();
        all.onsuccess = () => resolve(all.result);
        all.onerror = () => reject(all.error);
      };
    }));
    const saved = await savedClasses();
    assert.equal(saved.length,1);
    assert.equal(saved[0].courseId,ios ? '1' : '2');
    assert.equal(saved[0].courseSource,'blackboard');
    assert.equal(saved[0].course,'Arquitecturas de Software Emergentes '+(ios ? 1 : 2)+' - Virtual');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole('button', {name:/Mis cursos/}).click();
    const add = page.getByRole('button', {name:'Agregar curso', exact:true});
    const update = page.getByRole('button', {name:'Actualizar cursos'});
    const dialog = page.getByRole('dialog', {name:'Agregar curso'});
    const name = dialog.getByLabel('Nombre del curso');
    const save = dialog.getByRole('button', {name:'Guardar'});
    const cancel = dialog.getByRole('button', {name:'Cancelar'});
    const row = list.getByRole('button', {name:/Cálculo II/});
    const [addBox, updateBox] = await Promise.all([add.boundingBox(), update.boundingBox()]);
    assert.equal(addBox.y, updateBox.y);
    assert.ok(addBox.x > updateBox.x);
    await add.click();
    assert.ok(await dialog.evaluate(el => el.matches(':modal')));
    assert.ok(await name.evaluate(el => document.activeElement === el));
    await name.fill('Descartar');
    await cancel.click();
    assert.equal(await list.getByText('Descartar').count(), 0);
    await add.click();
    assert.equal(await name.inputValue(), '');
    await name.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await add.click();
    await name.fill('    ');
    await save.click();
    await dialog.getByText('Escribe el nombre del curso.').waitFor();
    await name.fill('Sin curso');
    await save.click();
    await dialog.getByText(/Usa otro nombre/).waitFor();
    await name.fill('arquitecturas   de software emergentes 1');
    await save.click();
    await dialog.getByText('Este curso ya está en tu lista.').waitFor();
    await name.fill('  Cálculo   II  ');
    await name.press('Enter');
    await page.getByRole('heading', {name:'Cálculo II'}).waitFor();
    assert.ok(await upload.isEnabled());
    if (!ios) assert.ok(await page.getByRole('button', {name:'Grabar clase'}).isEnabled());
    await change.click();
    await update.click();
    await page.getByText('Cursos actualizados desde tu Aula Virtual.').waitFor();
    assert.equal(await row.count(), 1);
    await page.reload();
    await row.waitFor();
    await add.click();
    await name.fill('CALCULO II - Presencial');
    await save.click();
    await dialog.getByText('Este curso ya está en tu lista.').waitFor();
    await cancel.click();
    await row.click();
    if (ios) {
      await page.getByLabel(/Duración en minutos/).fill('15');
      await upload.setInputFiles(audio);
    } else {
      await page.locator('.cq-quick-actions input').setInputFiles(audio);
      await page.getByLabel(/Cuántos minutos/).fill('15');
      await page.getByRole('button',{name:'Guardar audio'}).click();
    }
    await page.getByText('Tu clase quedó guardada').waitFor();
    const manual = (await savedClasses()).find(item => item.course === 'Cálculo II');
    assert.ok(manual);
    assert.equal(manual.courseId, undefined);
    assert.equal(manual.courseSource, undefined);
    await page.getByRole('button', {name:/Mis cursos/}).click();
    await row.getByText('1 clase guardada').waitFor();
    // El Aula Virtual incorpora ese curso más tarde. La clase sigue en una sola carpeta.
    courses.push({id:'13',source:'blackboard',name:'Cálculo II - Virtual'});
    await update.click();
    await row.getByText('Cálculo II - Virtual').waitFor();
    assert.equal(await row.count(), 1);
    await row.getByText('1 clase guardada').waitFor();
    // La opción de crear cursos no se duplica ni se pierde el historial sin asignar.
    courses.pop();
    recordings.push({id:'old',title:'Mi repaso',course:'',status:'ready',recordedAt:'2026-12-09T18:00:00Z',bytes:100,durationSeconds:25});
    await page.reload();
    const history = page.getByRole('button',{name:'Ver 1 clase sin curso'});
    await history.click();
    await page.getByRole('button',{name:/Abrir Mi repaso/}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Grabar clase'}).count(),0);
    const assign = page.getByRole('button',{name:'Asignar a un curso'});
    const choose = page.getByRole('dialog',{name:'Asignar a un curso'});
    const confirm = choose.getByRole('button',{name:'Asignar',exact:true});
    await assign.click();
    assert.ok(await choose.evaluate(el => el.matches(':modal')));
    assert.ok(await confirm.isDisabled());
    assert.equal(await choose.getByRole('radio').count(), courses.length + 1);
    await choose.getByRole('radio',{name:'Cálculo II'}).check();
    await choose.getByRole('button',{name:'Cancelar'}).click();
    assert.equal(assignments.length,0);
    await assign.click();
    assert.ok(await confirm.isDisabled());
    await choose.getByRole('radio',{name:'Cálculo II'}).check();
    await confirm.click();
    await choose.getByRole('alert').filter({hasText:'Vuelve a intentarlo.'}).waitFor();
    await confirm.click();
    await choose.waitFor({state:'hidden'});
    assert.deepEqual(assignments,[{course:'Cálculo II'},{course:'Cálculo II'}]);
    await page.getByRole('button',{name:/Abrir Mi repaso/}).waitFor();
    assert.equal(await assign.count(),0);
    await change.click();
    await row.getByText('2 clases guardadas').waitFor();
    assert.equal(await history.count(),0);
    await page.reload();
    await row.getByText('2 clases guardadas').waitFor();
    assert.equal(await history.count(),0);
    owner = 'another';
    // Solo queda una clase ya subida. El aviso no se muestra aunque falte transcribir.
    recordings[0].status = 'queued';
    await page.reload();
    await list.locator('button').nth(10).waitFor();
    await row.getByText('1 clase guardada').waitFor();
    assert.equal(await warning.count(),0);
    recordings.length = 0;
    await page.reload();
    await list.locator('button').nth(10).waitFor();
    assert.equal(await row.count(), 0);
    await page.close();
    console.log('Mis clases OK', width);
  }
} finally { await browser.close(); }
