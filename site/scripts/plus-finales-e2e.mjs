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
const LAST_MINUTE = Date.parse('2026-12-20T04:59:59.000Z'), OVER = Date.parse(PROMO_END);

const bundled = await build({ entryPoints: [fileURLToPath(new URL('../src/scripts/plus-pricing.ts', import.meta.url))], bundle: true, format: 'esm', platform: 'node', write: false });
const { priceCopy } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
const promoConfig = { enabled: true, ordersAvailable: true, monthlyPriceCents: 1000, firstMonthCents: 500, promo: { name: 'precio-finales-2026', endsAt: PROMO_END } };
const regularConfig = { enabled: true, ordersAvailable: true, monthlyPriceCents: 1000, firstMonthCents: 1000 };
assert.equal(priceCopy(promoConfig, LAST_MINUTE), 'S/5 tu primer mes (oferta hasta el 19 de diciembre), luego S/10 al mes');
assert.equal(priceCopy(promoConfig, OVER), null, 'Una respuesta en caché no estira la oferta');
assert.equal(priceCopy(regularConfig, LAST_MINUTE), null);
assert.equal(priceCopy({ enabled: true, ordersAvailable: true }, LAST_MINUTE), null, 'Un servidor sin precio deja el texto de S/10');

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
  }
  console.log('Precio de finales: home y Mi suscripción antes y después del 19 de diciembre');
} finally { await browser.close(); server.close(); }
