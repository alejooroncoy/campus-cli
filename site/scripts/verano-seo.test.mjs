import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {load} from './load-html.mjs';
import data from '../src/data/upc-verano-2027.json' with {type:'json'};
import profiles from '../src/data/upc-verano-profes.json' with {type:'json'};
import referencia from '../src/data/upc-verano-explora.json' with {type:'json'};

for(const [route,program] of [['upc/verano-2027',data],['upc/verano-2027/epe',data.epe]]){
  test(`${route}: all public sections, NRCs and profile links survive without JavaScript`,async()=>{
    const html=await readFile(new URL(`../dist/${route}/index.html`,import.meta.url),'utf8'),$=load(html);
    assert.equal($('h1').length,1);
    assert.equal($('link[rel=canonical]').attr('href'),`https://campuscli.com/${route}/`);
    assert.match($('meta[name=robots]').attr('content'),/^index,/);
    assert.equal($('template[data-verano-acciones]').length,1);
    assert.equal($('template[data-verano-opiniones]').length,1);
    $('template').remove();
    const courses=Object.values(program.cursos),sections=courses.flatMap(course=>course.sections);
    assert.equal($('[data-curso]').length,courses.length);
    assert.equal($('[data-seccion]').length,sections.length);
    const listado = new Set(referencia.codigosPorPrograma[program===data ? 'pregrado' : 'epe']);
    const fuera = courses.filter(({code}) => !listado.has(code) && !listado.has(referencia.equivalencias[code]));
    assert.equal($('.vc-explora').length, fuera.length);
    if (fuera.length) {
      const notice = $('.v-franja-explora');
      assert.equal(notice.find('a').attr('href'), referencia.fuente);
      assert.match(notice.text(), /en la lista UPC/);
      assert.ok(notice.text().trim().split(/\s+/).length <= 22);
    }
    assert.doesNotMatch($('.verano').text(), /Aún no en Explora/);
    for (const {code} of fuera) {
      const card = $('[data-seccion][data-codigo="' + code + '"]').first().closest('[data-curso]');
      assert.equal(card.find('.vc-explora').text(), 'No figura en lista UPC', code);
      assert.equal(card.find('.vc-todas--explora a').attr('href'), referencia.fuente, code);
    }

    for(const course of courses)for(const section of course.sections){
      const row=$(`[data-seccion][data-crn="${section.crn}"][data-codigo="${course.code}"]`);
      assert.equal(row.length,1,`Unique public NRC ${course.code}/${section.crn}`);
      assert.ok(row.text().includes(section.crn));
      assert.ok(row.closest('[data-curso]').find('summary strong').first().text().includes(course.title));
      for(const name of section.profesores){
        assert.ok(row.text().includes(name),`Visible instructor ${name}`);
        const profile=profiles.byName[name];
        if(profile)assert.ok(row.find(`a[href="/profes/upc/${profile.slug}/"]`).length,`Crawlable profile for ${name}`);
      }
    }
    assert.equal($('[data-agregar]').length,0,'Controls are not repeated in the initial document');
    assert.equal($('[data-profesor-fuentes]').length,0,'Opinion panels are created on demand');
    if(program===data){
      // Allow catalogue updates while guarding against repeating entire controls
      // and opinion panels in every section again (the old build was 2.94 MB).
      assert.ok(Buffer.byteLength(html)<200000+sections.length*2400,'Summer HTML exceeds its per-section budget');
      for(const career of data.carreras)assert.ok($(`a[href="/upc/verano-2027/${career.slug}/"]`).length);
    }
  });
}

const upcNotice = 'https://cerbero.upc.edu.pe/apps/gmailingpregrado/Repositorio/Adjunto/13972/Cursos_Verano_2027_UPC.html';
const noticeRoutes = [
  'upc/verano-2027',
  'upc/verano-2027/epe',
  ...data.carreras.map(({slug}) => `upc/verano-2027/${slug}`),
];

test('El aviso de modalidad precede a los filtros en Pregrado, EPE y todas las carreras', async () => {
  for (const route of noticeRoutes) {
    const html = await readFile(new URL(`../dist/${route}/index.html`, import.meta.url), 'utf8');
    const $ = load(html);
    const notice = $('.v-franja-modalidad');
    assert.equal(notice.length, 1, route);
    assert.match(notice.text(), /Verano 2027: clases remotas/, route);
    assert.match(notice.text(), /docente.*actividades presenciales.*Banner/s, route);
    assert.ok(notice.text().trim().split(/\s+/).length <= 24, route + ': aviso breve');
    assert.equal(notice.find('a').attr('href'), upcNotice, route);
    assert.deepEqual($('main').find('.v-franja-modalidad, [data-filtros]').map((_, el) =>
      $(el).is('.v-franja-modalidad') ? 'aviso' : 'filtros').get(), ['aviso', 'filtros'], route);
  }
});

test('Títulos, descripciones y H1 nombran la búsqueda y caben en el resultado de Google', async () => {
  const vistos = new Set();
  for (const route of noticeRoutes) {
    const $ = load(await readFile(new URL(`../dist/${route}/index.html`, import.meta.url), 'utf8'));
    const title = $('title').text(), h1 = $('h1').text(), description = $('meta[name=description]').attr('content');
    const career = data.carreras.find(({slug}) => route.endsWith('/' + slug));
    assert.match(title, /cursos de verano/i, route);
    assert.match(h1, /Cursos de verano.*2027/, route);
    assert.ok(description.length <= 160, `${route}: descripción de ${description.length}`);
    assert.ok(!vistos.has(title), `${route}: título repetido`); vistos.add(title);
    if (career) {
      assert.ok(title.startsWith(career.nombre), route);
      assert.ok(h1.includes(career.nombre), route);
      // Un nombre largo puede pasar de 60 por sí solo; entonces no lleva nada más detrás.
      assert.ok(title.length <= 60 || title === `${career.nombre} UPC: cursos de verano 2027`, `${route}: ${title}`);
    } else assert.ok(title.length <= 60, `${route}: ${title}`);
  }
});
