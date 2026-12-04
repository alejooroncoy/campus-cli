import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
// Precio de finales: el primer mes a S/5 hasta el sábado 19 de diciembre (fin del día en Lima) y S/10 después.
// Fija el reloj del navegador a cada lado del corte. Sirve el sitio ya construido.
const PROMO_END = '2026-12-20T05:00:00.000Z';
const promoText = 'S/5 tu primer mes (oferta hasta el 19 de diciembre), luego S/10 al mes';
const LAST_MINUTE = Date.parse('2026-12-20T04:59:59.000Z'), OVER = Date.parse(PROMO_END);

const bundled = await build({ entryPoints: [fileURLToPath(new URL('../src/scripts/plus-pricing.ts', import.meta.url))], bundle: true, format: 'esm', platform: 'node', write: false });
const { priceCopy, showPlusPrice } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
const promoConfig = { enabled: true, ordersAvailable: true, monthlyPriceCents: 1000, firstMonthCents: 500, promo: { name: 'precio-finales-2026', endsAt: PROMO_END } };
const regularConfig = { enabled: true, ordersAvailable: true, monthlyPriceCents: 1000, firstMonthCents: 1000 };
assert.equal(priceCopy(promoConfig, LAST_MINUTE), 'S/5 tu primer mes (oferta hasta el 19 de diciembre), luego S/10 al mes');
assert.equal(priceCopy(promoConfig, OVER), null, 'Una respuesta en caché no estira la oferta');
assert.equal(priceCopy(regularConfig, LAST_MINUTE), null);
assert.equal(priceCopy({ enabled: true, ordersAvailable: true }, LAST_MINUTE), null, 'Un servidor sin precio deja el texto de S/10');
assert.equal(priceCopy({ ...promoConfig, firstMonthCents: 750 }, LAST_MINUTE), 'S/7.50 tu primer mes (oferta hasta el 19 de diciembre), luego S/10 al mes');
assert.equal(priceCopy({ ...promoConfig, firstMonthCents: 0 }, LAST_MINUTE), null, 'Nunca anuncia un primer mes gratis');
{
  // setTimeout no admite más de 2^31-1 ms: con la oferta a más de 24 días no se programa (antes se disparaba en bucle).
  const realTimeout = globalThis.setTimeout; let scheduled = 0;
  globalThis.setTimeout = () => { scheduled++; return 0; };
  const node = { dataset: {}, textContent: 'S/10 al mes' }, page = { isConnected: true, querySelectorAll: () => [node] };
  showPlusPrice(page, promoConfig, true, Date.parse('2026-11-01T00:00:00.000Z'));
  assert.equal(scheduled, 0, 'Sin temporizador para una oferta a más de 24 días');
  assert.equal(node.textContent, promoText);
  showPlusPrice(page, promoConfig, true, LAST_MINUTE);
  assert.equal(scheduled, 1, 'Dentro del límite sí se programa la vuelta a S/10');
  globalThis.setTimeout = realTimeout;
}

