import assert from 'node:assert/strict';
import { test } from 'node:test';
import axios from 'axios';
import { createClient } from '../src/providers/blackboard/api/client.js';
import { blackboardCookies } from '../src/providers/blackboard/auth/session.js';
import { isBlackboardUltraUrl } from '../src/providers/blackboard/auth/login.js';
import {
  BLACKBOARD_UNIVERSITIES, UniversityRejected, blackboardLoginUrl, parseCatalogUniversity, sessionConnection, storedConnection,
} from '../src/providers/blackboard/universities.js';
import { LOGIN_UNIVERSITIES, askCustomDomain, assertBlackboardLearn, capturePayload, confirmCustomDomain, confirmsAnswer, loginLabel, loginProfileDir, resolveLoginConnection, universityLoginUrl } from '../src/relay/local-login.js';

// Filas de la migración 026 tal como las publica GET /v1/universities.
const RELAY_CATALOG = [
  { code: 'upc-pe', shortName: 'UPC', displayName: 'Universidad Peruana de Ciencias Aplicadas', country: 'PE', provider: 'blackboard',
    origin: 'https://aulavirtual.upc.edu.pe', login: { kind: 'saml', samlApId: '_4893_1' },
    sessionCookieDomains: ['aulavirtual.upc.edu.pe', 'upc.edu.pe', 'upc.blackboard.com'], local: true, hosted: true },
  { code: 'upn-pe', shortName: 'UPN', displayName: 'Universidad Privada del Norte', country: 'PE', provider: 'blackboard',
    origin: 'https://upn.blackboard.com', login: { kind: 'saml', samlApId: '_111_1' }, sessionCookieDomains: ['upn.blackboard.com'], local: true, hosted: true },
  { code: 'palermo-ar', shortName: 'Palermo', displayName: 'Universidad de Palermo', country: 'AR', provider: 'blackboard',
    origin: 'https://palermo.blackboard.com', login: { kind: 'palermo_sso', samlApId: '_2352_1' }, sessionCookieDomains: ['palermo.blackboard.com'], local: true, hosted: true },
  { code: 'ulima-pe', shortName: 'Ulima', displayName: 'Universidad de Lima', country: 'PE', provider: 'blackboard',
    origin: 'https://ulima.blackboard.com', login: { kind: 'native' }, sessionCookieDomains: ['ulima.blackboard.com'], local: true, hosted: true },
  { code: 'ucv-pe', shortName: 'UCV', displayName: 'Universidad César Vallejo', country: 'PE', provider: 'blackboard',
    origin: 'https://ucv.blackboard.com', login: { kind: 'native' }, sessionCookieDomains: ['ucv.blackboard.com'], local: true, hosted: true },
];

const NEW = { code: 'nueva-pe', shortName: 'Nueva', displayName: 'Universidad Nueva', country: 'PE', provider: 'blackboard',
  origin: 'https://nueva.blackboard.com', login: { kind: 'saml', samlApId: '_12_1' }, sessionCookieDomains: ['nueva.blackboard.com'], local: true, hosted: true };

const DOMAINS = ['aulavirtual.upc.edu.pe', '.upc.edu.pe', 'upc.blackboard.com', '.blackboard.com', 'upn.blackboard.com', 'palermo.blackboard.com',
  'ulima.blackboard.com', 'ucv.blackboard.com', 'nueva.blackboard.com', 'login.microsoftonline.com', 'nueva.blackboard.com.evil.test', 'aulavirtual.upc.edu.pe.evil.test'];
const cookies = DOMAINS.map(domain => ({ name: 'BbRouter', value: `xsrf:${domain}`, domain, path: '/', expires: -1, httpOnly: true, secure: true, sameSite: 'Lax' as const }));
const kept = (list: { domain: string }[]) => list.map(cookie => cookie.domain);

