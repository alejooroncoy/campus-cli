import test from 'node:test';
import assert from 'node:assert/strict';
import { asProgram, keepInUrl, requestedProgram, openProgram, offerCopy, reservedCopy } from '../src/scripts/plus-reservation.ts';

const config = { reservation: { trialDays: 7, programs: { epe: { startsAt: '2027-01-18T05:00:00Z', open: true }, pregrado: { startsAt: '2027-01-11T05:00:00Z', open: false } } } };

test('reserva: solo programas conocidos y el pedido sobrevive al inicio de sesión', () => {
  assert.equal(asProgram('otro'), null);
  const box = new Map();
  const storage = { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  assert.equal(requestedProgram('?reservar=epe&utm_source=x', storage), 'epe');
  assert.equal(requestedProgram('', storage), 'epe');
  assert.equal(requestedProgram('?reservar=nada', undefined), null);
  assert.equal(keepInUrl('epe', 'https://x.test/app/plus/?utm_source=a', { removeItem: k => box.delete(k) }), '/app/plus/?utm_source=a&reservar=epe');
  assert.equal(requestedProgram('', storage), null);
});

test('reserva: sin respuesta del servidor o cerrada no se ofrece', () => {
  assert.equal(openProgram('epe', {}), null);
  assert.equal(openProgram('pregrado', config), null);
  assert.equal(openProgram('epe', config), 'epe');
});

test('reserva: los textos dicen la fecha de inicio en hora de Lima y la prueba gratis', () => {
  assert.match(offerCopy('epe', config), /18 de enero/);
  assert.match(offerCopy('epe', config), /7 días gratis/);
  const reserved = reservedCopy({ reserved: true, startsAt: '2027-01-18T05:00:00Z', trialActive: true, trialEndsAt: '2026-12-14T05:00:00Z' });
  assert.match(reserved, /18 de enero/);
  assert.match(reserved, /14 de diciembre/);
});
