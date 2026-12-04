import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// La renovación local escribe la sesión en ~/.blackboard-cli: este archivo nunca toca el HOME real.
const home = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'campus-native-credentials-'));
process.env.HOME = home;
process.env.USERPROFILE = home;
test.after(() => fs.rmSync(home, { recursive: true, force: true }));

let credentials: typeof import('../src/relay/native-credentials.js');
let NativeCredentialObserver: typeof import('../src/relay/local-login.js').NativeCredentialObserver;
let loginNativeByHttp: typeof import('../src/providers/blackboard/auth/native-http-login.js').loginNativeByHttp;
let NativeLoginError: typeof import('../src/providers/blackboard/auth/native-http-login.js').NativeLoginError;
let renewRelaySession: typeof import('../src/relay/session-renewal.js').renewRelaySession;
let RelayCredentialStore: typeof import('../src/relay/auth.js').RelayCredentialStore;
// Se importan después de fijar HOME: la ruta de la sesión se calcula al cargar el módulo.
test.before(async () => {
  credentials = await import('../src/relay/native-credentials.js');
  ({ NativeCredentialObserver } = await import('../src/relay/local-login.js'));
  ({ loginNativeByHttp, NativeLoginError } = await import('../src/providers/blackboard/auth/native-http-login.js'));
  ({ renewRelaySession } = await import('../src/relay/session-renewal.js'));
  ({ RelayCredentialStore } = await import('../src/relay/auth.js'));
});

const UCV = { id: 'ucv-pe', name: 'UCV', origin: 'https://ucv.blackboard.com', loginKind: 'native' as const, cookieDomains: ['ucv.blackboard.com'], builtIn: true } as any;

function memoryKeychain() {
  const items = new Map<string, string>();
  return {
    items,
    backend: {
      set: async (account: string, secret: string) => { items.set(account, secret); },
      get: async (account: string) => items.get(account) ?? null,
      delete: async (account: string) => items.delete(account),
      accounts: async () => [...items.keys()],
    },
  };
}
test.afterEach(() => credentials?.setCredentialBackendForTests(undefined));

const key = { relay: 'https://mcp.campuscli.com/mcp', accountId: 'google:alumno', universityId: 'ucv-pe' };
const stored = { username: 'alumno', password: 'secreta', userId: '_77_1', origin: 'https://ucv.blackboard.com' };

test('the keychain keeps credentials per relay, account and university, for 30 days', async () => {
  const keychain = memoryKeychain();
  credentials.setCredentialBackendForTests(keychain.backend);
  assert.equal(await credentials.nativeCredentialStorageAvailable(), true);
  assert.equal(await credentials.saveNativeCredentials(key, stored, 1_000), true);
  assert.deepEqual(await credentials.loadNativeCredentials(key, 'https://ucv.blackboard.com', 2_000), stored);
  assert.equal(await credentials.loadNativeCredentials({ ...key, accountId: 'google:otro' }, 'https://ucv.blackboard.com', 2_000), undefined);
  // Un origen distinto no recibe la contraseña y se borra lo guardado.
  assert.equal(await credentials.loadNativeCredentials(key, 'https://otra.blackboard.com', 2_000), undefined);
  assert.equal(keychain.items.size, 0);
  await credentials.saveNativeCredentials(key, stored, 1_000);
  assert.equal(await credentials.loadNativeCredentials(key, 'https://ucv.blackboard.com', 1_000 + credentials.NATIVE_CREDENTIAL_RETENTION_MS), undefined);
  assert.equal(keychain.items.size, 0);
});

test('without a keychain nothing is offered or stored, and logout clears everything', async () => {
  credentials.setCredentialBackendForTests(null);
  assert.equal(await credentials.nativeCredentialStorageAvailable(), false);
  assert.equal(await credentials.saveNativeCredentials(key, stored), false);
  const keychain = memoryKeychain();
  credentials.setCredentialBackendForTests(keychain.backend);
  await credentials.saveNativeCredentials(key, stored);
  await credentials.saveNativeCredentials({ ...key, universityId: 'ulima-pe' }, { ...stored, origin: 'https://ulima.blackboard.com' });
  await credentials.deleteAllNativeCredentials();
  assert.equal(keychain.items.size, 0);
});

