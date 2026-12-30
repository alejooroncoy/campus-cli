import test from 'node:test';
import assert from 'node:assert/strict';
import verano from '../src/data/upc-verano-2027.json' with { type: 'json' };
import {
  buildCourses, checkCrn, checkHidden, combineListings, decodeEntities, fetchTerm, md, mergeOffering, nextDocument, sectionState, summarize, toSection, updateCurricula,
} from './sync-verano-banner.mjs';

const meeting = (overrides) => ({
  meetingTime: {
    beginTime: '0700', endTime: '0859', buildingDescription: 'MON PABELLON E', campus: 'MON', meetingTypeDescription: 'Presencial',
    monday: false, tuesday: false, wednesday: false, thursday: false, friday: false, saturday: false, sunday: false, ...overrides,
  },
});
const row = (overrides = {}) => ({
  term: '202701', courseReferenceNumber: '10', subject: '1AAD', courseNumber: '0170', subjectDescription: 'ADMINISTRACION',
  courseTitle: 'Dise&ntilde;o Organizacional', creditHourLow: 3, creditHourHigh: null, creditHours: 3, seatsAvailable: 12,
  faculty: [], meetingsFaculty: [], ...overrides,
});
const section = (crn, extra = {}) => ({ crn, modalidad: 'presencial', sedes: ['MON'], profesores: [], cupos: 5, bloques: [], ...extra });
const course = (code, sections, extra = {}) => ({ code, title: `Curso ${code}`, creditos: 3, sections, area: 'X', ...extra });

test('texto de Banner: entidades HTML y espacios sobrantes', () => {
  assert.equal(decodeEntities('Dise&ntilde;o  Organizacional'), 'Diseño Organizacional');
  assert.equal(decodeEntities('Coasaca Rivera, Manuel &Aacute;ngel'), 'Coasaca Rivera, Manuel Ángel');
  assert.equal(decodeEntities('I+D &amp; Innovaci&oacute;n &#8211; 1&ordm;'), 'I+D & Innovación – 1º');
  assert.equal(decodeEntities(null), '');
});

test('sección: bloques sin repetir, días de lunes a domingo, créditos variables y docente principal primero', () => {
  const r = toSection(row({
    creditHourLow: 0, creditHourHigh: 4,
    faculty: [{ displayName: 'Zeta, Ana' }, { displayName: 'Alfa, Luis', primaryIndicator: true }],
    meetingsFaculty: [meeting({ sunday: true, wednesday: true }), meeting({ wednesday: true }), meeting({ beginTime: null, endTime: null, monday: true })],
  }));
  assert.equal(r.code, '1AAD0170');
  assert.equal(r.title, 'Diseño Organizacional');
  assert.equal(r.creditos, 4, 'crédito variable «0 o 4» vale 4');
  assert.deepEqual(r.section.profesores, ['Alfa, Luis', 'Zeta, Ana']);
  assert.deepEqual(r.section.bloques, [
    { dia: 3, inicio: '0700', fin: '0859', lugar: 'MON PABELLON E' },
    { dia: 7, inicio: '0700', fin: '0859', lugar: 'MON PABELLON E' },
  ]);
  assert.equal(r.section.modalidad, 'presencial');
  assert.deepEqual(r.section.sedes, ['MON']);
  assert.equal(r.section.cupos, 12);
});

test('modalidad: virtual, presencial sin aula, sin local y grabado', () => {
  const virtual = toSection(row({ meetingsFaculty: [meeting({ monday: true, buildingDescription: 'SIS Pabell&oacute;n Externo/Virtual', meetingTypeDescription: 'A distancia' })] }));
  assert.equal(virtual.section.modalidad, 'virtual');
  assert.deepEqual(virtual.section.sedes, [], 'una clase virtual no ata a una sede');

  // Banner libera el aula y deja el pabellón virtual de relleno, pero la clase sigue siendo presencial.
  const sinAula = toSection(row({ meetingsFaculty: [meeting({ monday: true, campus: 'SMI', buildingDescription: 'SMI Pabell&oacute;n Externo/Virtual' })] }));
  assert.equal(sinAula.section.modalidad, 'presencial');
  assert.deepEqual(sinAula.section.sedes, ['SMI']);
  assert.equal(sinAula.section.bloques[0].lugar, null);

  const sinLocal = toSection(row({ meetingsFaculty: [meeting({ monday: true, buildingDescription: null, meetingTypeDescription: 'A distancia' })] }));
  assert.equal(sinLocal.section.modalidad, 'sin_local');

  const grabado = toSection(row({ meetingsFaculty: [meeting({ beginTime: null, endTime: null })] }));
  assert.equal(grabado.section.modalidad, 'grabado');
  assert.deepEqual(grabado.section.bloques, []);
});

