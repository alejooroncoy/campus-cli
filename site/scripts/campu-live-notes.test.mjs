import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clock, downloadName, duration, firstSource, groupByDay, highlight, limaDate, limaDayLabel, limaTime, transcriptText, turns } from '../src/lib/campu-live-notes.ts';

test('la lista de clases se agrupa por día en hora de Perú', () => {
  const now = new Date('2026-11-28T15:00:00.000Z'); // 10:00 a. m. en Lima
  assert.equal(limaDayLabel('2026-11-28T13:00:00.000Z', now), 'Hoy');
  // 01:00 UTC del 28 son las 8:00 p. m. del 27 en Lima: es ayer, no hoy.
  assert.equal(limaDayLabel('2026-11-28T01:00:00.000Z', now), 'Ayer');
  assert.equal(limaDayLabel('2026-11-28T05:00:00.000Z', now), 'Hoy', 'medianoche en Lima ya es hoy');
  assert.equal(limaDayLabel('2026-11-28T04:59:59.000Z', now), 'Ayer');
  // El texto exacto depende de la versión de ICU: se comprueba lo que importa.
  const thisYear = limaDayLabel('2026-11-25T12:24:00.000Z', now);
  assert.match(thisYear, /^Miércoles, 25\b/);
  assert.doesNotMatch(thisYear, /2026|\./, 'sin año ni puntos si es este año');
  assert.match(limaDayLabel('2025-11-25T12:24:00.000Z', now), /^Martes, 25\b.*2025$/);
  for (const empty of [undefined, '', 'no es fecha']) assert.equal(limaDayLabel(empty, now), 'Sin fecha');
  assert.match(limaTime('2026-11-28T00:03:00.000Z'), /^7:03\s?p\.\s?m\.$/);
  assert.equal(limaTime(undefined), '');
});

test('ayer y el año se calculan bien al cambiar de año', () => {
  const now = new Date('2027-01-01T15:00:00.000Z');
  assert.equal(limaDayLabel('2026-12-31T20:00:00.000Z', now), 'Ayer');
  assert.match(limaDayLabel('2026-12-30T20:00:00.000Z', now), /2026$/);
});

test('un día que reaparece más abajo no se repite como grupo', () => {
  const now = new Date('2026-11-28T15:00:00.000Z');
  const groups = groupByDay(['2026-11-28T13:00:00.000Z', '2026-11-27T20:00:00.000Z', '2026-11-28T12:00:00.000Z', undefined, '2026-11-27T19:00:00.000Z', undefined], (x) => x, now);
  assert.deepEqual(groups.map((g) => [g.label, g.items.length]), [['Hoy', 2], ['Ayer', 2], ['Sin fecha', 2]]);
});

test('Mis clases abre en la pestaña de la clase más reciente, salvo que haya algo por atender', () => {
  const newer = '2026-11-28T13:00:00.000Z', older = '2026-11-20T13:00:00.000Z';
  const base = { needsAttention: false, opened: false };
  assert.equal(firstSource({ ...base, recordedLatest: older, uclassLatest: newer }), 'uclass');
  assert.equal(firstSource({ ...base, recordedLatest: newer, uclassLatest: older }), 'recorded');
  assert.equal(firstSource({ ...base, recordedLatest: older, uclassLatest: undefined }), 'recorded', 'sin fecha de UClass, grabadas');
  assert.equal(firstSource({ ...base, recordedLatest: older, uclassLatest: newer, needsAttention: true }), 'recorded', 'una grabación sin subir no se esconde');
  assert.equal(firstSource({ ...base, recordedLatest: older, uclassLatest: newer, opened: true }), 'recorded', 'no se cambia la lista que el alumno está escuchando');
});

const audio = (startMs, text, extra = {}) => ({ id: 'audio:' + startMs, kind: 'audio', startMs, endMs: startMs + 9000, status: 'ready', text, ...extra });

