// Prueba de punta a punta de las páginas de verano 2027 (Pregrado y EPE).
// Corre contra el sitio ya construido (`npm run build`). Ninguna petición sale a internet.
// Comprueba que EPE (Banner 202705) tiene su propia página, que su horario se guarda aparte del de
// Pregrado (algunos NRC se repiten entre ambos) y que el regreso del login cae en la página correcta.
import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const root = resolve('dist');
const data = JSON.parse(await readFile(resolve('src/data/upc-verano-2027.json'), 'utf8'));
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png'};
const server = createServer(async (req, res) => {
  try {
    let path = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    if (path !== root && !path.startsWith(root + '/')) throw Error();
    if ((await stat(path)).isDirectory()) path = resolve(path, 'index.html');
    res.writeHead(200, {'content-type': types[extname(path)] ?? 'application/octet-stream'});
    res.end(await readFile(path));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({headless: true});

let checks = 0;
const check = (ok, message) => { assert.ok(ok, message); checks++; };
const epeCursos = Object.keys(data.epe.cursos).length;
const nrcsPregrado = new Set(Object.values(data.cursos).flatMap(c => c.sections.map(s => s.crn)));
const compartido = Object.values(data.epe.cursos).flatMap(c => c.sections).find(s => nrcsPregrado.has(s.crn));

const abrir = async (context, ruta) => {
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  await page.route(url => !url.href.startsWith(base), route => route.abort());
  await page.goto(base + ruta);
  await page.waitForLoadState('load');
  return {page, errores};
};
const clavesVerano = page => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('campus-verano-2027')).sort());
const guardadas = (page, clave) => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? '[]').map(e => e.crn), clave);

