// Banner de reserva en las páginas de verano: las tres variantes del ángulo y el destino del botón.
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
const ganchos = {
  control: ['«Esto entra en el parcial». ¿Lo escuchaste?', '¿Qué dijo el profe que entra en el parcial?'],
  materiales: ['Deja de buscar qué subirle a tu IA.', 'Explícame lo que toca esta semana.'],
  entregas: ['¿Qué tienes que entregar esta semana?', '¿Qué me falta entregar?'],
};
try {
  for (const [ruta, programa] of [['/upc/verano-2027/', 'pregrado'], ['/upc/verano-2027/epe/', 'epe']]) {
    for (const [variante, [texto, pregunta]] of Object.entries(ganchos)) {
      const context = await browser.newContext({viewport:{width:390, height:844}, serviceWorkers:'block'});
      const page = await context.newPage(), errores = [];
      page.on('pageerror', error => errores.push(error.message));
      await page.route(url => !url.href.startsWith(base), route => route.abort());
      await page.goto(`${base}${ruta}?variante=${variante}`);
      const titulo = page.locator('[data-reserva-gancho]');
      await titulo.scrollIntoViewIfNeeded();
      await page.waitForFunction(esperado => document.querySelector('[data-reserva-gancho]')?.textContent?.trim() === esperado, texto);
      assert.equal((await page.locator('[data-reserva-pregunta]').textContent()).trim(), pregunta);
      assert.match(await page.locator('[data-reserva-boton]').getAttribute('href'), new RegExp(`^/app/plus/\\?reservar=${programa}&`));
      assert.deepEqual(errores, []);
      await context.close();
    }
  }
  console.log('verano-banner-e2e: 3 ángulos en Pregrado y EPE, OK');
} finally {
  await browser.close();
  server.close();
}