test('las cinco incluidas conservan exactamente sus URLs de login', () => {
  const expected = {
    'upc-pe': 'https://aulavirtual.upc.edu.pe/auth-saml/saml/login?apId=_4893_1&redirectUrl=https%3A%2F%2Faulavirtual.upc.edu.pe%2Fultra',
    'upn-pe': 'https://upn.blackboard.com/auth-saml/saml/login?apId=_111_1&redirectUrl=https%3A%2F%2Fupn.blackboard.com%2Fultra',
    'palermo-ar': 'https://palermo.blackboard.com/auth-saml/saml/login?apId=_2352_1&redirectUrl=https%3A%2F%2Fpalermo.blackboard.com%2Fultra',
    'ulima-pe': 'https://ulima.blackboard.com/webapps/login/',
    'ucv-pe': 'https://ucv.blackboard.com/webapps/login/',
  };
  assert.deepEqual(Object.keys(BLACKBOARD_UNIVERSITIES).sort(), Object.keys(expected).sort());
  assert.equal(LOGIN_UNIVERSITIES, BLACKBOARD_UNIVERSITIES, 'local-login usa la misma lista');
  for (const [id, url] of Object.entries(expected)) {
    assert.equal(blackboardLoginUrl(id), url, id);
    assert.equal(universityLoginUrl(id as keyof typeof expected), url, id);
  }
  assert.equal(blackboardLoginUrl(), expected['upc-pe'], 'sin código es UPC');
});

test('las cinco incluidas conservan exactamente qué cookies guardan, envían a Blackboard y suben al relay', async () => {
  const expected: Record<string, { stored: string[]; upload: string[] }> = {
    'upc-pe': { stored: ['aulavirtual.upc.edu.pe', '.upc.edu.pe'], upload: ['aulavirtual.upc.edu.pe', '.upc.edu.pe'] },
    'upn-pe': { stored: ['.blackboard.com', 'upn.blackboard.com'], upload: ['.blackboard.com', 'upn.blackboard.com'] },
    'palermo-ar': { stored: ['.blackboard.com', 'palermo.blackboard.com'], upload: ['.blackboard.com', 'palermo.blackboard.com'] },
    // Regla histórica: la sesión guardada acepta el dominio padre, pero al relay solo sube el host.
    'ulima-pe': { stored: ['.blackboard.com', 'ulima.blackboard.com'], upload: ['ulima.blackboard.com'] },
    'ucv-pe': { stored: ['.blackboard.com', 'ucv.blackboard.com'], upload: ['ucv.blackboard.com'] },
  };
  const previous = axios.defaults.adapter;
  const requests: any[] = [];
  axios.defaults.adapter = async config => { requests.push(config); return { data: {}, status: 200, statusText: 'OK', headers: {}, config }; };
  try {
    for (const [id, { stored, upload }] of Object.entries(expected)) {
      assert.deepEqual(kept(blackboardCookies(cookies, id)), stored, `${id} guardadas`);
      assert.deepEqual(kept(capturePayload(cookies, id as keyof typeof expected).cookies), upload, `${id} subidas`);
      // Una sesión vieja (solo código) y una nueva (con origen) envían lo mismo.
      const legacy = { universityId: id, cookies, xsrfToken: '', expiresAt: Date.now() + 60_000 };
      const current = { ...legacy, ...storedConnection(BLACKBOARD_UNIVERSITIES[id as keyof typeof expected]) };
      for (const session of [legacy, current]) {
        const client = createClient(session);
        assert.equal(client.defaults.baseURL, BLACKBOARD_UNIVERSITIES[id as keyof typeof expected].origin);
        await client.get(`/learn/api/public/v1/users/${requests.length}`);
        assert.equal(requests.at(-1)?.headers.Cookie, stored.map(domain => `BbRouter=xsrf:${domain}`).join('; '), `${id} cliente`);
      }
    }
  } finally {
    axios.defaults.adapter = previous;
  }
});

test('el catálogo del relay devuelve las mismas conexiones incluidas', () => {
  for (const row of RELAY_CATALOG) {
    const parsed = parseCatalogUniversity(row);
    const { local, hosted, ...connection } = parsed;
    assert.deepEqual(connection, BLACKBOARD_UNIVERSITIES[row.code as keyof typeof BLACKBOARD_UNIVERSITIES], row.code);
    assert.equal(connection.builtIn, true);
    assert.deepEqual([local, hosted], [true, true]);
  }
});

