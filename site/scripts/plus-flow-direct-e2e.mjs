import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

// Pago de Plus con Flow: al pulsar pagar se sale directo a Flow, donde está el QR; la encuesta no compite con ese clic.
// Usa el sitio compilado (dist) o CAMPUS_PLUS_FLOW_E2E_ORIGIN; la API de Campus y Flow se simulan.
let server;
let base = process.env.CAMPUS_PLUS_FLOW_E2E_ORIGIN;
if (!base) {
  const root = resolve('dist');
  server = createServer(async (req, res) => {
    try {
      let path = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
      if (path !== root && !path.startsWith(root + '/')) throw Error();
      if ((await stat(path)).isDirectory()) path = resolve(path, 'index.html');
      res.writeHead(200, {'content-type': ({'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.json':'application/json'})[extname(path)] ?? 'application/octet-stream'});
      res.end(await readFile(path));
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
}
const flowUrl = 'https://sandbox.flow.cl/app/web/pay.php?token=fixture-token';
const browser = await chromium.launch({headless:true});
// Un pago observado (comprobante rechazado): la persona puede haber pagado ya, así que reintentar nunca salta a Flow sin mostrar el monto.
const rejected = {id:'22222222-2222-4222-8222-222222222222', accountId:1, kind:'activation', cohort:'founder', status:'rejected', amountCents:1000, renewalCents:1000,
  expiresAt:new Date().toISOString(), createdAt:new Date().toISOString(), activeUntil:null, note:'El monto no coincide.'};
async function scenario(width, orders, interrupt = '') {
  const context = await browser.newContext({viewport:{width, height:900}, serviceWorkers:'block'});
  const page = await context.newPage(), errors = [], result = {flowOpened:false, checkouts:0, attempts:0, configs:0};
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'sandbox.flow.cl') { result.flowOpened = true; return route.fulfill({contentType:'text/html', body:'<title>Flow</title><p>QR de prueba</p>'}); }
    if (url.origin !== base) return route.abort();
    if (!url.pathname.startsWith('/api/app/')) return route.continue();
    const path = url.pathname.replace(/\/$/, ''), method = route.request().method();
    if (path === '/api/app/plus/config') result.configs++;
    if (path === interrupt && ++result.attempts === 1) return route.abort('connectionreset');
    const json = (data, status = 200) => route.fulfill({status, contentType:'application/json', body:JSON.stringify(data)});
    if (path === '/api/app/session') return json({authenticated:true, email:'fixture@example.test', analyticsId:'fixture-analytics', plan:'free', aiReady:true, universityConfirmed:true,
      university:{id:1, name:'Universidad Peruana de Ciencias Aplicadas', shortName:'UPC'}, profesAvailable:true, usage:{remaining:10, limit:10, period:'trial'}});
    if (path === '/api/app/plus/config') return json({enabled:true, ordersAvailable:true, monthlyPriceCents:1000});
    if (path === '/api/app/plus/state') return json({orders, currentPlan:'free', subscription:null, subscriptionState:'none', renewableFrom:null, planByRole:false,
      blocked:false, eligible:true, admin:false, enabled:true, flowAvailable:true});
    if (path === '/api/app/plus/checkout' && method === 'POST') {
      result.checkouts++;
      return json({order:{id:'11111111-1111-4111-8111-111111111111', accountId:1, kind:'activation', cohort:'founder', status:'quoted', amountCents:1000, renewalCents:1000,
        expiresAt:new Date(Date.now() + 1800000).toISOString(), createdAt:new Date().toISOString(), activeUntil:null, note:'', paymentMethod:'flow'}, checkoutUrl:flowUrl});
    }
    return json({});
  });
  await page.goto(base + '/app/plus/');
  return {context, page, errors, result};
}
try {
  for (const path of ['/api/app/plus/config','/api/app/plus/state','/api/app/plus/checkout']) {
    const {context,page,result} = await scenario(390,[],path);
    await page.locator('[data-plus-view=ready]:visible').waitFor({timeout:5000});
    if (path.endsWith('/checkout')) {
      await page.getByRole('button',{name:'Pagar con Yape o Plin',exact:true}).click();
      await page.locator('[data-plus-message][data-error=true]').waitFor({timeout:5000});
      assert.equal(result.attempts,1,'A failed order must never be posted twice');
    } else assert.equal(result.attempts,2,'A transient read failure gets one retry');
    assert.equal(result.checkouts,0);
    await context.close();
  }
  for (const width of [390, 1280]) {
    {
      const {context, page, errors, result} = await scenario(width, []);
      // La oferta dice adónde lleva el botón y la encuesta no compite con el primer clic.
      const ready = page.locator('[data-plus-view=ready]:visible');
      await ready.waitFor();
      assert.equal(result.configs,1,'Loading Plus should request its configuration once');
      assert.match(await ready.locator('[data-plus-ready-copy]').innerText(), /Te llevamos a Flow/);
      assert.equal(await page.locator('[data-plus-survey]').isHidden(), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      // Pulsar pagar abre Flow directamente: el QR está allí, no en una pantalla intermedia.
      await page.getByRole('button', {name:'Pagar con Yape o Plin', exact:true}).click();
      await page.waitForURL(url => url.hostname === 'sandbox.flow.cl');
      assert.equal(result.flowOpened, true);
      assert.equal(result.checkouts, 1);
      assert.deepEqual(errors, []);
      await context.close();
    }
    {
      const {context, page, errors, result} = await scenario(width, [rejected]);
      await page.locator('[data-plus-view=rejected]:visible').waitFor();
      await page.getByRole('button', {name:'Volver a comprobar mi precio', exact:true}).click();
      const flow = page.locator('[data-plus-view=flow]:visible');
      await flow.waitFor();
      assert.equal(await flow.locator('[data-plus-flow-amount]').innerText(), 'S/10');
      await page.waitForTimeout(500);
      assert.equal(new URL(page.url()).pathname, '/app/plus/', 'A rejected payment must see the amount before a new Flow payment');
      assert.equal(result.flowOpened, false);
      await page.getByRole('link', {name:'Ir a pagar por QR', exact:true}).click();
      await page.waitForURL(url => url.hostname === 'sandbox.flow.cl');
      assert.equal(result.checkouts, 1);
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log(`${width}px: oferta → Flow directo; pago observado → monto primero y Flow solo con el enlace, pasó.`);
  }
} finally {
  await browser.close();
  server?.close();
}