test('cursos: agrupados por código, ordenados y secciones por NRC numérico', () => {
  const courses = buildCourses([
    row({ courseReferenceNumber: '100' }),
    row({ courseReferenceNumber: '9' }),
    row({ courseReferenceNumber: '9' }),
    row({ courseReferenceNumber: '5', subject: '1AAA', creditHourLow: 2, creditHours: 2 }),
  ]);
  assert.deepEqual(Object.keys(courses), ['1AAA0170', '1AAD0170']);
  assert.deepEqual(courses['1AAD0170'].sections.map((s) => s.crn), ['9', '100']);
  assert.equal(courses['1AAA0170'].creditos, 2);
});

test('fusión: una sección oculta se conserva salvo NRC inexistente confirmado', () => {
  const previous = {
    A: course('A', [section('1', { profesores: ['P, p', 'B, b', 'A, a'] }), section('2'), section('3'), section('4'), section('6', { profesores: ['B, b', 'A, a'] })]),
    B: course('B', [section('7', { cupos: 30 })]),
    C: course('C', [section('8')]),
  };
  const fresh = { A: course('A', [section('1', { profesores: ['P, p', 'A, a', 'B, b'] }), section('5'), section('6', { profesores: ['A, a', 'B, b'] })]) };
  const checks = new Map([
    ['2', { status: 'exists', cupos: 0 }],
    ['3', { status: 'unknown' }],
    ['4', { status: 'missing' }],
    ['7', { status: 'exists', cupos: 0 }],
    ['8', { status: 'missing' }],
  ]);
  const { courses, kept, retired } = mergeOffering(previous, fresh, checks);
  assert.deepEqual(courses.A.sections.map((s) => s.crn), ['1', '2', '3', '5', '6']);
  assert.equal(courses.A.sections[1].cupos, 0, 'la llena trae sus cupos reales');
  assert.equal(courses.A.sections[2].cupos, null, 'la inconclusa se conserva, pero sin los cupos de cuando tenía');
  assert.equal(courses.A.sections[2].bloques.length, 0);
  assert.deepEqual(courses.A.sections[0].profesores, ['P, p', 'B, b', 'A, a'], 'mismos docentes secundarios en otro orden no ensucia el diff');
  assert.deepEqual(courses.A.sections[4].profesores, ['A, a', 'B, b'], 'si cambia el docente principal (posición 0), sí se actualiza');
  assert.deepEqual(courses.B.sections.map((s) => [s.crn, s.cupos]), [['7', 0]], 'un curso con todas sus secciones llenas no desaparece');
  assert.equal(courses.C, undefined);
  assert.deepEqual(retired, [{ code: 'A', crn: '4' }, { code: 'C', crn: '8' }]);
  assert.equal(kept.length, 3);
  // Sin comprobación (por ejemplo, Banner no respondió) no se borra nada.
  assert.deepEqual(Object.keys(mergeOffering(previous, fresh).courses), ['A', 'B', 'C']);
  assert.equal(previous.A.sections[2].cupos, 5, 'no modifica lo publicado');
});