test('las horas de la clase se leen como en los apuntes de la extensión', () => {
  assert.equal(clock(65_000), '1:05');
  assert.equal(clock(3_723_000), '1:02:03');
  assert.equal(duration(45 * 60000), '45 min');
  assert.equal(duration(95 * 60000), '1 h 35 min');
  assert.equal(limaDate('2026-11-10T14:00:00.000Z').startsWith('Martes'), true, 'fecha en hora de Perú con mayúscula');
});

test('los fragmentos del mismo hablante forman un turno con párrafos por minuto', () => {
  const teacher = { speaker: { name: 'Ana', role: 'teacher' } };
  const list = turns([
    audio(0, 'Hoy vemos el alcance.', teacher),
    audio(9_500, 'Sigue el profesor.', { speaker: { name: null, role: 'unknown' } }),
    ...[20_000, 30_000, 40_000, 50_000].map((at) => audio(at, 'Más.', teacher)),
    audio(60_000, 'Sigue la explicación.', teacher),
    audio(70_000, 'Ya pasó un minuto.', teacher),
    { id: 'c1', kind: 'chat', startMs: 72_000, endMs: 72_000, text: '¿Para cuándo?', author: 'Luis' },
    audio(80_000, 'Yo pregunto.', { audioSource: 'microphone' }),
    { id: 'g', kind: 'gap', startMs: 100_000, endMs: 160_000, text: 'Corte' },
    audio(170_000, '', { status: 'queued' }),
  ]);
  assert.deepEqual(list.map((t) => t.type), ['turn', 'chat', 'turn', 'gap', 'turn']);
  const first = list[0];
  assert.equal(first.who.label, 'Profesor · Ana');
  assert.deepEqual(first.paragraphs.map((p) => p.start), [0, 60_000], 'un párrafo nuevo cada minuto');
  assert.deepEqual(first.paragraphs[0].parts.slice(0, 2), ['Hoy vemos el alcance.', 'Sigue el profesor.'], 'la sala pegada al turno sigue siendo el profesor');
  assert.equal(list[2].who.label, 'Tú');
  assert.equal(list[3].text, 'Corte de captura');
  assert.equal(list[4].pending, true);
});

test('la búsqueda se resalta sin interpretar HTML ni expresiones', () => {
  assert.deepEqual(highlight('El trabajo final y el TRABAJO', 'trabajo'), [
    { text: 'El ', match: false }, { text: 'trabajo', match: true }, { text: ' final y el ', match: false }, { text: 'TRABAJO', match: true },
  ]);
  assert.deepEqual(highlight('a+b <i>', 'a+b'), [{ text: 'a+b', match: true }, { text: ' <i>', match: false }]);
});

test('la transcripción descargada lleva cada turno con su minuto y un nombre de archivo seguro', () => {
  const list = turns([
    { id: 'a', kind: 'audio', startMs: 0, endMs: 60000, status: 'ready', audioSource: 'tab', text: 'El avance se entrega el viernes.', speaker: { name: 'Ana Pérez', role: 'teacher' } },
    { id: 'b', kind: 'audio', startMs: 61000, endMs: 79000, status: 'ready', audioSource: 'tab', text: 'En grupo de cuatro.', speaker: { name: 'Ana Pérez', role: 'teacher' } },
    { id: 'c', kind: 'chat', startMs: 90000, endMs: 90000, text: '¿en pdf?', author: 'Luis' },
    { id: 'd', kind: 'gap', startMs: 100000, endMs: 160000, text: 'pausa sin voz' },
  ]);
  const text = transcriptText({ course: 'Gestión Ágil', recordedAt: '2026-11-27T19:00:00.000Z', durationMs: 540000, list });
  assert.match(text, /^Gestión Ágil\nViernes/);
  assert.match(text, /9 min/);
  assert.match(text, /\[0:00\] Profesor · Ana Pérez\nEl avance se entrega el viernes\.\n\[1:01\] En grupo de cuatro\./);
  assert.match(text, /\[1:30\] Luis \(chat\): ¿en pdf\?/);
  assert.equal(downloadName('Taller: A/B "final"', '2026-11-28T03:00:00.000Z', 'txt'), 'Campito - Taller  A B  final - 2026-11-27.txt');
  assert.equal(downloadName('', null, 'pdf'), 'Campito - Clase.pdf');
});
