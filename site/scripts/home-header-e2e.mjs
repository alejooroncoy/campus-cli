// Prueba de punta a punta del header de la home, en computadora y en celular.
// Corre contra el sitio ya construido (`npm run build`) y deja capturas en .test-results/home-header/
// para mirarlas a ojo. Cada comprobación dice en español qué se espera.
import {createServer} from 'node:http';
import {readFile, stat, mkdir} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const root = resolve('dist');
const shots = resolve('.test-results/home-header');
await mkdir(shots, {recursive: true});
const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.json':'application/json', '.webp':'image/webp', '.png':'image/png', '.webm':'video/webm', '.mov':'video/quicktime', '.woff2':'font/woff2'};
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

/** Estado del header tal como lo ve el visitante. */
const header = page => page.evaluate(() => {
  const h = document.querySelector('.site-header');
  const r = h.getBoundingClientRect();
  const title = document.querySelector('.hv-hero h1')?.getBoundingClientRect();
  return {compact: h.classList.contains('is-scrolled'), top: r.top, bottom: r.bottom, width: r.width,
    visible: r.bottom > 0 && getComputedStyle(h).visibility !== 'hidden', titleTop: title ? title.top : null};
});
/** Espera a que termine la animación del header (0,42 s en styles.css). */
const settle = page => page.waitForTimeout(600);

let checks = 0;
const check = (ok, message) => { assert.ok(ok, message); checks++; };