test('comprobación por NRC: sin control positivo antes y después, ningún «no existe» retira', async () => {
  const answer = (statuses) => { let n = 0; return async (_term, crn) => (crn === 'control' ? { status: statuses[n++] } : { status: 'missing' }); };
  const ok = await checkHidden('202701', ['4'], 'control', answer(['exists', 'exists']));
  assert.equal(ok.controlOk, true);
  assert.equal(ok.checks.get('4').status, 'missing');
  const broken = await checkHidden('202701', ['4'], 'control', answer(['missing']));
  assert.equal(broken.controlOk, false);
  assert.equal(broken.checks.get('4').status, 'unknown');
  // Banner se degrada a mitad: el control de cierre falla y los «no existe» no valen.
  const degraded = await checkHidden('202701', ['4'], 'control', answer(['exists', 'unknown']));
  assert.equal(degraded.controlOk, false);
  assert.equal(degraded.checks.get('4').status, 'unknown');
});

test('NRC en Banner: existe, no existe o inconcluso', async () => {
  const html = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } });
  const fake = (details, enrollment = html('')) => async (url) => (url.includes('getClassDetails') ? details : enrollment);
  const missing = html('<meta name="errorMessage" content="Ambiguous method overloading for method net.hedtech.banner.student.schedule.SectionDecorator#&lt;init&gt;. Cannot resolve which method to invoke for [null]">', 500);
  assert.deepEqual(await checkCrn('202701', '4', fake(missing)), { status: 'missing' });
  const exists = html('CRN: <span id="courseReferenceNumber">4</span>');
  const seats = html('Enrollment Seats Available: </span> <span dir="ltr">0</span>');
  assert.deepEqual(await checkCrn('202701', '4', fake(exists, seats)), { status: 'exists', cupos: 0 });
  assert.equal((await checkCrn('202701', '4', fake(html('CRN: <span id="courseReferenceNumber">40</span>')))).status, 'unknown');
  assert.equal((await checkCrn('202701', '4', fake(html('Service Unavailable', 503)))).status, 'unknown');
  assert.equal((await checkCrn('202701', '4', async () => { throw Error('timeout'); })).status, 'unknown');
});

test('descarga: pagina con una sesión y no acepta media oferta', async () => {
  const pages = [[row({ courseReferenceNumber: '1' }), row({ courseReferenceNumber: '2' })], [row({ courseReferenceNumber: '3' })]];
  const fake = (totalCount, served = pages) => async (url) => {
    if (!url.includes('searchResults/searchResults')) return new Response('', { headers: { 'set-cookie': 'JSESSIONID=x; Path=/' } });
    const offset = Number(new URL(url).searchParams.get('pageOffset'));
    const page = offset === 0 ? served[0] : offset === 2 ? served[1] ?? [] : [];
    return Response.json({ success: true, totalCount, data: page });
  };
  assert.equal((await fetchTerm('202701', fake(3))).length, 3);
  await assert.rejects(fetchTerm('202701', fake(3, [pages[0]])), /incompleta/);
  // La página 2 repite una fila de la 1 y se salta otra: tres filas, pero dos NRC.
  await assert.rejects(fetchTerm('202701', fake(3, [pages[0], [row({ courseReferenceNumber: '2' })]])), /2 NRC distintos de 3/);
});

test('mallas: aparta lo retirado, lo devuelve si reabre, agrega el código propio y no inventa equivalencias', () => {
  const carreras = [{ slug: 'civil', nombre: 'Civil', anio_malla: 2026, ciclos: [{ ciclo: 3, cursos: [
    { codigo: 'NUEVO', nombre: 'Topografía', tipo: 'carrera', en_verano: [] },
    { codigo: 'VIEJO', nombre: 'Retirado', tipo: 'carrera', en_verano: ['VIEJO', 'EQUIV'] },
    { codigo: 'MALLA', nombre: 'Estadística', tipo: 'general', en_verano: [] },
  ] }] }];
  const courses = { NUEVO: course('NUEVO', []), EQUIV: course('EQUIV', []), OTRO: course('OTRO', [], { title: 'Estadística' }) };
  const { carreras: next, suggestions } = updateCurricula(carreras, courses);
  assert.deepEqual(next[0].ciclos[0].cursos.map((c) => c.en_verano), [['NUEVO'], ['EQUIV'], []]);
  assert.equal('en_verano_retirado' in next[0].ciclos[0].cursos[1], false, 'el código propio no se aparta: vuelve solo');
  // Se retira la equivalencia EQUIV: queda apartada y vuelve cuando reabre.
  const { EQUIV: _, ...sinEquiv } = courses;
  const apartada = updateCurricula(next, sinEquiv).carreras;
  assert.deepEqual(apartada[0].ciclos[0].cursos[1].en_verano, []);
  assert.deepEqual(apartada[0].ciclos[0].cursos[1].en_verano_retirado, ['EQUIV']);
  const back = updateCurricula(apartada, { ...courses, VIEJO: course('VIEJO', []) }).carreras[0].ciclos[0].cursos[1];
  assert.deepEqual(back.en_verano, ['VIEJO', 'EQUIV']);
  assert.equal('en_verano_retirado' in back, false);
  assert.deepEqual(suggestions.map((s) => [s.codigo, s.candidates]), [['MALLA', ['OTRO']]]);
  assert.deepEqual(carreras[0].ciclos[0].cursos[0].en_verano, [], 'no modifica la entrada');
});

