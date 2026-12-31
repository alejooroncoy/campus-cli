import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const root = resolve('dist');
const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname.replace(/^\/app\/asistente\/c\/[0-9a-f-]+\/$/, '/app/asistente/');
    let path = resolve(root, '.' + pathname);
    if (path !== root && !path.startsWith(root + '/')) throw Error();
    if ((await stat(path)).isDirectory()) path = resolve(path, 'index.html');
    res.writeHead(200, {'content-type': ({'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.json':'application/json'})[extname(path)] ?? 'application/octet-stream'});
    res.end(await readFile(path));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({headless:true});
const id = '11111111-1111-4111-8111-111111111111';
try {
  for (const width of [390, 1100]) {
    const context = await browser.newContext({viewport:{width, height:900}, serviceWorkers:'block'});
    // An old browser preference and trial balance cannot bypass the new gate.
    await context.addInitScript(() => localStorage.setItem('campus-university-choice-v1', JSON.stringify({version:1, university:{id:1, name:'UPC', shortName:'UPC'}})));
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let authenticated = false, questions = 0, hold = false, release = () => {}, connectionStatus = 'unavailable';
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      if (!url.pathname.startsWith('/api/app/')) return route.continue();
      const path = url.pathname.replace(/\/$/, '');
      const json = data => route.fulfill({contentType:'application/json', body:JSON.stringify(data)});
      if (path === '/api/app/session' && hold) await new Promise(resolve => { const previous = release; release = () => { previous(); resolve(); }; });
      if (path === '/api/app/logout') { authenticated = false; return json({ok:true}); }
      if (path === '/api/app/session') return json({authenticated, email:authenticated?'fixture@example.test':undefined, plan:authenticated?'free':'anon', aiReady:true, universityConfirmed:true, university:{id:1,name:'UPC',shortName:'UPC'}, profesAvailable:true, usage:{remaining:authenticated?25:5, limit:authenticated?25:5, period:'trial'}});
      if (path === '/api/app/blackboard/connection') return json({status:connectionStatus});
      if (path === '/api/app/profes/conversations') return json({conversations:[]});
      if (path === '/api/app/profes/conversation') return json({messages:[], hasMore:false});
      if (path === '/api/app/profes/message') {
        assert.equal(authenticated, true);
        questions++;
        return route.fulfill({contentType:'application/x-ndjson', body:JSON.stringify({type:'answer',answer:'Respuesta de prueba con cuenta.',conversationId:id,usage:{remaining:24,limit:25,period:'trial'}})+'\n'});
      }
      return json({});
    });
    await page.goto(base + '/');
    assert.equal(await page.getByRole('link', {name:'Probar un mes gratis'}).first().getAttribute('href'), '/empezar/');
    assert.match(await page.locator('.hero .note').innerText(), /S\/15 al mes en Perú \(US\$5 fuera\)/);
    // «Inicia sesión» lleva a su página, con Google y sin destinos ajenos.
    // En el celular está bajo el botón principal; en la computadora, en la cabecera.
    await page.locator('a[href="/login/"]:visible').first().click();
    await page.waitForURL(url => url.pathname === '/login/');
    const google = page.getByRole('link', {name:'Continuar con Google'});
    assert.equal(await google.getAttribute('href'), '/api/app/auth/start/?return=%2Fapp%2F');
    assert.equal(await page.locator('[data-login-error]').isVisible(), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (width >= 900) {
      // Campito aparece: dibujado en canvas o, sin WebGL, como imagen.
      assert.equal(await page.locator('[data-buddy]').isVisible(), true);
    } else {
      // En el celular el panel va debajo, con las tres IA, y el botón se ve sin bajar.
      assert.equal(await page.locator('[data-ai]').count(), 3);
      assert.equal(await page.locator('.lg-art').isVisible(), true);
      const button = await google.boundingBox();
      assert.ok(button.y + button.height < 900);
    }
    await page.goto(base + '/login/?return=%2F%2Fevil.example&error=1', {waitUntil:'networkidle'});
    assert.equal(await google.getAttribute('href'), '/api/app/auth/start/?return=%2Fapp%2F');
    assert.equal(await page.locator('[data-login-error]').isVisible(), true);
    for (const trick of ['%2F%09%2Fevil.example', '%2F%5Cevil.example', '%2F..%2F%2Fevil.example', 'https%3A%2F%2Fevil.example']) {
      await page.goto(base + '/login/?return=' + trick, {waitUntil:'networkidle'});
      assert.equal(await google.getAttribute('href'), '/api/app/auth/start/?return=%2Fapp%2F', trick);
    }
    // Sin sesión no hay modo invitado: cualquier pantalla de /app lleva al alta.
    for (const path of ['/app/', '/app/asistente/', `/app/asistente/c/${id}/?modal=review`, '/app/novedades/', '/app/perfil/', '/app/mis-resenas/', '/app/biblioteca/']) {
      await page.goto(base + path, {waitUntil:'commit'});
      await page.waitForURL(url => url.pathname === '/empezar/');
    }
    assert.equal(questions, 0);
    // La primera vez, mientras el servidor contesta, se ve a Campito cargando y no una pantalla vacía.
    await page.evaluate(() => localStorage.removeItem('campus_signed_in'));
    hold = true;
    await page.goto(base + '/app/', {waitUntil:'domcontentloaded'});
    const opening = page.locator('.campus-opening[role="status"]');
    assert.equal(await opening.isVisible(), true);
    assert.match(await opening.innerText(), /Abriendo tu Campus/);
    assert.equal(await opening.locator('campito-loop[scene="hello"]').isVisible(), true);
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).visibility), 'hidden');
    hold = false; release();
    await page.waitForURL(url => url.pathname === '/empezar/');
    // Con cuenta el chat abre y responde.
    authenticated = true;
    await page.goto(base + '/app/perfil/', {waitUntil:'networkidle'});
    // Quien ya entró no ve la pantalla en blanco mientras el servidor contesta.
    hold = true;
    await page.goto(base + '/app/perfil/', {waitUntil:'domcontentloaded'});
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).visibility), 'visible');
    hold = false; release();
    // Un fallo de la universidad no saca de la portada a quien tiene cuenta.
    for (connectionStatus of ['unavailable', 'connection_required']) {
      await page.goto(base + '/app/', {waitUntil:'networkidle'});
      assert.equal(new URL(page.url()).pathname, '/app/', connectionStatus);
    }
    await page.goto(base + '/app/asistente/');
    await page.getByRole('textbox', {name:'Escribe tu pregunta a Campito'}).fill('Hola');
    await page.getByRole('button', {name:'Enviar pregunta',exact:true}).click();
    await page.getByText('Respuesta de prueba con cuenta.', {exact:true}).waitFor();
    assert.equal(questions, 1);
    // Con la sesión abierta, la página de entrada pasa directo a la cuenta.
    await page.goto(base + '/login/?return=%2Fapp%2Fperfil%2F', {waitUntil:'commit'});
    await page.waitForURL(url => url.pathname === '/app/perfil/');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    // Cerrar sesión es un botón y lleva a la portada pública, sin dejar marcas de sesión.
    await page.goto(base + '/app/perfil/', {waitUntil:'networkidle'});
    await page.locator('[data-app-logout]').click();
    await page.waitForURL(url => url.pathname === '/');
    assert.deepEqual(await page.evaluate(() => [localStorage.getItem('campus_signed_in'), localStorage.getItem('campus_home_ok')]), [null, null]);
    // También desde la portada de la app, con el menú de la cuenta.
    authenticated = true;
    await page.goto(base + '/app/', {waitUntil:'networkidle'});
    // Todos los accesos de Sugeridos caben sin desplazar la fila lateralmente.
    const grid = await page.locator('nav.row').evaluate(el => ({
      overflow: el.scrollWidth - el.clientWidth,
      rows: new Set(Array.from(el.children, link => link.offsetTop)).size,
    }));
    assert.equal(grid.overflow, 0, 'Sugeridos sin recortes');
    if (width === 1100) assert.equal(grid.rows, 2);
    await page.getByLabel('Mi cuenta').click();
    await page.getByRole('button', {name:'Cerrar sesión', exact:true}).click();
    await page.waitForURL(url => url.pathname === '/');
    assert.equal(authenticated, false);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`Account required: marketing, /app redirects guests to /empezar/ and authenticated query passes at ${width}px.`);
  }
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
