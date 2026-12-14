import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

// Bienvenida tras crear la cuenta: la oferta de Plus una vez y luego a donde iba el alumno.
// Usa el sitio compilado (dist); la API de Campus se simula.
const promoConfig = {enabled:true,ordersAvailable:true,monthlyPriceCents:1500,firstMonthCents:1000,manualActivation:true,trialDays:7};
const freeSession = {authenticated:true, email:'fixture@example.test', analyticsId:'fixture-analytics', plan:'free', aiReady:true, universityConfirmed:true,
  university:{id:1, name:'Universidad Peruana de Ciencias Aplicadas', shortName:'UPC'}, profesAvailable:true, usage:{remaining:10, limit:10, period:'trial'}};
const freeState = {orders:[], currentPlan:'free', subscription:null, firstMonthCents:1000, blocked:false, unavailable:false, eligible:true, admin:false, enabled:true, flowAvailable:true};

const root = fileURLToPath(new URL('../dist', import.meta.url));
const server = createServer(async (req, res) => {
  try {
    let path = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    if (path !== root && !path.startsWith(root + '/')) throw Error();
    if ((await stat(path)).isDirectory()) path = resolve(path, 'index.html');
    res.writeHead(200, {'content-type': ({'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.json':'application/json', '.webp':'image/webp'})[extname(path)] ?? 'application/octet-stream'});
    res.end(await readFile(path));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({headless:true});

async function open(width, path, {session = freeSession, state = freeState, config = promoConfig} = {}) {
  const context = await browser.newContext({viewport:{width, height:900}, serviceWorkers:'block'});
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => { if (!(String(error.stack).includes('CampuUpdates') && error.message.includes("reading 'enabled'"))) errors.push(error.message); });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const p = url.pathname.replace(/\/$/, '');
    const json = data => route.fulfill({contentType:'application/json', body:JSON.stringify(data)});
    if (p === '/api/app/session') return json(session);
    if (p === '/api/app/plus/config') return json(config);
    if (p === '/api/app/plus/state') return json(state);
    return json({});
  });
  await page.goto(base + path);
  return {context, page, errors};
}

const profile = '/profes/upc/juan-carlos-morales-arevalo/';
const welcome = `/app/bienvenida/?return=${encodeURIComponent(profile)}`;
try {
  for (const width of [390, 1280]) {
    {
      const {context, page, errors} = await open(width, welcome);
      const panel = page.locator('[data-welcome]');
      await panel.waitFor({state:'visible', timeout:15000});
      assert.match(await panel.innerText(), /Pagas S\/10 con Yape o Plin\./, `${width}px: precio del servidor`);
      assert.match(await panel.innerText(), /semana de Plus gratis/);
      assert.equal(await page.locator('.app-sidebar, .app-topbar, [data-plus-promo]').count(), 0, 'Pantalla sola, sin el menú de la app');
      assert.equal(await page.getByRole('link', {name:'Ahora no', exact:true}).getAttribute('href'), profile);
      assert.equal(await page.getByRole('link', {name:'Ver Campus Plus por S/10'}).getAttribute('href'), '/app/plus/');
      assert.equal(await page.getByRole('link', {name:'Ahora no, seguir'}).getAttribute('href'), profile, 'Seguir vuelve a donde iba');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px sin desborde horizontal`);
      // Ir a Plus y volver con «Atrás» deja la bienvenida visible, no cargando.
      await page.getByRole('link', {name:'Ver Campus Plus por S/10'}).click();
      await page.waitForURL(url => url.pathname === '/app/plus/', {timeout:15000});
      await page.goBack();
      await panel.waitFor({state:'visible', timeout:15000});
      assert.equal(await page.locator('[data-welcome-loading]').count(), 0);
      assert.deepEqual(errors, []);
      await context.close();
    }
    for (const [label, options] of [
      ['Plus', {session:{...freeSession, plan:'plus'}}],
      ['pago en revisión', {state:{...freeState, orders:[{status:'payment_review'}]}}],
      ['pagos caídos', {config:{...promoConfig, ordersAvailable:false}}],
      ['sin sesión', {session:{authenticated:false}}],
    ]) {
      const {context, page} = await open(width, welcome, options);
      await page.waitForURL(url => url.pathname === profile, {timeout:15000});
      await context.close();
      if (width === 390) console.log(`  ${label}: sigue de largo al destino`);
    }
    {
      // Con otro precio de checkout se anuncia ese, en la línea de tiempo y en el botón.
      const {context, page} = await open(width, welcome, {state:{...freeState, firstMonthCents:1500}});
      await page.getByRole('link', {name:'Ver Campus Plus por S/15'}).waitFor({timeout:15000});
      assert.match(await page.locator('[data-welcome]').innerText(), /Pagas S\/15/);
      await context.close();
    }
    {
      // Un destino ajeno no se sigue: va al asistente.
      const {context, page} = await open(width, '/app/bienvenida/?return=https%3A%2F%2Fevil.test%2F', {session:{...freeSession, plan:'plus'}});
      await page.waitForURL(url => url.pathname === '/app/asistente/', {timeout:15000});
      await context.close();
    }
    {
      // Sin universidad confirmada pasa primero por ese paso y vuelve a la bienvenida.
      const {context, page} = await open(width, welcome, {session:{...freeSession, universityConfirmed:false, university:null}});
      await page.waitForURL(url => url.pathname === '/app/perfil/', {timeout:15000});
      const ret = new URL(page.url()).searchParams.get('return');
      assert.equal(ret, welcome, 'El paso de universidad vuelve a la bienvenida con su destino');
      await context.close();
    }
  }
  console.log('Bienvenida: muestra la oferta a cuentas Free, sigue de largo sin oferta y respeta el destino y el paso de universidad.');
} finally { await browser.close(); server.close(); }
