import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
const deployConfig = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
const csp = deployConfig.headers.flatMap(rule => rule.headers).find(header => header.key === 'Content-Security-Policy').value;
assert.match(csp, /connect-src[^;]*https:\/\/us\.i\.posthog\.com/);
assert.deepEqual(deployConfig.rewrites.slice(0, 4), [
  { source: '/c-events/static/:path(.*)', destination: 'https://us-assets.i.posthog.com/static/:path' },
  { source: '/c-events/array/:token/config/', destination: 'https://us-assets.i.posthog.com/array/:token/config' },
  { source: '/c-events/array/:path(.*)', destination: 'https://us-assets.i.posthog.com/array/:path' },
  { source: '/c-events/:path(.*)', destination: 'https://us.i.posthog.com/:path' },
]);
assert.doesNotMatch(csp.split(';').find(rule => rule.trim().startsWith('script-src')), /posthog|unsafe-eval|unsafe-inline/);
const { outputFiles } = await build({ entryPoints: ['src/scripts/analytics-contract.ts'], bundle: true, format: 'esm', write: false });
const { safeAnalyticsProperties, analyticsPage, clientShell } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
assert.deepEqual(safeAnalyticsProperties({ entry_channel:'referral', entry_source:'www.google.com', entry_landing:'home' }),
  { entry_channel:'referral', entry_source:'www.google.com', entry_landing:'home' });
assert.deepEqual(safeAnalyticsProperties({ entry_channel:'campaign', entry_source:'meta', entry_campaign:'123456789' }),
  { entry_channel:'campaign', entry_source:'meta', entry_campaign:'123456789' });