test('una sesión resuelve su conexión por el origen guardado y, si es vieja, por su código', () => {
  assert.equal(sessionConnection({}), BLACKBOARD_UNIVERSITIES['upc-pe'], 'sin código es UPC');
  assert.equal(sessionConnection({ universityId: 'upn-pe' }), BLACKBOARD_UNIVERSITIES['upn-pe']);
  assert.throws(() => sessionConnection({ universityId: 'nueva-pe' }), /Unsupported/, 'una universidad nueva necesita su origen');
  assert.equal(sessionConnection({ universityId: 'ulima-pe', origin: 'https://ulima.blackboard.com', loginKind: 'native' }), BLACKBOARD_UNIVERSITIES['ulima-pe']);
  const nueva = sessionConnection({ universityId: 'nueva-pe', origin: 'https://nueva.blackboard.com', loginKind: 'saml', samlApId: '_12_1' });
  assert.equal(nueva.builtIn, false);
  assert.deepEqual(nueva.sessionCookieDomains, ['nueva.blackboard.com']);
  assert.throws(() => sessionConnection({ origin: 'https://nueva.blackboard.com', loginKind: 'native' }), UniversityRejected, 'con origen hace falta el código');
});

test('lo guardado no puede mover ni congelar una universidad incluida', () => {
  // Otro tenant con el código de UPC heredaría su perfil de SSO: se ignora y manda la incluida.
  assert.equal(sessionConnection({ universityId: 'upc-pe', origin: 'https://evil.blackboard.com', loginKind: 'saml', samlApId: '_1_1' }), BLACKBOARD_UNIVERSITIES['upc-pe']);
  assert.equal(sessionConnection({ universityId: 'upc-pe', origin: 'https://aulavirtual.upc.edu.pe', loginKind: 'native' }), BLACKBOARD_UNIVERSITIES['upc-pe']);
  assert.equal(sessionConnection({ universityId: 'upn-pe', origin: 'https://upn.blackboard.com', loginKind: 'saml', samlApId: '_999_1' }), BLACKBOARD_UNIVERSITIES['upn-pe']);
  assert.equal(loginProfileDir(sessionConnection({ universityId: 'nueva-pe', origin: 'https://nueva.blackboard.com', loginKind: 'native' }), '/root'), '/root/browser-profile-nueva-pe');
  // En el catálogo, un código incluido con otra conexión se rechaza (el relay también las fija).
  const upc = RELAY_CATALOG[0];
  assert.throws(() => parseCatalogUniversity({ ...upc, origin: 'https://evil.blackboard.com', sessionCookieDomains: ['evil.blackboard.com'] }), /differs from the built-in/);
  assert.throws(() => parseCatalogUniversity({ ...upc, login: { kind: 'native' } }), /differs from the built-in/);
  assert.throws(() => parseCatalogUniversity({ ...upc, sessionCookieDomains: ['aulavirtual.upc.edu.pe'] }), /differs from the built-in/);
  // Una del catálogo en un dominio propio, una vez guardada, no gana dominios que el catálogo no publicó.
  const custom = parseCatalogUniversity({ ...NEW, code: 'zz-pe', origin: 'https://aulavirtual.upc.edu.pe', sessionCookieDomains: ['aulavirtual.upc.edu.pe'] });
  const stored = sessionConnection({ universityId: 'zz-pe', ...storedConnection(custom) });
  assert.deepEqual(stored.sessionCookieDomains, ['aulavirtual.upc.edu.pe']);
  assert.deepEqual(kept(blackboardCookies(cookies, stored)), ['aulavirtual.upc.edu.pe']);
});

