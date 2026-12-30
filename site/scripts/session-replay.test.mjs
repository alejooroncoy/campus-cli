import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const key = 'phc_' + 'A'.repeat(43);
const site = 'https://campus.replay.test';
const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const csp = vercel.headers.flatMap(group => group.headers).find(header => header.key === 'Content-Security-Policy').value;
const { outputFiles } = await build({
  stdin: { contents: `import { analyticsHeaders, setupAnalytics } from './src/scripts/analytics.ts'; setupAnalytics(); window.testAnalyticsHeaders = analyticsHeaders;`, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'import.meta.env': JSON.stringify({ DEV: false, PUBLIC_POSTHOG_KEY: key, PUBLIC_POSTHOG_SESSION_REPLAY: 'true' }) },
});
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    serviceWorkers: 'block',
  });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
    Object.defineProperty(navigator, 'userAgentData', { get: () => ({ brands: [{ brand: 'Chromium', version: '140' }] }) });
  });
  await context.addCookies([{ name: 'campus_session', value: 'private-cookie', url: site }]);
  const page = await context.newPage();
  const events = [];
  const configs = [];
  const errors = [];
  const requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    requests.push(url.pathname);
    if (url.origin !== site) return route.abort();
    if (url.pathname === '/test.js') return route.fulfill({ contentType: 'text/javascript', body: outputFiles[0].text });
    if (url.pathname.startsWith('/c-events/')) {
      assert.equal((await request.allHeaders()).cookie, undefined, 'Do not forward the Campus session cookie');
      if (url.pathname.endsWith('/config')) {
        configs.push(url.pathname);
        return route.fulfill({ json: { hasFeatureFlags: false, sessionRecording: { endpoint: '/s/', sampleRate: 1 } } });
      }
      const body = request.postDataBuffer();
      if (body) {
        const raw = body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body).toString() : body.toString();
        const payload = JSON.parse(raw);
        const batch = Array.isArray(payload) ? payload : payload.batch ?? [payload];
        events.push(...batch.map(event => ({ ...event, endpoint: url.pathname })));
      }
      return route.fulfill({ json: { status: 'Ok' } });
    }
    return route.fulfill({ contentType: 'text/html', headers: { 'content-security-policy': csp }, body: `<!doctype html><html><head><link rel="stylesheet" href="/campus-home.css?v=1" crossorigin="anonymous"></head><body>
      <main><h1>private-dom-text</h1><button type="button">Interactuar</button>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><use href="/assets/lucide.svg#arrow-right"></use></svg>
      <form><input type="text" value="private-input"><input type="hidden" value="private-hidden"></form>
      <a href="/app/asistente/?code=private-link" title="private-title">Campus</a></main>
      <script type="module" src="/test.js"></script></body></html>` });
  });

  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/c-events/batch/', { timeout: 5_000 }),
    page.goto(`${site}/app/asistente/`),
  ]).catch(async error => {
    const headers = await page.evaluate(() => window.testAnalyticsHeaders?.() ?? null);
    throw new Error(JSON.stringify({ errors, requests, headers }), { cause: error });
  });
  assert.equal(configs.length, 0, 'Private pages do not start the recorder');
  await page.goto(`${site}/?code=private-query#private-hash`);
  await page.getByRole('button', { name: 'Interactuar' }).click();
  const deadline = Date.now() + 12_000;
  while (!events.some(event => event.event === '$snapshot')) {
    if (Date.now() >= deadline) assert.fail(`Missing replay payload: ${JSON.stringify({ configs, errors, events: events.map(event => event.event) })}`);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const snapshot = events.find(event => event.event === '$snapshot');
  const pageView = events.find(event => event.event === '$pageview' && event.properties.$pathname === '/');
  assert.equal(snapshot.endpoint, '/c-events/s/');
  assert.equal(snapshot.properties.$session_id, pageView.properties.$session_id);
  assert.equal(snapshot.properties.$window_id, pageView.properties.$window_id);
  assert.equal(snapshot.properties.distinct_id, pageView.properties.distinct_id);
  assert.equal(snapshot.properties.token, key);
  const decoded = snapshot.properties.$snapshot_data.map(event => ({
    ...event,
    data: JSON.stringify(event.data, (_key, value) => typeof value === 'string' && value.startsWith('\x1f\x8b')
      ? JSON.parse(gunzipSync(Buffer.from(value, 'latin1')).toString()) : value),
  }));
  assert.ok(decoded.some(event => event.type === 2), 'A replay must contain a full DOM snapshot');
  const fullSnapshot = decoded.filter(event => event.type === 2).map(event => event.data).join('\n');
  assert.match(fullSnapshot, /"viewBox":"0 0 24 24"/, 'Safe SVG viewBox must be kept for replay rendering');
  assert.match(fullSnapshot, /"crossorigin":"anonymous"/, 'Stylesheet crossorigin attribute must be kept');
  assert.match(fullSnapshot, /\/assets\/lucide\.svg#arrow-right/, 'SVG sprite icon hash must be kept');
  assert.doesNotMatch(JSON.stringify(decoded), /private-(?:dom-text|input|hidden|link|title|query|hash|cookie)/);
  assert.ok(decoded.some(event => event.type === 4 && event.data.includes(`${site}/`)), 'The replay keeps the canonical public URL');
  console.log('PostHog Replay: real SDK, shared identity and session, private page exclusion, and sanitized cookie-free snapshots passed.');
} finally {
  await browser.close();
}