assert.deepEqual(safeAnalyticsProperties({ entry_channel:'mcp', entry_source:'chatgpt' }), { entry_channel:'mcp', entry_source:'chatgpt' });
// Closed contract: free text never passes, whatever the channel.
assert.deepEqual(safeAnalyticsProperties({ entry_channel:'organic', entry_source:'https://x.test/?q=private', entry_landing:'/profes/upc/ana/', entry_campaign:'Private Name' }), {});
assert.deepEqual(safeAnalyticsProperties({ entry_channel:'campaign', entry_source:'juan_perez_gmail_com', entry_campaign:'juan_perez_gmail_com' }), { entry_channel:'campaign' });
assert.deepEqual(safeAnalyticsProperties({ entry_channel:'mcp', entry_source:'alice.smith', entry_campaign:'123456789' }), { entry_channel:'mcp' });
assert.deepEqual(safeAnalyticsProperties({ entry_channel:'direct', entry_source:'www.google.com' }), { entry_channel:'direct' });
assert.deepEqual(safeAnalyticsProperties({ entry_source:'meta' }), {});
// APK o web: solo cuenta la marca que inyecta la app junto con su puente nativo.
assert.equal(clientShell(undefined), 'web');
assert.equal(clientShell({}), 'web');
assert.equal(clientShell({ CampusNative: { platform: 'android' } }), 'web', 'Sin el puente de React Native no es la app');
assert.equal(clientShell({ CampusNative: { platform: 'android' }, ReactNativeWebView: {} }), 'android_app');
assert.equal(clientShell({ CampusNative: { platform: 'ios' }, ReactNativeWebView: {} }), 'ios_app');
assert.equal(clientShell({ CampusNative: { platform: 'windows' }, ReactNativeWebView: {} }), 'web');
assert.deepEqual(safeAnalyticsProperties({ client_shell: 'android_app' }), { client_shell: 'android_app' });
assert.deepEqual(safeAnalyticsProperties({ client_shell: 'Samsung SM-A515F' }), {});
const webBundle = await build({ entryPoints: ['src/scripts/web-analytics.ts'], bundle: true, format: 'esm', write: false });
const { metaCampaign, engageCampaign, partnerCampaign, partnerUniversity, safeWebProperties, webPageProperties, ScrollDepth } = await import(`data:text/javascript;base64,${Buffer.from(webBundle.outputFiles[0].text).toString('base64')}`);
for (const [slug, family] of [['promedio-ponderado','tool_average'],['promedio-ponderado/utp','tool_average'],['promedio-ponderado/upn','tool_average'],['promedio-ponderado/cientifica','tool_average'],['promedio-ponderado/continental','tool_average'],['promedio-ponderado/usil','tool_average'],['promedio-ponderado/usmp','tool_average'],['promedio-ponderado/upao','tool_average'],['promedio-ponderado/unsa','tool_average'],['promedio-ponderado/upsjb','tool_average'],['promedio-ponderado/unicesar','tool_average'],['citar-tesis-apa-7','tool_thesis'],['citar-figura-apa-7','tool_figure'],['estudiar-pdf','tool_study'],['cursos-verano-electivos','tool_courses'],['formato-apa-7','tool_apa_format'],['normas-apa-7ma-edicion','tool_apa_rules']]) {
  const path = `/herramientas/${slug}/`;
  assert.equal(analyticsPage(path + '?email=private@example.test#private'), family);
  const view = webPageProperties(path, 'https://campuscli.com', '', 390);
  assert.equal(view.$pathname, path);
  assert.equal(view.$current_url, 'https://campuscli.com' + path);
  assert.deepEqual(safeAnalyticsProperties({ tool: family === 'tool_average' ? 'average' : 'private', page: family, grade: 18, credits: 4, course: 'Private course', result: 16 }), { ...(family === 'tool_average' ? {tool:'average'} : {}), page: family });
}
for (const [input, path, page] of [
  ['/herramientas/private-slug/', '/herramientas/:tool/', 'tool_other'],
  ['/sorteos/?utm_source=private', '/sorteos/', 'review_raffle'],
  ['/sorteos/bases/', '/sorteos/bases/', 'review_raffle'],
  ['/upc/verano-2027/', '/upc/verano-2027/', 'verano'],
  ['/upc/verano-2027/epe/', '/upc/verano-2027/epe/', 'verano'],
  ['/upc/verano-2027/matricula/', '/upc/verano-2027/matricula/', 'verano'],
  ['/upc/verano-2027/private-slug/?code=private', '/upc/verano-2027/:carrera/', 'verano'],
  ['/ucal/', '/upc-compra-ucal/', 'ucal'],
  ['/ucal/avisos/', '/ucal/avisos/', 'ucal_announcements'],
  ['/reclamos/', '/reclamos/', 'complaints'],
  ['/cancelaciones-y-devoluciones/', '/cancelaciones-y-devoluciones/', 'refunds'],
  ['/app/clases/private-id/?code=private', '/app/clases/', 'classes_app'],
  ['/app/novedades/', '/app/novedades/', 'updates_app'],
  ['/app/review/', '/app/asistente/', 'assistant'],
  ['/app/resenas/', '/app/resenas/', 'campus_reviews'],
  ['/app/private-route/private-id/', '/app/:other/', 'app_other'],
  ['/application/private-id/', '/:other/', 'other'],
]) {
  const properties = webPageProperties(input, 'https://campuscli.com', '', 390);
  assert.equal(properties.$pathname, path, input);
  assert.equal(properties.$current_url, 'https://campuscli.com' + path, input);
  assert.equal(analyticsPage(input), page, input);
  assert.deepEqual(safeAnalyticsProperties({ page, target: page }), { page, target: page });
  assert.deepEqual(safeWebProperties({ ...properties, $prev_pageview_pathname: path }), {
    ...properties, $prev_pageview_pathname: path,
  });
}
assert.deepEqual(safeWebProperties({
  $current_url: 'https://campuscli.com/app/clases/private-id/',
  $pathname: '/app/clases/private-id/',
  $prev_pageview_pathname: '/upc/verano-2027/private-slug/',
}), {});
assert.deepEqual(safeAnalyticsProperties({ tool: 'average', calculation_mode: 'percentages', invalid_reason: 'percent_sum', grade: 18 }), { tool: 'average', calculation_mode: 'percentages', invalid_reason: 'percent_sum' });
assert.deepEqual(safeAnalyticsProperties({ invalid_reason: 'Curso privado 17.5' }), {}, 'a free-text reason never leaves the browser');
assert.deepEqual(safeWebProperties({
  $web_vitals_LCP_value: 1234, $web_vitals_CLS_value: 0.05, $web_vitals_INP_value: Infinity,
  $web_vitals_FCP_value: -1, $web_vitals_LCP_event: { entries: [{ name: 'private' }], attribution: { url: 'private' } },
  $prev_pageview_max_scroll_percentage: 4, $prev_pageview_last_scroll: NaN,
}), { $prev_pageview_max_scroll_percentage: 1, $web_vitals_CLS_value: 0.05, $web_vitals_LCP_value: 1234 });
const depth = new ScrollDepth();
depth.measure({ scrollHeight: 2000, clientHeight: 500, scrollTop: 750 });
depth.measure({ scrollHeight: 2000, clientHeight: 500, scrollTop: 0 });
assert.equal(depth.properties().$prev_pageview_max_scroll_percentage, 0.5);
assert.equal(depth.properties().$prev_pageview_last_scroll_percentage, 0);
assert.equal(depth.properties().$prev_pageview_max_content_percentage, 0.625);
const shortPage = new ScrollDepth();
shortPage.measure({ scrollHeight: 500, clientHeight: 500, scrollTop: -5 });
assert.equal(shortPage.properties().$prev_pageview_max_scroll_percentage, 1);
assert.equal(shortPage.properties().$prev_pageview_last_scroll, 0);
for (const content of ['remontada_upecinos','mejoralo_upecinos','remontada_virtualidad','mejoralo_virtualidad','remontada_working_student','mejoralo_working_student']) {
  const search = `?utm_source=viva_engage&utm_medium=social&utm_campaign=grupo_de_la_u&utm_content=${content}&email=private@example.org`;
  const expected = {utm_source:'viva_engage',utm_medium:'social',utm_campaign:'grupo_de_la_u',utm_content:content};
  assert.deepEqual(engageCampaign(search), expected);
  assert.deepEqual(safeWebProperties(expected), expected);
  const page = webPageProperties('/', 'https://campuscli.com', '', 1000, search);
  for (const [key, value] of Object.entries(expected)) assert.equal(page[key], value);
  assert.equal(JSON.stringify(page).includes('private'), false);
}
for (const query of [
  '?utm_source=viva_engage&utm_medium=social&utm_campaign=grupo_de_la_u&utm_content=private@example.org',
  '?utm_source=viva_engage&utm_medium=social&utm_campaign=grupo_de_la_u&utm_content=remontada_upecinos&utm_content=mejoralo_upecinos',
  '?utm_source=viva_engage&utm_source=email&utm_medium=social&utm_campaign=grupo_de_la_u&utm_content=remontada_upecinos',
  '?utm_source=viva_engage&utm_medium=other&utm_campaign=grupo_de_la_u&utm_content=remontada_upecinos',
  '?utm_source=viva_engage&utm_medium=social&utm_campaign=other&utm_content=remontada_upecinos',
]) assert.deepEqual(engageCampaign(query), {});
assert.deepEqual(safeWebProperties({utm_source:'viva_engage',utm_medium:'social',utm_campaign:'grupo_de_la_u',utm_content:'private@example.org'}), {});
// Cuentas aliadas: solo fuentes de la lista cerrada; nunca otros parámetros.
const partnerLabels = { utm_source: 'ulimenito', utm_medium: 'partner', utm_campaign: 'partner' };
assert.deepEqual(partnerCampaign('?utm_source=ulimenito&email=private@example.org'), partnerLabels);
for (const [key, value] of Object.entries(partnerLabels)) {
  assert.equal(webPageProperties('/', 'https://campuscli.com', '', 400, '?utm_source=ulimenito')[key], value);
}
for (const search of ['?utm_source=otra_cuenta', '?utm_source=ulimenito&utm_source=jateoupc', '?utm_source=toString', '?utm_source=__proto__', ''])
  assert.deepEqual(partnerCampaign(search), {});