test('una universidad nueva del catálogo se conecta sin tocar el código y solo con sus propias cookies', async () => {
  const university = parseCatalogUniversity(NEW);
  assert.equal(university.builtIn, false);
  assert.equal(blackboardLoginUrl(university), 'https://nueva.blackboard.com/auth-saml/saml/login?apId=_12_1&redirectUrl=https%3A%2F%2Fnueva.blackboard.com%2Fultra');
  assert.equal(blackboardLoginUrl(parseCatalogUniversity({ ...NEW, login: { kind: 'native' } })), 'https://nueva.blackboard.com/webapps/login/');
  assert.equal(isBlackboardUltraUrl('https://nueva.blackboard.com/ultra/stream', university), true);
  assert.equal(isBlackboardUltraUrl('https://upn.blackboard.com/ultra', university), false);
  assert.equal(isBlackboardUltraUrl('https://nueva.blackboard.com.evil.test/ultra', university), false);
  // Ni el dominio padre compartido ni otros tenants: solo el host exacto.
  assert.deepEqual(kept(blackboardCookies(cookies, university)), ['nueva.blackboard.com']);
  assert.deepEqual(kept(capturePayload(cookies, university).cookies), ['nueva.blackboard.com']);
  assert.equal(loginProfileDir(university, '/root'), '/root/browser-profile-nueva-pe');
  // El nombre lo publica el relay; la terminal muestra también el host que se abre.
  assert.equal(loginLabel(university), 'Universidad Nueva (nueva.blackboard.com)');
  assert.equal(loginLabel(BLACKBOARD_UNIVERSITIES['upn-pe']), 'UPN');

  const previous = axios.defaults.adapter;
  const requests: any[] = [];
  axios.defaults.adapter = async config => { requests.push(config); return { data: {}, status: 200, statusText: 'OK', headers: {}, config }; };
  try {
    const client = createClient({ universityId: 'nueva-pe', ...storedConnection(university), cookies, xsrfToken: 'n', expiresAt: Date.now() + 60_000 });
    await client.get('/learn/api/public/v1/users/me');
    assert.equal(requests[0].baseURL, 'https://nueva.blackboard.com');
    assert.equal(requests[0].headers.Cookie, 'BbRouter=xsrf:nueva.blackboard.com');
    await assert.rejects(client.get('https://upn.blackboard.com/learn/api/public/v1/users/me'), /non-Blackboard/);
    assert.equal(requests.length, 1);
  } finally {
    axios.defaults.adapter = previous;
  }
});