try {
  for (const [label, viewport] of [['computadora', {width: 1440, height: 900}], ['celular', {width: 390, height: 844}]]) {
    const context = await browser.newContext({viewport, serviceWorkers: 'block', reducedMotion: 'reduce'});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    // Nada sale a internet: analítica, fuentes externas y videos remotos se cortan.
    await page.route(url => !url.href.startsWith(base), route => route.abort());

    // 1. Al abrir la home, arriba de todo: header completo y sin tapar el título.
    await page.goto(base + '/');
    await settle(page);
    let h = await header(page);
    check(!h.compact, `[${label}] Arriba de la página el header debe verse completo, no como píldora.`);
    check(h.titleTop === null || h.bottom <= h.titleTop, `[${label}] El header no debe tapar el título de la portada (header termina en ${Math.round(h.bottom)} px, título empieza en ${Math.round(h.titleTop)} px).`);
    await page.screenshot({path: `${shots}/${label}-1-arriba.png`});

    check(await page.locator('.unis__label').innerText() === 'Tu universidad también, si usa Blackboard.', `[${label}] La cobertura incluye nuevas universidades Blackboard.`);
    check(await page.locator('.unis').evaluate(node => { const r = node.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), `[${label}] La fila de universidades cabe en la pantalla.`);

    // 2. Al bajar con la rueda: se vuelve píldora, queda pegado arriba y entra en la pantalla.
    await page.mouse.wheel(0, 1200);
    await settle(page);
    h = await header(page);
    check(h.compact, `[${label}] Al bajar, el header debe pasar a la píldora compacta.`);
    check(h.visible && h.top >= 0 && h.top <= 16, `[${label}] La píldora debe quedar pegada arriba y visible (top ${Math.round(h.top)} px).`);
    check(h.width <= Math.min(860, viewport.width - 24) + 1, `[${label}] La píldora no debe ser más ancha que 860 px ni salirse de la pantalla (mide ${Math.round(h.width)} px).`);
    await page.screenshot({path: `${shots}/${label}-2-bajando.png`});

    // 3. Al volver arriba: regresa al header completo.
    await page.mouse.wheel(0, -5000);
    await settle(page);
    h = await header(page);
    check(!h.compact, `[${label}] Al volver arriba, el header debe volver a verse completo.`);

    // 4. Un salto de golpe a una sección (como un enlace del menú): la píldora aparece sin tener que mover la rueda.
    await page.evaluate(() => document.querySelector('#planes').scrollIntoView({behavior: 'instant'}));
    await settle(page);
    h = await header(page);
    check(h.compact && h.visible, `[${label}] Tras saltar a «Precios», el header debe estar compacto y visible.`);

    // 5. Entrar directo con un enlace a una sección (/#planes): ya sale compacto.
    await page.goto(base + '/#planes');
    await settle(page);
    h = await header(page);
    check(h.compact && h.visible, `[${label}] Al entrar por /#planes, el header debe salir compacto y visible.`);
    await page.screenshot({path: `${shots}/${label}-3-planes.png`});

    // 6. En celular, el menú se abre y muestra sus enlaces.
    if (label === 'celular') {
      await page.locator('.site-menu summary').click();
      check(await page.locator('.site-menu').evaluate(m => m.open), '[celular] El botón de menú debe abrir el menú.');
      check(await page.locator('.site-menu__panel a').first().isVisible(), '[celular] Con el menú abierto deben verse sus enlaces.');
      await page.screenshot({path: `${shots}/${label}-4-menu.png`});
      await page.locator('.site-menu summary').click();
    }

    await page.locator('.unis').evaluate(node => node.scrollIntoView({block: 'center', behavior: 'instant'}));
    await settle(page);
    await page.screenshot({path: `${shots}/${label}-5-universidades.png`});
    check(errors.length === 0, `[${label}] La página no debe tener errores de JavaScript: ${errors.join(' | ')}`);
    await context.close();
  }
  // Selector de universidad (con animaciones encendidas, como un visitante normal).
  {
    const context = await browser.newContext({viewport: {width: 1440, height: 900}, serviceWorkers: 'block'});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route(url => !url.href.startsWith(base), route => route.abort());
    await page.goto(base + '/');
    const visible = sel => page.locator(sel).filter({visible: true}).count();
    const trial = await page.locator('.home-v2 .plan--free a[href="/campito/"]').count() > 0;

    // Sin elegir: la versión UPC, con el botón de Chrome.
    check(await visible('.hv-hero .actions a[href="/campito/"]') === 1, '[selector] Sin elegir universidad, la portada ofrece «Agregar Campito a Chrome».');

    // UPN: nada de Campito en vivo ni en la portada ni en precios.
    await page.getByRole('radio', {name: 'UPN'}).click();
    check(await page.getByRole('radio', {name: 'UPN'}).getAttribute('aria-checked') === 'true', '[selector] La UPN queda marcada como elegida.');
    check(await visible('.hv-hero .actions a[href="/campito/"]') === 0, '[selector] Con la UPN, la portada no ofrece la extensión.');
    check(await visible('.hv-hero .actions a[href="/app/copilot/"]') === 1, '[selector] Con la UPN, el botón principal es «Conectar mi IA».');
    check(await visible('#planes a[href="/campito/"]') === 0, '[selector] Con la UPN, precios no ofrece la clase gratis de Campito.');
    check(await visible('.hv-final a[href="/campito/"]') === 0, '[selector] Con la UPN, el cierre no ofrece la extensión.');
    if (trial) check(await visible('#planes .plan--free a[href="/app/"]') === 1, '[selector] Con la UPN y la clase gratis activa, la tarjeta Gratis lleva a la app.');

    // Otra: alta con Blackboard en el conector hospedado, sin lista de espera.
    await page.getByRole('link', {name: 'Tu universidad', exact: true}).click();
    check(await page.getByRole('radio', {name: 'Otra'}).getAttribute('aria-checked') === 'true', '[cobertura] Tu universidad abre el formulario de Otra.');
    check(await page.getByLabel('Link de tu Blackboard').evaluate(input => input === document.activeElement), '[cobertura] El link de Blackboard queda enfocado.');
    check(await page.locator('[data-blackboard-entry] button[type="submit"]').isVisible(), '[selector] «Otra» ofrece el link de Blackboard y Conectar mi IA.');
    check(await visible('.hv-hero .actions a[href="/campito/"]') === 0, '[selector] «Otra» no ofrece Campito en vivo de UPC.');
    check(await page.getByLabel('Link de tu Blackboard').isVisible(), '[selector] Se puede pegar el link sin un párrafo de instrucciones.');
    check(await page.locator('[data-uni-ask]').count() === 0, '[selector] El alta ya no depende de pedir soporte por WhatsApp.');
    check(await visible('.hv-final a[href="/app/copilot/"]') === 1, '[selector] El cierre también conduce al conector.');
    check(await page.evaluate(() => localStorage.getItem('campus-home-university')) === null, '[selector] «Otra» no reemplaza una universidad concreta guardada.');
    await page.getByLabel('Link de tu Blackboard').fill('javascript:alert(1)');
    await page.locator('[data-blackboard-entry] button[type="submit"]').click();
    check(await page.locator('[data-blackboard-entry-error]').isVisible(), '[alta] Un link inválido no navega ni se guarda.');
    check((await context.cookies()).every(cookie => cookie.name !== 'campus_blackboard_link'), '[alta] Un link rechazado no deja sugerencias de conexión.');
    await page.getByLabel('Link de tu Blackboard').fill('https://cibertec.blackboard.com/ultra/courses/private?token=never-store');
    await page.locator('[data-blackboard-entry] button[type="submit"]').click();
    await page.waitForURL(base + '/app/copilot/');
    check(new URL(page.url()).pathname === '/app/copilot/', '[alta] El botón navega a Conectar Campus a tu IA.');
    const suggestion = (await context.cookies()).find(cookie => cookie.name === 'campus_blackboard_link');
    check(decodeURIComponent(suggestion?.value ?? '') === 'https://cibertec.blackboard.com', '[alta] Solo se conserva el origen público, sin curso ni tokens.');
    check((await page.locator('.connector-heading').innerText()).includes('dominio propio'), '[alta] La guía explica cómo agregar el Blackboard de otra institución.');
    check(await page.locator('code').filter({hasText: 'https://mcp.campuscli.com/mcp'}).count() > 0, '[alta] La guía usa el endpoint hospedado de producción.');
    const sent = await page.evaluate(() => JSON.parse(sessionStorage.getItem('campus-analytics-debug') || '[]'));
    const names = sent.map(e => `${e.event}:${e.properties?.home_university ?? ''}`);
    check(names.includes('campus_home_university_selected:upn'), '[analítica] La selección de UPN se conserva.');
    check(names.includes('campus_home_university_selected:otra'), '[analítica] El alta de otra universidad se mide sin datos académicos.');
    check(!JSON.stringify(sent).includes('never-store') && !JSON.stringify(sent).includes('cibertec.blackboard.com'), '[analítica] El link pegado no se envía a analítica.');
    await page.goto(base + '/');

    // La UPN sí se recuerda al volver.
    await page.getByRole('radio', {name: 'UPN'}).click();
    await page.reload();
    check(await page.getByRole('radio', {name: 'UPN'}).getAttribute('aria-checked') === 'true', '[selector] Al volver, la UPN sigue elegida.');

    // El medidor de la clase no queda escondido detrás del header.
    await page.evaluate(() => document.querySelector('#en-clase .steps').scrollIntoView({block: 'center'}));
    await settle(page);
    const overlap = await page.evaluate(() => {
      const m = document.querySelector('.home-v2 .meter')?.getBoundingClientRect();
      const h = document.querySelector('.site-header').getBoundingClientRect();
      return m && m.height ? Math.max(0, h.bottom - m.top) : 0;
    });
    check(overlap === 0, `[en clase] El medidor de la clase no debe quedar debajo del header (se tapan ${Math.round(overlap)} px).`);
    check(errors.length === 0, `[selector] Sin errores de JavaScript: ${errors.join(' | ')}`);
    await context.close();
  }
  // El formulario no depende de que las animaciones estén habilitadas.
  {
    const context = await browser.newContext({viewport: {width: 390, height: 844}, serviceWorkers: 'block', reducedMotion: 'reduce'});
    const page = await context.newPage();
    await page.route(url => !url.href.startsWith(base), route => route.abort());
    await page.goto(base + '/');
    await page.getByRole('link', {name: 'Tu universidad', exact: true}).click();
    check(await page.getByRole('radio', {name: 'Otra'}).getAttribute('aria-checked') === 'true', '[movimiento reducido] Tu universidad abre el formulario.');
    await page.getByLabel('Link de tu Blackboard').fill('blackboard.soton.ac.uk/ultra');
    await page.locator('[data-blackboard-entry] button[type="submit"]').click();
    await page.waitForURL(base + '/app/copilot/');
    const cookie = (await context.cookies()).find(cookie => cookie.name === 'campus_blackboard_link');
    check(decodeURIComponent(cookie?.value ?? '') === 'https://blackboard.soton.ac.uk', '[movimiento reducido] El formulario conserva el link y continúa al conector.');
    await context.close();
  }
  console.log(`Header y selector de la home: ${checks} comprobaciones pasaron. Capturas en .test-results/home-header/`);
} finally {
  await browser.close();
  server.close();
}
