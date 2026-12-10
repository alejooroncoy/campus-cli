import test from 'node:test';
import assert from 'node:assert/strict';
import { matchInstructors } from '../src/lib/instructor-name.mjs';
import { summerOpinions } from '../src/lib/verano-opinions.mjs';
import { pendingSummerContact, SUMMER_CONTACT_VERSION } from '../src/lib/summer-contact.mjs';
import verano from '../src/data/upc-verano-2027.json' with { type: 'json' };
import explora from '../src/data/upc-verano-explora.json' with { type: 'json' };

test('profesores: nombre completo, homónimos, colisiones y nombres parciales', () => {
  const p = { id: 1, first_name: 'Ana María', last_name: 'Pérez Ruiz', full_name: 'Ana María Pérez Ruiz', slug: 'ana-perez-ruiz' };
  assert.equal(matchInstructors(['Pérez Ruiz, Ana María'], [p])['Pérez Ruiz, Ana María'].id, 1);
  assert.deepEqual(matchInstructors(['Pérez Ruiz, Ana María'], [p, { ...p, id: 2 }]), {});
  assert.deepEqual(matchInstructors(['Pérez, Ana'], [p]), {});
  assert.deepEqual(matchInstructors(['Pérez Ruiz, Ana María', 'PEREZ RUIZ, ANA MARIA'], [p]), {}, 'una identidad reclamada por dos nombres se revisa');
});

test('opiniones: escalas separadas, fuentes verificadas, identidad y texto sin HTML', () => {
  const expected = { id: 1, name: 'Ana María Pérez Ruiz' };
  const data = { professor: { ...expected, slug: 'ana-perez-ruiz', universitySlug: 'upc' },
    stats: { reviewCount: 2, ratingCount: 2, averageRating: 8 }, reviews: [{ text: '<img src=x onerror=alert(1)>', rating: 8, email: 'private@example.test' }],
    catalogReviews: { source: 'misprofesores', scale: 10, sourceUrls: ['https://peru.misprofesores.com/profesores/Ana-Perez_123'], stats: { reviewCount: 3, ratingCount: 3, averageRating: 7 }, reviews: [] },
    externalRatings: [{ source: 'profematch', scale: 5, score: 4.5, ratingCount: 12, courseLabel: 'Otro curso', sourceUrl: 'https://profematchperu.com/u/upc/profesor/123-ana-perez', commentsStatus: 'unavailable', comments: [] }],
  };
  const view = summerOpinions(data, expected);
  assert.deepEqual(view.sources.map(s => [s.label, s.score, s.scale]), [['Campus', 8, 10], ['MisProfesores', 7, 10], ['ProfeMatch', 4.5, 5]]);
  assert.equal(view.sources[0].comments[0].text, '<img src=x onerror=alert(1)>', 'la vista conserva texto; el renderer usa textContent');
  assert.equal(JSON.stringify(view).includes('private@example.test'), false);
  assert.equal(view.sources[2].unavailable, true, 'no confundir comentarios no disponibles con falta de comentarios');
  assert.throws(() => summerOpinions({ ...data, professor: { ...data.professor, universitySlug: 'upn' } }, expected));
  assert.throws(() => summerOpinions({ ...data, professor: { ...data.professor, name: 'Otra Persona' } }, expected));
  assert.throws(() => summerOpinions(data, { ...expected, id: 2 }));
  assert.equal(summerOpinions({ ...data, externalRatings: [{ ...data.externalRatings[0], sourceUrl: 'javascript:alert(1)' }] }, expected).sources.length, 2);
  assert.equal(summerOpinions({ ...data, catalogReviews: { ...data.catalogReviews, sourceUrls: ['https://evil.test/'] } }, expected).sources.length, 2);
});

test('elección de contacto: solo booleana explícita, versión vigente y retorno reciente del login', () => {
  const at = Date.now();
  const raw = consent => JSON.stringify({ consent, version: SUMMER_CONTACT_VERSION, at });
  assert.equal(pendingSummerContact(raw(true), at), true); assert.equal(pendingSummerContact(raw(false), at), false);
  assert.equal(pendingSummerContact(raw('true'), at), undefined);
  assert.equal(pendingSummerContact(raw(true), at + 31 * 60000), undefined);
  assert.equal(pendingSummerContact(raw(true), at - 1), undefined);
  assert.equal(pendingSummerContact('{bad', at), undefined);
  assert.equal(pendingSummerContact(JSON.stringify({ consent: true, version: 'old', at }), at), undefined);
});

test('créditos: cada curso de verano trae los suyos, entero y mayor que cero', () => {
  // Banner marca los de crédito variable como «0 o N»; el 0 no es lo que vale el curso.
  const malos = Object.values(verano.cursos).filter((c) => !Number.isInteger(c.creditos) || c.creditos <= 0).map((c) => c.code);
  assert.deepEqual(malos, []);
  assert.equal(verano.cursos['1AMA0465'].creditos, 4, 'Química: crédito variable 0 o 4');
});

test('lista de Explora: códigos únicos, fecha real y equivalencias que apuntan a cursos listados', () => {
  const codigos = new Set(explora.codigos);
  assert.equal(codigos.size, explora.codigos.length, 'sin códigos repetidos');
  assert.ok(explora.codigos.every((c) => /^1[A-Z]{3}\d{4}$/.test(c)), 'códigos con el formato de la UPC');
  assert.match(explora.actualizado, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(explora.fuente, /^https:\/\/explora\.upc\.edu\.pe\//);
  for (const [propio, oficial] of Object.entries(explora.equivalencias)) {
    assert.ok(codigos.has(oficial), `${propio} apunta a ${oficial}, que Explora debe listar`);
    assert.ok(!codigos.has(propio), `${propio} ya está en Explora: no necesita equivalencia`);
  }
  const todos = { ...verano.cursos, ...(verano.epe?.cursos ?? {}) };
  const fuera = Object.keys(todos).filter((c) => !codigos.has(c) && !codigos.has(explora.equivalencias[c]));
  assert.ok(fuera.length < Object.keys(todos).length / 4, 'la mayor parte de la oferta coincide con Explora');
});