test('el catálogo rechaza orígenes, cookies y logins ajenos con las reglas del relay', () => {
  const rejected = (patch: Record<string, unknown>, reason: RegExp) =>
    assert.throws(() => parseCatalogUniversity({ ...NEW, ...patch }), (error: unknown) => error instanceof UniversityRejected && reason.test(error.reason), JSON.stringify(patch));
  // Origen: https desnudo, en *.blackboard.com o en un dominio propio verificado.
  for (const origin of ['http://nueva.blackboard.com', 'https://nueva.blackboard.com:8443', 'https://nueva.blackboard.com/', 'https://nueva.blackboard.com/ultra',
    'https://user@nueva.blackboard.com', 'https://Nueva.blackboard.com', 'not a url']) rejected({ origin }, /bare https origin|not a URL/);
  for (const origin of ['https://evil.example', 'https://nueva.blackboard.com.evil.test', 'https://blackboard.com', 'https://a.b.blackboard.com',
    'https://-nueva.blackboard.com', 'https://127.0.0.1', 'https://intranet', 'https://aula.local', 'https://campus.localhost', 'https://aula.edu.p3',
    // Parecidos a un tenant o a una incluida con un dominio de primer nivel real: el alumno confirmaría el host falso.
    'https://nueva.blackboard.com.evil.pe', 'https://upn.blackboard.com.pe', 'https://blackboard.com.pe', 'https://x.blackboard.com.co',
    'https://aulavirtual.upc.edu.pe.co', 'https://ucv.blackboard.com.evil.com', 'https://aula.localdomain', 'https://aula.alt',
    // Sin punto de por medio: homógrafos punycode, la marca pegada con guion y «blackboard» dentro de otro nombre.
    'https://aulavirtual-upc.edu.pe', 'https://upn-blackboard.com', 'https://blackboard-ulima.pe', 'https://xn--aulavirtul-x9a.edu.pe', 'https://campus.upn-virtual.pe']) {
    rejected({ origin, sessionCookieDomains: [new URL(origin).hostname] }, /not a \*\.blackboard\.com tenant/);
  }
  // Un dominio propio público entra solo con las cookies de su host exacto.
  const custom = parseCatalogUniversity({ ...NEW, origin: 'https://aulavirtual.otra.edu.pe', sessionCookieDomains: ['aulavirtual.otra.edu.pe'] });
  assert.equal(custom.origin, 'https://aulavirtual.otra.edu.pe');
  assert.deepEqual(custom.sessionCookieDomains, ['aulavirtual.otra.edu.pe']);
  assert.equal(custom.builtIn, false);
  rejected({ origin: 'https://aulavirtual.otra.edu.pe', sessionCookieDomains: ['aulavirtual.otra.edu.pe', 'otra.edu.pe'] }, /cookie domain otra\.edu\.pe/);
  rejected({ origin: 'https://aulavirtual.otra.edu.pe', sessionCookieDomains: ['aulavirtual.otra.edu.pe', 'edu.pe'] }, /cookie domain edu\.pe/);
  // Cookies: solo el host del tenant; los dominios extra solo para un dominio propio verificado.
  rejected({ sessionCookieDomains: ['nueva.blackboard.com', 'blackboard.com'] }, /cookie domain blackboard\.com/);
  rejected({ sessionCookieDomains: ['nueva.blackboard.com', 'upn.blackboard.com'] }, /cookie domain upn/);
  rejected({ sessionCookieDomains: ['nueva.blackboard.com', '.nueva.blackboard.com'] }, /cookie domain/);
  rejected({ sessionCookieDomains: ['upn.blackboard.com'] }, /include the origin host/);
  rejected({ sessionCookieDomains: [] }, /1 to 8/);
  rejected({ sessionCookieDomains: Array(9).fill('nueva.blackboard.com') }, /1 to 8/);
  rejected({ sessionCookieDomains: ['nueva.blackboard.com', 'nueva.blackboard.com'] }, /duplicate/);
  rejected({ sessionCookieDomains: 'nueva.blackboard.com' }, /must be a list/);
  const upc = RELAY_CATALOG[0];
  assert.throws(() => parseCatalogUniversity({ ...upc, sessionCookieDomains: [...upc.sessionCookieDomains, 'edu.pe'] }), /edu\.pe/);
  assert.throws(() => parseCatalogUniversity({ ...upc, sessionCookieDomains: ['aulavirtual.upc.edu.pe', 'upn.blackboard.com'] }), /upn/);
  // Login: tipo conocido y apId cuando no es nativo.
  rejected({ login: { kind: 'oauth', samlApId: '_12_1' } }, /unknown login kind/);
  rejected({ login: { kind: 'saml' } }, /requires samlApId/);
  rejected({ login: { kind: 'palermo_sso' } }, /requires samlApId/);
  rejected({ login: { kind: 'saml', samlApId: '_12_1&redirectUrl=https://evil.example' } }, /invalid samlApId/);
  rejected({ login: null }, /invalid login/);
  // Identidad y nombres.
  for (const code of ['Nueva-pe', 'nueva', '__proto__', '../x-pe', 'nueva-per']) rejected({ code }, /invalid code/);
  rejected({ provider: 'canvas' }, /provider/);
  rejected({ displayName: 'Universidad‮Nueva' }, /displayName/);
  rejected({ shortName: ' Nueva' }, /shortName/);
  rejected({ country: 'pe' }, /country/);
  rejected({ local: 'true' }, /booleans/);
  // Una incluida no puede cambiar a otro origen por el catálogo sin pasar las mismas reglas.
  assert.throws(() => parseCatalogUniversity({ ...upc, origin: 'https://evil.example', sessionCookieDomains: ['evil.example'] }), /not a \*\.blackboard\.com tenant/);
  // Ni con un dominio público: una incluida queda fijada a su conexión.
  assert.throws(() => parseCatalogUniversity({ ...upc, origin: 'https://aula.otra.edu', sessionCookieDomains: ['aula.otra.edu'] }), /differs from the built-in/);
});