assert.deepEqual(safeWebProperties({ ...partnerLabels, utm_content: 'x' }), partnerLabels);
assert.equal(safeWebProperties({ utm_source: 'otra_cuenta', utm_medium: 'partner', utm_campaign: 'partner' }).utm_source, undefined);
assert.equal(partnerUniversity('?utm_source=ulimenito'), 'ulima');
assert.equal(partnerUniversity('?utm_source=jateoupc'), 'upc');
assert.equal(partnerUniversity('?utm_source=jateousil'), undefined);
assert.equal(partnerUniversity('?utm_source=meta&utm_campaign=123456'), undefined);
const whatsappSearch = '?utm_source=whatsapp&utm_medium=social&utm_campaign=mismo_prompt';
const whatsappLabels = { utm_source: 'whatsapp', utm_medium: 'social', utm_campaign: 'mismo_prompt' };
for (const [key, value] of Object.entries(whatsappLabels)) {
  assert.equal(webPageProperties('/', 'https://campuscli.com', '', 400, whatsappSearch)[key], value);
}
assert.deepEqual(safeWebProperties({ ...whatsappLabels, utm_content: 'private@example.org' }), whatsappLabels);
assert.deepEqual(safeWebProperties({ ...whatsappLabels, utm_campaign: 'private@example.org' }), {});
for (const search of [
  whatsappSearch + '&utm_campaign=mismo_prompt',
  whatsappSearch + '&utm_content=private@example.org',
  whatsappSearch.replace('mismo_prompt', 'other_campaign'),
  whatsappSearch.replace('social', 'other'),
]) {
  const page = webPageProperties('/', 'https://campuscli.com', '', 400, search);
  assert.ok(!('utm_source' in page) && !('utm_campaign' in page));
}
// The review invite has its own exact WhatsApp tuple, including at the transport boundary.
const reviewSearch = '?utm_source=whatsapp&utm_medium=messaging&utm_campaign=resenas_utilidad';
const reviewLabels = { utm_source: 'whatsapp', utm_medium: 'messaging', utm_campaign: 'resenas_utilidad' };
const reviewView = webPageProperties('/escribir-mi-resena/', 'https://campuscli.com', '', 390, reviewSearch + '&email=private@example.test');
assert.deepEqual(Object.fromEntries(Object.entries(reviewView).filter(([key]) => key.startsWith('utm_'))), reviewLabels);
assert.equal(reviewView.$current_url, 'https://campuscli.com/escribir-mi-resena/');
assert.equal(JSON.stringify(reviewView).includes('private'), false);
assert.deepEqual(safeWebProperties({ ...reviewLabels, utm_content: 'private@example.test' }), reviewLabels);
assert.deepEqual(safeWebProperties({ ...reviewLabels, utm_medium: 'social' }), {});
assert.deepEqual(safeWebProperties({ ...whatsappLabels, utm_medium: 'messaging' }), {});
for (const search of [
  reviewSearch + '&utm_campaign=resenas_utilidad',
  reviewSearch + '&utm_source=whatsapp',
  reviewSearch + '&utm_medium=messaging',
  reviewSearch + '&utm_content=private@example.test',
  reviewSearch.replace('messaging', 'social'),
  reviewSearch.replace('resenas_utilidad', 'mismo_prompt'),
]) {
  const page = webPageProperties('/escribir-mi-resena/', 'https://campuscli.com', '', 390, search);
  assert.ok(!Object.keys(page).some(key => key.startsWith('utm_')), search);
}
assert.deepEqual(metaCampaign('?utm_source=meta&utm_campaign=123456789012345&email=private@example.org'), {utm_source:'meta',utm_campaign:'123456789012345'});
for(const source of ['facebook','instagram','fb','ig'])assert.deepEqual(metaCampaign(`?utm_source=${source}&utm_campaign=123456789012345`),{utm_source:'meta',utm_campaign:'123456789012345'});
for (const search of ['?utm_source=meta&utm_campaign=private-name', '?utm_source=meta&utm_campaign=123456&utm_campaign=999999', '?utm_source=other&utm_campaign=123456', '?utm_source=meta&utm_campaign=private%40example.org']) assert.deepEqual(metaCampaign(search), {});
assert.deepEqual(safeWebProperties({utm_source:'meta',utm_campaign:'private@example.org'}), {});
const landing = webPageProperties('/', 'https://campuscli.com', '', 1000, '?utm_source=meta&utm_campaign=123456789&code=private');
assert.equal(landing.utm_campaign, '123456789'); assert.equal(JSON.stringify(landing).includes('private'), false);
// Professor pages keep their university (closed family) but never the professor slug; UPC paths are unchanged.
for (const [path, expected] of [
  ['/profes/upc/', '/profes/upc/'], ['/profes/upc/luis-vives/', '/profes/upc/:professor/'],
  ['/profes/upn/luis-vives/escribir/', '/profes/upn/:professor/escribir/'], ['/profes/palermo/', '/profes/palermo/'],
  ['/profes/ucv/luis-vives/?code=private', '/profes/ucv/:professor/'], ['/profes/pucp/luis-vives/', '/:other/'],
]) {
  const props = webPageProperties(path, 'https://campuscli.com', '', 1000);
  assert.equal(props.$pathname, expected, path); assert.equal(props.$current_url, 'https://campuscli.com' + expected);
  assert.equal(JSON.stringify(props).includes('luis-vives'), false);
}
assert.equal(safeWebProperties({ $current_url: 'https://campuscli.com', $pathname: '/profes/ulima/:professor/' }).$pathname, '/profes/ulima/:professor/');
assert.equal(safeWebProperties({ $current_url: 'https://campuscli.com', $pathname: '/profes/ulima/luis-vives/' }).$pathname, undefined);
assert.deepEqual(safeAnalyticsProperties({ current_plan: 'plus', selected_plan: 'free', remaining: 100, authenticated: true,
  email: 'private@example.org', message: 'private question', receipt: 'base64', $current_url: '/?code=private',
  page: 'private-course', toString: 'private', duration_ms: Infinity, limit: -1 }), {
  current_plan: 'plus', selected_plan: 'free', remaining: 100, authenticated: true,
});
assert.deepEqual(safeAnalyticsProperties({failure_reason:'not_found',callback_requested:true,whatsappPhone:'+51999999999',phone:'+51999999999',details:'private complaint',whatsappConsent:true}),{failure_reason:'not_found',callback_requested:true});
assert.deepEqual(safeAnalyticsProperties({failure_reason:'private complaint'}),{});
assert.deepEqual(safeAnalyticsProperties({location:'professor_profile',target:'assistant',intent:'ask',slug:'ana-prueba'}),{location:'professor_profile',target:'assistant',intent:'ask'});
assert.deepEqual(safeAnalyticsProperties({location:'review_gate',target:'auth',intent:'signup'}),{location:'review_gate',target:'auth',intent:'signup'},'The review gate sign-up keeps its own location');
assert.equal(analyticsPage('/app/asistente/'), 'assistant');
assert.equal(analyticsPage('/app/asistente/c/private-id/'), 'assistant');
assert.equal(analyticsPage('/app/profes/c/private-id/'), 'assistant');
assert.equal(analyticsPage('/private-unrecognized-route'), 'other');
// Clase compartida: el enlace abre la clase; nunca viaja en la página ni en la URL del evento.
assert.equal(analyticsPage('/clase/AbCdEfGhIjKlMnOpQrStUv/'), 'shared_class');
assert.ok(!JSON.stringify(webPageProperties('/clase/AbCdEfGhIjKlMnOpQrStUv/', 'https://campuscli.com', 'https://campuscli.com/clase/AbCdEfGhIjKlMnOpQrStUv/', 400)).includes('AbCdEfGhIjKlMnOpQrStUv'));
assert.equal(analyticsPage('/app/perfil/'), 'profile');
// Public acquisition pages must be distinguishable without exporting raw URLs.
for (const [path, page] of [
  ['/blackboard-upc/', 'blackboard_upc'],
  ['/blackboard-chatgpt/', 'chatgpt'],
  ['/blackboard-cli/', 'terminal'],
  ['/blackboard-mcp/claude-desktop/', 'mcp'],
]) {
  assert.equal(analyticsPage(path), page);
  assert.deepEqual(safeAnalyticsProperties({ page, target: page, url: path + '?code=private' }), { page, target: page });
}
for (const [path, page] of [
  ['/profes/upc/', 'professor_directory'],
  ['/profes/upc/luis-vives', 'professor_profile'],
  ['/profes/upc/luis-vives/escribir/?code=private#private', 'professor_review_form'],
  ['/profes/upn/', 'professor_directory'],
  ['/profes/ulima/luis-vives/', 'professor_profile'],
  ['/profes/palermo/luis-vives/escribir/', 'professor_review_form'],
  ['/profes/ucv/luis-vives', 'professor_profile'],
  ['/profes/resenas/', 'professor_reviews'],
  ['/biblioteca/', 'library'], ['/biblioteca/trabajo-privado/', 'library_item'],
  ['/app/biblioteca/', 'library_app'], ['/opiniones-campus/', 'campus_reviews'],
  ['/about/', 'about'], ['/contacto/', 'contact'], ['/terminos/', 'terms'],
  ['/no-afiliacion/', 'independence'], ['/empezar/', 'start'], ['/app/asistente?code=private', 'assistant'],
]) {
  assert.equal(analyticsPage(path), page, path);
  assert.deepEqual(safeAnalyticsProperties({ page, target: page, url: path }), { page, target: page });
}
assert.deepEqual(safeAnalyticsProperties({ example: 'professor_reviews', selection_method: 'quick', prompt: 'private' }), { example: 'professor_reviews', selection_method: 'quick' });
assert.deepEqual(safeAnalyticsProperties({ example: 'private question', selection_method: 'private' }), {});
assert.equal(analyticsPage('/profes/upc/private/private/?code=secret'), 'other');
assert.equal(analyticsPage('/profes/pucp/luis-vives/'), 'other', 'Only the closed list of universities is a professor family');
assert.equal(analyticsPage('/profes/ulima/private/private/'), 'other');
const storage = new Map(); const remote = [];
globalThis.window = {}; globalThis.location = { hostname: '127.0.0.1', pathname: '/', origin: 'http://127.0.0.1:4336' };
globalThis.sessionStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
globalThis.innerWidth = 1440; globalThis.fetch = (...args) => { remote.push(args); throw Error('Remote metrics must be disabled locally'); };
const bundled = await build({ entryPoints: ['src/scripts/analytics.ts'], bundle: true, format: 'esm', platform: 'node', write: false,
  define: { 'import.meta.env': JSON.stringify({ DEV: false, PUBLIC_POSTHOG_KEY: 'public-test-key', PUBLIC_POSTHOG_HOST: 'https://us.i.posthog.com' }) } });
