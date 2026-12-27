// La barra del horario de verano y su medición, contra el sitio ya construido (`npm run build`).
// Se sirve con la CSP de producción (vercel.json) para comprobar que los scripts cargan de verdad.
import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const root = resolve('dist');
const vercel = JSON.parse(await readFile(resolve('vercel.json'), 'utf8'));
const csp = vercel.headers.flatMap(h => h.headers).find(h => h.key.toLowerCase() === 'content-security-policy')?.value;
assert.ok(csp, 'vercel.json debe declarar la CSP');
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png'};
const server = createServer(async (req, res) => {
  try {
    let path = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    if (path !== root && !path.startsWith(root + '/')) throw Error();
    if ((await stat(path)).isDirectory()) path = resolve(path, 'index.html');
    // upgrade-insecure-requests rompería http://127.0.0.1; el resto de la política queda igual.
    res.writeHead(200, {'content-type': types[extname(path)] ?? 'application/octet-stream', 'content-security-policy': csp.replace(/upgrade-insecure-requests;?/, '')});
    res.end(await readFile(path));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({headless: true});
const medidos = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('campus-analytics-debug') ?? '[]')
  .filter(e => e.event.startsWith('campus_verano_s')).map(({event, properties: p}) => [event, p.verano_program, p.schedule_source ?? null, p.page]));

try {
  for (const [ruta, programa, viewport] of [
    ['/upc/verano-2027/', 'pregrado', {width: 390, height: 844}],
    ['/upc/verano-2027/derecho/', 'pregrado', {width: 390, height: 844}],
    ['/upc/verano-2027/epe/', 'epe', {width: 1280, height: 900}],
  ]) {
    const context = await browser.newContext({viewport, serviceWorkers: 'block'});
    const page = await context.newPage();
    const errores = [];
    page.on('pageerror', e => errores.push(e.message));
    page.on('console', m => { if (/Content Security Policy/.test(m.text()) && /script/.test(m.text())) errores.push(m.text()); });
    await page.route(url => !url.href.startsWith(base), route => route.abort());
    await page.route('**/api/matricula/sesion/', route => route.fulfill({json: {authenticated: true}}));
    await page.route('**/api/matricula/horarios/guardar/', route => route.fulfill({json: {token: 'prueba'}}));
    await page.goto(base + ruta);
    const barra = page.locator('[data-horario-barra]');
    assert.equal(await barra.isVisible(), false, `${ruta}: sin secciones no hay barra`);

    const primero = page.locator('[data-curso]').first();
    await primero.locator('summary').first().click();
    await primero.locator('[data-agregar]').first().click();
    await barra.waitFor({state: 'visible'});
    assert.match(await barra.innerText(), /1 sección en tu horario\s+Guardar mi horario/);
    // WhatsApp no puede tapar el botón.
    const [b, w] = await Promise.all([barra.boundingBox(), page.locator('.whatsapp-support').boundingBox()]);
    if (w) assert.ok(w.y + w.height <= b.y || w.x >= b.x + b.width || w.x + w.width <= b.x, `${ruta}: WhatsApp tapa la barra`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${ruta}: sin desborde`);

    await barra.locator('button').click();
    assert.equal(await page.locator('dialog[data-horario]').evaluate(d => d.open), true, 'La barra abre el horario');
    await page.locator('[data-horario-cuenta]').first().click();
    await page.locator('[data-horario-cuenta-estado]', {hasText: 'Listo'}).first().waitFor();
    assert.equal(await page.locator('[data-horario-barra-boton]').textContent(), 'Ver mi horario', 'Guardado: ya no lo pide');
    assert.deepEqual(await medidos(page), [
      ['campus_verano_section_added', programa, null, 'verano'],
      ['campus_verano_schedule_opened', programa, 'bar', 'verano'],
      ['campus_verano_schedule_save_clicked', programa, null, 'verano'],
    ], `${ruta}: medición`);

    await page.reload();
    assert.equal(await page.locator('[data-horario-barra-boton]').textContent(), 'Ver mi horario', 'Tras recargar sigue guardado');
    await page.locator('[data-horario-barra-boton]').click();
    await page.locator('[data-horario-vaciar]').click();
    await page.locator('[data-horario-cerrar]').click();
    await barra.waitFor({state: 'hidden'});
    assert.deepEqual(errores, [], ruta);
    await context.close();
  }
  console.log('verano-horario-e2e: barra y medición OK');
} finally {
  await browser.close();
  server.close();
}
