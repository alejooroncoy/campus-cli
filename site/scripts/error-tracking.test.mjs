import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { gunzipSync } from 'node:zlib';

const contractBundle = await build({ entryPoints: ['src/scripts/error-tracking.ts'], bundle: true, format: 'esm', write: false });
const { browserException, safeExceptionProperties } = await import(`data:text/javascript;base64,${Buffer.from(contractBundle.outputFiles[0].text).toString('base64')}`);
const unsafe = safeExceptionProperties({exception_visibility:'private',exception_family:'private',exception_meta_android:'private',exception_script_origin:'private'});
assert.equal(JSON.stringify(unsafe).includes('private'),false);
const fingerprints = [];
for (const stack of [
  'TypeError: private message\n    at fail (https://campus.analytics.test/_astro/app.js:12:8)',
  'fail@https://campus.analytics.test/_astro/app.js:12:8',
  'https://campus.analytics.test/_astro/app.js:12:8',
]) {
  const error = new TypeError('private message'); error.stack = stack;
  const props = browserException(error, 'window_error', 'https://campus.analytics.test');
  assert.deepEqual(props.$exception_list[0].stacktrace.frames, [{ filename: '/_astro/app.js', lineno: 12, colno: 8, in_app: true }]);
  assert.equal(JSON.stringify(props).includes('private'), false);
  fingerprints.push(props.$exception_fingerprint);
}
assert.equal(new Set(fingerprints).size, 1, 'Equivalent Chromium, Firefox and Safari frames group together');
const elsewhere = new TypeError(); elsewhere.stack = 'fail@https://campus.analytics.test/_astro/app.js:13:8';
assert.notEqual(browserException(elsewhere, 'window_error', 'https://campus.analytics.test').$exception_fingerprint, fingerprints[0]);

const eventOnly=browserException(null,'window_error','https://campus.analytics.test',{
  filename:'https://campus.analytics.test/_astro/app.js',lineno:19,colno:7,message:'private student message',
});
assert.deepEqual(eventOnly.$exception_list[0].stacktrace?.frames,[{filename:'/_astro/app.js',lineno:19,colno:7,in_app:true}]);
assert.equal(JSON.stringify(eventOnly).includes('private'),false);
const opaque=browserException(null,'window_error','https://campus.analytics.test',{message:'Script error.',filename:''});
const resize=browserException(null,'window_error','https://campus.analytics.test',{
  message:'ResizeObserver loop completed with undelivered notifications.',filename:'https://campus.analytics.test/',
});
assert.equal(opaque.exception_code,'opaque_script');assert.equal(resize.exception_code,'resize_observer_loop');
assert.notEqual(opaque.$exception_fingerprint,resize.$exception_fingerprint);
for(const filename of ['https://external.example/private.js','https://campus.analytics.test/_astro/app.js?token=private','data:text/javascript,private']){
  const value=browserException(null,'window_error','https://campus.analytics.test',{filename,lineno:1,colno:2,message:'private'});
  assert.equal(value.$exception_list[0].stacktrace,undefined);assert.equal(JSON.stringify(value).includes('private'),false);
}

