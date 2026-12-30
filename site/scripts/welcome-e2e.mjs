import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

// Paso tras crear la cuenta: pide la universidad si falta y sigue a donde iba el alumno, sin vender nada.
// Usa el sitio compilado (dist); la API de Campus se simula.
const freeSession = {authenticated:true, email:'fixture@example.test', analyticsId:'fixture-analytics', plan:'free', aiReady:true, universityConfirmed:true,
  university:{id:1, name:'Universidad Peruana de Ciencias Aplicadas', shortName:'UPC'}, profesAvailable:true, usage:{remaining:10, limit:10, period:'trial'}};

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

async function open(width, path, {session = freeSession} = {}) {
  const context = await browser.newContext({viewport:{width, height:900}, serviceWorkers:'block'});
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => { if (!(String(error.stack).includes('CampuUpdates') && error.message.includes("reading 'enabled'"))) errors.push(error.message); });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const p = url.pathname.replace(/\/$/, '');
    const json = data => route.fulfill({contentType:'application/json', body:JSON.stringify(data)});
    if (p === '/api/app/session') return json(session);
    return json({});
  });
  await page.goto(base + path);
  return {context, page, errors};
}

const profile = '/profes/upc/juan-carlos-morales-arevalo/';
const welcome = `/app/bienvenida/?return=${encodeURIComponent(profile)}`;
try {
  for (const width of [390, 1280]) {
    for (const [label, options] of [['cuenta Free', {}], ['sin sesión', {session:{authenticated:false}}]]) {
      const {context, page, errors} = await open(width, welcome, options);
      await page.waitForURL(url => url.pathname === profile, {timeout:15000});
      assert.deepEqual(errors, [], `${width}px ${label}`);
      await context.close();
    }
    {
      // Un destino ajeno no se sigue: va al asistente.
      const {context, page} = await open(width, '/app/bienvenida/?return=https%3A%2F%2Fevil.test%2F', {session:{...freeSession, plan:'plus'}});
      await page.waitForURL(url => url.pathname === '/app/asistente/', {timeout:15000});
      await context.close();
    }
    {
      // Sin universidad confirmada pasa primero por ese paso y vuelve a la bienvenida.
      const {context, page} = await open(width, welcome, {session:{...freeSession, universityConfirmed:false, university:null}});
      await page.waitForURL(url => url.pathname === '/app/perfil/', {timeout:15000});
      const ret = new URL(page.url()).searchParams.get('return');
      assert.equal(ret, welcome, 'El paso de universidad vuelve a la bienvenida con su destino');
      await context.close();
    }
  }
  console.log('Bienvenida: sigue de largo al destino, sin oferta de pago, y pide la universidad si falta.');
} finally { await browser.close(); server.close(); }