test('una sesión con un origen alterado no envía cookies a ningún lado', () => {
  const base = { universityId: 'nueva-pe', cookies, xsrfToken: '', expiresAt: Date.now() + 60_000 };
  assert.throws(() => createClient({ ...base, origin: 'https://evil.example', loginKind: 'native' }), UniversityRejected);
  assert.throws(() => createClient({ ...base, origin: 'http://nueva.blackboard.com', loginKind: 'native' }), UniversityRejected);
  assert.throws(() => createClient({ ...base, origin: 'https://nueva.blackboard.com', loginKind: 'saml' }), /requires samlApId/);
  assert.throws(() => createClient({ ...base, origin: 'https://nueva.blackboard.com', loginKind: 'other' as any }), /login kind/);
});

test('el login local toma una universidad nueva del catálogo del relay y descarta lo inválido', async () => {
  const catalog = (universities: unknown[], ok = true) => {
    const requested: string[] = [];
    const request = async (input: URL) => { requested.push(input.pathname); return new Response(JSON.stringify({ version: 'v', universities }), { status: ok ? 200 : 503 }); };
    return { request, requested };
  };
  const url = new URL('https://relay.test/mcp');
  const builtIn = catalog([]);
  assert.equal(await resolveLoginConnection('upn-pe', url, builtIn.request), BLACKBOARD_UNIVERSITIES['upn-pe']);
  assert.deepEqual(builtIn.requested, [], 'las incluidas no dependen del catálogo');

  const fresh = catalog([...RELAY_CATALOG, NEW]);
  const connection = await resolveLoginConnection('nueva-pe', url, fresh.request);
  assert.deepEqual(fresh.requested, ['/v1/universities']);
  assert.equal(connection.origin, 'https://nueva.blackboard.com');

  await assert.rejects(resolveLoginConnection('otra-pe', url, fresh.request), /todavía no admite/);
  await assert.rejects(resolveLoginConnection('nueva-pe', url, catalog([{ ...NEW, local: false }]).request), /todavía no admite/);
  await assert.rejects(resolveLoginConnection('nueva-pe', url, catalog([{ ...NEW, origin: 'https://evil.example', sessionCookieDomains: ['evil.example'] }]).request), /no válida/);
  // Un dominio propio se confirma como Blackboard Learn antes de abrir su login; un tenant de Blackboard no.
  const ownDomain = { ...NEW, origin: 'https://learn.otra.edu', sessionCookieDomains: ['learn.otra.edu'] };
  const confirmed: string[] = [];
  const confirm = async (origin: string) => { confirmed.push(origin); };
  assert.equal((await resolveLoginConnection('nueva-pe', url, catalog([ownDomain]).request, confirm)).origin, 'https://learn.otra.edu');
  await resolveLoginConnection('nueva-pe', url, fresh.request, confirm);
  assert.deepEqual(confirmed, ['https://learn.otra.edu']);
  await assert.rejects(resolveLoginConnection('nueva-pe', url, catalog([ownDomain]).request, async () => { throw new Error('no Learn'); }), /no Learn/);
  await assert.rejects(resolveLoginConnection('nueva-pe', url, catalog([NEW], false).request), /catálogo/);
  // Un dominio agregado por un alumno exige la misma confirmación y comprobación Learn.
  const lookupOnly = (university: unknown) => async (input: URL) =>
    new Response(JSON.stringify(input.pathname === '/v1/universities' ? { version: 'v', universities: [] } : { university }), { status: 200 });
  assert.equal((await resolveLoginConnection('nueva-pe', url, lookupOnly(ownDomain), confirm, true)).origin, 'https://learn.otra.edu');
  assert.deepEqual(confirmed, ['https://learn.otra.edu', 'https://learn.otra.edu']);
  assert.equal((await resolveLoginConnection('nueva-pe', url, lookupOnly(NEW), confirm, true)).origin, 'https://nueva.blackboard.com');
  await assert.rejects(resolveLoginConnection('../etc', url, fresh.request), /no admitida/);
});