const savedDebug = console.debug; console.debug = () => {};
try {
  const analytics = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
  for (let i = 0; i < 105; i++) analytics.track('campus_cta_clicked', { intent: 'plus', message: 'private' });
  const records = JSON.parse(storage.get('campus-analytics-debug'));
  assert.equal(records.length, 100); assert.equal(records[0].properties.environment, 'development');
  assert.equal('is_test' in records[0].properties,false,'An unresolved session must never be classified as a real user');
  assert.equal(records.some(item => JSON.stringify(item).includes('private')), false);
  analytics.analyticsSession({ authenticated: true, plan: 'plus', aiReady: true, analyticsId: 'campus:account_uuid1234', usage: { remaining: 97, limit: 100, period: 'day' } });
  analytics.analyticsSession({ authenticated: true, plan: 'plus', aiReady: true, analyticsId: 'campus:account_uuid1234', usage: { remaining: 97, limit: 100, period: 'day' } });
  assert.equal(JSON.parse(storage.get('campus-analytics-debug')).filter(item => item.event === 'campus_session_ready').length, 1);
  analytics.analyticsSession({ authenticated: true, plan: 'plus', aiReady: true, analyticsId: 'campus:account_uuid1234', usage: { remaining: 96, limit: 100, period: 'day' } });
  assert.equal(JSON.parse(storage.get('campus-analytics-debug')).filter(item => item.event === 'campus_session_ready').length, 1, 'A new balance is not another app entry');
  assert.equal(JSON.parse(storage.get('campus-analytics-debug')).filter(item => item.event === 'campus_usage_updated').length, 1);
  analytics.analyticsSession({authenticated:true,plan:'plus',plusTest:true,aiReady:true,analyticsId:'campus:account_uuid1234'});
  analytics.track('campus_plus_status_viewed',{plus_status:'active'});
  assert.equal(JSON.parse(storage.get('campus-analytics-debug')).at(-1).properties.is_test,true);
  analytics.track('unknown_event', { email: 'private' });
  assert.equal(remote.length, 0);
  assert.equal(analytics.analyticsHeaders()['X-POSTHOG-DISTINCT-ID'], 'campus:account_uuid1234');
} finally { console.debug = savedDebug; }
console.log('Analytics: property redaction, normalized routes, bounded local buffer, no remote requests, session deduplication and correlation headers pass.');

