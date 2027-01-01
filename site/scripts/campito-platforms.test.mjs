import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlatforms } from '../api/campito-platforms.js';
import { decryptWaitlistEmail, waitlistKey } from '../src/lib/ucal-waitlist.mjs';

const env = { CAMPUS_PLATFORMS_SECRET: 'a1'.repeat(32) };
const input = {
  platforms: ['meet', 'teams'], school: ' Universidad de prueba ', access: 'browser',
  website: '', consent: 'campito-platforms-v1', email: '', source: 'meet',
};
function request(data = input, headers = {}) {
  return new Request('https://campuscli.com/api/campito-platforms', {
    method: 'POST', body: JSON.stringify(data), headers: {
      origin: 'https://campuscli.com', 'content-type': 'application/json',
      'x-vercel-forwarded-for': '192.0.2.1', ...headers,
    },
  });
}

test('sin cuenta ni correo, descarta datos ajenos al formulario y elimina duplicados', async () => {
  let stored;
  const response = await handlePlatforms(request({
    ...input, platforms: ['meet', 'meet', 'teams'], url: 'private', other: 'private',
  }), { env, save: async row => { stored = row; return 'code'; } });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { receipt: 'code' });
  assert.equal(stored.encryptedEmail, null);
  assert.deepEqual(stored.platforms, ['meet', 'teams']);
  assert.equal(stored.school, 'Universidad de prueba');
  assert.doesNotMatch(JSON.stringify(stored), /private|192\.0\.2\.1/);
});

test('otra plataforma y correo cifrado', async () => {
  let stored;
  await handlePlatforms(request({ ...input, email: 'A@example.org', platforms: ['other'], other: ' Jitsi ' }),
    { env, save: async row => { stored = row; return 'code'; } });
  assert.equal(stored.other, 'Jitsi');
  assert.ok(!JSON.stringify(stored).includes('@'));
  assert.equal(decryptWaitlistEmail(stored.encryptedEmail, waitlistKey(env.CAMPUS_PLATFORMS_SECRET)), 'a@example.org');
});

test('rechaza envíos inválidos antes de guardar', async () => {
  const options = { env, save: async () => 'unexpected' };
  for (const update of [
    { consent: false }, { school: ' ' }, { platforms: [] }, { platforms: ['other'] },
    { platforms: ['constructor'] }, { email: 'invalid' }, { source: 'https://example.org' },
    { access: 'unknown' }, { website: 'spam' }, { school: 'x'.repeat(121) }, { extra: 'a'.repeat(4097) },
  ]) assert.equal((await handlePlatforms(request({ ...input, ...update }), options)).status, 400);
  assert.equal((await handlePlatforms(request(input, { origin: 'https://example.org' }), options)).status, 403);
  assert.equal((await handlePlatforms(request(input, { 'content-type': 'text/plain' }), options)).status, 415);
  assert.equal((await handlePlatforms(new Request('https://campuscli.com/'), options)).status, 405);
});

test('límite y errores sin exponer detalles del servidor', async () => {
  assert.equal((await handlePlatforms(request(), { env, save: async () => null })).status, 429);
  assert.equal((await handlePlatforms(request(), { env: {} })).status, 503);
  const response = await handlePlatforms(request(), { env, save: async () => { throw Error('private'); } });
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /private/);
});
