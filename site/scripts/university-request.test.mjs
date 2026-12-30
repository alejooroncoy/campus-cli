import test from 'node:test';
import assert from 'node:assert/strict';
import { handleUniversityRequest } from '../api/university-request.js';
import { validateUniversityRequest } from '../src/lib/university-request.mjs';

const student = {
  university: 'Instituto de Pruebas del Sur – Sede Norte', country: 'Perú', student: 'María José',
  phone: '999 000 001', consent: 'on', website: '', source: 'todostudents', platform: '',
  portal: 'aula.example.edu/cursos/privado?ticket=privado#secreto',
};
function request(input, headers = {}, method = 'POST') {
  return new Request('https://campuscli.com/api/university-request/', {
    method, headers: { 'content-type': 'application/json', origin: 'https://campuscli.com',
      'x-vercel-forwarded-for': '192.0.2.4', ...headers },
    body: method === 'POST' ? JSON.stringify(input) : undefined,
  });
}
function fixture() {
  const sent = [];
  const options = { env: { RESEND_API_KEY: 'test-only' }, send: async (message, id) => sent.push({ message, id }) };
  return { sent, options };
}

test('un nombre libre y el enlace bastan sin identificar la plataforma', () => {
  for (const platform of [undefined, '', 'No sé']) {
    const { data } = validateUniversityRequest({ ...student, platform });
    assert.equal(data.university, student.university);
    assert.equal(data.platform, 'No sé');
    assert.equal(data.portal, 'https://aula.example.edu');
    assert.equal(data.phone, '+51999000001');
    assert.equal(validateUniversityRequest({ ...student, platform, portal: '' }).field, 'portal');
  }
});

test('la plataforma sustituye al enlace y admite un servicio local y un celular extranjero', () => {
  const other = { ...student, country: 'Bolivia', phone: '+591 7000 0000', platform: 'Otra', portal: '' };
  assert.equal(validateUniversityRequest(other).field, 'otherPlatform');
  assert.equal(validateUniversityRequest({ ...other, otherPlatform: 'Mi Campus' }).data.phone, '+59170000000');
  const { data } = validateUniversityRequest({ ...other, platform: 'Moodle', otherPlatform: 'anterior' });
  assert.equal(data.otherPlatform, '');
  assert.equal(data.portal, '');
});

test('envía al buzón fijo con origen y consentimiento, sin sesión, rutas ni datos de consulta', async () => {
  const { sent, options } = fixture();
  const input = { ...student, to: 'another@example.com' };
  for (const portal of [student.portal, 'https://aula.example.edu']) {
    const response = await handleUniversityRequest(request({ ...input, portal }), options);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { ok: true });
  }
  const { message, id } = sent[0];
  assert.deepEqual(message.to, ['info@campuscli.com']);
  assert.equal(id, sent[1].id);
  assert.match(id, /^university-request\/[a-f0-9]{64}$/);
  assert.match(message.text, /Origen: TodoStudents/);
  assert.match(message.text, /WhatsApp: \+51999000001/);
  assert.ok(message.text.includes(student.university));
  assert.doesNotMatch(message.text, /secreto|privado|another@/);
  await handleUniversityRequest(request({ ...student, source: 'etiqueta desconocida' }), options);
  assert.match(sent[2].message.text, /Origen: Campus/);
  assert.doesNotMatch(sent[2].message.text, /etiqueta desconocida/);
});

test('valida otra vez en el servidor y rechaza envíos sin consentimiento, de bots y de otros sitios', async () => {
  const { sent, options } = fixture();
  for (const bad of [{ phone: '123' }, { university: ' ' }, { student: 'a\nb' }, { website: 'bot' },
    { portal: 'https://user:password@example.edu/' }, { portal: 'javascript:alert(0)' }, { portal: 'intranet' },
    { consent: true }, { country: '' }, { platform: 'otra cosa' }, { platform: '', portal: '' }, { extra: 'a'.repeat(4097) }]) {
    assert.equal((await handleUniversityRequest(request({ ...student, ...bad }), options)).status, 400);
  }
  assert.equal((await handleUniversityRequest(request(student, {origin: 'https://other.example'}), options)).status, 403);
  assert.equal((await handleUniversityRequest(request(student, {'content-type': 'text/plain'}), options)).status, 415);
  assert.equal((await handleUniversityRequest(request(student, {}, 'GET'), options)).status, 405);
  assert.equal((await handleUniversityRequest(request(student), { ...options, env: {} })).status, 503);
  assert.equal(sent.length, 0);
});

test('no confirma si falla el correo y limita envíos repetidos', async () => {
  const { options, sent } = fixture();
  const failing = { ...options, send: async () => { throw Error('unavailable'); } };
  const rejected = await handleUniversityRequest(request(student, {'x-vercel-forwarded-for':'192.0.2.8'}), failing);
  assert.equal(rejected.status, 503);
  assert.deepEqual(await rejected.json(), { ok: false });
  for (let i = 0; i < 6; i++) {
    const r = await handleUniversityRequest(request(student, {'x-vercel-forwarded-for':'192.0.2.9'}), options);
    assert.equal(r.status, i < 5 ? 200 : 429);
  }
  assert.equal(sent.length, 5);
});
