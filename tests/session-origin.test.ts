import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AxiosInstance } from 'axios';
import { createClient } from '../src/providers/blackboard/api/client.js';
import { collectRecentChanges } from '../src/providers/blackboard/api/recent-changes.js';
import { silentRelogin, SilentLoginFailed } from '../src/providers/blackboard/auth/login.js';
import { assertPublicApiPath, rawApiRequest } from '../src/local-commands.js';
import type { Session } from '../src/providers/blackboard/types.js';

// Las rutas que antes suponían UPC ahora usan el origen de la sesión: UPC sigue igual y otro tenant funciona.
const UPC = 'https://aulavirtual.upc.edu.pe';
const ULIMA = 'https://ulima.blackboard.com';
const NUEVA = 'https://nueva.blackboard.com';
const CONTENTS = '/learn/api/public/v1/courses/_1_1/contents';

const sessions: Record<string, Session> = {
  upc: { cookies: [], xsrfToken: '', expiresAt: Date.now() + 60_000 },
  ulima: { universityId: 'ulima-pe', cookies: [], xsrfToken: '', expiresAt: Date.now() + 60_000 },
  // Universidad del catálogo del relay: no está en la lista incluida, su origen viene guardado en la sesión.
  nueva: { universityId: 'nueva-pe', origin: NUEVA, loginKind: 'saml', samlApId: '_12_1', cookies: [], xsrfToken: '', expiresAt: Date.now() + 60_000 },
};

const ok = (results: unknown[], paging: unknown = {}) => ({ data: { results, paging } });

/** Cliente falso con el baseURL que `createClient` le da a esa sesión. */
function courseClient(session: Session, rootPage: (origin: string) => unknown, pageTwo: unknown[] = []) {
  const origin = createClient(session).defaults.baseURL!;
  const fetched: string[] = [];
  const client = {
    defaults: { baseURL: origin },
    get: async (url: string) => {
      fetched.push(url);
      if (url.endsWith('/announcements')) return ok([]);
      if (url === `${CONTENTS}?offset=1`) return ok(pageTwo);
      return rootPage(origin);
    },
  } as unknown as AxiosInstance;
  return { client, fetched, origin };
}

for (const [name, expected] of [['upc', UPC], ['ulima', ULIMA], ['nueva', NUEVA]] as const) {
  test(`recent changes (${name}): absolute nextPage, embedded files and activity links use the session origin`, async () => {
    const body = `<a data-bbfile="{&quot;displayName&quot;:&quot;guia.pdf&quot;,&quot;mimeType&quot;:&quot;application/pdf&quot;}" href="${expected}/bbcswebdav/pid-1/guia.pdf"></a>`;
    const { client, fetched, origin } = courseClient(sessions[name], (o) => ok([
      { id: '_20_1', title: 'ultraDocumentBody', modified: '2026-11-02T00:00:00Z', body, contentHandler: { id: 'resource/x-bb-document' } },
      { id: '_21_1', title: 'TB2', modified: '2026-11-01T00:00:00Z', contentHandler: { id: 'resource/x-bb-asmt-test-link' } },
    ], { nextPage: `${o}${CONTENTS}?offset=1` }), [{ id: '_22_1', title: 'B', modified: '2026-11-03T00:00:00Z' }]);
    assert.equal(origin, expected);

    const result = await collectRecentChanges(client, '_1_1');
    assert.equal(result.complete, true, JSON.stringify(result.unreadableFolders));
    assert.ok(fetched.includes(`${CONTENTS}?offset=1`), 'la segunda página se pide como ruta relativa al mismo origen');
    assert.ok(result.results.some((c) => c.id === '_22_1'));
    assert.deepEqual(result.results.find((c) => c.id === '_20_1')?.files.map((f) => f.name), ['guia.pdf']);
    assert.equal(
      result.results.find((c) => c.id === '_21_1')?.activityUrl,
      `${expected}/ultra/courses/_1_1/assessment/_21_1/overview?courseId=_1_1`,
    );
  });
}

test('recent changes: a nextPage or embedded file on another university origin is not trusted', async () => {
  const upcBody = `<a data-bbfile="{&quot;displayName&quot;:&quot;ajeno.pdf&quot;,&quot;mimeType&quot;:&quot;application/pdf&quot;}" href="${UPC}/bbcswebdav/pid-1/ajeno.pdf"></a>`;
  const { client, fetched } = courseClient(sessions.ulima, () => ok([
    { id: '_30_1', title: 'ultraDocumentBody', modified: '2026-11-02T00:00:00Z', body: upcBody, contentHandler: { id: 'resource/x-bb-document' } },
  ], { nextPage: `${UPC}${CONTENTS}?offset=1` }));
  const result = await collectRecentChanges(client, '_1_1');
  assert.equal(result.unreadableFolders[0]?.reason, 'unexpected nextPage');
  assert.ok(!fetched.includes(`${CONTENTS}?offset=1`));
  assert.deepEqual(result.results.find((c) => c.id === '_30_1')?.files, []);
});

