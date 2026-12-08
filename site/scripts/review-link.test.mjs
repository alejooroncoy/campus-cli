// La regla del nombre de un profe nuevo debe coincidir con la del servidor (cleanProfessorName).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const source = await readFile(new URL('../src/scripts/review-professor-name.ts', import.meta.url), 'utf8');
const fn = source.slice(source.indexOf('export function validNewProfessorName'), source.indexOf('\n}\n', source.indexOf('export function validNewProfessorName')) + 2);
const { code } = await transform(fn, { loader: 'ts', format: 'esm' });
const { validNewProfessorName } = await import(`data:text/javascript,${encodeURIComponent(code)}`);

test('acepta nombre y apellido con tildes, apóstrofo y guion', () => {
  for (const ok of ['Rosa Quispe', 'ana maría pérez soto', "José O'Neill-Díaz"]) assert.equal(validNewProfessorName(ok), true, ok);
});
test('rechaza lo que el servidor rechazaría', () => {
  for (const bad of ['Ana', 'J. P', 'Prof 123', 'Jsjsjs Xdddd', 'x'.repeat(90), '<b>Ana</b> Pérez']) assert.equal(validNewProfessorName(bad), false, bad);
});
