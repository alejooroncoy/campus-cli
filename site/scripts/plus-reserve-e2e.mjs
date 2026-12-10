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
const now = Date.parse('2026-12-08T12:00:00Z');
const config = {enabled:true, ordersAvailable:true, monthlyPriceCents:1000, firstMonthCents:500, promo:{endsAt:'2026-12-20T05:00:00Z'}};
const starts = {epe:'2027-01-18T05:00:00Z', pregrado:'2027-01-11T05:00:00Z'};
const open = {reservation:{trialDays:7, programs:{epe:{startsAt:starts.epe, open:true}, pregrado:{startsAt:starts.pregrado, open:true}}}};
async function scenario(width, query, extraConfig, extraState, {landing, method = 'flow'} = {}) {
  const context = await browser.newContext({viewport:{width, height:900}, serviceWorkers:'block'});
  const page = await context.newPage(), errors = [], sent = [];
  let authenticated = !landing, releaseConfig;
  const guestConfig = landing ? new Promise(resolve => { releaseConfig = resolve; }) : Promise.resolve();
  await page.clock.setFixedTime(now);
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'sandbox.flow.cl') return route.fulfill({contentType:'text/html', body:'<title>Flow</title>'});
    if (url.origin !== base) return route.abort();
    if (!url.pathname.startsWith('/api/app/')) return route.continue();
    const path = url.pathname.replace(/\/$/, '');
    const json = data => route.fulfill({contentType:'application/json', body:JSON.stringify(data)});
    if (path === '/api/app/auth/start') {
      authenticated = true;
      return route.fulfill({status:302, headers:{location:url.searchParams.get('return')}});
    }
    if (path === '/api/app/session') return json(authenticated ? {authenticated:true, email:'fixture@example.test', analyticsId:'fixture-analytics', plan:'free', aiReady:true, universityConfirmed:true,
      university:{id:1, name:'Universidad Peruana de Ciencias Aplicadas', shortName:'UPC'}, profesAvailable:true, usage:{remaining:10, limit:10, period:'trial'}} : {authenticated:false});
    if (path === '/api/app/plus/config') { await guestConfig; return json({...config, ...extraConfig}); }
    if (path === '/api/app/plus/state') return json({orders:[], currentPlan:'free', subscription:null, subscriptionState:'none', renewableFrom:null, planByRole:false,
      blocked:false, eligible:true, admin:false, enabled:true, flowAvailable:method==='flow', cardAvailable:method==='card', firstMonthCents:500, ...extraState});
    if (path === '/api/app/plus/checkout') {
      const request = route.request().postDataJSON();
      sent.push(request);
      return json({order:{id:'11111111-1111-4111-8111-111111111111', accountId:1, kind:'activation', cohort:'founder', status:'quoted', amountCents:500, renewalCents:1000,
        expiresAt:new Date(now + 1800000).toISOString(), createdAt:new Date(now).toISOString(), activeUntil:null, note:'',
        ...(request.reserve ? {program:request.program, startsAt:starts[request.program]} : {}),
        ...(method==='flow' || request.payment==='qr' ? {paymentMethod:'flow'} : {}),
        ...(request.payment==='card' ? {paymentMethod:'flow', flowCard:true} : {})}, checkoutUrl:flowUrl});
    }
    return json({});
  });
  await page.goto(base + (landing ?? '/app/plus/' + query));
  return {context, page, errors, sent, releaseConfig};
}
const pay = async page => { await page.getByRole('button', {name:'Pagar con Yape o Plin', exact:true}).click(); await page.waitForURL(url => url.hostname === 'sandbox.flow.cl'); };
try {
  for (const width of [390, 1280]) {
    for (const [program, start] of [['pregrado','11 de enero'],['epe','18 de enero']]) {
      const {context,page,sent} = await scenario(width,'?reservar='+program,open,{reservationQrAvailable:true},{method:'card'});
      const ready=page.locator('[data-plus-view=ready]:visible');
      await ready.waitFor();
      assert.ok(await ready.getByRole('button',{name:'Transferir y subir comprobante'}).isVisible());
      assert.ok(await ready.getByRole('button',{name:'Pagar con tarjeta'}).isVisible());
      await ready.getByRole('button',{name:'Pagar con QR de Yape o Plin'}).click();
      const review=page.locator('[data-plus-view=flow]:visible');
      await review.waitFor();
      assert.equal(await review.locator('[data-plus-flow-amount]').innerText(),'S/5');
      assert.match(await review.locator('[data-plus-flow-reservation]').innerText(),new RegExp(start));
      assert.deepEqual(sent,[{reserve:true,program,payment:'qr'}]);
      assert.equal(await review.getByRole('link',{name:'Ir a pagar por QR'}).getAttribute('href'),flowUrl);
      await context.close();
    }
    {
      const {context,page,sent}=await scenario(width,'?reservar=epe',open,{reservationQrAvailable:true},{method:'card'});
      await page.getByRole('button',{name:'Transferir y subir comprobante'}).click();
      await page.locator('[data-plus-view=payment]:visible').waitFor();
      assert.deepEqual(sent,[{reserve:true,program:'epe',payment:'transfer'}]);
      await context.close();
    }
    for (const program of ['pregrado', 'epe', null]) {
      const query = program ? '?reservar='+program : '';
      const {context, page, errors, sent} = await scenario(width, query, open, {}, {method:'card'});
      const ready = page.locator('[data-plus-view=ready]:visible'); await ready.waitFor();
      assert.ok(await ready.getByRole('button', {name:'Pagar con Yape o Plin'}).isVisible());
      assert.equal(await ready.getByRole('button', {name:'Pagar con QR de Yape o Plin'}).count(),0);
      await ready.getByRole('button', {name:'Pagar con tarjeta'}).click();
      const checkout = page.locator('[data-plus-view=flow]:visible'); await checkout.waitFor();
      assert.equal(new URL(page.url()).origin, base);
      assert.equal(await checkout.locator('[data-plus-flow-amount]').innerText(), 'S/5');
      assert.match(await checkout.locator('[data-plus-flow-renewal]').innerText(), /S\/10/);
      assert.match(await checkout.innerText(), /pago único, sin renovación automática/i);
      if (program) assert.match(await checkout.locator('[data-plus-flow-reservation]').innerText(), program==='epe' ? /EPE el 18 de enero/ : /Pregrado el 11 de enero/);
      else assert.equal(await checkout.locator('[data-plus-flow-reservation]').isVisible(), false);
      assert.deepEqual(sent, [program ? {reserve:true, program, payment:'card'} : {payment:'card'}]);
      assert.equal(await checkout.getByRole('link', {name:'Ir a pagar con tarjeta'}).getAttribute('href'), flowUrl);
      assert.deepEqual(errors, []);
      await context.close();
    }
    for (const [program, label, start, landing] of [
      ['pregrado', 'Pregrado', '11 de enero', '/upc/verano-2027/'],
      ['epe', 'EPE', '18 de enero', '/upc/verano-2027/epe/'],
    ]) {
      const {context, page, errors, sent, releaseConfig} = await scenario(width, '', open, {}, {landing});
      const banner = page.locator('[data-reserva]');
      assert.equal(await banner.locator('[data-reserva-monto]').innerText(), 'S/5');
      assert.match(await banner.locator('[data-reserva-periodo]').innerText(), new RegExp(start));
      await banner.getByRole('link', {name:'Reservar mi Campito de verano'}).click();
      assert.equal(new URL(page.url()).searchParams.get('reservar'), program);
      const heading = page.locator('[data-plus-root] h1').locator('..');
      assert.doesNotMatch(await heading.innerText(), /S\/10/, 'Mientras carga la configuración no aparece un precio incorrecto');
      releaseConfig();
      const guest = page.locator('[data-plus-view=guest]:visible');
      await guest.waitFor();
      assert.match(await guest.innerText(), new RegExp(`${label} el ${start}`));
      assert.match(await guest.locator('[data-plus-price]').innerText(), /^S\/5 tu primer mes/);
      const login = guest.getByRole('link', {name:'Crear cuenta o entrar'});
      assert.equal(new URL(await login.getAttribute('href'), base).searchParams.get('return'), `/app/plus/?reservar=${program}`);
      await login.click();
      const ready = page.locator('[data-plus-view=ready]:visible'); await ready.waitFor();
      assert.equal(new URL(page.url()).searchParams.get('reservar'), program);
      assert.match(await ready.locator('[data-plus-ready-title]').innerText(), /Reserva tu Campito/);
      assert.match(await ready.innerText(), new RegExp(`${label} el ${start}.*7 días gratis`));
      assert.match(await heading.locator('[data-plus-price]').innerText(), /^S\/5 tu primer mes/);
      assert.deepEqual(sent, [], 'Ver la oferta no crea una orden');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await ready.getByRole('button', {name:'Revisar mi reserva'}).click();
      const flow = page.locator('[data-plus-view=flow]:visible');
      await flow.waitFor();
      assert.equal(new URL(page.url()).origin, base);
      assert.equal(await flow.locator('[data-plus-flow-amount]').innerText(), 'S/5');
      assert.match(await flow.locator('[data-plus-flow-reservation]').innerText(), new RegExp(`${label} el ${start}`));
      assert.deepEqual(sent, [{reserve:true, program}]);
      assert.deepEqual(errors, []);
      // Volver luego a la página sin el enlace ofrece Plus desde hoy: la reserva no se queda pegada a la pestaña.
      await page.goto(base + '/app/plus/');
      await ready.waitFor();
      assert.doesNotMatch(await ready.innerText(), /Reserva/);
      await context.close();
    }
    {
      const {context, page, errors, sent} = await scenario(width, '?reservar=pregrado', open, {}, {method:'manual'});
      await page.getByRole('button', {name:'Revisar mi reserva'}).click();
      const payment = page.locator('[data-plus-view=payment]:visible');
      await payment.waitFor();
      assert.equal(await payment.locator('[data-plus-pay-amount]').innerText(), 'S/5');
      assert.match(await payment.locator('[data-plus-payment-reservation]').innerText(), /Pregrado el 11 de enero/);
      assert.deepEqual(sent, [{reserve:true, program:'pregrado'}]);
      assert.deepEqual(errors, []);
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
      await page.getByRole('button', {name:'Revisar mi reserva'}).click();
      await page.locator('[data-plus-view=flow]:visible').waitFor();
      assert.deepEqual(sent, [{reserve:true, program:'epe'}]);
      assert.deepEqual(errors, []);
      await context.close();
    }
    {
      // Con Plus vigente y por vencer, el enlace de reserva no estorba la renovación.
      const {context, page, errors, sent} = await scenario(width, '?reservar=epe', open, {currentPlan:'plus', subscription:{activeUntil:new Date(now + 3 * 86400000).toISOString(), renewalCents:1000}, subscriptionState:'expiring'});
      await Promise.all([page.waitForRequest(request => request.url().includes('/api/app/plus/checkout')), page.locator('[data-plus-renew]:visible').click()]);
      await page.waitForTimeout(200);
      assert.deepEqual(sent, [{}]);
      assert.deepEqual(errors, []);
      await context.close();
    }
    {
      // QR de la reserva a medias y sin el enlace: al retomarlo se manda el mismo programa.
      const {context, page, errors, sent} = await scenario(width, '', open, {orders:[{id:'11111111-1111-4111-8111-111111111111', status:'quoted', paymentMethod:'flow', program:'epe', kind:'activation', cohort:'founder', amountCents:500, renewalCents:1000,
        expiresAt:new Date(now + 1800000).toISOString(), createdAt:new Date(now).toISOString(), activeUntil:null, note:'', startsAt:starts.epe}]});
      await page.locator('[data-plus-view=flow]:visible').waitFor();
      assert.match(await page.locator('[data-plus-flow-reservation]').innerText(), /EPE el 18 de enero/);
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
    console.log(`${width}px: Pregrado y EPE desde el banner hasta la revisión sin cobro, más los estados de renovación y reserva.`);
  }
} finally { await browser.close(); server?.close(); }
