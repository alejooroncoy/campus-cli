import assert from 'node:assert/strict';
import test from 'node:test';
import { miupcStudentCode } from '../src/providers/miupc/local.js';

test('Mi UPC acepta el correo institucional cuando Blackboard omite los dos identificadores', () => {
  const contact = { email: 'u123456789@UPC.EDU.PE' };
  assert.equal(miupcStudentCode({ contact }), 'U123456789');
  assert.equal(miupcStudentCode({ studentId: '', userName: 'U123456789', contact }), 'U123456789');
  assert.equal(miupcStudentCode({ studentId: 'u123456789' }), 'U123456789');
});

test('Mi UPC rechaza respuestas sin identidad verificable o con códigos contradictorios', () => {
  for (const me of [
    null, {}, { contact: { email: 'u123456789@example.org' } },
    { contact: { email: 'u123456789@upc.edu.pe.example.org' } },
    { contact: { email: 'u123456789@upc.edu.pe\n' } },
    { studentId: 'U123456789', userName: 'U987654321' },
    { userName: 'U123456789', contact: { email: 'u987654321@upc.edu.pe' } },
  ]) assert.throws(() => miupcStudentCode(me), { code: 'MIUPC_INVALID_RESPONSE' });
});
