import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';

// La oferta del primer mes dentro de la app: un banner en las páginas de la app y el botón de la tarjeta de plan.
// Solo para cuentas Free a las que el servidor les cobraría el precio de la oferta, mientras dure.
// Usa el sitio compilado (dist); la API de Campus se simula.
const PROMO_END = '2026-12-20T05:00:00.000Z', NOW = Date.parse('2026-12-04T15:00:00.000Z');
const promoConfig = {enabled:true, ordersAvailable:true, monthlyPriceCents:1000, firstMonthCents:500, promo:{name:'precio-finales-2026', endsAt:PROMO_END}};
const freeSession = {authenticated:true, email:'fixture@example.test', analyticsId:'fixture-analytics', plan:'free', aiReady:true, universityConfirmed:true,
  university:{id:1, name:'Universidad Peruana de Ciencias Aplicadas', shortName:'UPC'}, profesAvailable:true, usage:{remaining:10, limit:10, period:'trial'}};
const freeState = {orders:[], currentPlan:'free', subscription:null, firstMonthCents:500, blocked:false, unavailable:false, eligible:true, admin:false, enabled:true, flowAvailable:true};

// Reglas sin navegador.
const bundled = await build({entryPoints:[fileURLToPath(new URL('../src/scripts/plus-promo-rules.ts', import.meta.url))], bundle:true, format:'esm', platform:'node', write:false});
const {promoOffer, promoDismissed, dismissValue, PROMO_DISMISS_KEY} = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
const offer = 'S/5 tu primer mes (oferta hasta el 19 de diciembre), luego S/10 al mes';
const copyOf = (session, config, state, now = NOW) => promoOffer(session, config, state, now)?.copy ?? null;
assert.deepEqual(promoOffer(freeSession, promoConfig, freeState, NOW), {copy:offer, price:'S/5', amountCents:500, endsAt:PROMO_END});
assert.equal(copyOf({...freeSession, plan:'plus'}, promoConfig, freeState), null, 'Quien ya tiene Plus no ve la oferta');
assert.equal(copyOf(freeSession, promoConfig, {...freeState, currentPlan:'plus'}), null);
assert.equal(copyOf({authenticated:false}, promoConfig, freeState), null, 'Sin cuenta, la oferta vive en la home y en /app/plus/');
assert.equal(copyOf(freeSession, promoConfig, {...freeState, firstMonthCents:1000}), null, 'Si el servidor le cobraría S/10, no se le anuncia S/5');
assert.equal(copyOf(freeSession, promoConfig, {...freeState, firstMonthCents:undefined}), null, 'Sin el precio del servidor no se anuncia la oferta');
const charged = promoOffer(freeSession, promoConfig, {...freeState, firstMonthCents:750}, NOW);
assert.deepEqual([charged.copy, charged.price], ['S/7.50 tu primer mes (oferta hasta el 19 de diciembre), luego S/10 al mes', 'S/7.50'], 'Se anuncia lo que cobraría el checkout, no el precio general');
assert.equal(copyOf(freeSession, promoConfig, freeState, Date.parse(PROMO_END)), null, 'Termina con la oferta');
assert.equal(copyOf(freeSession, {...promoConfig, ordersAvailable:false}, freeState), null, 'Con los pagos caídos no se invita a pagar');
assert.equal(copyOf(freeSession, promoConfig, {...freeState, blocked:true}), null);
assert.equal(copyOf({...freeSession, accessBlocked:true}, promoConfig, freeState), null);
assert.equal(copyOf({...freeSession, accessUnavailable:true}, promoConfig, freeState), null);
assert.equal(copyOf(freeSession, promoConfig, {...freeState, unavailable:true}), null);
assert.equal(copyOf(freeSession, promoConfig, {...freeState, enabled:false}), null, 'Con la activación pausada no se invita a pagar');
assert.equal(copyOf(freeSession, promoConfig, {...freeState, eligible:false}), null, 'Sin universidad confirmada /app/plus/ no cobra: no se le ofrece');
assert.equal(copyOf(freeSession, promoConfig, {...freeState, orders:[{status:'payment_review'}]}), null, 'Un pago en revisión no recibe otra invitación a pagar');
assert.equal(copyOf(freeSession, promoConfig, {...freeState, orders:[{status:'quoted', paymentMethod:'flow'}]}), null, 'Un QR abierto se retoma en /app/plus/, no con otra oferta');
assert.equal(copyOf(freeSession, promoConfig, {...freeState, orders:[{status:'expired', paymentMethod:'flow'}]}), offer, 'Un QR vencido no impide volver a ofrecerla');
const saved = owner => ({getItem:() => dismissValue(owner, NOW - 1000)});
assert.equal(promoDismissed(saved('a'), 'a', NOW), true);
assert.equal(promoDismissed(saved('a'), 'b', NOW), false, 'La pausa de otra cuenta no oculta la oferta');
assert.equal(promoDismissed(saved('a'), 'a', NOW + 3 * 86400000), false, 'Vuelve a aparecer pasados los días de pausa');
assert.equal(promoDismissed({getItem:() => null}, 'a', NOW), false);
assert.equal(promoDismissed({getItem:() => '123'}, 'a', NOW), false, 'Un valor antiguo o ajeno no la oculta');
assert.equal(promoDismissed({getItem:() => { throw Error('blocked'); }}, 'a', NOW), false);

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

