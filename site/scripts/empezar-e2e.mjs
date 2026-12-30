// Quién ve los pasos de /empezar/ y quién entra directo a su cuenta. Corre contra dist (`npm run build`).
import {createServer} from 'node:http';
import {readFile, stat, mkdir} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const root = resolve('dist'), shots = resolve('.test-results/empezar');
await mkdir(shots, {recursive: true});
const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.json':'application/json', '.webp':'image/webp', '.png':'image/png', '.woff2':'font/woff2'};
const server = createServer(async (req, res) => {
  try {
    let path = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    if (path !== root && !path.startsWith(root + '/')) throw Error();
    if ((await stat(path)).isDirectory()) path = resolve(path, 'index.html');
    res.writeHead(200, {'content-type': types[extname(path)] ?? 'application/octet-stream'});
    res.end(await readFile(path));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({headless: true});
const LOGIN = '/api/app/auth/start/?return=%2Fapp%2F';

/** Simula el servidor: `created` es lo que decide la cuenta al volver de Google. */
async function open(state, width = 390) {
  const context = await browser.newContext({viewport: {width, height: 844}, serviceWorkers: 'block', reducedMotion: 'reduce'});
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname === '/app/') return route.fulfill({contentType: 'text/html', body: '<h1>Mi cuenta</h1>'});
    if (!url.pathname.startsWith('/api/app/')) return route.continue();
    if (url.pathname === '/api/app/session/') return route.fulfill({json: {authenticated: Boolean(state.authenticated), freePending: state.freePending}});
    if (url.pathname === '/api/app/blackboard/connection/') { state.checks = (state.checks ?? 0) + 1; return route.fulfill({json: {status: state.status}}); }
    if (url.pathname === '/api/app/auth/start/') {
      const back = url.searchParams.get('return'), created = state.created;
      Object.assign(state, {authenticated: true, created: false}, state.afterLogin);
      return route.fulfill({contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back + (created && back === '/empezar/' ? '?alta=1' : ''))})</script>`});
    }
    return route.fulfill({json: {}});
  });
  return page;
}
const inAccount = page => page.waitForURL(base + '/app/');
const inStep = (page, title) => page.getByRole('heading', {name: title}).waitFor();
let count = 0;
async function scenario(name, state, run, width) {
  const page = await open(state, width);
  try { await run(page, state); assert.deepEqual(page.errors, []); count++; }
  catch (error) { error.message = `[${name}] ${error.message}`; throw error; }
  finally { await page.context().close(); }
}
const google = page => page.getByRole('link', {name: 'Continuar con Google'}).click();

try {
  await scenario('cuenta nueva', {created: true, freePending: true, status: 'connected'}, async page => {
    await page.goto(base + '/empezar/');
    await page.screenshot({path: `${shots}/paso-1.png`});
    await google(page);
    await inStep(page, 'Ahora conecta tu IA');
    assert.ok(!page.url().includes('alta'));
    await page.screenshot({path: `${shots}/paso-2.png`});
    await page.goto(base + '/empezar/?paso=2');
    await inStep(page, 'Ahora conecta tu IA');
    await page.getByRole('link', {name: 'Ir a mi cuenta'}).click();
    await inAccount(page);
  });
  await scenario('vuelve sin sesión y toca Google', {freePending: false, status: 'connected'}, async page => {
    await page.goto(base + '/empezar/'); await google(page); await inAccount(page);
  });
  await scenario('vuelve, cuenta anterior al mes gratis', {freePending: true, status: 'connected'}, async page => {
    await page.goto(base + '/empezar/'); await google(page); await inAccount(page);
  });
  await scenario('vuelve con Inicia sesión', {freePending: false, status: 'connected'}, async page => {
    await page.goto(base + '/empezar/'); await page.getByRole('link', {name: 'Inicia sesión'}).click(); await google(page); await inAccount(page);
  });
  await scenario('sesión abierta y universidad caída', {authenticated: true, freePending: false, status: 'unavailable'}, async (page, state) => {
    await page.goto(base + '/empezar/'); await inAccount(page); assert.equal(state.checks ?? 0, 0);
  });
  await scenario('alta a medias: retoma y termina en la IA', {authenticated: true, freePending: true, status: 'connection_required', afterLogin: {status: 'connected'}}, async page => {
    await page.goto(base + '/empezar/');
    await page.getByRole('link', {name: 'Ir a mi cuenta'}).waitFor();
    await page.getByRole('link', {name: 'Conectar mi universidad'}).click();
    await inStep(page, 'Ahora conecta tu IA');
  });
  await scenario('enlace del celular a la compu', {freePending: false, status: 'connected'}, async page => {
    await page.goto(base + '/empezar/?paso=2&ia=claude'); await google(page); await inStep(page, 'Ahora conecta tu IA');
  }, 1280);
  for (const width of [320, 390, 901, 1280]) {
    await scenario(`portada visita ${width}`, {}, async page => {
      await page.goto(base + '/');
      const visible = page.locator('a[href="/login/"]:visible');
      assert.equal(await visible.count(), 1, 'un solo enlace para entrar a la vista');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desborde');
      await page.screenshot({path: `${shots}/portada-${width}.png`});
      await visible.click(); await google(page); await inAccount(page);
    }, width);
    await scenario(`portada con sesión ${width}`, {authenticated: true}, async page => {
      await page.goto(base + '/');
      await page.locator('#home-action[href="/app/"]').waitFor();
      assert.equal(await page.locator('a[href="/empezar/"]').count(), 0);
      assert.equal(await page.locator('a[href="/login/"]').count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desborde');
      await page.screenshot({path: `${shots}/portada-sesion-${width}.png`});
    }, width);
  }
  for (const width of [320, 390, 1280]) {
    await scenario(`guía pública desde la IA ${width}`, {}, async page => {
      await page.goto(base + '/');
      const guide = page.locator('.connect-guide a');
      assert.equal(await guide.getAttribute('href'), '/conectar/');
      await guide.click();
      await inStep(page, 'Conecta tu aula virtual a tu IA');
      assert.match(await page.locator('main').innerText(), /Moodle \(beta pública\)/);
      assert.match(await page.locator('main').innerText(), /login\/index\.php/);
      assert.equal(await page.locator('.copy span').first().textContent(), 'https://mcp.campuscli.com/mcp');
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.locator('.copy button').first().click();
      await page.getByText('Copiado', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'https://mcp.campuscli.com/mcp');
      for (const [name, host] of [['ChatGPT', 'chatgpt.com'], ['Claude', 'claude.ai'], ['Gemini', 'gemini.google.com']]) {
        await page.locator('main summary').filter({hasText:name}).click();
        const url = new URL(await page.getByRole('link', {name: 'Abrir ' + name}).getAttribute('href'));
        assert.equal(url.hostname, host);
        if (name !== 'ChatGPT') assert.equal(url.searchParams.get(name === 'Claude' ? 'connectorUrl' : 'mcp_url'), 'https://mcp.campuscli.com/mcp');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (name === 'Claude') await page.screenshot({path: `${shots}/guia-${width}.png`, fullPage:true});
      }
    }, width);
  }
  console.log(`Alta y reingreso: ${count} recorridos correctos. Capturas en .test-results/empezar/`);
} finally { await browser.close(); server.close(); }
