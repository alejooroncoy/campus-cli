import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, stat, mkdir } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { chromium } from 'playwright';
import { professorsPage } from '../api/professors.js';

const root = resolve('dist');
const universitySlug = 'upc';
const professor = { id: 999999, slug: 'docente-de-prueba', name: 'Docente de prueba' };
const fixture = { universitySlug, professor, reviews: [], courses: [], teachingCourses: [], externalRatings: [],
  professors: [{ ...professor, courses: [] }], page: 1, pages: 1, total: 1 };
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.webp': 'image/webp' };
const posts = [];
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/app/session/') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ authenticated: true, universityConfirmed: true,
        university: { name: 'Universidad Peruana de Ciencias Aplicadas', shortName: 'UPC' },
        analyticsId: 'campus:google:123456789012345678901', analyticsAudience: 'test', plusTest: true, plan: 'free' }));
    }
    if (url.pathname === '/api/app/profes/reviews/' && req.method === 'POST') {
      let body = ''; for await (const chunk of req) body += chunk;
      posts.push(JSON.parse(body));
      res.writeHead(201, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ message: 'Reseña recibida en memoria.' }));
    }
    if (url.pathname.startsWith('/api/')) { res.writeHead(404); return res.end('{}'); }
    if (url.pathname.startsWith('/profes/upc/')) {
      const response = await professorsPage(new Request(`http://127.0.0.1${url.pathname}${url.search}`),
        { fetchData: async () => Response.json(structuredClone(fixture)) });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      return res.end(await response.text());
    }
    let file = resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!file.startsWith(root + sep)) throw Error('path');
    if ((await stat(file)).isDirectory()) file = resolve(file, 'index.html');
    res.setHeader('content-type', mime[extname(file)] ?? 'application/octet-stream');
    res.end(await readFile(file));
  } catch { res.writeHead(404); res.end('Not found'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
console.log(`Local fixtures: ${origin}`);
if (process.env.CAMPUS_SEO_PREVIEW === 'true') {
  console.log('Only local fixtures: no external accounts, messages or reviews are changed.');
} else {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await context.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/herramientas/promedio-ponderado/');
    const campito = page.getByRole('region', { name: '¿Sabías que Campito puede ayudarte durante todo tu curso?' });
    const campitoTip = campito.locator('[data-campito-tip]');
    const share = page.getByRole('button', { name: 'Compartir resultado', includeHidden: true });
    const editor = page.getByRole('dialog', { name: 'Personaliza tu resultado' });
    assert.match(await campito.innerText(), /anuncios, PPT y PDF de tu curso/);
    assert.equal(await campitoTip.isVisible(), false);
    assert.equal(await share.isVisible(), false);
    assert.equal(await campito.getByRole('link').getAttribute('href'), '/');
    const calculator = page.locator('#herramienta');
    assert.ok((await campito.boundingBox()).y >= await calculator.evaluate(el => el.getBoundingClientRect().bottom), 'The banner follows the calculator on mobile');
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.ok(await campito.evaluate(el => el.getBoundingClientRect().right) <= (await calculator.boundingBox()).x, 'The banner sits to the left of the calculator on desktop');
    await page.setViewportSize({ width: 390, height: 844 });
    const inputs = page.locator('[data-rows] .calc-row');
    await inputs.nth(0).locator('input').nth(0).fill('Curso privado');
    await inputs.nth(0).locator('input').nth(1).fill('16');
    await inputs.nth(0).locator('input').nth(2).fill('3');
    await inputs.nth(1).locator('input').nth(1).fill('18');
    await inputs.nth(1).locator('input').nth(2).fill('2');
    const calculate = page.locator('[data-calculate]');
    await calculate.evaluate(el => {
      window.scrollTo({ top: scrollY + el.getBoundingClientRect().bottom - innerHeight + 14, behavior: 'instant' });
    });
    await calculate.click();
    assert.equal(await page.locator('[data-result] strong').innerText(), '16.80');
    assert.match(await campitoTip.innerText(), /seguir repasando/);
    const shareBox = await share.boundingBox();
    const resultBox = await page.locator('[data-result]').boundingBox();
    const actionBox = await page.locator('[data-tool-result-cta] a').boundingBox();
    const viewportHeight = page.viewportSize().height;
    assert.ok(resultBox.y >= 0 && resultBox.y + resultBox.height <= viewportHeight, 'The result is in the mobile viewport after calculating');
    assert.ok(actionBox && actionBox.y >= 0 && actionBox.y + actionBox.height <= viewportHeight, 'The result link is in the mobile viewport after calculating');
    assert.ok(Math.abs(shareBox.x + shareBox.width - resultBox.x - resultBox.width) < 1, 'Share aligns with the right edge of the result');
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false });
    });
    await share.click();
    assert.equal(await editor.isVisible(), true);
    const preview = editor.getByRole('img');
    assert.equal(await preview.getAttribute('height'), '1080');
    assert.equal(await editor.getByLabel('Mensaje').inputValue(), 'Un buen paso. Quiero seguir mejorando.');
    await editor.getByLabel('Título').fill('Cerré el ciclo');
    await editor.getByLabel('Mensaje').fill('Un ciclo de mucho aprendizaje.');
    await editor.getByLabel('Color').selectOption('lila');
    await editor.getByLabel('Formato').selectOption('story');
    assert.match(await preview.getAttribute('aria-label'), /Cerré el ciclo: 16,80 sobre 20/);
    assert.deepEqual(await preview.evaluate(canvas => Array.from(canvas.getContext('2d').getImageData(0, 0, 1, 1).data)), [238, 232, 252, 255]);
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'write', {
        configurable: true,
        value: async ([item]) => {
          const image = await item.getType('image/png');
          const bitmap = await createImageBitmap(image);
          document.body.dataset.copiedResult = `${item.types.join(',')}:${bitmap.width}x${bitmap.height}`;
          bitmap.close();
        },
      });
    });
    await editor.getByRole('button', { name: 'Copiar imagen' }).click();
    await editor.getByRole('status').getByText('Imagen copiada.').waitFor();
    assert.equal(await page.locator('body').getAttribute('data-copied-result'), 'image/png:1080x1920');
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'write', {
        configurable: true,
        value: async () => { throw new DOMException('Permission denied', 'NotAllowedError'); },
      });
    });
    await editor.getByRole('button', { name: 'Copiar imagen' }).click();
    await editor.getByRole('status').getByText('No pudimos copiar la imagen. Puedes descargar el PNG.').waitFor();
    const [download] = await Promise.all([page.waitForEvent('download'), editor.getByRole('button', { name: 'Compartir imagen' }).click()]);
    assert.equal(download.suggestedFilename(), 'mi-promedio-campus.png');
    const png = await readFile(await download.path());
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    assert.equal(png.readUInt32BE(16), 1080);
    assert.equal(png.readUInt32BE(20), 1920);
    await page.keyboard.press('Escape');
    assert.equal(await editor.isVisible(), false);
    await share.click();
    assert.equal(await editor.getByLabel('Mensaje').inputValue(), 'Un ciclo de mucho aprendizaje.');
    await editor.getByRole('button', { name: 'Cerrar' }).click();
    assert.equal(await page.locator('[data-tool-result-cta]').isVisible(), true);
    const summerLink = page.getByRole('link', { name: 'Ver profesores y cursos de verano 2027' });
    assert.equal(await summerLink.isVisible(), true);
    assert.equal(await summerLink.getAttribute('href'), '/upc/verano-2027/');
    assert.equal(await page.getByRole('link', { name: 'Consultar mis notas con Campus' }).count(), 0, 'The main calculator does not depend on Blackboard after the result');
    await inputs.nth(0).locator('input').nth(1).fill('0');
    assert.equal(await campitoTip.isVisible(), false);
    assert.equal(await share.isVisible(), false);
    assert.equal(await page.locator('[data-tool-result-cta]').isVisible(), false, 'An edited result must not keep a stale next step');
    await page.locator('[data-calculate]').click();
    assert.equal(await page.locator('[data-result] strong').innerText(), '7.20', 'A zero grade is included');
    assert.match(await campitoTip.innerText(), /reforzar un tema/);
    await share.click();
    assert.equal(await editor.getByLabel('Mensaje').inputValue(), 'Voy a reforzar los temas que más me costaron.');
    await editor.getByRole('button', { name: 'Cerrar' }).click();
    await page.locator('[data-calculation-mode]').selectOption('percentages');
    assert.equal(await campitoTip.isVisible(), false);
    await inputs.nth(0).locator('input').nth(1).fill('10');
    await inputs.nth(0).locator('input').nth(2).fill('30');
    await inputs.nth(1).locator('input').nth(1).fill('20');
    await inputs.nth(1).locator('input').nth(2).fill('60');
    await page.locator('[data-calculate]').click();
    assert.equal(await page.locator('[data-result] strong').innerText(), '—', '90% is incomplete, not a normalized final grade');
    assert.match(await page.locator('[data-result] span').innerText(), /suman 90 % y deben sumar 100 %/, 'the message says how much the percentages add up to');
    assert.equal(await campitoTip.isVisible(), false);
    assert.equal(await share.isVisible(), false);
    assert.equal(await page.locator('[data-tool-result-cta]').isVisible(), false);
    await inputs.nth(1).locator('input').nth(2).fill('70');
    await page.locator('[data-calculate]').click();
    assert.equal(await page.locator('[data-result] strong').innerText(), '17.00');
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async ({ files }) => {
          document.body.dataset.sharedResult = files.map(file => `${file.name}:${file.type}`).join(',');
        },
      });
    });
    await share.click();
    assert.equal(await editor.getByLabel('Mensaje').inputValue(), '¡El esfuerzo valió la pena!');
    await editor.getByRole('button', { name: 'Compartir imagen' }).click();
    assert.equal(await page.locator('body').getAttribute('data-shared-result'), 'mi-nota-campus.png:image/png');
    await editor.getByRole('button', { name: 'Cerrar' }).click();
    assert.equal(await page.locator('[data-tool-result-cta]').isVisible(), true);
    const result = page.locator('[data-result]');
    const target = page.getByLabel('Nota para aprobar');
    assert.equal(await target.isVisible(), false, 'The passing grade only appears when it is needed');
    await page.getByRole('button', { name: 'Calcular cuánto necesito para aprobar' }).click();
    assert.equal(await page.locator('[data-calculation-mode]').inputValue(), 'needed');
    assert.equal(await page.locator('[data-needed-prompt]').isVisible(), false);
    assert.equal(await target.inputValue(), '13');
    await page.locator('[data-calculate]').click();
    assert.match(await result.innerText(), /al menos una evaluación/);
    await inputs.nth(0).locator('input').nth(1).fill('14');
    await inputs.nth(0).locator('input').nth(2).fill('20');
    await inputs.nth(1).locator('input').nth(1).fill('11');
    await inputs.nth(1).locator('input').nth(2).fill('30');
    await inputs.nth(2).locator('input').nth(0).fill('Examen final');
    await inputs.nth(2).locator('input').nth(2).fill('50');
    await page.locator('[data-calculate]').click();
    assert.equal(await result.locator('strong').innerText(), '13.80', 'A weight without a grade is what is still pending');
    assert.match(await result.innerText(), /te basta 12\.80/);
    assert.equal(await share.isVisible(), false, 'A needed grade is not a result to share');
    assert.equal(await campitoTip.isVisible(), false);
    const neededEvidence = resolve('../output/student-tools-e2e'); await mkdir(neededEvidence, { recursive: true });
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Needed grade fits ${width}px`);
      if (width === 390 || width === 1280) await page.locator('[data-calculator]').screenshot({ path: resolve(neededEvidence, `nota-minima-${width}.png`) });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await target.fill('11');
    assert.equal(await result.locator('strong').innerText(), '—', 'Editing the passing grade clears the old answer');
    await page.locator('[data-calculate]').click();
    assert.equal(await result.locator('strong').innerText(), '9.80');
    await target.fill('25');
    await page.locator('[data-calculate]').click();
    assert.match(await result.innerText(), /nota para aprobar de hasta 20/);
    await target.fill('13');
    await inputs.nth(2).locator('input').nth(1).fill('15');
    await page.locator('[data-calculate]').click();
    assert.match(await result.innerText(), /Ya ingresaste el 100 %/);
    await inputs.nth(2).locator('input').nth(2).fill('60');
    await page.locator('[data-calculate]').click();
    assert.match(await result.innerText(), /suman 110 % y no pueden pasar de 100 %/);
    await inputs.nth(2).locator('input').nth(1).fill('');
    await page.locator('[data-calculate]').click();
    assert.match(await result.innerText(), /suman 110 % y no pueden pasar de 100 %/, 'Pending weights count too');
    await page.locator('[data-calculation-mode]').selectOption('credits');
    assert.equal(await target.isVisible(), false);
    const scaleSelect = page.getByLabel('Escala de notas');
    assert.equal(await scaleSelect.inputValue(), '0-20');
    await inputs.nth(0).locator('input').nth(1).fill('55');
    await inputs.nth(0).locator('input').nth(2).fill('4');
    await page.locator('[data-calculate]').click();
    assert.match(await result.innerText(), /entre 0 y 20.*cambia la escala de notas/s, 'An out of range grade points to the scale');
    await scaleSelect.selectOption('1-7');
    assert.equal(await inputs.nth(0).locator('input').nth(1).inputValue(), '55', 'Changing the scale keeps what was typed');
    await inputs.nth(0).locator('input').nth(1).fill('5.5');
    await page.locator('[data-calculate]').click();
    assert.equal(await result.locator('strong').innerText(), '5.50');
    await share.click();
    assert.match(await editor.locator('[data-share-preview]').getAttribute('aria-label'), /5,50 sobre 7\./);
    await editor.getByRole('button', { name: 'Cerrar' }).click();
    await inputs.nth(0).locator('input').nth(1).fill('0.5');
    await page.locator('[data-calculate]').click();
    assert.match(await result.innerText(), /entre 1 y 7/);
    await page.locator('[data-calculation-mode]').selectOption('needed');
    assert.equal(await target.inputValue(), '4');
    assert.match(await page.locator('[data-target]').innerText(), /En Chile suele ser 4/);
    await inputs.nth(0).locator('input').nth(1).fill('3.5');
    await inputs.nth(0).locator('input').nth(2).fill('60');
    await page.locator('[data-calculate]').click();
    assert.equal(await result.locator('strong').innerText(), '4.75');
    assert.doesNotMatch(await result.innerText(), /redondea/);
    for (const [timezoneId, expected] of [['America/Santiago', '1-7'], ['America/Bogota', '0-5'], ['America/Lima', '0-20']]) {
      const abroad = await browser.newContext({ timezoneId, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      await abroad.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
      const calculator = await abroad.newPage();
      await calculator.goto(page.url());
      await calculator.locator('.calc-row').first().waitFor();
      assert.equal(await calculator.getByLabel('Escala de notas').inputValue(), expected, `Suggested scale in ${timezoneId}`);
      if (expected === '1-7') await calculator.screenshot({ path: resolve(neededEvidence, 'escala-chile-390.png'), fullPage: true, clip: { x: 0, y: 0, width: 390, height: 1500 } });
      await abroad.close();
    }
    // La UPC de Colombia tiene su escala, su redondeo a décimas y un aviso en la calculadora principal.
    for (const [timezoneId, shown] of [['America/Bogota', true], ['America/Lima', false]]) {
      const visit = await browser.newContext({ timezoneId, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      await visit.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
      const tool = await visit.newPage(); tool.on('pageerror', error => errors.push(error.message));
      await tool.goto(`${origin}/herramientas/promedio-ponderado/`); await tool.locator('.calc-row').first().waitFor();
      assert.equal(await tool.locator('[data-local-university]').isVisible(), shown, timezoneId);
      if (shown) { await tool.locator('[data-calculator]').screenshot({ path: resolve(neededEvidence, 'aviso-unicesar-390.png') }); await tool.locator('[data-local-university] a').click(); }
      else await tool.goto(`${origin}/herramientas/promedio-ponderado/unicesar/`);
      await tool.waitForURL('**/unicesar/'); const row = tool.locator('.calc-row'); await row.first().waitFor();
      assert.equal(await tool.getByLabel('Escala de notas').inputValue(), '0-5');
      await tool.getByRole('button', { name: 'Calcular cuánto necesito para aprobar' }).click();
      assert.equal(await tool.getByLabel('Nota para aprobar').inputValue(), '3');
      for (const [index, grade] of [[0, '2.5'], [1, '3']]) { await row.nth(index).locator('input').nth(1).fill(grade); await row.nth(index).locator('input').nth(2).fill('30'); }
      await tool.locator('[data-calculate]').click();
      const output = tool.locator('[data-result]');
      assert.equal(await output.locator('strong').innerText(), '3.25');
      assert.match(await output.innerText(), /que la Unicesar sube a 3\. .*al menos 3\.25, que cuenta como 3\.3\./);
      await tool.getByLabel('Escala de notas').selectOption('0-20');
      await tool.locator('[data-calculate]').click();
      assert.doesNotMatch(await output.innerText(), /Unicesar/, 'Another scale drops the university rules');
      await tool.getByLabel('Escala de notas').selectOption('0-5');
      for (const width of [320, 390, 1280]) {
        await tool.setViewportSize({ width, height: 844 });
        assert.equal(await tool.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `unicesar fits ${width}px`);
        if (shown && width !== 320) await tool.screenshot({ path: resolve(neededEvidence, `unicesar-${width}.png`), fullPage: true });
      }
      await visit.close();
    }
    // En la página de una universidad manda su reglamento, aunque el navegador esté en otro país.
    for (const [slug, passing, answer, rounding] of [['utp', '12', '12.25', /llegar a 11\.5, que la UTP sube a 12\./], ['upn', '12', '12.25', /que la UPN sube a 12\./], ['cientifica', '13', '14.75', /llegar a 12\.5, que la Científica sube a 13\./], ['continental', '10.5', '9.75', null], ['usil', '11', '9.75', /llegar a 10\.5, que la USIL sube a 11\./], ['usmp', '11', '9.75', /que la USMP sube a 11\./]]) {
      const local = await browser.newContext({ timezoneId: 'America/Santiago', viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      await local.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
      const tool = await local.newPage(); tool.on('pageerror', error => errors.push(error.message));
      await tool.goto(`${origin}/herramientas/promedio-ponderado/${slug}/`);
      const row = tool.locator('.calc-row'); await row.first().waitFor();
      assert.equal(await tool.getByLabel('Escala de notas').inputValue(), '0-20');
      await tool.getByRole('button', { name: 'Calcular cuánto necesito para aprobar' }).click();
      assert.equal(await tool.getByLabel('Nota para aprobar').inputValue(), passing);
      for (const [index, grade, weight] of [[0, '12', '40'], [1, '9', '20']]) {
        await row.nth(index).locator('input').nth(1).fill(grade); await row.nth(index).locator('input').nth(2).fill(weight);
      }
      await tool.locator('[data-calculate]').click();
      const output = tool.locator('[data-result]');
      assert.equal(await output.locator('strong').innerText(), answer, slug);
      assert.equal(await tool.getByRole('link', { name: 'Ver profesores y cursos de verano 2027' }).count(), 0, `${slug} does not point to UPC courses`);
      assert.equal(await tool.getByRole('link', { name: 'Consultar mis notas con Campus' }).count(), slug === 'upn' ? 1 : 0, slug);
      if (rounding) assert.match(await output.innerText(), rounding); else assert.doesNotMatch(await output.innerText(), /redondea|sube/);
      if (slug === 'usil') {
        assert.match(await output.innerText(), /necesitas al menos 9\.5, que cuenta como 10\./);
        await tool.locator('[data-calculator]').screenshot({ path: resolve(neededEvidence, 'usil-redondeo-390.png') });
      } else assert.doesNotMatch(await output.innerText(), /cada evaluación/, slug);
      if (slug === 'utp') {
        // Con otra nota para aprobar, el redondeo de la universidad deja de aplicarse.
        await tool.getByLabel('Nota para aprobar').fill('14');
        await tool.locator('[data-calculate]').click();
        assert.equal(await output.locator('strong').innerText(), '18.50');
        assert.doesNotMatch(await output.innerText(), /UTP/);
        await tool.getByLabel('Nota para aprobar').fill(passing);
        await row.nth(1).locator('input').nth(1).fill(''); await row.nth(1).locator('input').nth(2).fill('');
        await row.first().locator('input').nth(1).fill('10'); await row.first().locator('input').nth(2).fill('85');
        await tool.locator('[data-calculate]').click();
        assert.equal(await output.locator('strong').innerText(), '20.00', 'Rounding makes 20 enough');
        await tool.locator('[data-calculator]').screenshot({ path: resolve(neededEvidence, 'utp-redondeo-390.png') });
      }
      await tool.getByLabel('Escala de notas').selectOption('0-5');
      assert.equal(await tool.getByLabel('Nota para aprobar').inputValue(), '3');
      await tool.getByLabel('Escala de notas').selectOption('0-20');
      assert.equal(await tool.getByLabel('Nota para aprobar').inputValue(), passing, 'The university grade returns with its scale');
      const sent = await tool.evaluate(() => JSON.parse(sessionStorage.getItem('campus-analytics-debug') ?? '[]').filter(item => item.event.startsWith('campus_tool_')));
      assert.ok(sent.some(item => item.event === 'campus_tool_completed'));
      for (const item of sent) { assert.equal(item.properties.page, 'tool_average'); assert.equal('grade' in item.properties || 'credits' in item.properties, false); }
      for (const width of [320, 390, 768, 1280]) {
        await tool.setViewportSize({ width, height: 900 });
        assert.equal(await tool.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${slug} fits ${width}px`);
        assert.equal(await tool.getByRole('link', { name: 'Promedio ponderado UPC' }).isVisible(), true, `${slug} links to the other calculators at ${width}px`);
        if (width === 390 || width === 1280) await tool.evaluate(() => scrollTo(0, 0));
        if (width === 390 || width === 1280) await tool.screenshot({ path: resolve(neededEvidence, `${slug}-${width}.png`), fullPage: true });
      }
      await local.close();
    }
    const events = await page.evaluate(() => JSON.parse(sessionStorage.getItem('campus-analytics-debug') ?? '[]'));
    assert.ok(events.some(item => item.event === 'campus_tool_completed' && item.properties.calculation_scale === '1-7'));
    assert.ok(events.some(item => item.event === 'campus_tool_completed' && item.properties.calculation_mode === 'needed'));
    assert.ok(events.some(item => item.event === 'campus_tool_completed' && item.properties.calculation_mode === 'percentages'));
    assert.ok(events.some(item => item.event === 'campus_tool_result_invalid' && item.properties.invalid_reason === 'percent_sum'));
    const toolEvents = events.filter(item => item.event.startsWith('campus_tool_'));
    for (const item of toolEvents) {
      assert.equal(item.properties.tool, 'average');
      assert.equal(item.properties.page, 'tool_average');
      for (const key of ['grade', 'target', 'credits', 'result', 'course', 'text', 'name', 'email']) assert.equal(key in item.properties, false);
      assert.ok(!JSON.stringify(item).includes('Curso privado'));
    }
    const evidence = resolve('../output/student-tools-e2e'); await mkdir(evidence, { recursive: true });
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Calculator fits ${width}px`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('[data-calculator]').screenshot({ path: resolve(evidence, 'calculadora-movil.png') });
    await page.goto(origin + '/profes/upc/?utm_source=email&utm_campaign=123456');
    assert.match(await page.locator('[data-review-invite]').innerText(), /Tu nombre no se muestra/);
    await page.getByRole('link', { name: 'Elegir profesor para mi reseña' }).click();
    await page.getByRole('heading', { name: 'Docente de prueba' }).getByRole('link').click();
    await page.locator('[data-review-invite]').click();
    await page.locator('[name=text]').fill('Explica con ejemplos claros y revisa ejercicios en cada clase.');
    await page.getByRole('button', { name: 'Revisar mi reseña' }).click();
    assert.equal(posts.length, 0, 'Previewing must not publish the review');
    await page.getByRole('button', { name: 'Confirmar y enviar' }).click();
    await page.getByRole('heading', { name: 'Reseña recibida', exact: true }).waitFor();
    assert.equal(posts.length, 1);
    const reviewEvents = await page.evaluate(() => JSON.parse(sessionStorage.getItem('campus-analytics-debug') ?? '[]'));
    for (const event of ['campus_review_form_started', 'campus_review_previewed', 'campus_review_received']) assert.ok(reviewEvents.some(item => item.event === event), event);
    for (const event of reviewEvents.filter(item => item.event.startsWith('campus_review_'))) assert.equal('text' in event.properties, false);
    assert.deepEqual(errors, []);
    console.log('Student tools and reviews: credit weighting, zero grade, 100% validation, stale state, responsive layout, redacted telemetry and explicit review confirmation passed. No production writes.');
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
}