const root = fileURLToPath(new URL('../dist', import.meta.url));
const server = createServer(async (req, res) => {
  try {
    let file = path.join(root, new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(root)) throw Error();
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }[path.extname(file)] ?? 'application/octet-stream';
    res.writeHead(200, { 'content-type': type }); res.end(await readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
    for (const [label, now, config] of [['promo', LAST_MINUTE, promoConfig], ['regular', OVER, regularConfig]]) {
      const context = await browser.newContext({ viewport, serviceWorkers: 'block' }), page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.clock.setFixedTime(now);
      await page.route('**/api/app/session**', route => route.fulfill({ json: { authenticated: false } }));
      await page.route('**/api/app/plus/config', route => route.fulfill({ json: config }));
      await page.route('**/api/**', route => route.request().url().includes('/api/app/plus/config') || route.request().url().includes('/api/app/session') ? route.fallback() : route.fulfill({ json: {} }));

      await page.goto(base + '/');
      const plus = page.locator('[data-plan-column="plus"]'), promo = page.locator('#planes .plus-promo');
      await plus.waitFor();
      if (label === 'promo') {
        await promo.waitFor();
        assert.match(await promo.innerText(), /FINALES[\s\S]*50% de descuento en tu primer mes de Plus/i);
        assert.match(await plus.innerText(), /S\/10[\s\S]*S\/5[\s\S]*tu primer mes, luego S\/10/);
        assert.equal(await page.getByRole('link', { name: 'Quiero Plus por S/5' }).getAttribute('href'), '/app/plus/');
        assert.equal(await page.getByRole('link', { name: 'Quiero Campus Plus' }).count(), 0);
      } else {
        assert.equal(await promo.isVisible(), false, 'La franja desaparece al terminar la oferta');
        assert.match(await plus.innerText(), /S\/10[\s\S]*al mes/);
        assert.doesNotMatch(await plus.innerText(), /S\/5/);
        assert.equal(await page.getByRole('link', { name: 'Quiero Campus Plus' }).getAttribute('href'), '/app/plus/');
        assert.equal(await page.getByRole('link', { name: 'Quiero Plus por S/5' }).count(), 0);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${label} ${viewport.width}px sin desborde horizontal`);

      await page.goto(base + '/app/plus/');
      await page.locator('[data-plus-view=guest]:visible').waitFor({ timeout: 15000 });
      const expected = label === 'promo' ? 'S/5 tu primer mes (oferta hasta el 19 de diciembre), luego S/10 al mes' : 'S/10 al mes';
      for (const text of await page.locator('[data-plus-price]').allTextContents()) assert.equal(text, expected, `${label}: precio en Mi suscripción`);
      assert.deepEqual(errors, []);
      await context.close();
    }
    {
      // Página abierta al pasar el corte: vuelve sola a S/10 sin recargar.
      const context = await browser.newContext({ viewport, serviceWorkers: 'block' }), page = await context.newPage();
      await page.clock.install({ time: LAST_MINUTE - 30000 });
      await page.route('**/api/app/session**', route => route.fulfill({ json: { authenticated: false } }));
      await page.route('**/api/app/plus/config', route => route.fulfill({ json: promoConfig }));
      await page.route('**/api/**', route => /\/api\/app\/(session|plus\/config)/.test(route.request().url()) ? route.fallback() : route.fulfill({ json: {} }));
      await page.goto(base + '/app/plus/');
      await page.locator('[data-plus-view=guest]:visible').waitFor({ timeout: 15000 });
      assert.equal(await page.locator('[data-plus-price]').first().textContent(), promoText);
      await page.clock.runFor(60000);
      for (const text of await page.locator('[data-plus-price]').allTextContents()) assert.equal(text, 'S/10 al mes', 'La oferta vence en la página abierta');
      await context.close();
    }
    {
      // Un QR de la oferta sin terminar: la vista de Flow muestra S/5 por 30 días y la renovación a S/10.
      const context = await browser.newContext({ viewport, serviceWorkers: 'block' }), page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.clock.setFixedTime(LAST_MINUTE);
      const order = { id: '11111111-1111-4111-8111-111111111111', accountId: 1, kind: 'activation', cohort: 'founder', status: 'quoted', amountCents: 500, renewalCents: 1000, expiresAt: new Date(LAST_MINUTE + 600000).toISOString(), createdAt: new Date(LAST_MINUTE - 60000).toISOString(), activeUntil: null, note: '', paymentMethod: 'flow' };
      await page.route('**/api/app/session**', route => route.fulfill({ json: { authenticated: true, email: 'estudiante@example.test', plan: 'free', aiReady: true, universityConfirmed: true, profesAvailable: true, analyticsId: 'campus:fixture' } }));
      await page.route('**/api/app/plus/config', route => route.fulfill({ json: promoConfig }));
      await page.route('**/api/app/plus/state', route => route.fulfill({ json: { orders: [order], subscription: null, firstMonthCents: 500, subscriptionState: 'none', renewableFrom: null, currentPlan: 'free', enabled: true, eligible: true, flowAvailable: true, admin: false, blocked: false, unavailable: false } }));
      await page.route('**/api/**', route => /\/api\/app\/(session|plus\/(config|state))/.test(route.request().url()) ? route.fallback() : route.fulfill({ json: {} }));
      await page.goto(base + '/app/plus/');
      const flow = page.locator('[data-plus-view=flow]:visible');
      await flow.waitFor({ timeout: 15000 });
      assert.equal(await flow.locator('[data-plus-flow-amount]').innerText(), 'S/5');
      assert.equal(await flow.locator('[data-plus-flow-renewal]').innerText(), 'Luego S/10 por mes, solo si renuevas.');
      assert.deepEqual(errors, []);
      await context.close();
    }
    // Quien ya tuvo un mes pagado renueva a S/10: la oferta del primer mes no le aplica aunque siga vigente.
    for (const [label, subscription, firstMonthCents, expected] of [
      ['renovación', { cohort: 'standard', renewalCents: 1000, activeUntil: new Date(LAST_MINUTE - 3 * 86400000).toISOString() }, 1000, 'S/10 al mes'],
      ['prueba de QA', { cohort: 'founder', renewalCents: 1000, activeUntil: new Date(LAST_MINUTE - 86400000).toISOString(), isTest: true }, 500, promoText],
      ['nunca pagó', null, 500, promoText],
      ['servidor sin firstMonthCents', null, undefined, 'S/10 al mes'],
    ]) {
      const context = await browser.newContext({ viewport, serviceWorkers: 'block' }), page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.clock.setFixedTime(LAST_MINUTE);
      await page.route('**/api/app/session**', route => route.fulfill({ json: { authenticated: true, email: 'estudiante@example.test', plan: 'free', aiReady: true, universityConfirmed: true, profesAvailable: true, analyticsId: 'campus:fixture' } }));
      await page.route('**/api/app/plus/config', route => route.fulfill({ json: promoConfig }));
      await page.route('**/api/app/plus/state', route => route.fulfill({ json: { orders: [], subscription, firstMonthCents, subscriptionState: subscription ? 'expired' : 'none', renewableFrom: null, currentPlan: 'free', enabled: true, eligible: true, flowAvailable: true, admin: false, blocked: false, unavailable: false } }));
      await page.route('**/api/**', route => /\/api\/app\/(session|plus\/(config|state))/.test(route.request().url()) ? route.fallback() : route.fulfill({ json: {} }));
      await page.goto(base + '/app/plus/');
      await page.locator('[data-plus-view=ready]:visible').waitFor({ timeout: 15000 });
      for (const text of await page.locator('[data-plus-price]').allTextContents()) assert.equal(text, expected, `${label}: precio en Mi suscripción`);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  console.log('Precio de finales: home y Mi suscripción antes y después del 19 de diciembre');
} finally { await browser.close(); server.close(); }