test('assertBlackboardLearn acepta solo una respuesta de Learn del mismo host, sin redirecciones', async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const answer = (status: number, body: unknown) => (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  await assertBlackboardLearn('https://learn.otra.edu', answer(200, { learn: { major: 3900, minor: 120, patch: 0, build: 'x' } }));
  assert.equal(calls[0].url, 'https://learn.otra.edu/learn/api/public/v1/system/version');
  assert.equal(calls[0].init?.redirect, 'error');
  for (const [status, body] of [[200, {}], [200, { learn: { major: '3900' } }], [404, { learn: { major: 1 } }], [200, 'html']] as const) {
    await assert.rejects(assertBlackboardLearn('https://learn.otra.edu', answer(status, body)), /no responde como un aula virtual Blackboard/);
  }
  await assert.rejects(assertBlackboardLearn('https://learn.otra.edu', (async () => { throw new TypeError('redirect'); }) as typeof fetch),
    /no responde como un aula virtual Blackboard/);
});

test('confirmCustomDomain pregunta antes de contactar el host y luego comprueba Learn', async () => {
  const steps: string[] = [];
  const check = async (origin: string) => { steps.push(`check ${origin}`); };
  await confirmCustomDomain('https://learn.otra.edu', check, async host => { steps.push(`ask ${host}`); return true; });
  assert.deepEqual(steps, ['ask learn.otra.edu', 'check https://learn.otra.edu']);
  // Si el alumno no confirma, no se contacta el host.
  steps.length = 0;
  await assert.rejects(confirmCustomDomain('https://learn.otra.edu', check, async () => false), /no confirmaste la dirección/);
  assert.deepEqual(steps, []);
  await assert.rejects(confirmCustomDomain('https://learn.otra.edu', async () => { throw new Error('no Learn'); }, async () => true), /no Learn/);
  // Solo un sí explícito confirma.
  for (const answer of ['s', 'Sí', ' si ', 'y', 'YES']) assert.equal(confirmsAnswer(answer), true, answer);
  for (const answer of ['', 'n', 'no', 'sip', 'claro', 's n']) assert.equal(confirmsAnswer(answer), false, answer);
  // Sin terminal interactiva no se abre, y es lo que usa resolveLoginConnection por omisión.
  const noTty = { stdin: { isTTY: false }, stderr: { isTTY: true } } as unknown as Parameters<typeof askCustomDomain>[1];
  await assert.rejects(askCustomDomain('learn.otra.edu', noTty), /terminal interactiva/);
  if (!process.stdin.isTTY) {
    const ownDomain = { ...NEW, origin: 'https://learn.otra.edu', sessionCookieDomains: ['learn.otra.edu'] };
    const request = async () => new Response(JSON.stringify({ universities: [ownDomain] }), { status: 200 });
    await assert.rejects(resolveLoginConnection('nueva-pe', new URL('https://relay.example'), request), /terminal interactiva/);
  }
});

test('official Blackboard service subdomains keep exact cookie isolation', () => {
  for (const host of ['blackboard.soton.ac.uk', 'blackboard.syr.edu']) {
    const entry = parseCatalogUniversity({ ...NEW, origin: `https://${host}`, login: { kind: 'browser' }, sessionCookieDomains: [host] });
    const client = createClient({ universityId: entry.id, ...storedConnection(entry), xsrfToken: '', expiresAt: Date.now() + 60_000,
      userAgent: 'Verified browser', cookies: [{ name: 'BbRouter', value: 'own', domain: host, path: '/' },
        { name: 'BbRouter', value: 'foreign', domain: '.ac.uk', path: '/' }] });
    assert.equal(client.defaults.headers.Cookie, 'BbRouter=own');
    assert.equal(client.defaults.headers['User-Agent'], 'Verified browser');
    assert.throws(() => createClient({ universityId: entry.id, ...storedConnection(entry), cookies: [], xsrfToken: '', expiresAt: Date.now()+1000,
      userAgent: 'bad\r\nCookie: injected' }), /user agent/);
  }
});
