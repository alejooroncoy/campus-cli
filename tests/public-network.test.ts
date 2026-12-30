import assert from 'node:assert/strict';
import dns from 'node:dns';
import { test } from 'node:test';
import { publicLookup, publicFetch } from '../src/security/public-network.js';
import { parseCatalogUniversity, sessionConnection, storedConnection, connectionLoginUrl } from '../src/providers/blackboard/universities.js';

test('public DNS lookup pins only public addresses, including mixed IPv4 and IPv6 answers', async t => {
  let answers = [{ address: '8.8.8.8', family: 4 }];
  t.mock.method(dns, 'lookup', (_host: unknown, _options: unknown, callback: Function) => callback(null, answers));
  const resolve = () => new Promise<unknown>((done, reject) => publicLookup('learn.nueva.edu', { all: true }, (error, addresses) => error ? reject(error) : done(addresses)));
  assert.equal(await resolve(), answers, 'the socket receives exactly the validated addresses');
  for (const address of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '::1', '::ffff:127.0.0.1', 'fc00::1', '192.168.1.1']) {
    answers = [{ address: '8.8.8.8', family: 4 }, { address, family: address.includes(':') ? 6 : 4 }];
    await assert.rejects(resolve(), /privadas, locales o reservadas/);
  }
});

test('public discovery rejects IPs and credential-bearing URLs before opening a connection', async () => {
  for (const url of ['https://127.0.0.1/', 'https://[::1]/', 'http://learn.nueva.edu/', 'https://user:pw@learn.nueva.edu/', 'https://learn.nueva.edu:8443/']) {
    await assert.rejects(publicFetch(new URL(url)), /HTTPS pública/);
  }
});

test('an unknown authentication flow opens the university login and survives session storage', () => {
  const connection = parseCatalogUniversity({ code: 'nueva-pe', shortName: 'Nueva', displayName: 'Nueva', country: 'PE', provider: 'blackboard',
    origin: 'https://learn.nueva.edu', login: { kind: 'browser' }, sessionCookieDomains: ['learn.nueva.edu'], local: true, hosted: true });
  const stored = sessionConnection({ universityId: 'nueva-pe', ...storedConnection(connection) });
  assert.equal(connectionLoginUrl(stored), 'https://learn.nueva.edu/webapps/login/');
  assert.deepEqual(stored.sessionCookieDomains, ['learn.nueva.edu']);
});