async function open(width, path, {session = freeSession, state = freeState, config = promoConfig, storage} = {}) {
  const context = await browser.newContext({viewport:{width, height:900}, serviceWorkers:'block'});
  const page = await context.newPage(), errors = [], calls = {state:0};
  // «Hoy» lee su propia API, que aquí responde {}: solo se ignora ese error conocido de CampuUpdates.
  page.on('pageerror', error => { if (!(String(error.stack).includes('CampuUpdates') && error.message.includes("reading 'enabled'"))) errors.push(error.message); });
  await page.clock.setFixedTime(NOW);
  if (storage) await context.addInitScript(([key, value]) => localStorage.setItem(key, value), storage);
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const p = url.pathname.replace(/\/$/, '');
    const json = data => route.fulfill({contentType:'application/json', body:JSON.stringify(data)});
    if (p === '/api/app/session') return json(session);
    if (p === '/api/app/plus/config') return json(config);
    if (p === '/api/app/plus/state') { calls.state++; return json(state); }
    return json({});
  });
  await page.goto(base + path);
  return {context, page, errors, calls};
}

const banner = page => page.locator('[data-plus-promo]');
const decided = (page, state) => page.locator(`[data-plus-promo][data-state="${state}"]`).waitFor({state:'attached', timeout:15000});
try {
  for (const width of [390, 1280]) {
    { const {context,page,errors}=await open(width,'/app/asistente/');await page.locator('.app-assistant-account').waitFor();assert.equal(await banner(page).count(),0,'El chat mantiene el foco en consultar');assert.equal(await page.locator('#app-pwa-banner').count(),0);assert.deepEqual(errors,[]);await context.close(); }
    for (const path of ['/app/novedades/', '/app/perfil/']) {
      const {context, page, errors} = await open(width, path);
      await banner(page).waitFor({state:'visible', timeout:15000});
      assert.match(await banner(page).innerText(), /S\/5 tu primer mes \(oferta hasta el 19 de diciembre\), luego S\/10 al mes\./, `${path} ${width}px: oferta con el precio del servidor`);
      assert.equal(/Pagas con Yape o Plin y no se renueva solo\./.test(await banner(page).innerText()), width > 700, 'En el celular el banner queda en el precio');
      const cta = page.getByRole('link', {name:'Quiero Plus por S/5'});
      assert.equal(await cta.getAttribute('href'), '/app/plus/');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${path} ${width}px sin desborde horizontal`);
      if (width >= 1024) assert.equal(await page.locator('[data-app-plan-card-btn] span').innerText(), 'Plus a S/5 el primer mes', 'La tarjeta de plan también muestra la oferta');
      assert.deepEqual(errors, []);
      await context.close();
    }

    {
      // Ocultarla la pausa unos días, también al recargar.
      const {context, page} = await open(width, '/app/novedades/');
      await banner(page).waitFor({state:'visible', timeout:15000});
      await page.getByRole('button', {name:'Ocultar la oferta por unos días'}).click();
      assert.equal(await banner(page).isVisible(), false);
      const saved = JSON.parse(await page.evaluate(key => localStorage.getItem(key), PROMO_DISMISS_KEY));
      assert.equal(saved.owner, freeSession.analyticsId, 'La pausa queda ligada a la cuenta');
      assert.ok(saved.until > NOW + 2 * 86400000 && saved.until <= NOW + 3 * 86400000, 'La pausa dura tres días');
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'app-content', 'El foco vuelve al contenido');
      await page.reload();
      await decided(page, 'dismissed');
      assert.equal(await banner(page).isVisible(), false, 'Sigue oculta al recargar');
      await context.close();
    }

    for (const [label, options] of [
      ['Plus', {session:{...freeSession, plan:'plus'}}],
      ['sin oferta para la cuenta', {state:{...freeState, firstMonthCents:1000}}],
      ['pago en revisión', {state:{...freeState, orders:[{status:'payment_review'}]}}],
      ['invitado', {session:{authenticated:false}}],
    ]) {
      const {context, page, errors, calls} = await open(width, '/app/novedades/', options);
      await decided(page, 'none');
      assert.equal(await banner(page).isVisible(), false, `${label}: sin oferta`);
      if (label === 'Plus' || label === 'invitado') assert.equal(calls.state, 0, `${label}: no consulta pagos`);
      if (width >= 1024 && label !== 'invitado') await page.locator('[data-app-plan-card-btn] span', {hasText:'Ver mi plan'}).waitFor({timeout:15000});
      assert.deepEqual(errors, []);
      await context.close();
    }

    {
      // Si activa Plus o cierra sesión con la página abierta, la oferta se retira sin recargar.
      const {context, page} = await open(width, '/app/perfil/');
      await decided(page, 'offer');
      await page.evaluate(session => window.dispatchEvent(new CustomEvent('campus:session-updated', {detail:{...session, plan:'plus'}})), freeSession);
      await decided(page, 'none');
      assert.equal(await banner(page).isVisible(), false);
      if (width >= 1024) assert.equal(await page.locator('[data-app-plan-card-btn] span').innerText(), 'Ver mi plan');
      await context.close();
    }

    {
      // Página abierta cuando termina la oferta: el banner se va solo.
      const context = await browser.newContext({viewport:{width, height:900}, serviceWorkers:'block'});
      const page = await context.newPage();
      await page.clock.install({time:Date.parse(PROMO_END) - 20000});
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== base) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        const p = url.pathname.replace(/\/$/, ''), json = data => route.fulfill({contentType:'application/json', body:JSON.stringify(data)});
        return json(p === '/api/app/session' ? freeSession : p === '/api/app/plus/config' ? promoConfig : p === '/api/app/plus/state' ? freeState : {});
      });
      await page.goto(base + '/app/perfil/');
      await decided(page, 'offer');
      await page.clock.runFor(25000);
      await decided(page, 'none');
      assert.equal(await banner(page).isVisible(), false, 'Se retira al terminar la oferta');
      await context.close();
    }

    {
      // En /app/plus/ la oferta ya está en pantalla: no se repite arriba.
      const {context, page} = await open(width, '/app/plus/');
      await page.locator('[data-plus-view=ready]').waitFor({state:'visible', timeout:15000});
      assert.equal(await banner(page).count(), 0);
      await context.close();
    }
  }
  console.log('Oferta de Plus en la app: banner, tarjeta de plan, pausa de tres días y cuentas sin oferta pasan.');
} finally {
  await browser.close();
  server.close();
}
