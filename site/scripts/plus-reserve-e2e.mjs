import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

// Reserva de verano: solo se ofrece si el servidor la tiene abierta, el checkout la pide con su programa y quien ya reservó no vuelve a pagar.
// Usa el sitio compilado (dist) o CAMPUS_PLUS_RESERVE_E2E_ORIGIN; la API de Campus y Flow se simulan.
let server;
let base = process.env.CAMPUS_PLUS_RESERVE_E2E_ORIGIN;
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
const config = {enabled:true, ordersAvailable:true, monthlyPriceCents:1000};
const open = {reservation:{trialDays:7, programs:{epe:{startsAt:'2027-01-18T05:00:00Z', open:true}, pregrado:{startsAt:'2027-01-11T05:00:00Z', open:true}}}};
async function scenario(width, query, extraConfig, extraState) {
  const context = await browser.newContext({viewport:{width, height:900}, serviceWorkers:'block'});
  const page = await context.newPage(), errors = [], sent = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'sandbox.flow.cl') return route.fulfill({contentType:'text/html', body:'<title>Flow</title>'});
    if (url.origin !== base) return route.abort();
    if (!url.pathname.startsWith('/api/app/')) return route.continue();
    const path = url.pathname.replace(/\/$/, '');
    const json = data => route.fulfill({contentType:'application/json', body:JSON.stringify(data)});
    if (path === '/api/app/session') return json({authenticated:true, email:'fixture@example.test', analyticsId:'fixture-analytics', plan:'free', aiReady:true, universityConfirmed:true,
      university:{id:1, name:'Universidad Peruana de Ciencias Aplicadas', shortName:'UPC'}, profesAvailable:true, usage:{remaining:10, limit:10, period:'trial'}});
    if (path === '/api/app/plus/config') return json({...config, ...extraConfig});
    if (path === '/api/app/plus/state') return json({orders:[], currentPlan:'free', subscription:null, subscriptionState:'none', renewableFrom:null, planByRole:false,
      blocked:false, eligible:true, admin:false, enabled:true, flowAvailable:true, ...extraState});
    if (path === '/api/app/plus/checkout') {
      sent.push(route.request().postDataJSON());
      return json({order:{id:'11111111-1111-4111-8111-111111111111', accountId:1, kind:'activation', cohort:'founder', status:'quoted', amountCents:500, renewalCents:1000,
        expiresAt:new Date(Date.now() + 1800000).toISOString(), createdAt:new Date().toISOString(), activeUntil:null, note:'', paymentMethod:'flow'}, checkoutUrl:flowUrl});
    }
    return json({});
  });
  await page.goto(base + '/app/plus/' + query);
  return {context, page, errors, sent};
}
const pay = async page => { await page.getByRole('button', {name:'Pagar con Yape o Plin', exact:true}).click(); await page.waitForURL(url => url.hostname === 'sandbox.flow.cl'); };
try {
  for (const width of [390, 1280]) {
    {
      const {context, page, errors, sent} = await scenario(width, '?reservar=epe', open, {});
      const ready = page.locator('[data-plus-view=ready]:visible'); await ready.waitFor();
      assert.match(await ready.locator('[data-plus-ready-title]').innerText(), /Reserva tu Campito/);
      assert.match(await ready.locator('[data-plus-ready-copy]').innerText(), /18 de enero[\s\S]*7 días gratis/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await pay(page); assert.deepEqual(sent, [{reserve:true, program:'epe'}]); assert.deepEqual(errors, []);
      // Volver luego a la página sin el enlace ofrece Plus desde hoy: la reserva no se queda pegada a la pestaña.
      await page.goto(base + '/app/plus/');
      await ready.waitFor();
      assert.doesNotMatch(await ready.innerText(), /Reserva/);
      await context.close();
    }
    {
      // Servidor sin reserva (aún sin desplegar): el enlace no promete nada y paga un mes normal.
      const {context, page, errors, sent} = await scenario(width, '?reservar=epe', {}, {});
      const ready = page.locator('[data-plus-view=ready]:visible'); await ready.waitFor();
      assert.doesNotMatch(await ready.innerText(), /Reserva/);
      await pay(page); assert.deepEqual(sent, [{}]); assert.deepEqual(errors, []);
      await context.close();
    }
    {
      // Con un Plus vencido el servidor también deja reservar: no se le puede cobrar un mes que empiece hoy.
      const {context, page, errors, sent} = await scenario(width, '?reservar=epe', open, {subscription:{activeUntil:'2026-11-01T05:00:00Z', renewalCents:1000}, subscriptionState:'expired'});
      await page.locator('[data-plus-view=ready]:visible').waitFor();
      await pay(page);
      assert.deepEqual(sent, [{reserve:true, program:'epe'}]);
      assert.deepEqual(errors, []);
      await context.close();
    }
    {
      // Con Plus vigente y por vencer, el enlace de reserva no estorba la renovación.
      const {context, page, errors, sent} = await scenario(width, '?reservar=epe', open, {currentPlan:'plus', subscription:{activeUntil:new Date(Date.now() + 3 * 86400000).toISOString(), renewalCents:1000}, subscriptionState:'expiring'});
      await Promise.all([page.waitForRequest(request => request.url().includes('/api/app/plus/checkout')), page.locator('[data-plus-renew]:visible').click()]);
      await page.waitForTimeout(200);
      assert.deepEqual(sent, [{}]);
      assert.deepEqual(errors, []);
      await context.close();
    }
    {
      // QR de la reserva a medias y sin el enlace: al retomarlo se manda el mismo programa.
      const {context, page, errors, sent} = await scenario(width, '', open, {orders:[{id:'11111111-1111-4111-8111-111111111111', status:'quoted', paymentMethod:'flow', program:'epe', kind:'activation', cohort:'founder', amountCents:500, renewalCents:1000,
        expiresAt:new Date(Date.now() + 1800000).toISOString(), createdAt:new Date().toISOString(), activeUntil:null, note:''}]});
      await page.locator('[data-plus-view=flow]:visible').waitFor();
      await Promise.all([page.waitForRequest(request => request.url().includes('/api/app/plus/checkout')), page.locator('[data-plus-flow-resume]').click()]);
      await page.waitForTimeout(200);
      assert.deepEqual(sent, [{reserve:true, program:'epe'}]);
      assert.deepEqual(errors, []);
      await context.close();
    }
    {
      // Ya reservado y con la semana gratis terminada: no se le ofrece pagar de nuevo.
      const {context, page, errors} = await scenario(width, '', open, {subscription:{activeUntil:'2027-02-18T05:00:00Z', renewalCents:1000, startsAt:'2027-01-18T05:00:00Z'}, subscriptionState:'reserved',
        reservation:{reserved:true, program:'epe', startsAt:'2027-01-18T05:00:00Z', trialActive:false, refundable:true}});
      const card = page.locator('[data-plus-subscription]:visible'); await card.waitFor();
      assert.match(await card.innerText(), /reservado y empieza el 18 de enero/);
      assert.equal(await page.locator('[data-plus-view=ready]:visible').count(), 0);
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log(`${width}px: reserva abierta, sin reserva, vencida, por vencer y ya reservada, pasó.`);
  }
} finally { await browser.close(); server?.close(); }