try {
  const context = await browser.newContext({viewport: {width: 1280, height: 900}, serviceWorkers: 'block'});

  // 1. La página EPE existe y muestra todo el ciclo 202705.
  const epe = await abrir(context, '/upc/verano-2027/epe/');
  check(/EPE/.test(await epe.page.locator('h1').innerText()), 'El título de la página EPE debe nombrar EPE.');
  const total = await epe.page.locator('[data-total]').innerText();
  check(total.includes(`${epeCursos} cursos`) && total.includes(`${data.epe.secciones} secciones`), `El total debe ser ${epeCursos} cursos y ${data.epe.secciones} secciones (salió «${total}»).`);
  check(await epe.page.locator('[data-seccion]').count() === data.epe.secciones, 'Deben pintarse todas las secciones EPE.');
  check(await epe.page.locator('[data-seccion]').evaluateAll(l => l.every(li => li.dataset.codigo?.startsWith('1F'))), 'Todos los cursos EPE deben ser códigos 1F.');
  check(await epe.page.locator('input[name="carrera"]').count() === 0, 'EPE no tiene mallas: no debe haber filtro por carrera.');
  check(await epe.page.locator('a[href="/upc/verano-2027/"]').count() > 0, 'La página EPE debe enlazar a la de Pregrado.');
  const avisos = epe.page.locator('.v-avisos');
  check(/clases remotas/.test(await avisos.locator('summary').innerText()), 'El título de los avisos debe decir que las clases son remotas, aunque estén plegados.');
  const aviso = epe.page.locator('.v-franja-modalidad');
  check(!(await aviso.isVisible()), 'Los avisos empiezan plegados.');
  await avisos.locator('summary').click();
  check(await aviso.isVisible(), 'EPE debe mostrar el aviso público de modalidad.');
  check(/Verano 2027: clases remotas/.test(await aviso.innerText()), 'El aviso debe indicar el dictado remoto.');

  // 2. Filtros: modalidad, día y búsqueda por NRC cambian el total y la búsqueda encuentra el curso.
  await epe.page.locator('input[name="mod"][value="grabado"]').evaluate(i => i.click());
  await epe.page.waitForTimeout(150);
  const soloGrabado = await epe.page.locator('[data-total]').innerText();
  check(soloGrabado !== total, 'Filtrar por «Asíncrono» debe reducir el total.');
  const grabadas = await epe.page.locator('[data-seccion]:visible').evaluateAll(l => l.every(li => li.dataset.mod === 'grabado'));
  check(grabadas, 'Con el filtro asíncrono solo deben verse secciones asíncronas.');
  await epe.page.locator('[data-limpiar]').first().evaluate(b => b.click());
  await epe.page.waitForTimeout(150);
  check((await epe.page.locator('[data-total]').innerText()) === total, 'Limpiar filtros debe devolver el total completo.');
  const muestra = Object.values(data.epe.cursos)[0];
  await epe.page.locator('input[name="q"]').fill(muestra.code);
  await epe.page.waitForTimeout(150);
  check(await epe.page.locator('[data-curso]:visible').count() >= 1, 'Buscar por código EPE debe encontrar el curso.');
  await epe.page.locator('input[name="q"]').fill('');
  await epe.page.waitForTimeout(150);

  // 3. Agregar una sección guarda con la clave de EPE y no toca la de Pregrado.
  const primera = epe.page.locator('[data-seccion]').first();
  const crnEpe = await primera.getAttribute('data-crn');
  await epe.page.locator('[data-curso]').first().evaluate(d => { d.open = true; });
  await primera.locator('[data-agregar]').click();
  await epe.page.waitForTimeout(150);
  check(await epe.page.locator('[data-horario-n]').first().innerText() === '1', 'El contador del horario EPE debe pasar a 1.');
  check(JSON.stringify(await clavesVerano(epe.page)) === JSON.stringify(['campus-verano-2027-epe-horario']), `Solo debe existir la clave EPE (hay: ${await clavesVerano(epe.page)}).`);
  check((await guardadas(epe.page, 'campus-verano-2027-epe-horario')).join() === crnEpe, 'La sección agregada debe quedar en el horario EPE.');
  check(epe.errores.length === 0, `Sin errores de JavaScript en EPE (hubo: ${epe.errores.join(' | ')}).`);

  // 4. Pregrado arranca con su horario vacío aunque EPE ya tenga una sección, y los NRC repetidos no se mezclan.
  const pre = await abrir(context, '/upc/verano-2027/');
  check(await pre.page.locator('[data-horario-n]').first().innerText() === '0', 'El horario de Pregrado no debe heredar secciones de EPE.');
  check(await pre.page.locator('a[href="/upc/verano-2027/epe/"]').count() > 0, 'La página de Pregrado debe enlazar a la de EPE.');
  check(await pre.page.locator('[data-seccion]').count() === data.secciones, 'Pregrado debe seguir mostrando todas sus secciones.');
  check(await pre.page.locator('[data-seccion]').evaluateAll(l => l.every(li => !li.dataset.codigo?.startsWith('1F'))), 'Pregrado no debe incluir cursos EPE.');
  if (compartido) {
    const mismo = pre.page.locator(`[data-seccion][data-crn="${compartido.crn}"]`).first();
    await pre.page.locator('[data-curso]', {has: mismo}).first().evaluate(d => { d.open = true; });
    await mismo.locator('[data-agregar]').click();
    await pre.page.waitForTimeout(150);
    check((await guardadas(pre.page, 'campus-verano-2027-horario')).join() === compartido.crn, 'Un NRC repetido en Pregrado queda en su propio horario.');
    check((await guardadas(pre.page, 'campus-verano-2027-epe-horario')).join() === crnEpe, 'Agregar en Pregrado no debe cambiar el horario EPE.');
  }
  check(pre.errores.length === 0, `Sin errores de JavaScript en Pregrado (hubo: ${pre.errores.join(' | ')}).`);

  // 5. El horario EPE sobrevive a una recarga.
  await epe.page.reload();
  await epe.page.waitForLoadState('load');
  check(await epe.page.locator('[data-horario-n]').first().innerText() === '1', 'El horario EPE debe seguir ahí tras recargar.');

  // 6a. En producción Vercel manda antes que el HTML estático: una redirección de /matricula/ en
  // vercel.json anularía el regreso a EPE (este servidor de prueba no la aplica).
  const vercel = JSON.parse(await readFile(resolve('vercel.json'), 'utf8'));
  check(!(vercel.redirects ?? []).some(r => /^\/upc\/verano-2027\/matricula\/?$/.test(r.source)), 'vercel.json no debe redirigir /upc/verano-2027/matricula/: anularía el regreso del login a EPE.');

  // 6. Regreso del login: con un guardado EPE pendiente cae en EPE; sin él, en Pregrado.
  const retorno = await abrir(await browser.newContext({serviceWorkers: 'block'}), '/upc/verano-2027/matricula/');
  await retorno.page.waitForURL(/\/upc\/verano-2027\/$/);
  check(new URL(retorno.page.url()).pathname === '/upc/verano-2027/', 'Sin guardado EPE pendiente, /matricula/ vuelve a la página de Pregrado.');
  await retorno.page.evaluate(() => localStorage.setItem('campus-verano-2027-epe-guardar', '1'));
  await retorno.page.goto(base + '/upc/verano-2027/matricula/');
  await retorno.page.waitForURL(/\/upc\/verano-2027\/epe\/$/);
  check(new URL(retorno.page.url()).pathname === '/upc/verano-2027/epe/', 'Con guardado EPE pendiente, /matricula/ vuelve a la página EPE.');

  // 7. En celular la página EPE se ve sin desbordar el ancho.
  const cel = await abrir(await browser.newContext({viewport: {width: 390, height: 844}, serviceWorkers: 'block'}), '/upc/verano-2027/epe/');
  check(await cel.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'En celular no debe haber desbordamiento horizontal.');

  console.log(`verano-epe-e2e: ${checks} comprobaciones OK`);
} finally {
  await browser.close();
  server.close();
}
