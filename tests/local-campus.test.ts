import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { RelayCredentialStore } from '../src/relay/auth.js';

const exec = promisify(execFile);
const entry = process.env.CAMPUS_LOCAL_TEST_ENTRY
  ? [process.env.CAMPUS_LOCAL_TEST_ENTRY]
  : ['--import', 'tsx', path.resolve('src/index.ts')];
const accountId = 'google:free-local-fixture';

async function fixture(t: any, universityId = 'upc-pe') {
  const home = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'campus-free-local-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const requests: string[] = [];
  let accountStatus = 200;
  const server = createServer(async (req, res) => {
    requests.push(req.url!);
    const reply = (value: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    assert.equal(req.headers.authorization, 'Bearer shared-connection');
    if (req.url === '/v1/account') return reply({ account: { id: accountId, name: 'Fixture', universityId, plan: 'free' } }, accountStatus);
    if (req.url === '/mcp') {
      if (req.method !== 'POST') return reply({}, 405);
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const message = JSON.parse(Buffer.concat(chunks).toString());
      if (message.id === undefined) { res.writeHead(202).end(); return; }
      const result = message.method === 'initialize'
        ? { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'hosted-fixture', version: '1' } }
        : { content: [{ type: 'text', text: 'Prueba hospedada agotada: activa Plus o usa la CLI local gratuita.' }] };
      return reply({ jsonrpc: '2.0', id: message.id, result });
    }
    return reply({ error: 'No query or login is allowed here' }, 402);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = new URL(`http://127.0.0.1:${(server.address() as any).port}/mcp`);
  const env = { ...process.env, HOME: home, POSTHOG_DISABLED: '1', CAMPUS_RELAY_URL: url.href };
  const store = new RelayCredentialStore(url, path.join(home, '.blackboard-cli', 'relay'));
  const saveConnection = () => {
    const expiresAt = Date.now() + 3 * 3600_000;
    store.save({ redirectUrl: 'http://127.0.0.1:1/callback', client: { client_id: 'fixture' },
      tokens: { access_token: 'shared-connection', token_type: 'Bearer', scope: 'campus.read' },
      sessionUpload: { universityId: 'upc-pe', accountId, expiresAt, authorizedAt: Date.now(), localExecution: true } });
    const directory = path.join(home, '.blackboard-cli');
    fs.writeFileSync(path.join(directory, 'session.json'), JSON.stringify({
      campusAccountId: accountId, campusRelayUrl: url.href,
      universityId: 'upc-pe', userId: '_1_1', userName: 'Fixture', xsrfToken: 'fixture', expiresAt,
      cookies: [{ name: 'JSESSIONID', value: 'fixture', domain: 'aulavirtual.upc.edu.pe', path: '/' }],
    }));
  };
  return { home, env, url, requests, store, saveConnection, revoke: () => { accountStatus = 403; }, outage: () => { accountStatus = 502; } };
}

test('a temporary Campus failure does not ask the student to sign in again', async t => {
  const f = await fixture(t);
  f.saveConnection();
  f.outage();
  const before = f.store.load();
  await assert.rejects(exec(process.execPath, [...entry, 'whoami'], { env: f.env, timeout: 20_000 }), (error: any) => {
    assert.match(error.stderr, /Intenta nuevamente/);
    assert.doesNotMatch(error.stderr, /campus login/);
    return true;
  });
  assert.deepEqual(f.store.load(), before);
  assert.deepEqual(f.requests, ['/v1/account']);
});

test('local tools can be discovered, but data queries require the Campus account and vault connection', async t => {
  const f = await fixture(t);
  const result = await exec(process.execPath, [...entry, 'tools', 'list'], { env: f.env, timeout: 20_000 });
  const names = JSON.parse(result.stdout).tools.map((tool: any) => tool.name);
  for (const name of ['blackboard_list_courses', 'blackboard_get_grades', 'banner_get_weekly_schedule', 'upn_get_profile', 'miupc_list_courses']) assert.ok(names.includes(name), name);
  assert.ok(!names.includes('campus_apa7_guidance'));
  await assert.rejects(exec(process.execPath, [...entry, 'courses', 'list', '--json'], { env: f.env, timeout: 20_000 }), (error: any) => {
    assert.match(error.stderr, /cuenta Campus.*campus login/);
    assert.equal(error.stdout, '');
    return true;
  });
  const client = new Client({ name: 'no-account-fixture', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [...entry, 'mcp'], env: f.env, stderr: 'pipe' }));
  t.after(() => client.close());
  const denied = await client.callTool({ name: 'blackboard_whoami' });
  assert.equal(denied.isError, true);
  assert.match(JSON.stringify(denied), /cuenta Campus/);
  assert.deepEqual(f.requests, []);
});

test('local stdio uses the free account and retains direct submission confirmation', async t => {
  const f = await fixture(t); f.saveConnection();
  const client = new Client({ name: 'free-local-fixture', version: '1' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [...entry, 'mcp'], env: f.env, stderr: 'pipe' }));
  assert.equal(client.getServerVersion()?.name, 'campus-cli');
  const result = await client.callTool({ name: 'blackboard_submit_attempt', arguments: { courseId: '_1_1', columnId: '_2_1', studentSubmission: 'Fixture only' } });
  assert.equal(result.isError, true);
  assert.match(JSON.stringify(result), /requires an MCP client with user elicitation support/);
  assert.ok(f.requests.every(route => route === '/v1/account'));
});

