import { lookup } from 'node:dns';
import type { LookupFunction } from 'node:net';
import { request } from 'node:https';
import ipaddr from 'ipaddr.js';

/** Validate every DNS answer at connection time, including redirects and IPv4 mapped into IPv6. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { all: true }, (error, addresses) => {
    if (error) return callback(error, '', 4);
    if (!addresses.length || addresses.some(({ address }) => ipaddr.process(address).range() !== 'unicast')) {
      return callback(new Error('No se permiten direcciones de red privadas, locales o reservadas.'), '', 4);
    }
    // Return these exact answers. There is no second DNS lookup between validation and connection.
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0].address, addresses[0].family);
  });
};

/** Public login discovery. No cookies, proxies or automatic redirects, with a bounded body. */
export async function publicFetch(url: URL, init: RequestInit = {}): Promise<Response> {
  if (url.protocol !== 'https:' || url.username || url.password || url.port || ipaddr.isValid(url.hostname.replace(/^\[|\]$/g, ''))) {
    throw new Error('Usa una dirección HTTPS pública sin credenciales ni puertos personalizados.');
  }
  return new Promise((resolve, reject) => {
    const req = request(url, {
      agent: false, lookup: publicLookup, signal: init.signal ?? AbortSignal.timeout(10_000),
      headers: { accept: new Headers(init.headers).get('accept') ?? 'text/html', 'accept-encoding': 'identity' },
    }, response => {
      const status = response.statusCode ?? 502;
      const headers = new Headers();
      for (const [key, value] of Object.entries(response.headers)) {
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
      if (status >= 300 && status < 400) {
        response.destroy();
        resolve(new Response(null, { status, headers }));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 1024 * 1024) response.destroy(new Error('La página de login excede el límite de lectura.'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => resolve(new Response([204, 205, 304].includes(status) ? null : Buffer.concat(chunks), { status, headers })));
    });
    req.on('error', reject);
    req.end();
  });
}
