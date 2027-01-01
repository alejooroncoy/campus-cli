import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const browser = await chromium.launch();
const original = '%PDF-1.4\nApunte privado\n%%EOF';
const server = createServer((req, res) => {
  if (req.url !== '/api/app/library/works/2/files/original/?original=1') return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment' });
  res.end(original);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
try {
  for (const width of [390, 1200]) {
    const page = await browser.newPage({ viewport: { width, height: 840 }, permissions: ['clipboard-write', 'clipboard-read'] });
    page.setDefaultTimeout(5000);
    const publicPath = '/biblioteca/trabajos/ejemplo-123/';
    const works = ['published', 'pending', 'draft'].map((status, id) => ({
      id: String(id), revision: 1, status, publicPath, files: status === 'draft' ? [{id:'original', name:'Mi apunte de álgebra.pdf'}] : [{id:'other'+id, name:'Ejemplo.pdf'}], data: { title: 'Apunte ' + id }, course: { name: 'Álgebra' },
    }));
    const notes = [{ id: '1', course: 'Álgebra', recordedAt: '2026-12-07T18:00:00Z', highlights: ['Matrices', 'Ejemplo de multiplicación'], topics: [{title:'Determinantes',atMs:90000}], tasks: [{title:'Entregar práctica',due:'El viernes',detail:'Adjuntar el procedimiento'}] }];
    const uploads = [], submissions = [];
    const privateLink = { id: 'test', token: 'a'.repeat(43), expiresAt: new Date(Date.now() + 86400000).toISOString() };
    let shared = null;
    const saved = new Set();
    let courses = 0;
    const received = [{id:'A', title:'Límites', course:'Cálculo I', files:[{id:'a', name:'Notas.pdf', size:5}]},
      {id:'B', title:'Continuidad', course:'Cálculo I', files:[{id:'b',name:'Ficha.pdf',size:5}]}];
    await page.route('**/*', async route => {
      const { pathname, hostname } = new URL(route.request().url());
      if (hostname !== '127.0.0.1') return route.abort();
      const json = data => route.fulfill({ json: data });
      if (pathname.includes('/session/')) return json({ authenticated: true, email: 'test@example.test', universityConfirmed: true });
      if (pathname === '/api/app/library/works/2/files/original/') return route.continue();
      if (pathname.includes('/library/mine')) return json({ works });
      if (pathname === '/api/app/library/works/2/submit') {
        const input = route.request().postDataJSON();
        assert.equal(input.publishConsent && input.rightsConsent,true);
        return json({work: {...works[2], status:'pending',revision:2}});
      }
      if (pathname === '/api/app/library/links/open/') {
        return json({expiresAt:privateLink.expiresAt,own:false,works:received.map(w=>({...w,saved:saved.has(w.files[0].id)}))});
      }
      if (pathname === '/api/app/library/links/save/') {
        const input = route.request().postDataJSON();
        assert.equal(input.token,privateLink.token);
        input.refs.forEach(id=>saved.add(id));
        return json({saved:input.refs.length});
      }
      if (pathname === '/api/app/library/links/received') return json({ works:received.filter(w=>saved.has(w.files[0].id)),hasMore:false });
      if (pathname === '/api/app/classes/config/') return json({authenticated:true, owner:'demo', enabled:true,readable:true,transcribing:true});
      if (pathname === '/api/app/classes/') return json({recordings:[]});
      if (pathname === '/api/app/classes/courses/') return json({status:'available',courses:[{id:'a',name:++courses>1?'Álgebra II':'Álgebra I'}]});
      if (pathname === '/api/app/library/links') {
        if (route.request().method() === 'GET') return json({links: shared ? [{ ...privateLink, works: shared.works.map(w => ({id:w.id, title:'Apunte '+w.id})) }] : []});
        shared = route.request().postDataJSON();
        return json(privateLink);
      }
      if (pathname === '/api/app/library/links/revoke') {
        shared = null;
        return json({revoked:true});
      }
      if (pathname.includes('/library/points')) return json({ downloads: {} });
      if (pathname.includes('/web/notes')) return json({ notes });
      if (pathname.includes('/library/catalog')) return json({ courses: [{ id: 1, name: 'Álgebra', university: 'UPC', code: 'MA01' }] });
      if (pathname === '/api/app/library/works') {
        uploads.push(route.request().postDataJSON());
        return json({ work: { id: 'photo-note', revision: 1, status: 'draft' } });
      }
      if (pathname === '/api/app/library/works/photo-note/submit') {
        submissions.push(route.request().postDataJSON());
        return json({ work: { status: 'pending' } });
      }
      if (pathname.includes('/review-professors')) return json({ professors: [{ id: 1, name: 'María Soto' }] });
      if (pathname.startsWith('/api/')) return json({});
      const file = resolve('dist', '.' + pathname + (pathname.endsWith('/') ? 'index.html' : ''));
      return route.fulfill({ path: file }).catch(() => route.abort());
    });
    await page.goto(origin + '/app/mi-biblioteca/');
    const download = page.getByRole('link', { name: 'Descargar Mi apunte de álgebra.pdf' });
    const publish = page.getByRole('button', { name: 'Publicar', exact: true });
    const row = page.locator('.mybib-work-actions').filter({ has: download });
    const share = row.getByRole('button', { name: 'Compartir', exact: true });
    await download.waitFor();
    const left = await download.boundingBox(), center = await share.boundingBox(), right = await publish.boundingBox();
    const actions = await row.boundingBox();
    assert.ok(left.x + left.width < center.x && center.x + center.width < right.x);
    assert.ok(Math.abs(left.y - center.y) < 5 && Math.abs(center.y - right.y) < 5 && center.height >= 44);
    assert.ok(Math.abs(right.x + right.width - actions.x - actions.width) < 1);
    const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
    assert.equal(file.suggestedFilename(), 'Mi apunte de álgebra.pdf');
    assert.ok(file.url().endsWith('/api/app/library/works/2/files/original/?original=1'));
    assert.equal(await readFile(await file.path(), 'utf8'), original);
    await page.locator('.class-note summary').click();
    await page.getByText('Ejemplo de multiplicación').waitFor();
    const note = page.locator('.class-note');
    await note.getByRole('button', {name:/Temas/}).click();
    await note.getByText('1:30').waitFor();
    await note.getByRole('button', {name:/Tareas/}).click();
    await note.getByText('El viernes').waitFor();
    await note.getByRole('checkbox').check();
    assert.equal(await page.evaluate(() => localStorage.getItem('campu-done-1')), '[0]');
    await note.getByRole('button', {name:/Resumen/}).click();
    await note.getByText('Ejemplo de multiplicación').waitFor();
    const link = page.getByRole('link', { name: 'Ver publicación' });
    assert.equal(await link.count(), 1);
    assert.equal(await link.getAttribute('href'), origin + publicPath);
    await page.getByText('Copiar enlace').click();
    await page.getByText('Enlace copiado').waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), origin + publicPath);
    const dialog = page.getByRole('dialog');
    await publish.click();
    await share.click();
    assert.equal(await page.locator('.mybib-confirm').count(), 0);
    assert.equal(await dialog.locator('.bib-choices input:checked').count(), 1);
    assert.equal(await dialog.getByLabel(/Apunte 2/).isChecked(), true);
    assert.equal(await dialog.locator('.bib-choices input').first().isChecked(), true);
    const single = dialog.getByRole('button', {name:'Crear enlace para 1 apunte'});
    assert.equal(await single.isDisabled(), true);
    assert.equal(shared, null);
    await dialog.getByLabel(/Tengo permiso/).check();
    const duration = dialog.getByLabel('Duración del enlace');
    assert.equal(await duration.inputValue(), '168');
    await duration.selectOption('24');
    assert.equal(await single.isDisabled(),true);
    await dialog.getByLabel(/Tengo permiso/).check();
    await single.click();
    await dialog.getByText('Enlace creado').waitFor();
    assert.deepEqual(shared.works, [{id:'2',revision:1}]);
    assert.equal(shared.hours,24);
    assert.match(shared.requestId, /^[a-f0-9-]{36}$/);
    const singleRequest = shared.requestId;
    await dialog.getByRole('button',{name:'Desactivar'}).click();
    await dialog.getByRole('button',{name:'Sí, desactivar'}).click();
    await dialog.getByText('Enlace desactivado.').waitFor();
    await dialog.getByRole('button',{name:'Cerrar'}).click();
    await page.getByRole('button', {name:'Compartir en privado'}).click();
    assert.equal(await dialog.locator('input:checked').count(), 0);
    await dialog.getByLabel(/Apunte 2/).check();
    await dialog.getByLabel(/Tengo permiso/).check();
    await dialog.getByLabel(/Apunte 1/).check();
    const create = dialog.getByRole('button', {name:'Crear enlace para 2 apuntes'});
    assert.equal(await create.isDisabled(), true);
    await dialog.getByLabel(/Tengo permiso/).check();
    await create.click();
    await dialog.getByRole('button', {name:'Copiar enlace'}).click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), origin+'/apuntes/compartidos/#'+privateLink.token);
    assert.deepEqual(shared.works, [{id:'1',revision:1},{id:'2',revision:1}]);
    assert.notEqual(shared.requestId, singleRequest);
    assert.equal(shared.hours,168);
    assert.equal(shared.accepted, 'library-private-v1');
    assert.equal(submissions.length, 0);
    await dialog.getByRole('button',{name:'Cerrar'}).click();
    await page.getByText('Por enlace', {exact:true}).waitFor();
    await page.getByRole('button',{name:'Mis enlaces (1)'}).click();
    await dialog.getByRole('button',{name:'Desactivar'}).click();
    await dialog.getByRole('button',{name:'Sí, desactivar'}).click();
    await dialog.getByText('Enlace desactivado.').waitFor();
    assert.equal(shared, null);
    await dialog.getByRole('button',{name:'Cerrar'}).click();
    await publish.click();
    const sendReview = page.getByRole('button', {name:'Enviar a revisión'});
    const cancelReview = page.getByRole('button', {name:'Cancelar', exact:true});
    assert.ok((await sendReview.boundingBox()).x > (await cancelReview.boundingBox()).x);
    await sendReview.click();
    await page.getByText('Apunte enviado a revisión.').waitFor();
    assert.equal(await page.locator('.mybib-party').count(),0);
    assert.equal(await page.getByText('En revisión',{exact:true}).count(),2);
    await page.getByRole('button', { name: 'Subir', exact: true }).click();
    const course = page.getByRole('combobox', { name: 'Curso' });
    await course.fill('alg');
    await page.getByRole('option', { name: /MA01/ }).waitFor();
    await course.press('ArrowDown');
    await course.press('Enter');
    const professor = page.getByRole('combobox', { name: 'Profe' });
    await professor.focus();
    await page.getByRole('option').waitFor();
    await professor.press('Escape');
    assert.equal(await page.getByRole('option').count(), 0);
    await professor.fill('maria');
    await page.getByRole('option', { name: 'María Soto' }).click();
    assert.equal(await professor.inputValue(), 'María Soto');
    const images = await page.evaluate(() => Array.from({ length: 10 }, (_, i) => {
      const canvas = document.createElement('canvas');
      canvas.width = i === 1 ? 600 : 450;
      canvas.height = i === 1 ? 450 : 600;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#06283a'; ctx.font = '48px sans-serif'; ctx.fillText('Hoja ' + (i + 1), 40, 110);
      return canvas.toDataURL(i === 8 ? 'image/png' : 'image/jpeg');
    }));
    const files = images.map((url, i) => ({
      name: 'hoja-' + i + (i === 8 ? '.png' : '.jpg'),
      mimeType: url.split(';')[0].slice(5), buffer: Buffer.from(url.split(',')[1], 'base64'),
    }));
    const picker = page.locator('input[accept*="image/jpeg"]');
    await picker.setInputFiles([...files, ...files, files[0]]);
    await page.getByText(/hasta 20 fotos en un apunte/i).waitFor();
    await picker.setInputFiles(files.slice(0, 8));
    await page.getByText('Página 1 de 8').waitFor();
    await picker.setInputFiles(files.slice(8));
    await page.getByText('Página 1 de 10').waitFor();
    await page.getByRole('button', {name: 'Mover página después'}).click();
    await page.getByText('Página 2 de 10').waitFor();
    await page.getByRole('button', {name: 'Ver página 10'}).click();
    await page.getByRole('button', {name: 'Quitar página'}).click();
    await page.getByText('Página 9 de 9').waitFor();
    await page.getByLabel('Título', { exact: true }).fill('Apuntes de álgebra');
    await page.getByLabel('Tu nombre público').fill('Ana');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const send = page.getByRole('button', {name: 'Compartir y ganar puntos'});
    await send.click();
    await page.getByText('Marca que es tuyo para compartirlo.').waitFor();
    assert.equal(uploads.length, 0);
    await page.getByLabel(/Es mío y pueden publicarlo/).check();
    await send.click();
    await page.getByText(/Estamos revisando tu apunte/).waitFor();
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].files.length, 1);
    assert.equal(uploads[0].files[0].name, 'Apuntes de álgebra.pdf');
    const pdf = Buffer.from(uploads[0].files[0].base64, 'base64');
    assert.ok(pdf.length < 5 * 1024 * 1024);
    const content = pdf.toString('latin1');
    assert.match(content, /^%PDF-/);
    assert.equal((content.match(/\/Type \/Page\b/g) ?? []).length, 9);
    const boxes = [...content.matchAll(/\/MediaBox \[\S+ \S+ (\S+) (\S+)\]/g)];
    assert.ok(+boxes[0][1] > +boxes[0][2] && +boxes[1][1] < +boxes[1][2], 'la segunda foto horizontal quedó al inicio');
    assert.deepEqual(submissions, [{revision: 1, publishConsent: true, rightsConsent: true}]);
    notes.length = 0;
    await page.reload();
    await page.getByText('Copiar enlace').waitFor();
    assert.equal(await page.getByText('Apuntes de Campito').count(), 0);
    await page.goto(origin+'/apuntes/compartidos/#'+privateLink.token);
    const save = page.getByRole('button',{name:/Guardar en mi biblioteca/});
    await page.getByLabel(/Límites/).check();
    await save.click();
    await page.getByText('Apunte guardado en tu biblioteca.').waitFor();
    assert.deepEqual([...saved],['a']);
    await page.getByRole('link',{name:/Ver en Recibidos/}).click();
    await page.getByText('Límites',{exact:true}).waitFor();
    assert.equal(await page.locator('.mybib-received .mybib-card').count(),1);
    assert.equal(await page.getByText('Publicar',{exact:true}).count(),0);
    saved.clear();
    await page.goto(origin+'/apuntes/compartidos/#'+privateLink.token);
    await page.getByLabel('Seleccionar todos').check();
    await save.click();
    await page.getByText(/2 apuntes guardados/).waitFor();
    assert.deepEqual([...saved],['a','b']);
    await page.goto(origin+'/app/clases/');
    const update = page.getByRole('button',{name:'Actualizar cursos'});
    await update.waitFor();
    assert.ok((await update.boundingBox()).y < (await page.locator('.cq-course').first().boundingBox()).y);
    await update.click();
    await page.getByText('Álgebra II',{exact:true}).waitFor();
    await page.getByText('Cursos actualizados desde tu Aula Virtual.').waitFor();
    await page.close();
    console.log('Mi biblioteca OK', width);
  }
} finally { server.close(); await browser.close(); }
