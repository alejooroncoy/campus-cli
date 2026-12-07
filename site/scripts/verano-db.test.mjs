import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeEpe, mergeIntoDocument, validOffering } from './verano-db.mjs';
import { pullVerano } from './pull-verano-data.mjs';

const sec = (crn) => ({ crn, modalidad: 'virtual', sedes: [], profesores: [], cupos: 3, bloques: [] });
const cursos = { A1: { code: 'A1', title: 'Curso A1', creditos: 3, sections: [sec('1'), sec('2')] } };
const row = { term: '202701', cursos, secciones: 2, actualizado: '2026-12-06T10:00:00.000Z' };

test('fila válida: mismo período, secciones que cuadran y fecha real', () => {
  assert.equal(validOffering(row, '202701'), true);
  assert.equal(validOffering(null, '202701'), false);
  assert.equal(validOffering({ ...row, term: '202702' }, '202701'), false);
  assert.equal(validOffering({ ...row, secciones: 5 }, '202701'), false);
  assert.equal(validOffering({ ...row, cursos: {}, secciones: 0 }, '202701'), false);
  assert.equal(validOffering({ ...row, actualizado: 'ayer' }, '202701'), false);
});

test('documento: cursos de la base y mallas del repo con en_verano recalculado', () => {
  const fileDoc = {
    universidad: 'UPC', term: '202701', periodo: 'Verano 2027', actualizado: '2026-12-01T00:00:00.000Z', secciones: 9, cursos: {},
    carreras: [{ slug: 'x', nombre: 'X', anio_malla: 2024, ciclos: [{ ciclo: 1, cursos: [{ codigo: 'A1', nombre: 'Curso A1', tipo: 'obligatorio', en_verano: [] }] }] }],
  };
  const doc = mergeIntoDocument(fileDoc, row);
  assert.equal(doc.secciones, 2);
  assert.equal(doc.actualizado, row.actualizado);
  assert.deepEqual(doc.cursos, cursos);
  assert.deepEqual(doc.carreras[0].ciclos[0].cursos[0].en_verano, ['A1']);
  assert.equal(doc.periodo, 'Verano 2027');
});

test('build: sin URL, con base vacía o con error se queda el JSON del repo y nunca falla', async () => {
  const quiet = { log() {}, warn() {} };
  const fileDoc = JSON.stringify({ term: '202701', carreras: [] });
  const read = async () => fileDoc;
  const base = { read, write: async () => assert.fail('no debe escribir'), log: quiet };
  assert.equal(await pullVerano({ ...base, env: {} }), 'repo');
  const fake = (rows) => Object.assign(async () => rows, { json: (v) => v, end: async () => {} });
  assert.equal(await pullVerano({ ...base, env: { VERANO_DATABASE_URL: 'x' }, open: () => fake([]) }), 'repo');
  assert.equal(await pullVerano({ ...base, env: { VERANO_DATABASE_URL: 'x' }, open: () => { throw Error('caída'); } }), 'repo');
});

test('build: con una fila válida reescribe el JSON con la oferta de la base', async () => {
  const written = [];
  const fileDoc = JSON.stringify({ term: '202701', periodo: 'Verano 2027', secciones: 9, actualizado: '2026-12-01T00:00:00.000Z', cursos: {}, carreras: [] });
  const fake = Object.assign(async () => [{ ...row, actualizado: new Date(row.actualizado) }], { end: async () => {} });
  const out = await pullVerano({ env: { VERANO_DATABASE_URL: 'x' }, read: async () => fileDoc, write: async (_f, text) => written.push(JSON.parse(text)), open: () => fake, log: { log() {}, warn() {} } });
  assert.equal(out, 'base');
  assert.equal(written[0].secciones, 2);
  assert.equal(written[0].actualizado, row.actualizado);
});

test('EPE: la base reemplaza los cursos del bloque epe y conserva su término y período', () => {
  const fileEpe = { universidad: 'UPC', term: '202705', periodo: 'Verano 2027 EPE', actualizado: '2026-12-01T00:00:00.000Z', secciones: 1, cursos: { OLD: { sections: [] } } };
  const rowEpe = { term: '202705', cursos: { '1F': { code: '1F', sections: [{ crn: '92' }] } }, secciones: 1, actualizado: '2026-12-06T12:00:00.000Z' };
  const doc = mergeEpe(fileEpe, rowEpe);
  assert.equal(doc.term, '202705');
  assert.equal(doc.periodo, 'Verano 2027 EPE');
  assert.deepEqual(doc.cursos, rowEpe.cursos);
  assert.equal(doc.carreras, undefined);
  assert.equal(validOffering(rowEpe, '202705'), true);
  assert.equal(validOffering(rowEpe, '202701'), false);
});

test('build: con bloque epe toma su fila 202705 y, sin fila válida, deja el EPE del repo', async () => {
  const fileEpe = { term: '202705', periodo: 'Verano 2027 EPE', secciones: 1, actualizado: '2026-12-01T00:00:00.000Z', cursos: { OLD: { sections: [{ crn: '1' }] } } };
  const fileDoc = JSON.stringify({ term: '202701', periodo: 'Verano 2027', secciones: 9, actualizado: '2026-12-01T00:00:00.000Z', cursos: {}, carreras: [], epe: fileEpe });
  const rowEpe = { term: '202705', cursos: { '1FAA0001': { code: '1FAA0001', sections: [{ crn: '5' }, { crn: '6' }] } }, secciones: 2, actualizado: new Date('2026-12-06T12:00:00.000Z') };
  const run = async (rows) => {
    const written = [];
    const fake = Object.assign(async (_strings, term) => rows.filter((r) => r.term === term), { end: async () => {} });
    await pullVerano({ env: { VERANO_DATABASE_URL: 'x' }, read: async () => fileDoc, write: async (_f, text) => written.push(JSON.parse(text)), open: () => fake, log: { log() {}, warn() {} } });
    return written[0];
  };
  const pregrado = { ...row, actualizado: new Date(row.actualizado) };
  const conEpe = await run([pregrado, rowEpe]);
  assert.equal(conEpe.epe.secciones, 2);
  assert.deepEqual(Object.keys(conEpe.epe.cursos), ['1FAA0001']);
  assert.equal(conEpe.epe.periodo, 'Verano 2027 EPE');
  const sinEpe = await run([pregrado]);
  assert.deepEqual(sinEpe.epe, fileEpe);
});

test('build: si falla solo la consulta EPE, Pregrado igual sale de la base', async () => {
  const fileEpe = { term: '202705', periodo: 'Verano 2027 EPE', secciones: 1, actualizado: '2026-12-01T00:00:00.000Z', cursos: { OLD: { sections: [{ crn: '1' }] } } };
  const fileDoc = JSON.stringify({ term: '202701', periodo: 'Verano 2027', secciones: 9, actualizado: '2026-12-01T00:00:00.000Z', cursos: {}, carreras: [], epe: fileEpe });
  const written = [];
  const fake = Object.assign(async (_strings, term) => {
    if (term === '202705') throw Error('caída de la consulta EPE');
    return [{ ...row, actualizado: new Date(row.actualizado) }];
  }, { end: async () => {} });
  const out = await pullVerano({ env: { VERANO_DATABASE_URL: 'x' }, read: async () => fileDoc, write: async (_f, text) => written.push(JSON.parse(text)), open: () => fake, log: { log() {}, warn() {} } });
  assert.equal(out, 'base');
  assert.equal(written[0].secciones, 2);
  assert.deepEqual(written[0].epe, fileEpe);
});