// Scripts clásicos propios de la app: deben conservar su ubicación como los bundles de Astro.
for (const [filename, query] of [['/assets/campus-bootstrap-8e8c978a11d9445a16b0457d.js', ''], ['/campus-session-bootstrap.js', '?v=4'],
  ['/campus-conversation-bootstrap.js', '?v=1']]) {
  const error = new TypeError('private'); error.stack = `TypeError: private\n    at run (https://campus.analytics.test${filename}${query}:4:9)`;
  const props = browserException(error, 'unhandled_rejection', 'https://campus.analytics.test');
  assert.deepEqual(props.exception_frames, [{ filename, lineno: 4, colno: 9, in_app: true }]);
  assert.equal(props.exception_origin, 'first_party');
}
for (const filename of ['/assets/otra-cosa.js', '/assets/campus-bootstrap-PRIVATE.js']) {
  const error = new TypeError(); error.stack = `TypeError\n    at run (https://campus.analytics.test${filename}:4:9)`;
  const props = browserException(error, 'unhandled_rejection', 'https://campus.analytics.test');
  assert.deepEqual(props.exception_frames, []);
  assert.equal(props.exception_origin, 'first_party', 'Same-origin script without an allowed path still counts as first party');
}
// Solo la versión fija del arranque: otra query o una ruta sin versión permitida no se exporta.
for (const url of ['/campus-session-bootstrap.js?v=4&token=private', '/assets/campus-bootstrap-8e8c978a11d9445a16b0457d.js?v=4']) {
  const error = new TypeError(); error.stack = `TypeError\n    at run (https://campus.analytics.test${url}:4:9)`;
  assert.deepEqual(browserException(error, 'unhandled_rejection', 'https://campus.analytics.test').exception_frames, []);
}
// En V8 el mensaje es texto libre: una URL dentro de él no decide el origen.
const urlInMessage = new TypeError('see https://evil.example/x.js:1:2');
urlInMessage.stack = 'TypeError: see https://evil.example/x.js:1:2\n    at run (https://campus.analytics.test/_astro/app.js:3:4)';
assert.equal(browserException(urlInMessage, 'unhandled_rejection', 'https://campus.analytics.test').exception_origin, 'first_party');
const onlyMessage = new TypeError('see https://evil.example/x.js:1:2');
onlyMessage.stack = 'TypeError: see https://evil.example/x.js:1:2\n    at <anonymous>';
assert.equal(browserException(onlyMessage, 'unhandled_rejection', 'https://campus.analytics.test').exception_origin, 'unavailable');
// Un mensaje enorme no debe bloquear la página al leer el stack.
const huge = new TypeError(); huge.stack = 'a'.repeat(50_000) + '\n' + 'a-'.repeat(25_000);
const started = performance.now();
browserException(huge, 'unhandled_rejection', 'https://campus.analytics.test');
assert.ok(performance.now() - started < 100, 'Stack parsing stays fast on long lines');
// Una extensión que envuelve código propio no oculta el error de la página.
const wrapped = new TypeError();
wrapped.stack = 'TypeError\n    at run (https://campus.analytics.test/_astro/a.js:1:2)\n    at wrap (chrome-extension://abcdefghijklmnop/w.js:3:4)';
assert.equal(browserException(wrapped, 'unhandled_rejection', 'https://campus.analytics.test').exception_origin, 'first_party');
// Un stack de extensión se distingue del código de la página y no exporta su URL.
const fromExtension = new ReferenceError('chrome is not defined');
fromExtension.stack = 'ReferenceError: chrome is not defined\n    at x (chrome-extension://abcdefghijklmnop/private.js:1:2)';
const extensionProps = browserException(fromExtension, 'unhandled_rejection', 'https://campus.analytics.test');
assert.equal(extensionProps.exception_origin, 'extension');
assert.equal(JSON.stringify(extensionProps).includes('abcdefghijklmnop'), false);
const thirdParty = new TypeError(); thirdParty.stack = 'TypeError\n    at x (https://cdn.example/lib.js:1:2)';
assert.equal(browserException(thirdParty, 'unhandled_rejection', 'https://campus.analytics.test').exception_origin, 'cross_origin');
thirdParty.stack += '\n    at wrap (chrome-extension://abcdefghijklmnop/w.js:3:4)';
assert.equal(browserException(thirdParty, 'window_error', 'https://campus.analytics.test',
  { filename: 'chrome-extension://abcdefghijklmnop/w.js' }).exception_origin, 'cross_origin');
