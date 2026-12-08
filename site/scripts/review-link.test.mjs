// La regla del nombre de un profe nuevo debe coincidir con la del servidor (cleanProfessorName).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
import {readReviewSearchEntry} from '../src/scripts/review-search-entry.ts';
import {validReviewUniversityChoice,reviewUniversityMatches} from '../src/scripts/review-university-choice.ts';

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

test('el enlace de búsqueda conserva el nombre y la universidad sin dar por creado al profesor', () => {
  assert.deepEqual(readReviewSearchEntry('?q=Jos%C3%A9%20O%27Neill-D%C3%ADaz&university=upn'), {query:"José O'Neill-Díaz",university:'upn'});
  assert.deepEqual(readReviewSearchEntry('?q=%20Rosa%0A%20Quispe%20&university=ulima'), {query:'Rosa Quispe',university:'ulima'});
  assert.deepEqual(readReviewSearchEntry('?q=elpep&university=upc'), {query:'elpep',university:'upc'});
  assert.deepEqual(readReviewSearchEntry('?university=ucv'), {query:'',university:'ucv'});
});

test('una universidad desconocida o un nombre demasiado largo no se convierten en datos válidos del formulario', () => {
  assert.deepEqual(readReviewSearchEntry('?q=Rosa&university=otra'), {query:'Rosa',university:null});
  assert.equal(readReviewSearchEntry('?university=otra'), null);
  assert.equal(readReviewSearchEntry('?q='+'a'.repeat(81)),null);
  assert.equal(readReviewSearchEntry(''),null);
});

test('se puede elegir una universidad fuera de los cinco catálogos o escribir una nueva',()=>{
 assert.equal(validReviewUniversityChoice({id:99,name:'Universidad Campus QA'}),true);
 assert.equal(validReviewUniversityChoice({id:null,name:'Université de Montréal'}),true);
 assert.equal(validReviewUniversityChoice({name:'清华大学'}),true);
 for(const choice of [{id:0,name:'Universidad QA'},{id:Infinity,name:'Universidad QA'},{name:'<b>Universidad</b>'},{name:'a'.repeat(161)},null])assert.equal(validReviewUniversityChoice(choice),false);
});

test('la reseña solo continúa si la universidad elegida coincide con la cuenta confirmada',()=>{
 assert.equal(reviewUniversityMatches({id:99,name:'Universidad QA'},{id:99,name:'Nombre canónico'}),true);
 assert.equal(reviewUniversityMatches({id:99,name:'Universidad QA'},{id:1,name:'Universidad QA'}),false);
 assert.equal(reviewUniversityMatches({name:'Université de Montréal'},{id:null,name:'UNIVERSITE DE MONTREAL'}),true);
 assert.equal(reviewUniversityMatches({name:'Universidad QA'},{id:1,name:'UPC'}),false);
 assert.equal(reviewUniversityMatches({name:'Universidad QA'},null),false);
});