// Exercise the production SDK boundary with a local fake, never PostHog Cloud.
let config, distinct = 'campus:previous_account', resets = 0;
const captured = [], identified = [];
const sdk = {
  get_distinct_id: () => distinct, get_session_id: () => 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  anonymous_id: () => distinct.startsWith('campus:') ? undefined : distinct,
  reset: () => { resets++; distinct = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'; },
  identify: id => { identified.push(id); distinct = id; },
  capture: (event, properties) => captured.push(config.before_send({ event, properties: {
    ...properties, distinct_id: distinct, $current_url: '/?code=private', $referrer: 'private',
    $set: { email: 'private@example.org' }, $session_id: sdk.get_session_id(),
  } })),
};
globalThis.__campusPostHogFixture = { init: (_key, settings) => { config = settings; return sdk; } };
globalThis.location = { hostname: 'campuscli.com', pathname: '/app/asistente/', origin: 'https://campuscli.com' };
const production = await build({ entryPoints: ['src/scripts/analytics.ts'], bundle: true, format: 'esm', platform: 'node', write: false,
  define: { 'import.meta.env': JSON.stringify({ DEV: false, PUBLIC_POSTHOG_KEY: 'public-test-key', PUBLIC_POSTHOG_HOST: 'https://us.i.posthog.com' }) },
  plugins: [{ name: 'fake-posthog', setup(build) {
    build.onResolve({ filter: /analytics-client$/ }, () => ({ path: 'sdk', namespace: 'fixture' }));
    build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export const createAnalyticsClient = (...args) => globalThis.__campusPostHogFixture.init(...args);', loader: 'js' }));
  } }],
});
const live = await import(`data:text/javascript;base64,${Buffer.from(production.outputFiles[0].text).toString('base64')}`);
live.analyticsSession({ authenticated: false, plan: 'anon', aiReady: true });
await new Promise(resolve => setImmediate(resolve));
assert.equal(resets, 1, 'A verified guest must not keep a previously identified account');
assert.equal(config.host, 'https://campuscli.com/c-events');
const proxyMarker = config.before_send({ event: '$pageview', properties: { $lib_custom_api_host: 'https://private.invalid' } });
assert.equal(proxyMarker.properties.$lib_custom_api_host, config.host, 'Proxy detection must reflect the configured transport, never event input');
assert.equal(config.before_send({ event: '$autocapture', properties: { text: 'private' } }), null);
const campaignLanding = config.before_send({event:'$pageview',properties:{$current_url:'https://campuscli.com/', $pathname:'/',utm_source:'meta',utm_campaign:'123456789',email:'private@example.org'}});
assert.equal(campaignLanding.properties.$process_person_profile, true);
assert.equal(campaignLanding.properties.utm_campaign, '123456789');
assert.equal(JSON.stringify(campaignLanding).includes('private'), false);
live.analyticsSession({ authenticated: true, plan: 'plus', analyticsId: 'campus:account_uuid1234', aiReady: true });
live.analyticsSession({ authenticated: true, plan: 'plus', analyticsId: 'campus:account_uuid1234', aiReady: true });
assert.deepEqual(identified, ['campus:account_uuid1234']);
live.track('campus_cta_clicked', { intent: 'plus', email: 'private@example.org' });
assert.equal(JSON.stringify(captured).includes('private'), false, 'SDK-added URL/referrer/person fields must be removed');
assert.equal(captured.at(-1).properties.distinct_id, 'campus:account_uuid1234');
assert.equal(captured.at(-1).properties.token, 'public-test-key', 'Privacy filtering must preserve ingestion authentication');
live.analyticsSession({ authenticated: true, plan: 'free', analyticsId: 'campus:google:123456789012345678901', aiReady: true });
assert.equal(identified.at(-1), 'campus:google:123456789012345678901', 'Real Google subject format must identify the buyer');
assert.equal(live.analyticsHeaders()['X-POSTHOG-DISTINCT-ID'], 'campus:google:123456789012345678901');
const normalizedGoogle='campus:google_'+'a'.repeat(64);
live.analyticsSession({authenticated:true,plan:'free',analyticsId:normalizedGoogle,aiReady:true});
assert.equal(identified.at(-1),normalizedGoogle,'Normalized non-numeric or long Google subjects must identify the buyer');
const identify = config.before_send({ event: '$identify', $set:{email:'private'}, $set_once:{$initial_current_url:'private'}, properties: { distinct_id: distinct, $anon_distinct_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', $set: { email: 'private' } } });
assert.equal(identify.properties.$anon_distinct_id, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
assert.equal('$set' in identify.properties, false);
assert.equal('$set' in identify,false);assert.equal('$set_once' in identify,false);
assert.equal(identify.properties.token, 'public-test-key');
live.analyticsSession({authenticated:true,analyticsAudience:'test',plan:'free',analyticsId:normalizedGoogle,aiReady:true});
live.track('campus_plus_checkout_started',{is_test:false,plus_step:'ready',message:'private'});
assert.equal(captured.at(-1).properties.is_test,true,'An event cannot reclassify a QA identity as a customer');
assert.equal(captured.at(-1).properties.analytics_audience,'test');
live.track('campus_plus_flow_opened',{flow_source:'checkout',offer:'standard',amount_cents:1000,url:'https://www.flow.cl/private'});
assert.equal(captured.at(-1).event,'campus_plus_flow_opened','Leaving for Flow must be measurable to separate abandonment in Campus from abandonment in Flow');
assert.equal(captured.at(-1).properties.flow_source,'checkout');assert.equal(captured.at(-1).properties.amount_cents,1000);
assert.equal(JSON.stringify(captured.at(-1)).includes('flow.cl/private'),false,'The Flow checkout URL carries a payment token and never leaves the browser');
live.track('campus_plus_step_viewed',{plus_step:'flow'});
assert.equal(captured.at(-1).properties.plus_step,'flow','The unfinished QR payment step must keep its name');
live.track('campus_plus_promo_viewed',{location:'plus_promo',copy:'S/5 tu primer mes'});
assert.deepEqual([captured.at(-1).event,captured.at(-1).properties.location,captured.at(-1).properties.copy],['campus_plus_promo_viewed','plus_promo',undefined],'The in-app Plus offer is measured by placement, never by its text');
live.track('campus_plus_promo_dismissed',{location:'plus_promo'});
assert.equal(captured.at(-1).event,'campus_plus_promo_dismissed','Hiding the in-app offer must be measurable');
assert.deepEqual(safeAnalyticsProperties({location:'sidebar_plan',target:'plus',intent:'plus'}),{location:'sidebar_plan',target:'plus',intent:'plus'},'The sidebar plan card keeps its own location');
assert.deepEqual(captured.at(-1).$set,{analytics_audience:'test',is_test:true,is_internal:false});
assert.deepEqual(safeAnalyticsProperties({trace_id:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',conversation_id:'private',reason:'private',feedback_kind:'agent'}),{trace_id:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',feedback_kind:'agent'});

storage.set('campus-account-handoff-v1', JSON.stringify({ startedAt: Date.now(), returnPath: '/app/profes/', completed: false }));
live.analyticsSession({ authenticated: false, plan: 'anon', aiReady: true });
assert.equal(captured.filter(item => item.event === 'campus_account_access_completed').length, 0);
const freshFree = { authenticated: true, plan: 'free', analyticsId: 'campus:new_account_1234', aiReady: true, universityConfirmed: true, usage: { remaining: 25, limit: 25, period: 'lifetime' } };
live.analyticsSession({ ...freshFree, accessUnavailable: true });
assert.equal(captured.filter(item => item.event === 'campus_account_access_completed').length, 0, 'Unavailable identity/balance never counts as completion');
live.analyticsSession(freshFree); live.analyticsSession(freshFree);
const completed = captured.filter(item => item.event === 'campus_account_access_completed');
assert.equal(completed.length, 1, 'One conversion per explicit sign-in, never a second one on refresh');
assert.equal(completed[0].properties.current_plan, 'free'); assert.equal(completed[0].properties.limit, 25);
assert.equal(completed[0].properties.university_confirmed, true);
live.resetAnalytics(); assert.equal(resets, 3);
assert.equal(remote.length, 0);
console.log('Analytics production boundary: fake SDK initialization, private-field stripping, guest reset, stable account identity and anonymous merge pass. No cloud requests.');

// A smooth anchor jump must not count every heading it passes as engagement.
const pendingTimers = new Map(), listeners = new Map(); let nextTimer = 0, intersection;
const headings = new Map(['#planes', '#incluye', '#investigacion', '#como-empezar', '.cp-faq', '.cp-final'].map(key => [key, { dataset: {} }]));
globalThis.setTimeout = fn => { const id = ++nextTimer; pendingTimers.set(id, fn); return id; };
globalThis.clearTimeout = id => pendingTimers.delete(id);
globalThis.IntersectionObserver = class { constructor(callback) { intersection = callback; } observe() {} disconnect() {} };
globalThis.document = { visibilityState: 'visible', querySelector: key => headings.has(key) ? { querySelector: () => headings.get(key) } : null,
  addEventListener: (key, fn) => listeners.set(key, fn) };
globalThis.window.addEventListener = () => {};
globalThis.location = { hostname: '127.0.0.1', pathname: '/', origin: 'http://127.0.0.1:4336' };
storage.clear();
const dwell = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text + '\n// dwell fixture').toString('base64')}`);
const flushTimers = () => { const callbacks = [...pendingTimers.values()]; pendingTimers.clear(); callbacks.forEach(fn => fn()); };
console.debug = () => {};
try {
  dwell.setupAnalytics();
  const entry = (key, isIntersecting) => ({ target: headings.get(key), isIntersecting });
  intersection([entry('#incluye', true)]); intersection([entry('#incluye', false)]);
  intersection([entry('#investigacion', true)]); intersection([entry('#investigacion', false)]);
  flushTimers();
  const sectionEvents = () => JSON.parse(storage.get('campus-analytics-debug')).filter(item => item.event === 'campus_section_viewed');
  assert.equal(sectionEvents().length, 0, 'Passing headings during smooth scrolling is not a view');
  intersection([entry('#planes', true)]); flushTimers();
  intersection([entry('#planes', true)]); flushTimers();
  assert.deepEqual(sectionEvents().map(item => item.properties.section), ['plans'], 'One view per section per visit');
  intersection([entry('#incluye', true)]); document.visibilityState = 'hidden'; listeners.get('visibilitychange')(); flushTimers();
  assert.equal(sectionEvents().length, 1, 'Background time does not count');
  document.visibilityState = 'visible'; listeners.get('visibilitychange')(); flushTimers();
  assert.equal(sectionEvents().length, 2, 'Visible foreground dwell can count again');
  class AppBrand {
    constructor(path = '/app/', management = false) { this.href = `http://127.0.0.1:4336${path}`; this.management = management; }
    closest(selector) { return selector === 'a[href]' ? this : null; }
    hasAttribute(name) { return name === 'data-profile-manage' && this.management; }
  }
  globalThis.Element = AppBrand;
  location.pathname = '/app/asistente/';
  storage.set('campus-selected-plan', 'plus');
  listeners.get('click')({ target: new AppBrand() });
  assert.equal(dwell.selectedPlan(), 'plus', 'Returning to the assistant inside the app preserves Plus interest');
  assert.equal(JSON.parse(storage.get('campus-analytics-debug')).at(-1).properties.intent, 'navigate');
  storage.set('campus-selected-plan', 'free');
  listeners.get('click')({ target: new AppBrand('/app/plus/', true) });
  assert.equal(JSON.parse(storage.get('campus-analytics-debug')).at(-1).properties.intent, 'navigate', 'Plan management is not acquisition, even before session resolution');
  assert.equal(dwell.selectedPlan(), 'free');
  dwell.analyticsSession({ authenticated: true, plan: 'plus', analyticsId: 'campus:account_uuid1234' });
  listeners.get('click')({ target: new AppBrand('/app/plus/') });
  assert.equal(JSON.parse(storage.get('campus-analytics-debug')).at(-1).properties.intent, 'navigate', 'Existing Plus users navigating from another CTA are not acquisitions');
  dwell.analyticsSession({ authenticated: true, plan: 'free', analyticsId: 'campus:account_uuid1234' });
  listeners.get('click')({ target: new AppBrand('/app/plus/') });
  assert.equal(JSON.parse(storage.get('campus-analytics-debug')).at(-1).properties.intent, 'plus', 'A Free upgrade remains an acquisition');
  assert.equal(dwell.selectedPlan(), 'plus');
  class ProfileAsk extends AppBrand {
    closest(selector) { return selector === 'a[href]' ? this : selector === '.prof-public__ask' ? {} : null; }
  }
  location.pathname = '/profes/upc/ana-prueba/';
  listeners.get('click')({ target: new ProfileAsk('/app/asistente/') });
  assert.deepEqual(
    (({ location, target, intent }) => ({ location, target, intent }))(JSON.parse(storage.get('campus-analytics-debug')).at(-1).properties),
    { location: 'professor_profile', target: 'assistant', intent: 'ask' }, 'The professor profile CTA reaches PostHog with allowlisted location, target and intent');
  assert.equal(dwell.selectedPlan(), 'plus', 'Asking Campus from a profile is not a plan selection');
  location.pathname = '/app/asistente/';
  dwell.track('campus_question_retried', { step: 'question', message: 'private' });
  assert.equal(JSON.parse(storage.get('campus-analytics-debug')).at(-1).event, 'campus_question_retried');
  assert.equal('message' in JSON.parse(storage.get('campus-analytics-debug')).at(-1).properties, false);
} finally { console.debug = savedDebug; }
console.log('Analytics engagement: minimum foreground dwell, no smooth-scroll false impressions and no duplicate section views pass.');


const handoffBundle=await build({entryPoints:['src/scripts/mcp-handoff.ts'],bundle:true,format:'esm',write:false});
const {mcpHandoff,clearMcpHandoff}=await import(`data:text/javascript;base64,${Buffer.from(handoffBundle.outputFiles[0].text).toString('base64')}`);
const handoffMap=new Map(),handoffStorage={getItem:k=>handoffMap.get(k)??null,setItem:(k,v)=>handoffMap.set(k,v),removeItem:k=>handoffMap.delete(k)};
for(const aiClient of ['chatgpt','gemini']){
 const expected={aiClient,aiClientSource:'handoff_url'};
 assert.deepEqual(mcpHandoff(`https://campuscli.com/app/turnitin/?source=mcp&ai_client=${aiClient}&secret=private`,handoffStorage,1000),expected);
 assert.deepEqual(mcpHandoff('https://campuscli.com/app/turnitin/',handoffStorage,2000),expected,'OAuth return retains bounded handoff');
 assert.deepEqual(mcpHandoff('https://campuscli.com/app/turnitin/',handoffStorage,1801001),{},'Old handoffs expire');
}
assert.deepEqual(mcpHandoff('https://campuscli.com/app/turnitin/?source=mcp&ai_client=private@example.test',handoffStorage,1000),{});
assert.deepEqual(mcpHandoff('https://campuscli.com/?source=mcp&ai_client=chatgpt',handoffStorage,1000),{},'Unrelated routes cannot establish a Turnitin handoff');
mcpHandoff('https://campuscli.com/app/turnitin/?source=mcp&ai_client=gemini',handoffStorage,1000);clearMcpHandoff(handoffStorage);
assert.equal(handoffMap.size,0);
assert.deepEqual(safeAnalyticsProperties({aiClient:'gemini',aiClientSource:'handoff_url',download_url:'https://private',aiClientName:'private'}),{aiClient:'gemini',aiClientSource:'handoff_url'});
console.log('MCP handoff: closed ChatGPT/Gemini origin, OAuth return, expiry, logout and redaction passed.');

// Quien se conecta desde su IA inicia sesión en el relay: la cookie le lleva el ID anónimo para unirlo con su cuenta.
const visitorBundle=await build({entryPoints:['src/scripts/web-visitor-link.ts'],bundle:true,format:'esm',write:false});
const {webVisitorCookie}=await import(`data:text/javascript;base64,${Buffer.from(visitorBundle.outputFiles[0].text).toString('base64')}`);
const anonymousVisitor='0192f3a4-5b6c-7d8e-9f01-23456789abcd';
assert.equal(webVisitorCookie(anonymousVisitor,'campuscli.com'),`campus_web_aid=${anonymousVisitor}; Domain=campuscli.com; Path=/v1/auth/google/callback; Max-Age=1800; Secure; SameSite=Lax`);
assert.equal(webVisitorCookie(anonymousVisitor,'www.campuscli.com')?.startsWith('campus_web_aid='),true);
assert.equal(webVisitorCookie('campus:google:123456789','campuscli.com'),undefined,'Una cuenta identificada ya se une al entrar a la app');
assert.equal(webVisitorCookie('alumno@upc.edu.pe','campuscli.com'),undefined,'Solo viaja un UUID anónimo');
assert.equal(webVisitorCookie(anonymousVisitor,'campus-preview.vercel.app'),undefined,'Fuera de campuscli.com el relay no la recibiría');
assert.equal(webVisitorCookie(undefined,'campuscli.com'),undefined);
globalThis.location={hostname:'campuscli.com',pathname:'/',origin:'https://campuscli.com'};
document.cookie=undefined;
const connecting=await import(`data:text/javascript;base64,${Buffer.from(production.outputFiles[0].text + '\n// connect fixture').toString('base64')}`);
await (await import('node:timers/promises')).setImmediate();
connecting.setupAnalytics();
class ProviderLink{constructor(href){this.href=href;}closest(selector){return selector==='a[href]'?this:null;}hasAttribute(){return false;}}
globalThis.Element=ProviderLink;
distinct='campus:account_uuid1234';
listeners.get('click')({target:new ProviderLink('https://chatgpt.com/g/campus')});
assert.equal(document.cookie,undefined,'Con la cuenta ya identificada no hace falta la cookie');
distinct=anonymousVisitor;
listeners.get('click')({target:new ProviderLink('https://campuscli.com/profes/')});
assert.equal(document.cookie,undefined,'Un enlace interno no va a iniciar sesión desde la IA');
listeners.get('click')({target:new ProviderLink('https://claude.ai/settings/connectors')});
assert.equal(document.cookie,webVisitorCookie(anonymousVisitor,'campuscli.com'));
document.cookie=undefined;
listeners.get('click')({target:new ProviderLink('https://campuscli.com/app/copilot/')});
assert.equal(document.cookie,webVisitorCookie(anonymousVisitor,'campuscli.com'),'Desde /app/copilot/ copia la URL del conector para su IA');
console.log('Conexión desde la IA: la cookie del visitante anónimo solo sale en un clic hacia ChatGPT/Claude/Gemini o /app/copilot/ y nunca con una cuenta identificada.');