test('documento: solo cambia la fecha si cambió algo, y el resumen nombra los cursos', () => {
  const previous = { term: '202701', periodo: 'Verano 2027', actualizado: '2026-11-28T00:00:00.000Z', secciones: 1, cursos: { A: course('A', [section('1')]) }, carreras: [] };
  assert.equal(nextDocument(previous, structuredClone(previous.cursos), []), null);
  const courses = { A: course('A', [section('1')]), B: course('B', [section('2'), section('3')], { title: 'Topografía' }) };
  const next = nextDocument(previous, courses, [], new Date('2026-12-03T11:00:00Z'));
  assert.equal(next.actualizado, '2026-12-03T11:00:00.000Z');
  assert.equal(next.secciones, 3);
  const text = summarize(previous, next, { listed: 3 });
  assert.match(text, /1 → 3 secciones/);
  assert.match(text, /`B` Topografía \(2\)/);
  assert.equal(md('Taller @equipo [x](https://evil.test) `y`'), 'Taller \\@equipo \\[x\\]\\(https://evil.test\\) \\`y\\`');
});

test('JSON publicado: conteo de secciones y mallas consistentes con los cursos', () => {
  const total = Object.values(verano.cursos).reduce((n, c) => n + c.sections.length, 0);
  assert.equal(verano.secciones, total);
  const huerfanos = verano.carreras.flatMap((c) => c.ciclos.flatMap((ci) => ci.cursos.flatMap((x) => x.en_verano.filter((code) => !verano.cursos[code]))));
  assert.deepEqual(huerfanos, []);
  const crns = Object.values(verano.cursos).flatMap((c) => c.sections.map((s) => s.crn));
  assert.equal(new Set(crns).size, crns.length, 'un NRC no se repite entre cursos');
});

test('documento: el orden de las claves (jsonb de Postgres) no cuenta como cambio', () => {
  const a = { term: '1', actualizado: 'x', secciones: 1, cursos: { A: { code: 'A', title: 'T', sections: [{ crn: '1', cupos: 2 }] } }, carreras: [] };
  const reordered = { ...a, cursos: { A: { sections: [{ cupos: 2, crn: '1' }], title: 'T', code: 'A' } } };
  assert.equal(nextDocument(a, reordered.cursos, [], new Date()), null);
});

test('EPE: el JSON trae su ciclo 202705, solo códigos 1F y sin mallas', () => {
  const epe = verano.epe;
  assert.equal(epe.term, '202705');
  assert.equal(epe.periodo, 'Verano 2027 EPE');
  assert.ok(Object.keys(epe.cursos).length > 0);
  assert.ok(Object.keys(epe.cursos).every((code) => code.startsWith('1F')));
  assert.equal(epe.carreras, undefined);
  assert.equal(epe.secciones, Object.values(epe.cursos).reduce((n, c) => n + c.sections.length, 0));
  // Los códigos de EPE no se mezclan con los de Pregrado aunque algunos NRC coincidan.
  assert.ok(Object.keys(epe.cursos).every((code) => !verano.cursos[code]));
});