function apiClient(session: Session) {
  const requests: unknown[] = [];
  const client = {
    defaults: { baseURL: createClient(session).defaults.baseURL },
    request: async (config: unknown) => { requests.push(config); return { data: {} }; },
  } as unknown as AxiosInstance;
  return { client, requests };
}

test('campus api accepts absolute paths of the session university and rejects other origins', async () => {
  const me = '/learn/api/public/v1/users/me';
  for (const [name, own, other] of [['upc', UPC, ULIMA], ['ulima', ULIMA, UPC], ['nueva', NUEVA, UPC]] as const) {
    const { client, requests } = apiClient(sessions[name]);
    await rawApiRequest(client, 'GET', me);
    await rawApiRequest(client, 'GET', `${own}${me}`);
    assert.equal(requests.length, 2, name);
    assert.throws(() => rawApiRequest(client, 'GET', `${other}${me}`), /non-Blackboard host/, name);
    assert.throws(() => rawApiRequest(client, 'GET', `${own}/webapps/portal`), /restricted/, name);
    assert.equal(requests.length, 2, `${name}: nothing rejected reaches the network`);
  }
});

test('campus api rejects a non-public path before touching the session', () => {
  assert.doesNotThrow(() => assertPublicApiPath('/learn/api/public/v1/users/me'));
  assert.doesNotThrow(() => assertPublicApiPath(`${ULIMA}/learn/api/public/v1/users/me`));
  assert.throws(() => assertPublicApiPath('/webapps/portal'), /restricted/);
  assert.throws(() => assertPublicApiPath('/learn/api/public/../../webapps/portal'), /restricted/);
});

test('campus api never guesses UPC for a client without an origin', () => {
  const client = { defaults: {}, request: async () => ({ data: {} }) } as unknown as AxiosInstance;
  assert.throws(() => rawApiRequest(client, 'GET', '/learn/api/public/v1/users/me'), /origin/);
});

test('silentRelogin opens the browser profile of the session university', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'campus-profile-'));
  try {
    const opened: string[] = [];
    const launch = (async (dir: string) => { opened.push(dir); throw new Error('stop'); }) as any;
    fs.mkdirSync(path.join(root, 'browser-profile'));

    // Ulima sin perfil propio: no se usa el de UPC.
    await assert.rejects(silentRelogin(sessions.ulima, { profileRoot: root, launch }), (e: unknown) => e instanceof SilentLoginFailed && /No browser profile/.test(e.message));
    assert.deepEqual(opened, []);

    fs.mkdirSync(path.join(root, 'browser-profile-ulima-pe'));
    fs.mkdirSync(path.join(root, 'browser-profile-nueva-pe'));
    for (const session of [sessions.ulima, sessions.nueva, sessions.upc]) {
      await assert.rejects(silentRelogin(session, { profileRoot: root, launch }), SilentLoginFailed);
    }
    // UPC (sesión vieja sin código) conserva browser-profile.
    assert.deepEqual(opened, [
      path.join(root, 'browser-profile-ulima-pe'),
      path.join(root, 'browser-profile-nueva-pe'),
      path.join(root, 'browser-profile'),
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('silentRelogin leaves Campus-connected sessions to the relay renewal', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'campus-profile-'));
  try {
    const opened: string[] = [];
    const launch = (async (dir: string) => { opened.push(dir); throw new Error('stop'); }) as any;
    fs.mkdirSync(path.join(root, 'browser-profile'));
    fs.mkdirSync(path.join(root, 'browser-profile-ulima-pe'));
    // Guardar aquí una sesión sin campusAccountId haría que el siguiente comando pida campus login.
    for (const session of [sessions.upc, sessions.ulima]) {
      await assert.rejects(
        silentRelogin({ ...session, campusAccountId: 'acc_1', campusRelayUrl: 'https://relay.example/' }, { profileRoot: root, launch }),
        (e: unknown) => e instanceof SilentLoginFailed && /relay/.test(e.message),
      );
    }
    assert.deepEqual(opened, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