// ReferenceError: solo el identificador que falta, con las redacciones de Chromium, Firefox y Safari.
const missingFingerprints = new Set();
for (const message of ['requestIdleCallback is not defined', "Can't find variable: requestIdleCallback"]) {
  const props = browserException(new ReferenceError(message), 'unhandled_rejection', 'https://campus.analytics.test');
  assert.equal(props.exception_missing, 'requestIdleCallback');
  missingFingerprints.add(props.$exception_fingerprint);
}
assert.equal(missingFingerprints.size, 1, 'The same missing name groups across browsers');
assert.notEqual(browserException(new ReferenceError('structuredClone is not defined'), 'unhandled_rejection', 'https://campus.analytics.test').$exception_fingerprint,
  [...missingFingerprints][0], 'Different missing names are different issues');
assert.equal(browserException(new ReferenceError("Cannot access 'state' before initialization"), 'unhandled_rejection', 'https://campus.analytics.test').exception_missing, 'state');
for (const message of ['alumno juan perez is not defined', 'no es un identificador', 'a'.repeat(80) + ' is not defined']) {
  const props = browserException(new ReferenceError(message), 'unhandled_rejection', 'https://campus.analytics.test');
  assert.equal(props.exception_missing, undefined);
  assert.equal(JSON.stringify(props).includes('juan'), false);
}
assert.equal(browserException(new TypeError('foo is not defined'), 'window_error', 'https://campus.analytics.test').exception_missing, undefined,
  'Only ReferenceError exports a name');

