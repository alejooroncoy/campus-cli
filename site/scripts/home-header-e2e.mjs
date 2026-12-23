// Prueba de punta a punta del header de la home, en computadora y en celular.
// Corre contra el sitio ya construido (`npm run build`) y deja capturas en .test-results/home-header/
// para mirarlas a ojo. Cada comprobación dice en español qué se espera.
import {createServer} from 'node:http';
import {readFile, stat, mkdir} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium, webkit} from 'playwright';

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
const checkHalo = async (page, label) => {
  await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.core .bubble')).opacity) >= .99);
  const halo = await page.locator('.core .halo').evaluate(node => {
    const glow = node.getBoundingClientRect();
    const mascot = document.querySelector('.campu-wrap').getBoundingClientRect();
    return {centerX: Math.abs(glow.x + glow.width / 2 - mascot.x - mascot.width / 2) / mascot.width,
      centerY: Math.abs(glow.y + glow.height / 2 - mascot.y - mascot.height / 2) / mascot.height,
      size: glow.width / mascot.width, pointerEvents: getComputedStyle(node).pointerEvents};
  });
  check(halo.centerX < .1 && halo.centerY < .1 && halo.size <= 1.7 && halo.pointerEvents === 'none',
    `[${label}] El resplandor queda centrado detrás de Campito, a su escala y sin interceptar clics: ${JSON.stringify(halo)}`);
};

