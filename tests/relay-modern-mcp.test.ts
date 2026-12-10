import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { McpServer, createMcpHandler } from '@modelcontextprotocol/server';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { relayFetch } from '../src/relay/config.js';

const meta = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': { name: 'synthetic-stdio-client', version: '1' },
  'io.modelcontextprotocol/clientCapabilities': {},
};

test('CLI forwards modern requests without initialize to the strict MCP server', async () => {
  const headers: Headers[] = [];
  const errors: string[] = [];
  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: 'synthetic-relay', version: '1' });
    server.registerTool('echo', { inputSchema: {} }, async () => ({ content: [{ type: 'text', text: 'synthetic result' }] }));
    server.registerResource('fixture', new URL('fixture://café/1').href, {}, async uri => ({ contents: [{ uri: uri.href, text: 'synthetic resource' }] }));
    return server;
  }, { legacy: 'stateless', onerror: error => { errors.push(error.message); } });
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const request = new Request(`http://127.0.0.1${req.url}`, {
      method: req.method, headers: req.headers as Record<string, string>, body: Buffer.concat(chunks).toString(),
    });
    headers.push(request.headers);
    const response = await handler.fetch(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = new URL(`http://127.0.0.1:${(server.address() as { port: number }).port}/mcp`);
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { authorization: 'Bearer synthetic-token' } }, fetch: relayFetch(url),
  });
  const replies: any[] = [];
  transport.onmessage = message => { replies.push(message); };
  transport.onerror = () => {};
  try {
    await transport.start();
    await transport.send({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: meta } });
    assert.equal(replies[0].result.tools[0].name, 'echo');
    await transport.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { _meta: meta, name: 'echo', arguments: {} } });
    assert.equal(replies[1].result.content[0].text, 'synthetic result');
    await transport.send({ jsonrpc: '2.0', id: 3, method: 'resources/read', params: { _meta: meta, uri: 'fixture://café/1' } });
    assert.equal(replies[2].result.contents[0].text, 'synthetic resource');
    assert.deepEqual(errors, []);
    assert.ok(headers.every(value => value.get('mcp-protocol-version') === '2026-07-28'));
    assert.deepEqual(headers.map(value => value.get('mcp-method')), ['tools/list', 'tools/call', 'resources/read']);
    assert.equal(headers[1].get('mcp-name'), 'echo');
    assert.match(headers[2].get('mcp-name')!, /^=\?base64\?/);
    assert.ok(headers.every(value => value.get('authorization') === 'Bearer synthetic-token'));
  } finally {
    await transport.close();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('modern HTTP header derivation leaves OAuth, legacy, notifications and invalid envelopes intact', async t => {
  const seen: RequestInit[] = [];
  t.mock.method(globalThis, 'fetch', async (_input: unknown, init: RequestInit) => {
    seen.push(init); return Response.json({ ok: true });
  });
  const url = new URL('https://relay.example.test/mcp');
  const send = relayFetch(url);
  for (const [destination, body] of [
    [url, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } })],
    [url, JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { _meta: meta, requestId: 1 } })],
    [url, '{broken'],
    [url, JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: meta } }])],
    [new URL('/oauth/token', url), JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: meta } })],
  ] as const) {
    await send(destination, { method: 'POST', headers: { authorization: 'Bearer synthetic' }, body });
    const init = seen.at(-1)!;
    assert.equal(new Headers(init.headers).has('mcp-protocol-version'), false);
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer synthetic');
    assert.equal(init.body, body);
    assert.equal(init.redirect, 'error');
  }
});

test('forwarded requests own their headers without changing shared credentials or negotiated legacy state', async t => {
  const seen: RequestInit[] = [];
  t.mock.method(globalThis, 'fetch', async (_input: unknown, init: RequestInit) => {
    seen.push(init); return Response.json({ ok: true });
  });
  const url = new URL('https://relay.example.test/mcp');
  const send = relayFetch(url);
  const original = new Headers({ authorization: 'Bearer synthetic', 'mcp-protocol-version': '2025-11-25', 'mcp-method': 'initialize' });
  const names = ['echo', '', ' =?base64?QQ==?= ', 'café'];
  await Promise.all(names.map((name, id) => send(url, {
    method: 'POST', headers: original,
    body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: {}, _meta: meta } }),
  })));
  for (const init of seen) {
    const name = JSON.parse(String(init.body)).params.name;
    const headers = new Headers(init.headers);
    assert.equal(headers.get('mcp-protocol-version'), '2026-07-28');
    assert.equal(headers.get('mcp-method'), 'tools/call');
    assert.equal(headers.get('authorization'), 'Bearer synthetic');
    assert.equal(headers.get('mcp-name'), name === 'echo' ? name : `=?base64?${Buffer.from(name).toString('base64')}?=`);
  }
  assert.equal(original.get('mcp-protocol-version'), '2025-11-25');
  assert.equal(original.get('mcp-method'), 'initialize');
  assert.equal(original.has('mcp-name'), false);
});