const { outputFiles } = await build({ stdin: { contents: `
  import { track, analyticsSession } from './src/scripts/analytics.ts';
  window.runErrors = () => {
    analyticsSession({ authenticated: true, plan: 'free', analyticsId: 'campus:fixture_account_123', analyticsAudience: 'test' });
    track('campus_flow_failed', { step: 'question', error_kind: 'rejected', message: 'private message' });
    window.dispatchEvent(new ErrorEvent('error', { error: null, message: 'private event-only message',
      filename: 'https://campus.analytics.test/_astro/event-only.js', lineno: 17, colno: 3 }));
    setTimeout(() => { throw new TypeError('private runtime message'); }, 0);
    setTimeout(() => { Promise.reject('private rejection value'); }, 0);
  };
`, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, format: 'esm', platform: 'browser', write: false,
  define: { 'import.meta.env': JSON.stringify({ DEV: false, PUBLIC_POSTHOG_KEY: 'phc_' + 'A'.repeat(43) }) } });
const browser = await chromium.launch({ headless: true });
try {
  // Exercise the real window listeners with a local debug buffer, without sending any analytics.
  const facebook = 'Mozilla/5.0 (Linux; Android 14) Chrome/140.0 Mobile [FB_IAB/FB4A;FBAV/1]';
  for (const [userAgent, metaAndroid] of [
    [facebook, true], ['Mozilla/5.0 (Linux; Android 14; wv) Instagram 1', true],
    ['Mozilla/5.0 (Linux; Android 14) Chrome/140.0 Mobile', false], ['Mozilla/5.0 (iPhone) Instagram 1', false],
  ]) {
    const tab = await browser.newPage({ userAgent });
    await tab.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await tab.goto('http://localhost/upc/verano-2027/');
    await tab.addScriptTag({ type: 'module', content: outputFiles[0].text });
    await tab.waitForFunction(() => typeof window.runErrors === 'function');
    const log = await tab.evaluate(async () => {
      const emit = (error = new Error('private'), filename = '') => {
        error.stack = 'Error: private\n    at <anonymous>:1:1';
        dispatchEvent(new ErrorEvent('error', { error, filename, lineno: 1, colno: 1 }));
      };
      emit();
      await new Promise(resolve => setTimeout(resolve, 160)); // no navigation
      emit(new TypeError('private'));
      emit(new Error('private'), location.origin + '/_astro/app.js');
      emit(new Error('private'), 'https://external.example/private.js');
      emit(new class CustomError extends Error {}('private'));
      const reason = new Error('private');
      reason.stack = '';
      dispatchEvent(new PromiseRejectionEvent('unhandledrejection', { promise: Promise.resolve(), reason }));
      emit();
      dispatchEvent(new PageTransitionEvent('pagehide'));
      dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      emit(); // back-forward cache restore starts a new visit
      await new Promise(resolve => setTimeout(resolve, 160)); // a pending timer must not report twice
      return JSON.parse(sessionStorage.getItem('campus-analytics-debug'));
    });
    assert.equal(log.length, 8);
    assert.equal(log[0].properties.$exception_fingerprint, 'campus-web:e41edc7d');
    assert.equal(log[1].properties.exception_type, 'TypeError');
    assert.equal(log[2].properties.exception_origin, 'first_party');
    assert.equal(log[3].properties.exception_origin, 'cross_origin');
    assert.equal(log[5].properties.exception_source, 'unhandled_rejection');
    assert.equal(log[5].properties.exception_family, 'plain');
    assert.equal(log[4].properties.exception_family, 'custom');
    assert.equal(log[5].properties.exception_meta_android, metaAndroid);
    assert.equal(log[0].properties.exception_visibility, 'visible');
    assert.equal(log[2].properties.exception_visibility, undefined);
    assert.deepEqual(log.map(item => item.event), [
      ...Array(6).fill('$exception'), metaAndroid ? 'campus_meta_webview_exit_error' : '$exception', '$exception',
    ]);
    assert.equal(log[6].properties.page, 'verano');
    assert.equal(JSON.stringify(log).includes('private'), false);
    const exit = await tab.evaluate(() => {
      dispatchEvent(new PageTransitionEvent('pagehide'));
      dispatchEvent(new ErrorEvent('error', {message:'Script error.'}));
      return JSON.parse(sessionStorage.getItem('campus-analytics-debug')).at(-1);
    });
    assert.equal(exit.event, '$exception');
    assert.equal(exit.properties.exception_visibility, 'pagehide');
    assert.equal(exit.properties.exception_code, 'opaque_script');
    assert.equal(exit.properties.exception_family, 'absent');
    assert.equal(exit.properties.exception_script_origin, undefined);
    // A real cross-origin classic script redacts the error and filename. Its
    // element is only available synchronously, while the error listener runs.
    await tab.route('https://example.invalid/**', route => route.fulfill({
      contentType: 'application/javascript', body: "throw new Error('private message')",
    }));
    await tab.addScriptTag({ url: 'https://example.invalid/private.js?token=private' });
    const opaqueScript = await tab.evaluate(() => JSON.parse(sessionStorage.getItem('campus-analytics-debug')).at(-1));
    assert.equal(opaqueScript.event, '$exception');
    assert.equal(opaqueScript.properties.exception_script_origin, 'cross_origin');
    assert.equal(opaqueScript.properties.$exception_fingerprint, exit.properties.$exception_fingerprint);
    assert.doesNotMatch(JSON.stringify(opaqueScript), /private|example\.invalid/);
    // Exercise a real Chromium ErrorEvent with the source URL used by the injected
    // Android logger. The test never loads third-party code or sends telemetry.
    await tab.evaluate(() => {
      dispatchEvent(new PageTransitionEvent('pageshow'));
      sessionStorage.removeItem('campus-analytics-debug');
    });
    await tab.addScriptTag({ content: `setTimeout(function sendBeforeUnloadMessage() {
      throw new Error('Error invoking postMessage: Java object is gone');
    }, 0);
    //# sourceURL=iabjs://navigation_performance_logger_android` });
    await tab.waitForFunction(() => sessionStorage.getItem('campus-analytics-debug'));
    const bridge = await tab.evaluate(async () => {
      const script = 'iabjs://navigation_performance_logger_android';
      const native = 'Error invoking postMessage: Java object is gone';
      function emit(filename, message, stack) {
        const error = new Error(message);
        error.stack = 'Error: ' + message + '\n    at sendDataToNative (' + stack + ':1:3)';
        dispatchEvent(new ErrorEvent('error', { error, filename }));
      }
      emit('', native, script);
      emit(script, native, location.origin + '/_astro/app.js');
      emit(location.origin + '/_astro/app.js', native, script);
      emit(script, 'private', script);
      emit(script + '.invalid', native, script + '.invalid');
      emit('', script, '<anonymous>');
      await new Promise(resolve => setTimeout(resolve, 160));
      return JSON.parse(sessionStorage.getItem('campus-analytics-debug'));
    });
    const diagnostic = metaAndroid ? 'campus_meta_webview_bridge_error' : '$exception';
    assert.deepEqual(bridge.map(item => item.event), [diagnostic, diagnostic, ...Array(5).fill('$exception')]);
    assert.deepEqual(bridge.slice(2, 4).map(item => item.properties.exception_origin), ['first_party', 'first_party']);
    assert.doesNotMatch(JSON.stringify(bridge), /private|iabjs|Java object|navigation_performance_logger_android/);
    await tab.close();
  }
  const context = await browser.newContext({ serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36' });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
    Object.defineProperty(navigator, 'userAgentData', { get: () => ({ brands: [{ brand: 'Chromium', version: '140' }] }) });
  });
  const page = await context.newPage(), events = [], unexpected = [];
  let done;
  const received = new Promise(resolve => { done = resolve; });
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin === 'https://campus.analytics.test') {
      if (url.pathname === '/_astro/error-fixture.js') return route.fulfill({ contentType: 'text/javascript', body: outputFiles[0].text });
      if (url.pathname === '/app/asistente/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><script type="module" src="/_astro/error-fixture.js"></script>' });
      if (url.pathname === '/c-events/batch/') {
        assert.equal(req.headers().cookie, undefined);
        const bytes = req.postDataBuffer();
        const body = JSON.parse((bytes[0] === 0x1f ? gunzipSync(bytes) : bytes).toString());
        events.push(...(body.batch ?? (Array.isArray(body) ? body : [body])));
        await route.fulfill({ contentType: 'application/json', body: '{"status":"Ok"}' });
        if (events.filter(e => e.event === '$exception').length >= 4
          && new Set(events.filter(e => e.event === '$exception').map(e => e.properties.exception_source)).size === 3) done();
        return;
      }
    }
    unexpected.push(url.origin + url.pathname);
    await route.abort();
  });
  await page.goto('https://campus.analytics.test/app/asistente/?code=private-oauth');
  await page.waitForFunction(() => typeof window.runErrors === 'function');
  await page.evaluate(() => {
    for (let i = 0; i < 20; i++) {
      const reason = new TypeError('private extension message');
      reason.stack = 'TypeError\n    at run (chrome-extension://private/background.js:3:4)';
      dispatchEvent(new PromiseRejectionEvent('unhandledrejection', { promise: Promise.resolve(), reason }));
    }
  });
  await page.evaluate(() => window.runErrors());
  let timer;
  try { await Promise.race([received, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Missing exception sources: ' + JSON.stringify(events))), 15_000); })]); }
  finally { clearTimeout(timer); }
  const exceptions = events.filter(e => e.event === '$exception');
  const extensions = events.filter(e => e.event === 'campus_browser_extension_error');
  assert.equal(extensions.length, 1, 'A noisy extension emits one diagnostic per document');
  assert.equal(JSON.stringify(extensions).includes('private'), false);
  assert.equal(exceptions.length, 4, 'Each handled, stack-less or unhandled failure is captured once');
  assert.equal(events.filter(e => e.event === 'campus_flow_failed').length, 1, 'Preserve the existing product event');
  for (const { properties: props } of exceptions) {
    assert.equal(props.distinct_id, 'campus:fixture_account_123');
    assert.equal(props.page, 'assistant');
    assert.equal(props.analytics_audience, 'test');
    assert.ok(props.$session_id);
    assert.match(props.$exception_fingerprint, /^campus-web:[a-f0-9]{8}$/);
    assert.ok(props.$exception_list.length);
    assert.equal(JSON.stringify(props).includes('private'), false);
  }
  const eventOnly = exceptions.find(e => e.properties.exception_frames.some(frame => frame.filename === '/_astro/event-only.js')).properties;
  assert.equal(eventOnly.exception_origin,'first_party');
  assert.deepEqual(eventOnly.exception_frames,[{filename:'/_astro/event-only.js',lineno:17,colno:3,in_app:true}]);
  const runtime = exceptions.find(e => e.properties.exception_source === 'window_error' && e.properties.$exception_list[0].type === 'TypeError').properties;
  assert.equal(runtime.$exception_list[0].type, 'TypeError');
  assert.ok(runtime.$exception_list[0].stacktrace.frames.some(frame => frame.filename === '/_astro/error-fixture.js'));
  assert.equal(runtime.$exception_handled, false);
  // Older tabs persisted extension failures before the SDK loaded or after
  // a failed upload. Neither retry path goes through the live error listener.
  const legacy = { page: 'verano', ...safeExceptionProperties({
    page: 'verano', exception_type: 'TypeError', exception_origin: 'extension',
    exception_source: 'unhandled_rejection', exception_code: 'exception', exception_frames: [],
  }) };
  assert.equal(legacy.$exception_fingerprint, 'campus-web:12bc7c09');
  const saved = await page.evaluate(({legacy, runtime}) => {
    const key = 'ph_campus_analytics_v2_phc_' + 'A'.repeat(43);
    const state = JSON.parse(localStorage.getItem(key));
    const old = { event: '$exception', properties: legacy };
    const pending = Array(20).fill(old);
    sessionStorage.setItem('campus-analytics-pending-v1', JSON.stringify([...pending,
      { event: '$exception', properties: { ...legacy, exception_origin: 'unavailable' } }]));
    const sdkItem = properties => ({ message: { event: '$exception', uuid: crypto.randomUUID(),
      timestamp: new Date().toISOString(), distinct_id: 'old-visitor',
      properties: { ...properties, distinct_id: 'old-visitor', $session_id: 'old-session', $window_id: 'old-tab' } } });
    const control = sdkItem(runtime);
    state.queue = [...pending.map(() => sdkItem(legacy)), control];
    localStorage.setItem(key, JSON.stringify(state));
    return { diagnostic: state.queue[0].message.uuid, control: control.message.uuid };
  }, { legacy, runtime });
  events.length = 0;
  await page.reload();
  const deadline = Date.now() + 5000;
  while (!events.some(e => e.uuid === saved.control) || !events.some(e => e.properties.exception_origin === 'unavailable')) {
    if (Date.now() > deadline) throw Error('Missing retried application errors');
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(events.some(e => e.properties.$exception_fingerprint === legacy.$exception_fingerprint), false);
  assert.equal(events.filter(e => e.event === '$exception').length, 2);
  assert.equal(events.find(e => e.uuid === saved.control).properties.$exception_fingerprint, runtime.$exception_fingerprint);
  const diagnostics = events.filter(e => e.event === 'campus_browser_extension_error');
  assert.equal(diagnostics.length, 2, 'Keep one diagnostic for each distinct historical context');
  assert.equal(diagnostics.find(e => e.uuid === saved.diagnostic).properties.$session_id, 'old-session');
  assert.ok(diagnostics.every(e => e.properties.page === 'verano' && !Object.keys(e.properties).some(k => k.includes('exception'))));
  assert.deepEqual(unexpected, []);
  console.log('Real browser and SDK: runtime, rejected promise and handled flow become native issues with shared identity/session and no private text. All ingestion intercepted locally.');
} finally { await browser.close(); }