test('an exhausted hosted trial does not meter local university queries or require reconnection for hosted access', async t => {
  const f = await fixture(t); f.saveConnection();
  const preload = path.join(f.home, 'university-fixture.cjs');
  const axios = require.resolve('axios', { paths: [path.dirname(entry.at(-1)!)] });
  fs.writeFileSync(preload, `
    const assert = require('node:assert/strict');
    const axios = require(${JSON.stringify(axios)});
    const request = global.fetch;
    global.fetch = (url, ...args) => {
      assert.equal(new URL(url).pathname, '/v1/account', 'Local identity checks never reserve hosted quota');
      return request(url, ...args);
    };
    axios.defaults.adapter = async config => {
      assert.equal(config.baseURL, 'https://aulavirtual.upc.edu.pe');
      assert.equal(config.url, '/learn/api/public/v1/users/me');
      return { data: { id: '_1_1', name: { given: 'Fixture' } }, status: 200, statusText: 'OK', headers: {}, config };
    };
  `);
  const result = await exec(process.execPath, [...entry, 'tools', 'call', 'blackboard_whoami'], {
    env: { ...f.env, NODE_OPTIONS: `${f.env.NODE_OPTIONS ?? ''} --require ${JSON.stringify(preload)}` }, timeout: 20_000,
  });
  assert.equal(JSON.parse(JSON.parse(result.stdout).content[0].text).name.given, 'Fixture');
  assert.deepEqual(f.requests, ['/v1/account']);
  const hosted = await exec(process.execPath, [...entry, 'hosted', 'tools', 'call', 'plus_fixture'], { env: f.env, timeout: 20_000 });
  assert.match(hosted.stdout, /Prueba hospedada agotada/);
  assert.ok(f.requests.includes('/mcp'));
  assert.ok(!f.requests.some(route => route.includes('login') || route.includes('oauth')));
});

test('revoked Campus accounts cannot query locally', async t => {
  const f = await fixture(t); f.saveConnection(); f.revoke();
  await assert.rejects(exec(process.execPath, [...entry, 'courses', 'list', '--json'], { env: f.env, timeout: 20_000 }), (error: any) => {
    assert.match(error.stderr, /cuenta Campus/); assert.equal(error.stdout, ''); return true;
  });
  assert.deepEqual(f.requests, ['/v1/account']);
});

test('local login rejects an unknown university before opening SSO', async t => {
  const f = await fixture(t);
  await assert.rejects(exec(process.execPath, [...entry, 'login', '--university', 'unknown'], { env: f.env, timeout: 20_000 }), (error: any) => {
    assert.match(error.stderr, /Universidad no admitida/); return true;
  });
});

test('UPB CLI and stdio MCP read locally, require the bound user and never open the Blackboard path', async t => {
  const f = await fixture(t, 'upb-bo');
  const expiresAt = Date.now() + 120_000;
  const cookie = { name: 'MoodleSession', value: 'fakeCookie', domain: 'www.upbvirtual.net',
    path: '/upbvirtual/', secure: true, httpOnly: true, expires: -1 };
  f.store.save({ redirectUrl: 'http://127.0.0.1:1/callback', client: { client_id: 'fixture' },
    tokens: { access_token: 'shared-connection', token_type: 'Bearer', scope: 'campus.read' },
    sessionUpload: { universityId: 'upb-bo', accountId, expiresAt, authorizedAt: Date.now(), localExecution: true, moodle: { cookie, userId: '21',
      connection: { id: 'upb-bo', loginKind: 'moodle', origin: 'https://www.upbvirtual.net', sitePath: '/upbvirtual/' } } } });
  const preload = path.join(f.home, 'upb-fixture.cjs');
  fs.writeFileSync(preload, `
    const assert = require('node:assert/strict');
    const request = global.fetch;
    const root = 'https://www.upbvirtual.net/upbvirtual';
    global.fetch = async (url, init) => {
      if (new URL(url).pathname === '/v1/account') return request(url, init);
      assert.ok(String(url).startsWith(root + '/'));
      assert.equal(init.headers.cookie, 'MoodleSession=fakeCookie');
      if (String(url).startsWith(root + '/lib/ajax/')) {
        return Response.json([{ data: { courses: [{ id: 7, fullname: 'Álgebra', shortname: 'ALG' }], nextoffset: 1 } }]);
      }
      assert.equal(String(url), root + '/my/');
      const cfg = { userId: 21, wwwroot: root, sesskey: 'testKey' };
      return new Response('<script>M.cfg = ' + JSON.stringify(cfg) + ';</script><a href="' + root + '/login/logout.php?sesskey=testKey"></a>');
    };
  `);
  const env = { ...f.env, NODE_OPTIONS: (f.env.NODE_OPTIONS ?? '') + ' --require ' + JSON.stringify(preload) };
  const list = await exec(process.execPath, [...entry, 'courses', 'list', '--json'], { env, timeout: 20_000 });
  assert.equal(JSON.parse(list.stdout).results[0].name, 'Álgebra');
  const client = new Client({ name: 'upb-fixture', version: '1' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [...entry, 'mcp'], env, stderr: 'pipe' }));
  const tools = (await client.listTools()).tools;
  assert.equal(tools.some(t => t.name.startsWith('blackboard_')), false);
  assert.equal(tools.filter(t => t.name.startsWith('moodle_') && t.annotations?.readOnlyHint).length, 5);
  const result = await client.callTool({ name: 'moodle_whoami', arguments: {} });
  assert.equal(JSON.parse((result.content as any)[0].text).id, '21');
  assert.doesNotMatch(JSON.stringify(result), /testKey|fakeCookie/);
  const saved = f.store.load()!;
  saved.sessionUpload!.accountId = 'google:other';
  f.store.save(saved);
  const denied = await client.callTool({ name: 'moodle_whoami', arguments: {} });
  assert.equal(denied.isError, true);
  assert.match(JSON.stringify(denied), /upb-bo/);
  assert.deepEqual(f.requests, ['/v1/account', '/v1/account', '/v1/account']);
});
