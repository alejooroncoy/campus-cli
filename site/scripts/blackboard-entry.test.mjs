import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
const { outputFiles } = await build({ entryPoints: [new URL('../src/scripts/blackboard-entry.ts', import.meta.url).pathname], bundle: true, platform: 'node', format: 'esm', write: false });
const { blackboardEntryOrigin, blackboardEntryCookie } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);

test('Blackboard links normalize only a public origin and discard course paths and query tokens', () => {
  assert.equal(blackboardEntryOrigin(' cibertec.blackboard.com/ultra/courses/private?token=secret '), 'https://cibertec.blackboard.com');
  assert.equal(blackboardEntryOrigin('http://blackboard.soton.ac.uk/'), 'https://blackboard.soton.ac.uk');
  assert.equal(blackboardEntryOrigin('https://aulavirtual.upc.edu.pe/ultra'), 'https://aulavirtual.upc.edu.pe');
  for (const bad of ['javascript:alert(1)', 'https://u:p@campus.edu', 'https://127.0.0.1', 'localhost', 'https://server.local', 'https://upn.blackboard.com.evil.edu', 'https://campus.edu:1234', 'https://campus.edu\r\nCookie: secret']) {
    assert.equal(blackboardEntryOrigin(bad), null, bad);
  }
});

test('only the public origin is carried to Campus for 30 minutes without granting login access', () => {
  const origin = blackboardEntryOrigin('https://cibertec.blackboard.com/private?secret=hidden');
  const cookie = blackboardEntryCookie(origin, 'campuscli.com', true);
  assert.match(cookie, /Domain=campuscli.com; Secure$/);
  assert.match(cookie, /Max-Age=1800; SameSite=Lax/);
  assert.ok(!cookie.includes('private') && !cookie.includes('secret'));
  assert.ok(!blackboardEntryCookie(origin, '127.0.0.1', false).includes('Domain='));
  assert.ok(!blackboardEntryCookie(origin, 'preview.vercel.app', true).includes('Domain='));
  assert.throws(() => blackboardEntryCookie('javascript:alert(1)', 'campuscli.com', true));
});

test('Moodle login hints retain only the canonical public login path', () => {
  const url = 'https://www.upbvirtual.net/upbvirtual/login/index.php';
  const address = blackboardEntryOrigin(url + '?token=discard#private');
  assert.equal(address, url);
  assert.ok(!blackboardEntryCookie(address, 'campuscli.com', true).includes('discard'));
  assert.equal(blackboardEntryOrigin('https://www.upbvirtual.net/upbvirtual/course/view.php?id=7'), 'https://www.upbvirtual.net');
});