try {
  const guide = await browser.newPage({ viewport: { width: 622, height: 828 }, serviceWorkers: 'block' });
  await guide.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { authenticated: false } });
    return route.continue();
  });
  await guide.goto(base + '/app/copilot/');
  const home = guide.getByRole('link', { name: 'Volver a Inicio' });
  const navigation = guide.getByRole('navigation', { name: 'Campus móvil' });
  check(await home.isVisible(), 'La guía móvil ofrece una salida visible a Inicio.');
  check(await navigation.getByRole('link', { name: 'Hoy' }).isVisible(), 'La navegación inferior de la guía permite ir a Hoy.');
  check(await navigation.getByRole('link', { name: 'Perfil' }).getAttribute('aria-current') === null, 'La guía no marca Perfil como página actual.');
  check(!await guide.locator('.app-campito-pill').isVisible(), 'La barra flotante de Campito no tapa la guía.');
  const support = guide.getByRole('region', { name: 'Ayuda para conectar Campus' });
  const headerBox = await support.getByRole('heading').boundingBox();
  const actionBox = await support.getByRole('link', { name: /Pedir ayuda por WhatsApp/ }).boundingBox();
  const supportBox = await support.boundingBox();
  check(supportBox && supportBox.height < 190 && headerBox && actionBox && actionBox.y - headerBox.y < 90, 'La ayuda móvil mantiene el texto cerca del botón.');
  await guide.screenshot({ path: resolve(shots, 'guia-movil-inicio.png') });
  await support.screenshot({ path: resolve(shots, 'guia-movil-ayuda.png') });
  await home.click();
  await guide.waitForURL(base + '/');
  await guide.close();

  // Si no llega el CSS, el SVG vuelve al flujo y cambiar su viewBox puede
  // redimensionar el mismo contenedor que dispara ResizeObserver.
  const unstyled = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await unstyled.addInitScript(() => {
    window.resizeErrors = 0;
    window.addEventListener('error', e => { if (e.message?.startsWith('ResizeObserver loop')) window.resizeErrors++; });
  });
  await unstyled.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    // El CSS de la portada va en línea: se quita del HTML para simular que falta.
    if (url.pathname === '/') {
      const response = await route.fetch();
      return route.fulfill({ response, body: (await response.text()).replace(/<style\b[\s\S]*?<\/style>/g, '') });
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { authenticated: false } });
    return route.continue();
  });
  await unstyled.goto(base + '/');
  await unstyled.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  check(await unstyled.evaluate(() => window.resizeErrors) === 0, 'Sin CSS la portada no debe generar un bucle de tamaño');
  await unstyled.close();

  // En el ancho intermedio el halo de Campito invade visualmente el formulario.
  // Se comprueba el destino real de los clics, sin forzarlos ni saltarse las capas.
  for (const [engine, type] of [['chromium', chromium], ['webkit', webkit]]) {
    const hitBrowser = type === chromium ? browser : await type.launch({headless:true});
    try {
      for (const width of [667,390,840]) {
        const context = await hitBrowser.newContext({viewport:{width,height:828},serviceWorkers:'block'});
        const page = await context.newPage();
        await page.route(url=>!url.href.startsWith(base),route=>route.abort());
        await page.route('**/api/app/session/',route=>route.fulfill({json:{authenticated:false,aiReady:false}}));
        await page.route(url=>url.pathname==='/v1/university-preview',route=>route.fulfill({json:{status:'found',origin:'https://uniandesec.blackboard.com',loginMethod:'browser'}}));
        await page.goto(base+'/');
        await page.getByRole('radio',{name:'Otra',exact:true}).click();
        const button=page.locator('[data-blackboard-entry] button[type="submit"]');
        await button.scrollIntoViewIfNeeded();
        await settle(page);
        await checkHalo(page, `${engine} ${width}px`);
        const targets=await button.evaluate(node=>{
          const r=node.getBoundingClientRect();
          return [.1,.5,.9].map(x=>{const hit=document.elementFromPoint(r.left+r.width*x,r.top+r.height/2);return {inButton:node.contains(hit),hit:hit?.className};});
        });
        check(targets.every(point=>point.inButton),`[${engine} ${width}px] El botón recibe los clics en todo su ancho: ${JSON.stringify(targets)}`);
        let r=await button.boundingBox();
        await page.mouse.click(r.x+r.width/2,r.y+r.height/2);
        check(await page.getByLabel('Link de tu Blackboard').evaluate(input=>input===document.activeElement&&input.validity.valueMissing),`[${engine} ${width}px] Un clic con el campo vacío enfoca la dirección requerida.`);
        await page.getByLabel('Link de tu Blackboard').fill('https://uniandesec.blackboard.com/');
        r=await button.boundingBox();
        await page.mouse.click(r.x+r.width/2,r.y+r.height/2);
        await page.waitForURL(base+'/app/copilot/');
        await page.locator('[data-blackboard-onboarding][data-state="found"]').waitFor();
        check(await page.locator('[data-onboarding-domain]').innerText()==='uniandesec.blackboard.com',`[${engine} ${width}px] El clic físico continúa al onboarding de esa universidad.`);
        await context.close();
      }
    } finally {if(hitBrowser!==browser)await hitBrowser.close();}
  }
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
    await checkHalo(page, label);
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
    await page.route('**/api/app/session/', route => route.fulfill({json:{authenticated:false,aiReady:false}}));
    await page.route(url=>url.pathname==='/v1/university-preview', route => route.fulfill({json:{status:'found',origin:'https://cibertec.blackboard.com',loginMethod:'browser'}}));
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
    await page.locator('[data-blackboard-onboarding][data-state="found"]').waitFor();
    check(await page.locator('[data-onboarding-domain]').innerText() === 'cibertec.blackboard.com', '[alta] El siguiente paso conserva y muestra la universidad elegida.');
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

    const film = page.locator('[data-home-film]');
    const seek = film.getByRole('slider');
    const selectedScene = () => film.locator('[data-film-scene]:visible').getAttribute('id');
    check(await selectedScene() === 'trabajos', '[demo] La primera escena queda visible antes de reproducir.');
    await film.getByRole('button', {name: 'En clase', exact: true}).click();
    check(await selectedScene() === 'en-clase', '[demo] Se puede elegir un capítulo.');
    await seek.press('End');
    check(await selectedScene() === 'investigacion', '[demo] Se puede adelantar con el teclado.');
    await film.getByRole('button', {name: 'Volver a reproducir demo'}).click();
    await film.getByRole('button', {name: 'Pausar demo'}).waitFor();
    check(await selectedScene() === 'trabajos', '[demo] Volver a reproducir regresa al inicio.');
    await film.getByRole('button', {name: 'Pausar demo'}).click();
    check(await film.getByRole('button', {name: 'Reproducir demo', exact: true}).isVisible(), '[demo] Se puede pausar.');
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
  // Onboarding realista: búsqueda pendiente, cuenta, sesión universitaria verificada y elección de IA.
  for (const [label, viewport] of [['computadora',{width:1440,height:900}],['celular',{width:390,height:844}]]) {
    const context = await browser.newContext({viewport,serviceWorkers:'block',reducedMotion:label==='celular'?'reduce':'no-preference'});
    const page = await context.newPage();
    let authenticated=false, release, previewFails=false, networkFails=false, connectionOrigin='https://uniandesec.blackboard.com';
    const gate=new Promise(resolve=>{release=resolve;});
    await context.addCookies([{name:'campus_blackboard_link',value:encodeURIComponent('https://uniandesec.blackboard.com'),url:base}]);
    await page.route(url=>!url.href.startsWith(base),route=>route.abort());
    await page.route('**/api/app/session/',route=>route.fulfill({json:{authenticated,aiReady:false,plan:'free',universityConfirmed:false}}));
    await page.route(url=>url.pathname==='/v1/university-preview',async route=>{
      check(!route.request().headers().cookie&&!route.request().headers().authorization,'[búsqueda] El relay público no recibe cookies ni autorización.');
      check(JSON.stringify(route.request().postDataJSON())===JSON.stringify({url:'https://uniandesec.blackboard.com'}),'[búsqueda] Solo se envía el origen público.');
      await gate;
      if(networkFails){await route.abort();return;}
      if(previewFails){await route.fulfill({status:422,json:{error:'No se pudo abrir el aula virtual.'}});return;}
      await route.fulfill({json:{status:'found',origin:'https://uniandesec.blackboard.com',loginMethod:'credentials'}});
    });
    await page.route('**/api/app/blackboard/connection/',route=>route.fulfill({json:{status:'connected',origin:connectionOrigin,courseCount:3}}));
    await page.goto(base+'/app/copilot/');
    await page.locator('[data-blackboard-onboarding][data-state="searching"]').waitFor();
    check(await page.locator('[data-onboarding-title]').innerText()==='Buscando tu Blackboard…',`[${label}] Se muestra la búsqueda mientras responde el relay.`);
    check(!await page.locator('[data-connector-guide]').isVisible(),`[${label}] La guía genérica espera a su paso.`);
    await page.screenshot({path:`${shots}/${label}-6-buscando.png`}); release();
    await page.locator('[data-blackboard-onboarding][data-state="found"]').waitFor();
    check(!await page.locator('[data-onboarding-choose]').isVisible(),`[${label}] Encontrar Blackboard no afirma que la cuenta esté conectada.`);
    check((await page.locator('[data-onboarding-account]').getAttribute('href')).includes('connect=blackboard'),`[${label}] Crear cuenta continúa al acceso universitario.`);
    const contrast=await page.locator('[data-onboarding-account]').evaluate(button=>{
      const style=getComputedStyle(button);
      const luminance=color=>{const c=color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;};
      const a=luminance(style.color),b=luminance(style.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    });
    check(contrast>=7,`[${label}] El botón de crear cuenta tiene alto contraste (${contrast.toFixed(2)}:1).`);
    check(await page.locator('[data-onboarding-account] svg').isVisible(),`[${label}] La flecha se conserva al actualizar el texto del botón.`);
    await page.screenshot({path:`${shots}/${label}-7-encontrado.png`});
    // La fixture simula el retorno de la cuenta, sin abrir Google ni usar una sesión real.
    authenticated=true;
    await context.clearCookies({name:'campus_blackboard_link'});
    await page.goto(base+'/app/copilot/?onboarding=blackboard');
    await page.locator('[data-blackboard-onboarding][data-state="connected"]').waitFor();
    check(await page.locator('[data-onboarding-domain]').innerText()==='uniandesec.blackboard.com',`[${label}] El link se conserva al volver aunque el relay ya consumió la sugerencia.`);
    await page.screenshot({path:`${shots}/${label}-8-conectado.png`});
    await page.getByRole('button',{name:'Elegir mi IA'}).click();
    check(await page.getByRole('link',{name:'Conectar en Claude'}).isVisible(),`[${label}] Claude está disponible después de verificar el acceso.`);
    check(await page.getByRole('link',{name:'Copiar URL y abrir ChatGPT'}).isVisible(),`[${label}] ChatGPT está disponible después de verificar el acceso.`);
    const gemini=page.getByRole('link',{name:'Copiar URL y abrir Gemini'});
    check(await gemini.isVisible(),`[${label}] Gemini también se puede abrir directamente.`);
    check(await page.evaluate(()=>sessionStorage.getItem('campus_blackboard_entry'))===null,`[${label}] Terminar elimina la sugerencia temporal.`);
    await context.addCookies([{name:'campus_blackboard_link',value:encodeURIComponent('https://uniandesec.blackboard.com'),url:base}]);
    connectionOrigin='https://upn.blackboard.com';
    await page.goto(base+'/app/copilot/');
    await page.locator('[data-blackboard-onboarding][data-state="conflict"]').waitFor();
    check(await page.locator('[data-onboarding-account]').getAttribute('href')==='/app/perfil/',`[${label}] Otra conexión se revisa sin sustituirla.`);
    check(!await page.locator('[data-onboarding-choose]').isVisible(),`[${label}] Una universidad distinta nunca aparece como conectada.`);
    authenticated=false;previewFails=true;
    await page.reload();
    await page.locator('[data-blackboard-onboarding][data-state="error"]').waitFor();
    check(!await page.locator('[data-onboarding-account]').isVisible(),`[${label}] Un fallo de búsqueda no muestra un éxito ni crea una cuenta.`);
    previewFails=false;
    await page.getByRole('button',{name:'Volver a buscar'}).click();
    await page.locator('[data-blackboard-onboarding][data-state="found"]').waitFor();
    check(await page.locator('[data-onboarding-account]').isVisible(),`[${label}] El reintento vuelve a buscar y recupera el recorrido.`);
    networkFails=true;
    await page.reload();
    await page.locator('[data-blackboard-onboarding][data-state="error"]').waitFor();
    check(await page.locator('[data-onboarding-description]').innerText()==='No pudimos abrir tu aula virtual. Revisa tu conexión e inténtalo otra vez.',`[${label}] Una caída de red muestra una recuperación clara, sin errores técnicos.`);
    await context.close();
  }
  console.log(`Header y selector de la home: ${checks} comprobaciones pasaron. Capturas en .test-results/home-header/`);
} finally {
  await browser.close();
  server.close();
}
