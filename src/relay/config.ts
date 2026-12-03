import { secureServiceUrl } from '../security/urls.js';
import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js';

export function relayUrl(): URL {
  const url = new URL(secureServiceUrl(process.env.CAMPUS_RELAY_URL ?? 'https://mcp.campuscli.com/mcp', 'CAMPUS_RELAY_URL'));
  if (url.search || url.hash) throw new Error('CAMPUS_RELAY_URL must not contain query parameters or a fragment');
  return url;
}

const nameFields: Record<string, string> = {
  'tools/call': 'name', 'prompts/get': 'name', 'resources/read': 'uri',
  'tasks/get': 'taskId', 'tasks/update': 'taskId', 'tasks/cancel': 'taskId',
};

/** The stdio bridge can receive stateless requests without initialize.
 * SDK 1.x only sets version headers after initialize, so derive the modern
 * HTTP headers from each forwarded envelope, as the modern SDK does.
 */
function modernMcpHeaders(init?: RequestInit): Headers | undefined {
  if (init?.method !== 'POST' || typeof init.body !== 'string' || init.body.length > 4 * 1024 * 1024) return;
  let request: any;
  try { request = JSON.parse(init.body); } catch { return; }
  if (!request || Array.isArray(request) || request.jsonrpc !== '2.0'
    || !['string', 'number'].includes(typeof request.id)
    || typeof request.method !== 'string' || !/^[\x21-\x7e]{1,256}$/.test(request.method)) return;
  const version = request.params?._meta?.['io.modelcontextprotocol/protocolVersion'];
  if (typeof version !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(version)) return;
  const headers = new Headers(init.headers);
  headers.set('MCP-Protocol-Version', version);
  headers.set('Mcp-Method', request.method);
  const field = Object.hasOwn(nameFields, request.method) ? nameFields[request.method] : undefined;
  const name = field ? request.params?.[field] : undefined;
  if (typeof name === 'string') {
    const plain = name.length > 0 && name.trim() === name && /^[\x20-\x7e]*$/.test(name) && !name.startsWith('=?base64?');
    headers.set('Mcp-Name', plain ? name : `=?base64?${Buffer.from(name, 'utf8').toString('base64')}?=`);
  }
  return headers;
}

/** Relay OAuth credentials never follow redirects or metadata to another origin. */
export function relayFetch(server: URL, signal?: AbortSignal, timeoutMs?: number): FetchLike {
  return (input, init) => {
    const target = new URL(input);
    if (target.origin !== server.origin) throw new Error('El endpoint OAuth/MCP debe pertenecer al relay configurado.');
    // OAuth exchanges are bounded; MCP streams may remain open for long tools.
    const timeout = timeoutMs ?? (target.pathname === server.pathname ? undefined : 20_000);
    const signals = [timeout === undefined ? undefined : AbortSignal.timeout(timeout), signal, init?.signal].filter((value): value is AbortSignal => value != null);
    const headers = target.pathname === server.pathname ? modernMcpHeaders(init) : undefined;
    return fetch(input, { ...init, ...(headers ? { headers } : {}), redirect: 'error', signal: AbortSignal.any(signals) });
  };
}
