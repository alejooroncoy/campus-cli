// Banner de verano: variantes, orden móvil y medición de la vista y del clic.
// Corre contra el sitio construido (`npm run build`). Ninguna petición sale a internet.
import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const root = resolve('dist');
const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.webp':'image/webp', '.png':'image/png'};
const server = createServer(async (req, res) => {
  try {
    let path = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    if (path !== root && !path.startsWith(root + '/')) throw Error();
    if ((await stat(path)).isDirectory()) path = resolve(path, 'index.html');
    res.writeHead(200, {'content-type':types[extname(path)] ?? 'application/octet-stream'});
    res.end(await readFile(path));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({headless:true});
const eventosBoton = () => JSON.parse(sessionStorage.getItem('campus-analytics-debug') ?? '[]')
  .filter(item => item.properties.location === 'verano_banner');
try {
  for (const [ruta, programa] of [['/upc/verano-2027/', 'pregrado'], ['/upc/verano-2027/epe/', 'epe']]) {
    for (const {width, cents} of [{width:320,cents:1500},{width:390,cents:1500},{width:1280,cents:1500},{width:320}]) {
      const context = await browser.newContext({viewport:{width,height:844}, serviceWorkers:'block'});
      const page = await context.newPage(), errores = [];
      page.on('pageerror', error => errores.push(error.message));
      await page.route(url => !url.href.startsWith(base), route => route.abort());
      const configPath = '/api/app/plus/config/';
      await page.route(base + configPath, route => cents === undefined
        ? route.fulfill({ status: 503 })
        : route.fulfill({ json: { enabled: true, firstMonthCents: cents, monthlyPriceCents: 1500 } }));
      const configResponse = page.waitForResponse(base + configPath);
      await page.goto(`${base}${ruta}`);
      await configResponse;
      const precio = page.locator('[data-reserva-precio]');
      if (cents === undefined) {
        assert.ok(await precio.getByText('Precio al continuar').isVisible());
        assert.equal(await precio.locator('strong:visible').count(), 0);
      } else {
        const monto = precio.locator('strong:visible');
        await monto.waitFor();
        assert.equal(await precio.locator('[data-reserva-precio-vigente]').textContent(), `S/${cents / 100} al mes`);
      }
      const boton = page.locator('[data-reserva-boton]');
      assert.equal(await boton.innerText(), 'Comprar Plus');
      assert.match(await page.locator('[data-reserva-gancho]').innerText(), /minuto exacto.*parcial/);
      assert.equal(await page.locator('.v-demo strong').innerText(), '47:12');
      assert.equal(await page.locator('[data-reserva] a, [data-reserva] button').count(), 1);
      assert.match(await page.locator('[data-reserva-boton]').getAttribute('href'), /^\/app\/plus\/\?utm_source=/);
      const layout = await boton.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const priceElement = document.querySelector('[data-reserva-precio]');
        const price = priceElement.getBoundingClientRect();
        const example = document.querySelector('.v-demo').getBoundingClientRect();
        return { height:bounds.height, fits:bounds.right <= innerWidth,
          priceFits:priceElement.scrollWidth <= priceElement.clientWidth + 1,
          nextToPrice:bounds.left >= price.right && bounds.top < price.bottom, beforeExample:bounds.bottom <= example.top };
      });
      assert.ok(layout.height >= 48 && layout.fits && layout.priceFits, JSON.stringify(layout));
      if (width < 861) assert.ok(layout.nextToPrice && layout.beforeExample, JSON.stringify(layout));

      if (width === 390) {
        // Diez píxeles del botón no cuentan como una vista, aunque se deje ahí.
        await boton.evaluate(element => window.scrollBy({top:element.getBoundingClientRect().top - innerHeight + 10, behavior:'instant'}));
        await page.waitForTimeout(1000);
        assert.deepEqual(await page.evaluate(eventosBoton), []);
        await boton.scrollIntoViewIfNeeded();
        await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('campus-analytics-debug') ?? '[]')
          .some(item => item.event === 'campus_cta_viewed' && item.properties.location === 'verano_banner'));
      }

      // Keep the current document to check event order and deduplication after a real click.
      await boton.evaluate(element => element.addEventListener('click', event => event.preventDefault(), {once:true}));
      await boton.click();
      assert.deepEqual((await page.evaluate(eventosBoton)).map(({event, properties}) => [
        event, properties.verano_program, properties.target,
      ]), [
        ['campus_cta_viewed', programa, 'plus'],
        ['campus_cta_clicked', programa, 'plus'],
      ]);
      assert.deepEqual(errores, []);
      await context.close();
    }
  }
  console.log('verano-banner-e2e: precio, diseño móvil y vista → clic en Pregrado y EPE, OK');
} finally {
  await browser.close();
  server.close();
}
