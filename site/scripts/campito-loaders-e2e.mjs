import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const browser = await chromium.launch();
try {
  for (const mode of ['normal', 'reduce', 'saveData']) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 },
      reducedMotion: mode === 'reduce' ? 'reduce' : 'no-preference' });
    if (mode === 'saveData') await page.addInitScript(() =>
      Object.defineProperty(navigator.connection, 'saveData', { value: true }));
    page.setDefaultTimeout(5000);
    const session = Promise.withResolvers(), library = Promise.withResolvers();
    const videos = [];
    await page.route('**/*', async route => {
      const { hostname, pathname } = new URL(route.request().url());
      if (hostname !== '127.0.0.1') return route.abort();
      if (pathname.includes('/session/')) {
        await session.promise;
        return route.fulfill({ json: { authenticated: true, universityConfirmed: true } });
      }
      if (pathname.includes('/library/mine')) await library.promise;
      if (pathname.startsWith('/api/')) return route.fulfill({ json: { works: [], notes: [], downloads: {} } });
      if (/\/campu\/load\/.*\.(mov|webm)$/.test(pathname)) videos.push(pathname.split('/').pop());
      return route.fulfill({ path: resolve('dist', '.' + pathname + (pathname.endsWith('/') ? 'index.html' : '')) }).catch(() => route.abort());
    });
    await page.goto('http://127.0.0.1/app/mi-biblioteca/', { waitUntil: 'domcontentloaded' });
    const playing = scene => page.waitForFunction(s => {
      const v = document.querySelector('campito-loop[scene="'+s+'"]')?.shadowRoot?.querySelector('video');
      return v && !v.paused && v.currentTime > 0 && getComputedStyle(v).visibility === 'visible';
    }, scene);
    await page.locator('.campus-opening').waitFor();
    if (mode === 'normal') {
      await playing('hello');
      assert.deepEqual([...new Set(videos)], ['hello.webm']);
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/inicio.png' });
    } else {
      await page.waitForTimeout(550);
      assert.deepEqual(videos, []);
    }
    session.resolve();
    await page.locator('.campus-opening').waitFor({ state: 'hidden' });
    if (mode === 'normal') {
      await playing('load');
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/apuntes.png' });
    }
    library.resolve();
    await page.locator('campito-loop[scene="load"]').waitFor({ state: 'hidden' });
    await page.waitForTimeout(450);
    assert.deepEqual([...new Set(videos)], mode === 'normal' ? ['hello.webm', 'load.webm'] : []);
    if (mode === 'normal') {
      const show = scene => page.evaluate(name => {
        const loop = document.createElement('campito-loop');
        loop.setAttribute('scene', name);
        document.body.replaceChildren(loop);
      }, scene);
      await show('check');
      await page.waitForTimeout(100);
      await show('write');
      await playing('write');
      assert.ok(!videos.includes('check.webm'), 'Una espera breve descargó video');
      await show('check');
      await playing('check');
    }
    await page.close();
    console.log('Campito OK', mode);
  }
} finally {
  await browser.close();
}
