import {createServer} from 'node:http';
import {readFile, stat, mkdir} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

// La entrada enseña el ejemplo antes del registro y conserva ambos accesos.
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
  for (const width of [320, 390, 1100]) {
    for (const action of ['signup', 'signin']) {
      const context = await browser.newContext({viewport:{width, height:width === 320 ? 640 : 900}, serviceWorkers:'block'});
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
      // Un enlace antiguo con variante no puede esconder la nueva entrada.
      await page.goto(base + '/app/asistente/' + (action === 'signin' ? '?variante=control' : ''));
      const wall = page.locator('[data-guest-wall]');
      await wall.waitFor();
      await page.locator('[data-guest-wall="example"]').waitFor();
      assert.equal(await page.getByRole('textbox', {name:/Escribe tu pregunta/}).count(), 0, 'el muro sigue sin chat');
      const example = page.getByRole('figure', {name:'Ejemplo de una consulta a Campito'});
      await example.waitFor();
      assert.match(await example.innerText(), /ejemplo ilustrativo/i, 'el ejemplo se marca como ilustrativo');
      assert.ok(await page.getByRole('heading', {name:'Tu ciclo, más claro con Campito.'}).isVisible());
      assert.match(await page.locator('.app-assistant-entry__free').innerText(), /25 consultas de bienvenida/, 'el cupo gratis conserva su contexto');
      const signup = page.getByRole('link', {name:'Crear cuenta gratis',exact:true});
      const signin = page.getByRole('link', {name:'¿Ya tienes cuenta? Iniciar sesión',exact:true});
      assert.equal(await signup.getAttribute('href'), await signin.getAttribute('href'), 'ambos accesos conservan el retorno');
      const link = action === 'signup' ? signup : signin;
      assert.match(await link.getAttribute('href'), /\/api\/app\/auth\/start/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'sin desborde horizontal');
      assert.ok(await link.isVisible());
      const buttonBox = await signup.boundingBox();
      const exampleBox = await example.boundingBox();
      assert.ok(exampleBox.y + exampleBox.height <= buttonBox.y, 'el ejemplo precede al registro');
      assert.ok(buttonBox.height >= 44, 'el botón tiene un área táctil suficiente');
      if (width < 700) {
        const navBox = await page.locator('.app-mobile-nav').boundingBox();
        assert.ok(buttonBox.y + buttonBox.height <= navBox.y, 'el registro queda visible sobre la navegación fija');
      }
      await mkdir('.test-results/guest-wall', {recursive:true});
      await page.screenshot({path:`.test-results/guest-wall/${width}-${action}.png`,fullPage:true});
      // La publicación no mezcla sus eventos con los brazos del A/B anterior.
      const logged = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('campus-analytics-debug') ?? '[]'));
      const viewed = (await logged()).filter(item => item.event === 'campus_guest_wall_viewed');
      assert.equal(viewed.length, 1, 'una sola vista del muro');
      assert.equal(viewed[0].properties.guest_wall_variant, 'example');
      assert.equal((await logged()).filter(item => item.event === '$feature_flag_called' && item.properties.$feature_flag === 'guest-wall-preview').length, 0);
      await link.click();
      await page.waitForURL(/\/api\/app\/auth\/start/);
      assert.equal(authStarted, 1);
      const clicked = (await logged()).filter(item => item.event === 'campus_guest_wall_cta_clicked');
      assert.equal(clicked.length, 1);
      assert.equal(clicked[0].properties.guest_wall_variant, 'example');
      assert.deepEqual(errors, []);
      await context.close();
      console.log(JSON.stringify({width, action, result:'passed'}));
    }
  }
} finally { await browser.close(); server.close(); }
