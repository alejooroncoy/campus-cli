import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { captureLocalLogin, capturePayload, loginLocally, loginUniversity, relayRejection, universityLoginUrl } from '../src/relay/local-login.js';
import { RelayCredentialStore } from '../src/relay/auth.js';
import { loginHosted } from '../src/relay/hosted-login.js';

import { setCredentialBackendForTests } from '../src/relay/native-credentials.js';
test.before(() => setCredentialBackendForTests(null));
test.after(() => setCredentialBackendForTests(undefined));

const cookie = (domain = 'aulavirtual.upc.edu.pe') => ({ name: 'BbRouter', value: 'xsrf:abcd-1234', domain, path: '/', expires: -1, secure: true, httpOnly: true, sameSite: 'Lax' as const });

test('local capture filters identity providers, other universities and expired cookies before transfer', () => {
  const now = Date.now();
  const result = capturePayload([cookie(), cookie('.upc.edu.pe'), cookie('upn.blackboard.com'), cookie('login.microsoftonline.com'),
    cookie('accounts.google.com'), cookie('aulavirtual.upc.edu.pe.evil.test'), { ...cookie(), name: 'old', expires: now / 1000 - 1 }], 'upc-pe', now);
  assert.deepEqual(result.cookies.map(item => item.domain), ['aulavirtual.upc.edu.pe', '.upc.edu.pe']);
  assert.equal(result.expiresAt, now + 3 * 3600_000);
  assert.throws(() => capturePayload([cookie('login.microsoftonline.com')], 'upc-pe'), /sesión universitaria/);
  assert.throws(() => capturePayload([{ ...cookie(), value: `expires:${Math.floor(now / 1000) - 5}` }], 'upc-pe', now), /venció/);
  assert.throws(() => loginUniversity('__proto__'), /Universidad/);
});

test('Playwright opens only the selected university and closes its temporary context on success and failure', async () => {
  let closes = 0;
  const requests: string[] = [];
  const page = {
    url: () => 'https://upn.blackboard.com/ultra/courses',
    evaluate: async () => ({ id: '_42_1', userAgent: 'Fixture browser' }),
    goto: async (value: string) => { requests.push(value); },
    waitForURL: async (matches: (url: URL) => boolean) => {
      assert.ok(matches(new URL('https://upn.blackboard.com/ultra/courses')));
      assert.equal(matches(new URL('https://aulavirtual.upc.edu.pe/ultra')), false);
      assert.equal(matches(new URL('https://upn.blackboard.com.evil.test/ultra')), false);
    }, waitForTimeout: async () => {},
  };
  const browser = { newContext: async () => ({ newPage: async () => page, cookies: async () => [cookie('upn.blackboard.com')] }), close: async () => { closes++; } };
  const capture = await captureLocalLogin('upn-pe', new AbortController().signal, async () => browser as any);
  assert.equal(capture.cookies[0].domain, 'upn.blackboard.com');
  assert.equal(new URL(requests[0]).pathname, '/auth-saml/saml/login');
  assert.equal(closes, 1);
  const failed = { ...browser, newContext: async () => { throw new Error('private browser details'); } };
  await assert.rejects(captureLocalLogin('upn-pe', new AbortController().signal, async () => failed as any), /No se completó/);
  assert.equal(closes, 2);
  assert.equal(requests.length, 1, 'capture must not query courses, grades or materials');
});

// Universidades que el relay de prueba publica en /v1/universities y abre al login local.
let catalogExtra: any[] = [];
// Universidades que agregó un alumno: no están en la lista, solo se encuentran por código.
let unlistedExtra: any[] = [];
// Si el relay de prueba anuncia la consulta por código (relay 3.5 en adelante).
let universityLookup = false;
// Motivo con el que el relay de prueba rechaza la subida cuando responde con un error.
let rejectionReason = '';