test('nextDocument sin mallas (EPE) no inventa `carreras`', () => {
  const previous = { term: '202705', periodo: 'Verano 2027 EPE', actualizado: '2026-12-01T00:00:00.000Z', secciones: 0, cursos: {} };
  const courses = { '1FAA0001': { code: '1FAA0001', title: 'X', creditos: 1, sections: [{ crn: '1' }] } };
  const next = nextDocument(previous, courses, undefined, new Date('2026-12-06T00:00:00Z'));
  assert.equal(next.secciones, 1);
  assert.equal('carreras' in next, false);
  assert.equal(nextDocument(next, courses, undefined), null);
});

test('secciones cerradas: estado según capacidad y vacantes, y solo cuando Banner la cierra', () => {
  assert.equal(sectionState(row({ openSection: true, seatsAvailable: 0 })), null, 'abierta, aunque marque 0');
  assert.equal(sectionState(row({ seatsAvailable: 12 })), null, 'sin el campo cuenta como abierta');
  assert.equal(sectionState(row({ openSection: false, maximumEnrollment: 0, seatsAvailable: 0 })), 'sin_cupos');
  assert.equal(sectionState(row({ openSection: false, maximumEnrollment: 30, seatsAvailable: 0 })), 'llena');
  assert.equal(sectionState(row({ openSection: false, maximumEnrollment: 30, seatsAvailable: -2 })), 'llena');
  assert.equal(sectionState(row({ openSection: false, maximumEnrollment: 30, seatsAvailable: 4 })), 'cerrada');
  const abierta = toSection(row({ openSection: true })).section;
  assert.equal('estado' in abierta, false, 'una abierta no lleva la clave: el JSON publicado no cambia');
  const llena = toSection(row({ openSection: false, maximumEnrollment: 30, seatsAvailable: -1 })).section;
  assert.deepEqual([llena.estado, llena.cupos], ['llena', 0]);
});

test('secciones cerradas: se suman a las abiertas sin duplicar NRC y entran a los cursos', () => {
  const open = [row({ courseReferenceNumber: '1', openSection: true })];
  const closed = [row({ courseReferenceNumber: '1', openSection: false, maximumEnrollment: 30, seatsAvailable: 0 }),
    row({ courseReferenceNumber: '43', courseNumber: '0257', subject: '1AMS', courseTitle: 'Lectura', openSection: false, maximumEnrollment: 0, seatsAvailable: 0 })];
  const { rows, closedCount } = combineListings(open, closed);
  assert.equal(closedCount, 1, 'el NRC 1 ya venía abierto: manda la lista abierta');
  const cursos = buildCourses(rows);
  assert.equal(cursos['1AAD0170'].sections[0].estado, undefined);
  assert.equal(cursos['1AMS0257'].sections[0].estado, 'sin_cupos');
});

test('descarga de cerradas: pide chk_open_only=false y la abierta no lo manda', async () => {
  const urls = [];
  const fake = async (url) => {
    if (!url.includes('searchResults/searchResults')) return new Response('', { headers: { 'set-cookie': 'JSESSIONID=x; Path=/' } });
    urls.push(url);
    return Response.json({ success: true, totalCount: 1, data: [row({ courseReferenceNumber: String(urls.length) })] });
  };
  await fetchTerm('202701', fake);
  await fetchTerm('202701', fake, { openOnly: false });
  assert.equal(new URL(urls[0]).searchParams.has('chk_open_only'), false);
  assert.equal(new URL(urls[1]).searchParams.get('chk_open_only'), 'false');
});

test('resumen: cuenta las cerradas leídas', () => {
  const previous = { term: '202701', periodo: 'Verano 2027', actualizado: '2026-11-28T00:00:00.000Z', secciones: 1, cursos: { A: course('A', [section('1')]) } };
  const next = { ...previous, secciones: 2, cursos: { A: course('A', [section('1'), section('2', { estado: 'llena', cupos: 0 })]) } };
  assert.match(summarize(previous, next, { listed: 2, closed: 1 }), /Cerradas en Banner \(llenas o sin cupos\), con su horario: 1/);
});
