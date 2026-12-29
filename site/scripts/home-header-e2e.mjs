// Prueba de punta a punta de la portada, en computadora y en celular.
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

let checks = 0;
const check = (ok, message) => { assert.ok(ok, message); checks++; };

try {
  const guide = await browser.newPage({ viewport: { width: 622, height: 828 }, serviceWorkers: 'block' });
  await guide.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { authenticated: true } });
    return route.continue();
  });
  await guide.goto(base + '/app/copilot/');
  const home = guide.getByRole('link', { name: 'Regresar' });
  const navigation = guide.getByRole('navigation', { name: 'Campus móvil' });
  check(await home.isVisible(), 'La guía móvil ofrece una salida visible a Inicio.');
  check(await navigation.getByRole('link', { name: 'Preguntar' }).isVisible(), 'La barra inferior de la guía permite preguntar.');
  check(!await guide.locator('.app-campito-pill').isVisible(), 'La barra flotante de Campito no tapa la guía.');
  // La ayuda es una sola fila que abre WhatsApp.
  const support = guide.getByRole('link', { name: /Escríbenos por WhatsApp/ });
  const supportBox = await support.boundingBox();
  check(supportBox && supportBox.height < 190, 'La ayuda móvil es una fila compacta.');
  await guide.screenshot({ path: resolve(shots, 'guia-movil-inicio.png') });
  await support.screenshot({ path: resolve(shots, 'guia-movil-ayuda.png') });
  await home.click();
  await guide.waitForURL(base + '/app/');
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

  // La portada en computadora, ancho intermedio y celular.
  for (const [engine, type] of [['chromium', chromium], ['webkit', webkit]]) {
    const other = type === chromium ? browser : await type.launch({headless:true});
    try {
      for (const width of [320, 390, 840, 1440]) {
        const label = `${engine} ${width}px`;
        const context = await other.newContext({viewport:{width,height:828},serviceWorkers:'block'});
        const page = await context.newPage(), errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.route(url => !url.href.startsWith(base), route => route.abort());
        await page.goto(base + '/');
        check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `[${label}] La portada no se desborda a lo ancho.`);
        check(await page.locator('.hero [data-cta="hero"]').isVisible(), `[${label}] La portada ofrece probar el mes gratis.`);
        await page.locator('.hero [data-cta="hero"]').evaluate(el => el.scrollIntoView({block: 'center'}));
        const cta = await page.locator('.hero [data-cta="hero"]').boundingBox();
        check(await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('[data-cta="hero"]')), [cta.x + cta.width / 2, cta.y + cta.height / 2]), `[${label}] El botón principal recibe los clics.`);
        check(await page.getByRole('link', {name: /soporte por WhatsApp/i}).isVisible(), `[${label}] El botón de soporte se mantiene.`);
        await page.locator('.hero .see').click();
        check(await page.locator('.unis').evaluate(d => d.open), `[${label}] «Ver universidades disponibles» abre la lista.`);
        await page.getByRole('button', {name:'Pedir mi universidad'}).click();
        const dialog = page.locator('.unis');
        const form = dialog.locator('form');
        check(await form.isVisible(), '['+label+'] El formulario se abre dentro de Campus.');
        check(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth), '['+label+'] El formulario cabe a lo ancho.');
        await form.locator('[name=university]').fill('Mi universidad nueva');
        await dialog.getByRole('button', {name:/Volver a universidades/}).click();
        await page.getByRole('button', {name:'Pedir mi universidad'}).click();
        assert.equal(await form.locator('[name=university]').inputValue(), 'Mi universidad nueva');
        await page.getByRole('button', {name: 'Cerrar'}).click();
        await page.locator('.says').scrollIntoViewIfNeeded();
        await page.locator('.dock.on').waitFor();
        await page.screenshot({path: `${shots}/${engine}-${width}.png`});
        if (width === 390 || width === 1440) {
          const submissions = [];
          await page.route('**/api/university-request/', async route => {
            submissions.push(route.request().postDataJSON());
            const ok = submissions.length === 2;
            await route.fulfill({status: ok ? 200 : 503, json:{ok}});
          });
          const partner = width === 390;
          await page.goto(base + '/?pedir-universidad=' + (partner ? 'todostudents' : '1'));
          await form.waitFor({timeout: 5000});
          assert.equal(submissions.length, 0);
          for (const [name, value] of Object.entries({
            university:'Universidad de Prueba', country:'Perú', student:'Prueba', phone:'999 000 001',
          })) await form.locator('[name='+name+']').fill(value);
          const send = form.getByRole('button', {name:'Enviar solicitud'});
          const alert = form.getByRole('alert');
          await send.click();
          assert.equal(submissions.length, 0);
          await form.getByRole('checkbox').check();
          await send.click();
          await alert.waitFor({timeout: 3000});
          assert.equal(submissions.length, 0);
          if (partner) {
            await form.locator('[name=portal]').fill('aulavirtual.example.org/moodle?sesion=privado');
          } else {
            await form.getByRole('combobox').selectOption('Otra');
            await form.locator('[name=otherPlatform]').fill('Mi plataforma');
            await form.getByRole('combobox').selectOption('Moodle');
            assert.equal(await form.locator('[name=otherPlatform]').isVisible(), false);
          }
          await send.click();
          await alert.filter({hasText:'Tus datos siguen aquí'}).waitFor({timeout: 5000});
          assert.equal(await form.locator('[name=phone]').inputValue(), '999 000 001');
          await send.click();
          await dialog.getByRole('heading', {name: 'Solicitud enviada'}).waitFor({timeout: 5000});
          assert.equal(submissions.length, 2);
          assert.equal(submissions[1].portal, partner ? 'https://aulavirtual.example.org' : '');
          assert.equal(submissions[1].source, partner ? 'todostudents' : 'campus');
          assert.equal(submissions[1].platform, partner ? 'No sé' : 'Moodle');
          assert.equal(submissions[1].phone, '+51999000001');
          assert.doesNotMatch(JSON.stringify(submissions), /privado|Mi plataforma/);
          await dialog.getByRole('button',{name:'Listo'}).click();
          await page.locator('.hero .see').click();
          await page.getByRole('button',{name:'Pedir mi universidad'}).click();
          assert.equal(await form.locator('[name=phone]').inputValue(), '');
          assert.equal(await form.getByRole('checkbox').isChecked(), false);
          await page.keyboard.press('Escape');
          await dialog.waitFor({state:'hidden'});
          await page.goto(base + '/?pedir-universidad=otra');
          await page.locator('.home-campito[data-home-ready=true]').waitFor();
          check(!await dialog.isVisible(), '['+label+'] Un parámetro desconocido no abre el formulario.');
        }
        check(errors.length === 0, `[${label}] Sin errores de JavaScript: ${errors.join(' | ')}`);
        await context.close();
      }
    } finally { if (other !== browser) await other.close(); }
  }
  // Onboarding realista: búsqueda pendiente, cuenta, sesión universitaria verificada y elección de IA.
  for (const [label, viewport] of [['computadora',{width:1440,height:900}],['celular',{width:390,height:844}]]) {
    const context = await browser.newContext({viewport,serviceWorkers:'block',reducedMotion:label==='celular'?'reduce':'no-preference'});
    const page = await context.newPage();
    let authenticated=false, release, connectionOrigin='https://uniandesec.blackboard.com';
    const gate=new Promise(resolve=>{release=resolve;});
    await context.addCookies([{name:'campus_blackboard_link',value:encodeURIComponent('https://uniandesec.blackboard.com'),url:base}]);
    await page.route(url=>!url.href.startsWith(base),route=>route.abort());
    await page.route('**/api/app/session/',route=>route.fulfill({json:{authenticated,aiReady:false,plan:'free',universityConfirmed:false}}));
    await page.route(url=>url.pathname==='/v1/university-preview',async route=>{
      check(!route.request().headers().cookie&&!route.request().headers().authorization,'[búsqueda] El relay público no recibe cookies ni autorización.');
      check(JSON.stringify(route.request().postDataJSON())===JSON.stringify({url:'https://uniandesec.blackboard.com'}),'[búsqueda] Solo se envía el origen público.');
      await gate;
      await route.fulfill({json:{status:'found',origin:'https://uniandesec.blackboard.com',loginMethod:'credentials'}});
    });
    await page.route('**/api/app/blackboard/connection/',route=>route.fulfill({json:{status:'connected',origin:connectionOrigin,courseCount:3}}));
    // Sin sesión no hay modo invitado: la guía también lleva al alta.
    await page.goto(base+'/app/copilot/',{waitUntil:'commit'});
    await page.waitForURL(url=>url.pathname==='/empezar/');
    // La fixture simula el retorno de la cuenta, sin abrir Google ni usar una sesión real.
    authenticated=true; release();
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
    const moodle='https://aula.example.edu/virtual/login/index.php';
    await context.addCookies([{name:'campus_blackboard_link',value:encodeURIComponent(moodle),url:base}]);
    await page.route(url=>url.pathname==='/v1/university-preview',route=>{
      check(route.request().postDataJSON().url===moodle,'La detección conserva la ruta de Moodle.');
      return route.fulfill({json:{status:'found',provider:'moodle',origin:'https://aula.example.edu',sitePath:'/virtual/',loginMethod:'browser'}});
    });
    await page.route('**/api/app/blackboard/connection/',route=>route.fulfill({json:connectionOrigin?{status:'connected',origin:connectionOrigin}:{status:'connection_required'}}));
    connectionOrigin=null;
    await page.goto(base+'/app/copilot/');
    await page.locator('[data-blackboard-onboarding][data-state="found"]').waitFor();
    check(await page.locator('[data-onboarding-title]').innerText()==='Encontramos tu Moodle.',label+' detecta Moodle.');
    check((await page.locator('[data-onboarding-account]').getAttribute('href')).startsWith('/api/app/auth/start/?connect=blackboard'),label+' reutiliza el acceso web de Campus.');
    check(!(await page.locator('[data-blackboard-onboarding]').innerText()).includes('campus login'),label+' no exige la terminal.');
    connectionOrigin='https://aula.example.edu';
    await page.goto(base+'/app/copilot/');
    await page.locator('[data-blackboard-onboarding][data-state="connected"]').waitFor();
    await page.getByRole('button',{name:'Elegir mi IA'}).click();
    check(await page.getByRole('link',{name:'Copiar URL y abrir ChatGPT'}).isVisible(),label+' permite elegir ChatGPT tras conectar Moodle.');
    await context.close();
  }
  console.log(`Portada y alta de universidad: ${checks} comprobaciones pasaron. Capturas en .test-results/home-header/`);
} finally {
  await browser.close();
  server.close();
}