async function relay(t: any, status = 201, hostedUniversity?: string, tokenScope?: string, accountUniversity?: string, accountStatus = 200) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'campus-local-login-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let base = '', pkce = '';
  const received: any[] = [], lookups: string[] = [], proposals: unknown[] = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, base);
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString();
    const reply = (value: unknown, code = 200) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) return reply({ resource: `${base}/mcp`, authorization_servers: [base] });
    if (url.pathname.startsWith('/.well-known/oauth-authorization-server')) return reply({ issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`, token_endpoint: `${base}/oauth/token`, registration_endpoint: `${base}/oauth/register`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], token_endpoint_auth_methods_supported: ['none'], code_challenge_methods_supported: ['S256'], scopes_supported: ['campus.identity', 'campus.read'] });
    if (url.pathname === '/oauth/register') return reply({ ...JSON.parse(raw), client_id: 'local-cli' }, 201);
    if (url.pathname === '/oauth/token') {
      const params = new URLSearchParams(raw);
      assert.equal(createHash('sha256').update(params.get('code_verifier')!).digest('base64url'), pkce);
      return reply({ access_token: 'identity-only', refresh_token: 'identity-refresh', token_type: 'Bearer', scope: tokenScope ?? (hostedUniversity ? 'campus.read' : 'campus.identity') });
    }
    if (url.pathname === '/v1/account') { assert.equal(req.headers.authorization, 'Bearer identity-only'); return reply({ account: { id: 'google:test', universityId: accountUniversity ?? hostedUniversity ?? 'upc-pe' } }, accountStatus); }
    if (url.pathname === '/v1/cli/login' && req.method === 'GET') return reply({ localLogin: true, ...(universityLookup ? { universityLookup: true, universityProposal: true } : {}), universities: ['upc-pe', 'upn-pe', 'ulima-pe', ...catalogExtra.map(item => item.code)] });
    if (url.pathname === '/v1/cli/university' && req.method === 'POST') {
      assert.equal(req.headers.authorization, 'Bearer identity-only');
      proposals.push(JSON.parse(raw));
      return reply({ universityId: accountUniversity });
    }
    if (url.pathname === '/v1/universities' && req.method === 'GET') return reply({ version: 'test', universities: catalogExtra });
    if (url.pathname.startsWith('/v1/universities/') && req.method === 'GET') {
      lookups.push(url.pathname);
      const found = universityLookup ? unlistedExtra.find(item => item.code === decodeURIComponent(url.pathname.slice('/v1/universities/'.length))) : undefined;
      return found ? reply({ university: { ...found, listed: false } }) : reply({ error: 'University not found' }, 404);
    }
    if (url.pathname === '/v1/cli/login' && req.method === 'POST') {
      assert.equal(req.headers.authorization, 'Bearer identity-only'); received.push(JSON.parse(raw));
      if (status >= 400) return reply({ error: rejectionReason }, status);
      return reply({ ...(accountUniversity === 'upb-bo' ? { universityId: 'upb-bo', userId: '21' } : {}), tokens: { access_token: 'verified-relay-read', refresh_token: 'verified-refresh', token_type: 'Bearer', scope: 'campus.read' } }, status);
    }
    return reply({ error: 'unexpected path' }, 404);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = new URL(`${base}/mcp`), store = new RelayCredentialStore(url, dir);
  return { url, store, received, lookups, proposals, openBrowser: async (authorize: URL) => {
    assert.equal(authorize.searchParams.get('scope'), hostedUniversity ? 'campus.read' : 'campus.identity');
    pkce = authorize.searchParams.get('code_challenge')!;
    const callback = new URL(authorize.searchParams.get('redirect_uri')!);
    callback.searchParams.set('state', authorize.searchParams.get('state')!); callback.searchParams.set('code', 'test-code');
    await fetch(callback);
  } };
}

test('complete local login uses identity-only OAuth, sends only filtered cookies and stores only the promoted relay grant', async t => {
  const f = await relay(t);
  await loginLocally({ ...f, consent: true, capture: async () => ({ cookies: [cookie(), cookie('login.microsoftonline.com')], expiresAt: Date.now() + 60_000 }) });
  assert.equal(f.received.length, 1);
  assert.deepEqual(Object.keys(f.received[0]).sort(), ['consent', 'cookies', 'expiresAt', 'universityId']);
  assert.equal(f.received[0].cookies.length, 1);
  assert.equal(f.store.load()?.tokens?.access_token, 'verified-relay-read');
  assert.equal(f.store.load()?.sessionUpload?.universityId, 'upc-pe', 'el consentimiento queda registrado para renovar después');
  const file = fs.readFileSync(f.store.file, 'utf8');
  assert.ok(!file.includes('BbRouter') && !file.includes('xsrf:') && !file.includes('identity-refresh'));
});

test('a rejected upload preserves the previous authorization and cannot enable local queries', async t => {
  const f = await relay(t, 403);
  f.store.save({ redirectUrl: 'http://127.0.0.1:1/callback', client: { client_id: 'previous' }, tokens: { access_token: 'previous-read', token_type: 'Bearer' } });
  await assert.rejects(loginLocally({ ...f, consent: true, capture: async () => capturePayload([cookie()], 'upc-pe') }), /no aceptó/);
  assert.equal(f.store.load()?.tokens?.access_token, 'previous-read');
});

test('a login rejected because the account belongs to another student tells the student how to switch', async t => {
  rejectionReason = 'The capture belongs to a different university student. Disconnect it in Campus or reconnect from campuscli.com before signing in as another student';
  t.after(() => { rejectionReason = ''; });
  const f = await relay(t, 400);
  await assert.rejects(loginLocally({ ...f, consent: true, capture: async () => capturePayload([cookie()], 'upc-pe') }), /conectada con otro alumno/);
});

test('a rejected upload explains the steps the student can take and keeps the relay reason otherwise', async () => {
  const rejected = (body: unknown, status = 400) => relayRejection({ status, json: async () => body });
  assert.match(await rejected({ error: 'Disconnect the previous university in Campus before changing it' }), /otra universidad/);
  assert.equal(await rejected({ error: 'The relay could not verify\u001b[31m the university session' }),
    'El relay no aceptó la sesión universitaria (400: The relay could not verify [31m the university session). No se guardó una autorización nueva.');
  assert.equal(await rejected({}, 403), 'El relay no aceptó la sesión universitaria (403). No se guardó una autorización nueva.');
  assert.equal(await relayRejection({ status: 502, json: async () => { throw new SyntaxError('html'); } }),
    'El relay no aceptó la sesión universitaria (502). No se guardó una autorización nueva.');
});

test('cancelled consent and unsupported universities stop before Google, Playwright or an upload', async t => {
  const f = await relay(t);
  let opened = 0;
  const openBrowser = async () => { opened++; };
  await assert.rejects(loginLocally({ ...f, openBrowser, confirm: async () => false }), /cancelado/);
  await assert.rejects(loginLocally({ ...f, openBrowser, consent: true, universityId: 'palermo-ar' }), /universidad todavía/);
  assert.equal(opened, 0); assert.equal(f.received.length, 0); assert.equal(f.store.load(), undefined);
});

test('hosted Palermo login uses relay onboarding and stores only OAuth credentials without a cookie upload',async t=>{
  const f=await relay(t,201,'palermo-ar');
  await loginHosted({...f,universityId:'palermo-ar'});
  assert.equal(f.received.length,0);
  assert.equal(f.store.load()?.tokens?.scope,'campus.read');
  assert.ok(!fs.readFileSync(f.store.file,'utf8').includes('BbRouter'));
});

test('hosted login cannot silently connect another university or replace the prior authorization on mismatch',async t=>{
  const f=await relay(t,201,'upc-pe');
  f.store.save({redirectUrl:'http://127.0.0.1:1/callback',client:{client_id:'previous'},tokens:{access_token:'previous-read',token_type:'Bearer'}});
  await assert.rejects(loginHosted({...f,universityId:'palermo-ar'}),/no coincide/);
  assert.equal(f.store.load()?.tokens?.access_token,'previous-read');assert.equal(f.received.length,0);
});

test('a hosted grant without campus.read cannot enable queries or trigger a local upload',async t=>{
  const f=await relay(t,201,'palermo-ar','campus.identity');
  await assert.rejects(loginHosted({...f,universityId:'palermo-ar'}),/no habilitó/);
  assert.equal(f.store.load(),undefined);assert.equal(f.received.length,0);
});

test('Universidad de Lima opens the native Blackboard form and transfers only its own cookies', () => {
  assert.equal(loginUniversity('ulima-pe'), 'ulima-pe');
  assert.equal(universityLoginUrl('ulima-pe'), 'https://ulima.blackboard.com/webapps/login/');
  assert.equal(new URL(universityLoginUrl('upn-pe')).searchParams.get('apId'), '_111_1');
  const result = capturePayload([cookie('ulima.blackboard.com'), cookie('upn.blackboard.com'), cookie('ulima.blackboard.com.evil.test'), cookie('.blackboard.com')], 'ulima-pe');
  assert.deepEqual(result.cookies.map(item => item.domain), ['ulima.blackboard.com']);
  // UPN conserva su filtro anterior.
  assert.deepEqual(capturePayload([cookie('upn.blackboard.com'), cookie('.blackboard.com')], 'upn-pe').cookies.map(item => item.domain), ['upn.blackboard.com', '.blackboard.com']);
});

test('Ulima no se inscribe en la renovación automática ni pide un consentimiento que promete renovar', async t => {
  const f = await relay(t);
  let prompted = false;
  await loginLocally({ ...f, universityId: 'ulima-pe', confirm: async () => { prompted = true; return true; },
    capture: async id => { assert.equal(id, 'ulima-pe'); return { cookies: [cookie('ulima.blackboard.com'), cookie('.blackboard.com')], expiresAt: Date.now() + 60_000 }; } });
  assert.ok(prompted);
  assert.equal(f.received[0].universityId, 'ulima-pe');
  assert.deepEqual(f.received[0].cookies.map((item: any) => item.domain), ['ulima.blackboard.com']);
  assert.equal(f.store.load()?.tokens?.access_token, 'verified-relay-read');
  assert.equal(f.store.load()?.sessionUpload, undefined, 'sin SSO no hay renovación que autorizar');
});

const nueva = { code: 'nueva-pe', shortName: 'Nueva', displayName: 'Universidad Nueva', country: 'PE', provider: 'blackboard',
  origin: 'https://nueva.blackboard.com', login: { kind: 'saml', samlApId: '_12_1' }, sessionCookieDomains: ['nueva.blackboard.com'], local: true, hosted: true };

test('una universidad nueva del catálogo inicia sesión local sin publicar código y guarda su conexión', async t => {
  catalogExtra = [nueva]; t.after(() => { catalogExtra = []; });
  const f = await relay(t);
  let saved: any;
  await loginLocally({ ...f, universityId: 'nueva-pe', consent: true, localExecution: true, saveLocal: capture => { saved = capture; },
    capture: async target => {
      assert.equal(typeof target, 'object');
      assert.equal(universityLoginUrl(target), 'https://nueva.blackboard.com/auth-saml/saml/login?apId=_12_1&redirectUrl=https%3A%2F%2Fnueva.blackboard.com%2Fultra');
      return { cookies: [cookie('nueva.blackboard.com'), cookie('.blackboard.com'), cookie('upn.blackboard.com'), cookie('login.microsoftonline.com')], expiresAt: Date.now() + 60_000 };
    } });
  assert.deepEqual(Object.keys(f.received[0]).sort(), ['consent', 'cookies', 'expiresAt', 'universityId']);
  assert.equal(f.received[0].universityId, 'nueva-pe');
  assert.deepEqual(f.received[0].cookies.map((item: any) => item.domain), ['nueva.blackboard.com'], 'solo el host exacto del tenant');
  const connection = { origin: 'https://nueva.blackboard.com', loginKind: 'saml', samlApId: '_12_1' };
  assert.deepEqual(f.store.load()?.sessionUpload?.connection, connection, 'la renovación no depende de la lista incluida');
  assert.equal(saved.universityId, 'nueva-pe');
  assert.deepEqual(saved.connection, connection);
});

test('una conexión inválida del catálogo se descarta antes de pedir consentimiento o abrir el navegador', async t => {
  catalogExtra = [{ ...nueva, origin: 'https://evil.example', sessionCookieDomains: ['evil.example'] }]; t.after(() => { catalogExtra = []; });
  const f = await relay(t);
  let opened = 0, prompted = 0, captured = 0;
  await assert.rejects(loginLocally({ ...f, universityId: 'nueva-pe', openBrowser: async () => { opened++; }, confirm: async () => { prompted++; return true; },
    capture: async () => { captured++; throw new Error('no debe abrirse'); } }), /no válida/);
  assert.deepEqual([opened, prompted, captured, f.received.length], [0, 0, 0, 0]);
  await assert.rejects(loginLocally({ ...f, universityId: 'otra-pe', consent: true }), /todavía no admite/);
  await assert.rejects(loginLocally({ ...f, universityId: '../../etc', consent: true }), /no admitida/);
});

test('una universidad que agregó un alumno se busca por código y su login local guarda su conexión', async t => {
  unlistedExtra = [nueva]; universityLookup = true;
  t.after(() => { unlistedExtra = []; universityLookup = false; });
  const f = await relay(t);
  let saved: any;
  await loginLocally({ ...f, universityId: 'nueva-pe', consent: true, localExecution: true, saveLocal: capture => { saved = capture; },
    capture: async target => {
      assert.equal(universityLoginUrl(target), 'https://nueva.blackboard.com/auth-saml/saml/login?apId=_12_1&redirectUrl=https%3A%2F%2Fnueva.blackboard.com%2Fultra');
      return { cookies: [cookie('nueva.blackboard.com'), cookie('.blackboard.com')], expiresAt: Date.now() + 60_000 };
    } });
  assert.ok(f.lookups.includes('/v1/universities/nueva-pe'));
  assert.equal(f.received[0].universityId, 'nueva-pe');
  assert.deepEqual(f.received[0].cookies.map((item: any) => item.domain), ['nueva.blackboard.com'], 'solo el host exacto del tenant');
  assert.deepEqual(saved.connection, { origin: 'https://nueva.blackboard.com', loginKind: 'saml', samlApId: '_12_1' });
});

test('sin --university, la universidad no listada de la cuenta también se busca por código', async t => {
  unlistedExtra = [nueva]; universityLookup = true;
  t.after(() => { unlistedExtra = []; universityLookup = false; });
  const f = await relay(t, 201, undefined, undefined, 'nueva-pe');
  await loginLocally({ ...f, consent: true, capture: async () => ({ cookies: [cookie('nueva.blackboard.com')], expiresAt: Date.now() + 60_000 }) });
  assert.equal(f.received[0].universityId, 'nueva-pe');
});

test('la consulta por código no abre un login con datos malos, cerrada al modo local ni si el relay no la anuncia', async t => {
  t.after(() => { unlistedExtra = []; universityLookup = false; });
  const attempt = async (entries: any[], lookup: boolean) => {
    unlistedExtra = entries; universityLookup = lookup;
    const f = await relay(t);
    let prompted = 0, captured = 0;
    const result = loginLocally({ ...f, universityId: 'nueva-pe', confirm: async () => { prompted++; return true; },
      capture: async () => { captured++; throw new Error('no debe abrirse'); } });
    await assert.rejects(result);
    assert.deepEqual([prompted, captured, f.received.length], [0, 0, 0]);
    if (!lookup) assert.deepEqual(f.lookups, [], 'sin el anuncio del relay no se consulta por código');
    return result.catch((error: Error) => error.message);
  };
  // Un relay anterior no anuncia la consulta: se mantiene el mensaje de siempre, sin preguntar por código.
  assert.match(await attempt([nueva], false), /todavía no admite/);
  assert.match(await attempt([{ ...nueva, origin: 'https://evil.example', sessionCookieDomains: ['evil.example'] }], true), /no válida/);
  assert.match(await attempt([{ ...nueva, sessionCookieDomains: ['nueva.blackboard.com', 'blackboard.com'] }], true), /no válida/);
  assert.match(await attempt([{ ...nueva, local: false }], true), /todavía no admite/);
  assert.match(await attempt([], true), /todavía no admite/);
});

test('Classic login waits for university identity instead of accepting anonymous cookies', async () => {
  let phase = 0, closes = 0;
  const page = {
    url: () => 'https://upn.blackboard.com/webapps/portal/execute/tabs/tabAction',
    goto: async () => {}, waitForURL: async () => {},
    evaluate: async (_fn: unknown, endpoint: string) => {
      assert.equal(endpoint, 'https://upn.blackboard.com/learn/api/public/v1/users/me');
      return phase ? { id: '_42_1', userAgent: 'Classic browser' } : null;
    }, waitForTimeout: async () => { phase++; },
  };
  const browser = { newContext: async () => ({ newPage: async () => page,
    cookies: async () => [{ ...cookie('upn.blackboard.com'), value: `capture-${phase}` }] }), close: async () => { closes++; } };
  const capture = await captureLocalLogin('upn-pe', new AbortController().signal, async () => browser as any);
  assert.equal(phase, 1, 'anonymous cookies did not finish login');
  assert.equal(capture.userId, '_42_1');
  assert.equal(capture.userAgent, 'Classic browser');
  assert.equal(closes, 1);
});

test('a nonportable university session has a specific recovery diagnostic', async () => {
  assert.match(await relayRejection({ status: 400, json: async () => ({ error: 'university_session_not_reusable' }) }), /misma red, navegador o dispositivo/);
});

test('a Microsoft device-policy block is diagnosed before returning to Blackboard', async () => {
  let closed = false;
  const browser = { newContext: async () => ({ newPage: async () => ({
    goto: async () => {}, url: () => 'https://login.microsoftonline.com/error',
    locator: () => ({ innerText: async () => 'AADSTS53000: DeviceNotCompliant' }),
  }) }), close: async () => { closed = true; } };
  await assert.rejects(captureLocalLogin('upc-pe', new AbortController().signal, async () => browser as any), /dispositivo administrado/);
  assert.ok(closed);
});

test('local login carries browser User-Agent into the upload and the account-bound local capture', async t => {
  const f = await relay(t); let local: any;
  await loginLocally({ ...f, consent: true, localExecution: true, saveLocal: capture => { local = capture; },
    capture: async () => ({ cookies: [cookie()], expiresAt: Date.now() + 60_000, userId: '_42_1', userAgent: 'Verified browser UA' }) });
  assert.equal(f.received[0].userAgent, 'Verified browser UA');
  assert.equal(f.received[0].userId, undefined, 'relay must establish the student independently');
  assert.equal(local.userId, '_42_1'); assert.equal(local.userAgent, 'Verified browser UA');
});

test('hosted authorization preserves the existing local enrollment only for the verified account and university',async t=>{
  for(const scenario of ['same','renewal','other-account','other-university','logout','new-consent']){
    const f=await relay(t,201,'upc-pe');
    const upload={accountId:scenario==='other-account'?'google:other':'google:test',universityId:scenario==='other-university'?'upn-pe':'upc-pe',
      localExecution:true as const,expiresAt:Date.now()+60_000,authorizedAt:Date.now()-60_000,nextAttemptAt:Date.now()+30_000};
    f.store.save({redirectUrl:'http://127.0.0.1:1/callback',client:{client_id:'old-client'},tokens:{access_token:'old-token',token_type:'Bearer'},sessionUpload:upload});
    await loginHosted({...f,openBrowser:async url=>{
      if(scenario==='renewal')f.store.save({...f.store.load()!,sessionUpload:{...upload,expiresAt:upload.expiresAt+60_000}});
      if(scenario==='logout')f.store.clear();
      if(scenario==='new-consent')f.store.save({...f.store.load()!,sessionUpload:{...upload,authorizedAt:upload.authorizedAt+1}});
      await f.openBrowser(url);
    }});
    assert.equal(f.store.load()?.tokens?.scope,'campus.read');
    if(scenario==='same'||scenario==='renewal')assert.deepEqual(f.store.load()?.sessionUpload,scenario==='renewal'?{...upload,expiresAt:upload.expiresAt+60_000}:upload);
    else assert.equal(f.store.load()?.sessionUpload,undefined,scenario);
    assert.equal(f.received.length,0);
  }
});

test('an unavailable identity check leaves the prior local and hosted authorization intact',async t=>{
  const f=await relay(t,201,'upc-pe',undefined,undefined,503);
  const original={redirectUrl:'http://127.0.0.1:1/callback',client:{client_id:'old-client'},tokens:{access_token:'old-token',token_type:'Bearer'},
    sessionUpload:{accountId:'google:test',universityId:'upc-pe',localExecution:true as const,expiresAt:Date.now()+60_000,authorizedAt:Date.now()-60_000}};
  f.store.save(original);
  await assert.rejects(loginHosted({...f}),/verificar/);
  assert.deepEqual(f.store.load(),original);
});

test('UPB stores the promoted account, verified Moodle ID and isolated cookie without touching Blackboard', async t => {
  universityLookup = true;
  unlistedExtra = [{ code: 'upb-bo', provider: 'moodle', origin: 'https://www.upbvirtual.net', sitePath: '/upbvirtual/',
    login: { kind: 'browser' }, sessionCookieDomains: ['www.upbvirtual.net'], local: true, hosted: false }];
  t.after(() => { universityLookup = false; unlistedExtra = []; });
  const f = await relay(t, 201, undefined, undefined, 'upb-bo');
  const moodle = { ...cookie('www.upbvirtual.net'), name: 'MoodleSession', value: 'testCookie', path: '/upbvirtual/' };
  await loginLocally({ ...f, consent: true, localExecution: true, universityId: 'upb-bo',
    confirmMoodle: async connection => { assert.equal(connection.sitePath, '/upbvirtual/'); },
    capture: async () => ({ cookies: [moodle, cookie()], expiresAt: Date.now() + 60_000 }),
    saveLocal: () => assert.fail('Blackboard storage should never receive a Moodle cookie') });
  assert.equal(f.received.length, 1);
  assert.deepEqual(f.received[0].cookies, [moodle]);
  assert.equal(f.received[0].userId, undefined);
  const upload = f.store.load()?.sessionUpload;
  assert.equal(upload?.accountId, 'google:test');
  assert.deepEqual(f.lookups, ['/v1/universities/upb-bo']);
  assert.deepEqual(upload?.moodle, { userId: '21', cookie: moodle,
    connection: { id: 'upb-bo', origin: 'https://www.upbvirtual.net', sitePath: '/upbvirtual/', loginKind: 'moodle' } });
  assert.equal(fs.statSync(f.store.file).mode & 0o777, 0o600);
  f.store.clear();
  assert.equal(f.store.load(), undefined);
});

test('URL login submits only a public address and country after OAuth and uses the resulting unlisted code', async t => {
  const origin = 'https://aula.otra.edu';
  universityLookup = true;
  unlistedExtra = [{ code: 'otra-ec', provider: 'moodle', origin, sitePath: '/virtual/',
    login: { kind: 'browser' }, sessionCookieDomains: ['aula.otra.edu'], local: true, hosted: false }];
  t.after(() => { universityLookup = false; unlistedExtra = []; });
  const fixture = await relay(t, 201, undefined, undefined, 'otra-ec');
  const login = origin + '/virtual/login/index.php';
  for (const options of [{ country: 'EC' }, { universityUrl: login }, { universityUrl: login, country: 'EC', universityId: 'upn-pe' },
    { universityUrl: 'https://localhost/login/index.php', country: 'EC' }, { universityUrl: origin + '/private', country: 'EC' }]) {
    await assert.rejects(loginLocally({ ...fixture, ...options }));
  }
  assert.deepEqual(fixture.proposals, []);
  let confirmed = false;
  await assert.rejects(loginLocally({ ...fixture, localExecution: true, country: 'ec', universityUrl: login + '?secret=discard#discard',
    confirmMoodle: async connection => { assert.equal(connection.origin, origin); confirmed = true; },
    confirm: async () => false, capture: async () => assert.fail('capture after declined consent') }), /cancelado/);
  assert.ok(confirmed);
  assert.deepEqual(fixture.proposals, [{ url: login, country: 'EC' }]);
  assert.deepEqual(fixture.lookups, ['/v1/universities/otra-ec']);
  assert.deepEqual(fixture.received, []);
  assert.equal(fixture.store.load()?.sessionUpload, undefined);
});