test('the observer captures only the student\'s own form POST on the exact university origin', () => {
  const observer = new NativeCredentialObserver('https://ucv.blackboard.com');
  const post = (url: string, body: string, type = 'application/x-www-form-urlencoded') =>
    observer.observe({ url: () => url, method: () => 'POST', headers: () => ({ 'content-type': type }), postData: () => body });
  post('https://phish.example/webapps/login/', 'user_id=a&password=b');
  post('https://ucv.blackboard.com.evil.test/webapps/login/', 'user_id=a&password=b');
  post('https://ucv.blackboard.com/ultra/course', 'user_id=a&password=b');
  post('https://ucv.blackboard.com/webapps/login/', 'user_id=a&password=b', 'application/json');
  assert.equal(observer.take(), null);
  post('https://ucv.blackboard.com/webapps/login/', 'user_id=alumno&password=equivocada');
  post('https://ucv.blackboard.com/webapps/login/', 'user_id=alumno&password=correcta');
  post('https://ucv.blackboard.com/webapps/login/', 'user_id=alumno&password=');
  assert.deepEqual(observer.take(), { username: 'alumno', password: 'correcta' });
  assert.equal(observer.take(), null);
});

function fakeBlackboard(pages: { loginAnswer?: 'ok' | 'rejected' | 'mfa'; me?: string; redirect307?: boolean } = {}) {
  const sent: Array<{ method: string; url: string; form?: Record<string, string> }> = [];
  const loginForm = '<form><input name="user_id"><input type="password" name="password"><input type="hidden" name="blackboard.platform.security.NonceUtil.nonce.ajax" value="n1"><input name="login" value="Login"></form>';
  const response = (status: number, body = '', headers: Record<string, string> = {}) => ({
    status: () => status, ok: () => status >= 200 && status < 300, headers: () => headers,
    text: async () => body, json: async () => JSON.parse(body),
  });
  let loggedIn = false;
  const http = {
    get: async (url: string) => {
      sent.push({ method: 'GET', url });
      if (url.endsWith('/webapps/login/')) return response(200, loginForm);
      if (url.endsWith('/learn/api/public/v1/users/me')) return loggedIn ? response(200, JSON.stringify({ id: pages.me ?? '_77_1' })) : response(401);
      if (url.endsWith('/ultra')) return response(200, '<html>ultra</html>');
      return response(404);
    },
    post: async (url: string, options: { form: Record<string, string> }) => {
      sent.push({ method: 'POST', url, form: { ...options.form } });
      if (pages.redirect307) return response(307, '', { location: '/webapps/login/again' });
      if (pages.loginAnswer === 'rejected') return response(200, loginForm);
      if (pages.loginAnswer === 'mfa') return response(200, '<input name="showMFAVerification" value="true">');
      loggedIn = true;
      return response(302, '', { location: '/ultra' });
    },
    storageState: async () => ({ cookies: [
      { name: 'BbRouter', value: `expires:${Math.floor(Date.now() / 1000) + 7200},xsrf:abc`, domain: 'ucv.blackboard.com', path: '/', expires: -1, httpOnly: true, secure: true, sameSite: 'Lax' as const },
      { name: 'shared', value: 'x', domain: '.blackboard.com', path: '/', expires: -1, httpOnly: true, secure: true, sameSite: 'Lax' as const },
    ], origins: [] }),
    dispose: async () => {},
  };
  return { sent, factory: async () => http as any };
}

test('HTTP login submits the password once, keeps exact-host cookies and verifies the student', async () => {
  const bb = fakeBlackboard();
  const input = { username: 'alumno', password: 'correcta' };
  const result = await loginNativeByHttp(UCV, input, { factory: bb.factory });
  assert.equal(result.userId, '_77_1');
  assert.deepEqual(result.cookies.map(cookie => cookie.domain), ['ucv.blackboard.com']);
  assert.equal(bb.sent.filter(item => item.method === 'POST').length, 1);
  assert.deepEqual(input, { username: '', password: '' });
  assert.ok(bb.sent.every(item => item.url.startsWith('https://ucv.blackboard.com/')));
});

test('HTTP login maps rejection, MFA and a 307 after the password, never resubmitting', async () => {
  for (const [pages, code] of [[{ loginAnswer: 'rejected' }, 'REJECTED'], [{ loginAnswer: 'mfa' }, 'MFA_REQUIRED'], [{ redirect307: true }, 'INTERACTIVE_REQUIRED']] as const) {
    const bb = fakeBlackboard(pages);
    await assert.rejects(loginNativeByHttp(UCV, { username: 'alumno', password: 'x' }, { factory: bb.factory }),
      (error: unknown) => error instanceof NativeLoginError && error.code === code && error.passwordSubmitted);
    assert.equal(bb.sent.filter(item => item.method === 'POST').length, 1);
  }
  await assert.rejects(loginNativeByHttp({ ...UCV, loginKind: 'saml' }, { username: 'a', password: 'b' }, { factory: fakeBlackboard().factory }),
    (error: unknown) => error instanceof NativeLoginError && error.code === 'UNAVAILABLE');
});

