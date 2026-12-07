import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

// Muro del asistente sin cuenta: el control es el de siempre y la variante `preview`
// (experimento guest-wall-preview) enseña una respuesta de ejemplo antes de pedir la cuenta.
const root = resolve('dist');
const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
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
try {
  for (const width of [390, 1100]) {
    for (const variant of ['control', 'preview']) {
      const context = await browser.newContext({viewport:{width, height:900}, serviceWorkers:'block'});
      await context.addInitScript(() => localStorage.setItem('campus-university-choice-v1', JSON.stringify({version:1, university:{id:1, name:'UPC', shortName:'UPC'}})));
      const page = await context.newPage(), errors = [];
      let authStarted = 0;
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== base) return route.abort();
        if (!url.pathname.startsWith('/api/app/')) return route.continue();
        const path = url.pathname.replace(/\/$/, '');
        const json = data => route.fulfill({contentType:'application/json', body:JSON.stringify(data)});
        if (path === '/api/app/session') return json({authenticated:false, plan:'anon', aiReady:true, universityConfirmed:true, university:{id:1,name:'UPC',shortName:'UPC'}, profesAvailable:true, usage:{remaining:0, limit:0, period:'trial'}});
        if (path === '/api/app/auth/start') { authStarted++; return route.fulfill({contentType:'text/html', body:'<h1>Fixture login</h1>'}); }
        return json({});
      });
      await page.goto(base + '/app/asistente/' + (variant === 'preview' ? '?variante=preview' : ''));
      const wall = page.locator('[data-guest-wall]');
      await wall.waitFor();
      await page.locator('[data-guest-wall="' + variant + '"]').waitFor();
      assert.equal(await page.getByRole('textbox', {name:/Escribe tu pregunta/}).count(), 0, 'el muro sigue sin chat');
      const example = page.getByRole('figure', {name:'Ejemplo ilustrativo de una respuesta'});
      if (variant === 'preview') {
        await example.waitFor();
        assert.match(await example.innerText(), /ejemplo ilustrativo/i, 'el ejemplo se marca como ilustrativo');
        assert.ok(await page.getByRole('heading', {name:'Tu IA, con tus cursos, notas y horario.'}).isVisible());
      } else {
        assert.equal(await example.count(), 0);
        assert.ok(await page.getByRole('heading', {name:/Entra para hablar con/}).isVisible());
      }
      assert.match(await page.locator('.app-profile-entry__lead').innerText(), /25 consultas de bienvenida/, 'la nota de consultas de bienvenida siempre tiene su contexto');
      const link = page.locator('.app-profile-entry__button');
      assert.match(await link.getAttribute('href'), /\/api\/app\/auth\/start/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'sin desborde horizontal');
      assert.ok(await link.isVisible());
      assert.equal((await link.innerText()).trim(), 'Crear cuenta o iniciar sesión', 'solo cambia el ejemplo: el botón es el mismo');
      // Los eventos del experimento llevan la variante y nada más.
      const logged = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('campus-analytics-debug') ?? '[]'));
      const viewed = (await logged()).filter(item => item.event === 'campus_guest_wall_viewed');
      assert.equal(viewed.length, 1, 'una sola vista del muro');
      assert.equal(viewed[0].properties.guest_wall_variant, variant);
      await link.click();
      await page.waitForURL(/\/api\/app\/auth\/start/);
      assert.equal(authStarted, 1);
      const clicked = (await logged()).filter(item => item.event === 'campus_guest_wall_cta_clicked');
      assert.equal(clicked.length, 1);
      assert.equal(clicked[0].properties.guest_wall_variant, variant);
      assert.deepEqual(errors, []);
      await context.close();
      console.log(JSON.stringify({width, variant, result:'passed'}));
    }
  }
} finally { await browser.close(); server.close(); }
