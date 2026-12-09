// La regla del nombre de un profe nuevo debe coincidir con la del servidor (cleanProfessorName).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
import {readReviewSearchEntry} from '../src/scripts/review-search-entry.ts';
import {validReviewUniversityChoice,reviewUniversityMatches,reviewUniversitySearchMatches,reviewProfessorMatchesUniversity} from '../src/scripts/review-university-choice.ts';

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

test('encuentra universidades registradas por su sigla aunque el catálogo no tenga shortName',()=>{
 for(const [query,name] of [['UPN','Universidad Privada del Norte'],['ULIMA','Universidad de Lima'],['ucv','Universidad Cesar Vallejo'],['UPC','Universidad Peruana de Ciencias Aplicadas'],['UTP','Universidad Tecnológica del Perú'],['PUCP','Pontificia Universidad Católica del Perú'],['UNALM','Universidad Nacional Agraria La Molina'],['UNAP','Universidad Nacional de la Amazonía Peruana']]){
  const choice={id:99,name,shortName:null};
  assert.equal(reviewUniversitySearchMatches(choice,query),true,query);
  assert.equal(reviewUniversitySearchMatches(choice,query,true),true,query);
 }
});
test('las siglas ambiguas ofrecen las universidades por separado sin alterar su identidad',()=>{
 const choices=[{id:11,name:'Universidad de Palermo',shortName:null},{id:22,name:'Universidad del Pacífico',shortName:null}];
 assert.deepEqual(choices.filter(choice=>reviewUniversitySearchMatches(choice,'UP',true)),choices);
 assert.equal(reviewUniversityMatches(choices[0],choices[1]),false);
});
test('buscar siglas conserva la búsqueda por nombre y permite agregar universidades realmente nuevas',()=>{
 const choice={id:99,name:'Universidad Tecnológica del Perú',shortName:null};
 assert.equal(reviewUniversitySearchMatches(choice,'tecnologica del peru'),true);
 assert.equal(reviewUniversitySearchMatches(choice,'tecnologica',true),false);
 assert.equal(reviewUniversitySearchMatches(choice,'Universidad Nueva de Prueba'),false);
});

test('la reseña solo continúa si la universidad elegida coincide con la cuenta confirmada',()=>{
 assert.equal(reviewUniversityMatches({id:99,name:'Universidad QA'},{id:99,name:'Nombre canónico'}),true);
 assert.equal(reviewUniversityMatches({id:99,name:'Universidad QA'},{id:1,name:'Universidad QA'}),false);
 assert.equal(reviewUniversityMatches({name:'Université de Montréal'},{id:null,name:'UNIVERSITE DE MONTREAL'}),true);
 assert.equal(reviewUniversityMatches({name:'Universidad QA'},{id:1,name:'UPC'}),false);
 assert.equal(reviewUniversityMatches({name:'Universidad QA'},null),false);
});

test('los profesores ofrecidos pertenecen a la universidad elegida, sin inferir cobertura para universidades nuevas',()=>{
 assert.equal(reviewProfessorMatchesUniversity({universitySlug:'upn'},{id:40,name:'Universidad Privada del Norte'}),true);
 assert.equal(reviewProfessorMatchesUniversity({universitySlug:'ucv'},{id:11,name:'Universidad Cesar Vallejo'}),true);
 assert.equal(reviewProfessorMatchesUniversity({universitySlug:'upc'},{id:40,name:'Universidad Privada del Norte'}),false);
 assert.equal(reviewProfessorMatchesUniversity({universitySlug:'upc'},{name:'Universidad Nueva de Prueba'}),false);
 assert.equal(reviewProfessorMatchesUniversity({universitySlug:'upc'},null),false);
});