async function relay(t: any) {
  const dir = fs.mkdtempSync(path.join(home, 'relay-'));
  let base = '';
  const uploads: any[] = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, base);
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString();
    const reply = (value: unknown, code = 200) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) return reply({ resource: `${base}/mcp`, authorization_servers: [base] });
    if (url.pathname.startsWith('/.well-known/oauth-authorization-server')) return reply({ issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`, token_endpoint: `${base}/oauth/token`, registration_endpoint: `${base}/oauth/register`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], token_endpoint_auth_methods_supported: ['none'], code_challenge_methods_supported: ['S256'] });
    if (url.pathname === '/oauth/token') return reply({ access_token: 'refreshed-read', refresh_token: 'rotated', token_type: 'Bearer', scope: 'campus.read' });
    if (url.pathname === '/v1/cli/login' && req.method === 'POST') { uploads.push(JSON.parse(raw)); return reply({ tokens: { access_token: 'renewed', refresh_token: 'r', token_type: 'Bearer', scope: 'campus.read' } }); }
    return reply({ error: 'unexpected' }, 404);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = new URL(`${base}/mcp`), store = new RelayCredentialStore(url, dir);
  store.save({ redirectUrl: 'http://127.0.0.1:1/callback', client: { client_id: 'local-cli' },
    tokens: { access_token: 'old', refresh_token: 'old-refresh', token_type: 'Bearer', scope: 'campus.read' },
    sessionUpload: { universityId: 'ucv-pe', expiresAt: Date.now() + 60_000, authorizedAt: Date.now(), localExecution: true, accountId: 'google:alumno' } });
  return { url, store, uploads, key: { relay: url.href, accountId: 'google:alumno', universityId: 'ucv-pe' } };
}

test('a native session renews without a browser from the keychain, for the same student only', async t => {
  const keychain = memoryKeychain();
  credentials.setCredentialBackendForTests(keychain.backend);
  const f = await relay(t);
  assert.equal(await renewRelaySession({ url: f.url, store: f.store }), 'unavailable', 'sin credenciales guardadas no hay renovación');
  await credentials.saveNativeCredentials(f.key, stored);
  const cookie = { name: 'BbRouter', value: 'xsrf:abc', domain: 'ucv.blackboard.com', path: '/', expires: -1, httpOnly: true, secure: true, sameSite: 'Lax' as const };
  const logins: Array<{ username: string; password: string }> = [];
  const nativeLogin = async (_connection: any, input: { username: string; password: string }) => {
    logins.push({ ...input });
    return { userId: '_77_1', cookies: [cookie], expiresAt: Date.now() + 2 * 3600_000 };
  };
  assert.equal(await renewRelaySession({ url: f.url, store: f.store, force: true, nativeLogin: nativeLogin as any }), 'renewed');
  assert.deepEqual(logins, [{ username: 'alumno', password: 'secreta' }]);
  assert.equal(f.uploads.length, 1);
  assert.deepEqual(f.uploads[0].cookies.map((item: any) => item.domain), ['ucv.blackboard.com']);
  const otherStudent = async () => ({ userId: '_99_1', cookies: [cookie], expiresAt: Date.now() + 2 * 3600_000 });
  assert.equal(await renewRelaySession({ url: f.url, store: f.store, force: true, nativeLogin: otherStudent as any }), 'unavailable');
  assert.equal(keychain.items.size, 0, 'otro alumno borra lo guardado');
});

test('a rejected password is deleted and never sent again', async t => {
  const keychain = memoryKeychain();
  credentials.setCredentialBackendForTests(keychain.backend);
  const f = await relay(t);
  await credentials.saveNativeCredentials(f.key, stored);
  let attempts = 0;
  const rejected = async () => { attempts++; throw new NativeLoginError('REJECTED', true); };
  assert.equal(await renewRelaySession({ url: f.url, store: f.store, force: true, nativeLogin: rejected as any }), 'unavailable');
  assert.equal(keychain.items.size, 0);
  assert.equal(await renewRelaySession({ url: f.url, store: f.store, force: true, nativeLogin: rejected as any }), 'unavailable');
  assert.equal(attempts, 1);
  assert.equal(f.uploads.length, 0);
});
