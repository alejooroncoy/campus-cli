import {test} from 'node:test';import assert from 'node:assert/strict';
import {professorsPage} from '../api/professors.js';import {profileBody,formBody,externalRatingsSection,directoryBody,catalogReviewCard} from '../src/lib/professor-pages.mjs';
const data={professor:{id:468,slug:'juan-carlos-morales-arevalo',name:'Juan Carlos Morales Arevalo',university:'UPC'},courses:[{id:1,name:'Base de Datos',code:'SI400'}],stats:{reviewCount:1,ratingCount:1,averageRating:2},reviews:[{id:1,professor:'Juan Carlos Morales Arevalo',professorSlug:'juan-carlos-morales-arevalo',rating:2,text:'Una experiencia con ejemplos.',course:'Base de Datos',term:'2026-1',createdAt:'2026-10-22',editedAt:null}],nextCursor:null};
const template='<head><title>__CAMPUS_PUBLIC_TITLE__</title><meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"><link rel="canonical" href="__CAMPUS_PUBLIC_CANONICAL__"></head><main>__CAMPUS_PUBLIC_BODY__</main>';
const run=(path,opts={})=>professorsPage(new Request('https://campuscli.com'+path),{fetchData:async(url,options)=>{assert.equal(new URL(url).hostname,'profes.campuscli.com');assert.equal(options.headers.Cookie,undefined);return Response.json(data);},loadTemplate:async()=>template,...opts});
test('profile HTML includes its name, courses, native reviews and canonical slug without client JS',async()=>{
 const response=await run('/profes/upc/juan-carlos-morales-arevalo/');const html=await response.text();assert.equal(response.status,200);
 for(const text of ['Una experiencia con ejemplos.','Base de Datos','<h1>Juan Carlos Morales Arevalo</h1>','BreadcrumbList'])assert.ok(html.includes(text));
 assert.ok(html.includes('href="https://campuscli.com/profes/upc/juan-carlos-morales-arevalo/"'));assert.doesNotMatch(html,/professorId=/);
});
test('legacy IDs redirect once, unknown slugs return real 404, and failed data never becomes a fake empty profile',async()=>{
 const legacy=await run('/profes/resenas/?professorId=468');assert.equal(legacy.status,308);assert.equal(legacy.headers.get('location'),'/profes/upc/juan-carlos-morales-arevalo/');
 const missing=await run('/profes/upc/no-existe/',{fetchData:async()=>Response.json({},{status:404})});assert.equal(missing.status,404);
 assert.equal((await run('/profes/upc/ana-perez/',{fetchData:async()=>{throw new Error('private');}})).status,503);
});
test('dedicated writing page keeps the selected professor, requires explicit confirmation, and only preview mode simulates',async()=>{
 const response=await run('/profes/upc/juan-carlos-morales-arevalo/escribir/');const html=await response.text();assert.ok(html.includes('noindex,follow'));assert.ok(html.includes('data-professor-id="468"'));assert.ok(html.includes('Confirmar y enviar'));assert.doesNotMatch(html,/data-preview="true"/);
 assert.match(formBody(data,{preview:true}),/data-preview="true"/);assert.match(formBody(data,{preview:true}),/no guarda reseñas/);
});
test('student text and metadata cannot inject HTML, including JSON-LD script termination',async()=>{
 const malicious=structuredClone(data);malicious.professor.name='</script><script>alert(1)</script>';malicious.reviews[0].text='<img src=x onerror=alert(1)>';
 const body=profileBody(malicious);assert.doesNotMatch(body,/<img src=x/);assert.match(body,/&lt;img/);
 const response=await run('/profes/upc/juan-carlos-morales-arevalo/',{fetchData:async()=>Response.json(malicious)});assert.doesNotMatch(await response.text(),/<script>alert/);
});

test('community landing also contains native comments and slug links in its first HTML response',async()=>{
 const response=await professorsPage(new Request('https://campuscli.com/profes/resenas/'),{fetchData:async()=>Response.json(data)});
 assert.equal(response.status,200);const html=await response.text();assert.match(html,/Una experiencia con ejemplos\./);assert.match(html,/href="\/profes\/upc\/juan-carlos-morales-arevalo\/"/);
});

test('an unconfirmed historical course is labeled pending without inventing a course',()=>{
 const pending=structuredClone(data);pending.reviews[0].course=null;pending.reviews[0].courseStatus='pending';
 const html=profileBody(pending);assert.match(html,/Curso por confirmar/);assert.ok(html.includes('Una experiencia con ejemplos.'));
});

const external={source:'profematch',sourceLabel:'ProfeMatch',sourceId:'797',sourceUrl:'https://profematchperu.com/u/upc/profesor/797-merwil-luciano-arroyo-flores',score:4.6,scale:5,ratingCount:7,courseLabel:'Cálculo 1',observedAt:'2026-10-22T21:18:55Z',includedInCampusScore:false};
test('external-only profile combines scores on one scale and keeps source links visible',async()=>{
 const empty={...data,stats:{reviewCount:0,ratingCount:0,averageRating:null},reviews:[],externalRatings:[external]};
 const result=await run('/profes/upc/juan-carlos-morales-arevalo/',{fetchData:async()=>Response.json(empty)});const html=await result.text();
 for(const text of ['promedio conjunto de fuentes','9.2/10','1 fuente con puntuaciones','Puntuación media','7 valoraciones','Ver fuente en ProfeMatch','noindex,follow'])assert.ok(html.includes(text),text);
 assert.doesNotMatch(html,/4.6\/5|Puntuaciones en ProfeMatch|AggregateRating/);
});
test('source text cannot inject HTML or unsafe links while all scores share one scale',()=>{
 const body=profileBody({...data,externalRatings:[{...external,courseLabel:'<script>bad</script>'}]});
 assert.match(body,/<strong>2\/10<\/strong>/);assert.match(body,/&lt;script&gt;bad/);assert.doesNotMatch(body,/<script>bad/);
 assert.equal(externalRatingsSection([{...external,sourceUrl:'javascript:alert(1)'}]),'');assert.equal(externalRatingsSection([{...external,score:9}]),'');
});
test('directory shows one public score instead of source-specific rating blocks',()=>{
 const body=directoryBody({query:'',page:1,pages:1,total:1,professors:[{...data.professor,courses:[],publicRatingSourceCount:1,publicAverageRating:9.2}]});
 assert.match(body,/9.2\/10 · 1 fuente/);assert.doesNotMatch(body,/ProfeMatch|MisProfesores|reseña de Campus/);
});

test('sin resultados se puede agregar y reseñar al profesor conservando la consulta y su universidad',()=>{
 for(const university of ['upc','upn','ulima','palermo','ucv']){
  const html=directoryBody({universitySlug:university,query:"José O'Neill & Pérez",page:1,pages:1,total:0,professors:[]});
  assert.match(html,/Agregar profesor y escribir reseña/);
  const href=html.match(/class="button" href="([^\"]+)">Agregar profesor/)[1].replaceAll('&amp;','&');
  const url=new URL(href,'https://campuscli.com');
  assert.equal(url.pathname,'/profes/resena/');assert.equal(url.searchParams.get('q'),"José O'Neill & Pérez");assert.equal(url.searchParams.get('university'),university);
 }
 const unsafe=directoryBody({query:'\"><img src=x onerror=alert(1)>',page:1,pages:1,total:0,professors:[]});
 assert.doesNotMatch(unsafe,/<img src=x/);
});

test('una coincidencia parcial también deja agregar al profesor que falta sin presentar el catálogo como vacío',()=>{
 const html=directoryBody({universitySlug:'upn',query:'Morales',page:1,pages:1,total:1,professors:[{...data.professor,courses:[]}]});
 assert.match(html,/¿Tu profe no está en esta lista\?/);assert.match(html,/Agrégalo y escribe tu reseña\./);
 assert.doesNotMatch(html,/No encontramos profesores con esta búsqueda/);
 assert.doesNotMatch(directoryBody({query:'',page:1,pages:1,total:1,professors:[{...data.professor,courses:[]}]}),/prof-public__add-professor/);
});

test('rewritten canonical URLs resolve without a slash redirect before the renderer',async()=>{
 const response=await run('/api/professors/?route=/profes/upc/juan-carlos-morales-arevalo/');
 assert.equal(response.status,200);assert.match(await response.text(),/<h1>Juan Carlos Morales Arevalo<\/h1>/);
 const form=await run('/api/professors/?route=/profes/upc/juan-carlos-morales-arevalo/escribir/');
 assert.equal(form.status,200);assert.match(await form.text(),/data-review-form-root/);
});

test('catalog opinions appear in the unified feed, keep source links and paginate on the same professor',async()=>{
 const catalog={...data,catalogReviews:{stats:{reviewCount:17,ratingCount:17,averageRating:8.9},sourceUrls:['https://peru.misprofesores.com/profesores/Jonathan-Sueros_18445','javascript:alert(1)'],reviews:[{id:9,text:'Explica <b>bien</b>',rating:10,course:'Matemática discreta',courseStatus:'source_label',date:'2026-01-01'}],nextCursor:9}};
 const ordered={...catalog,externalRatings:[external]};const html=profileBody(ordered);assert.match(html,/id="resenas"/);assert.doesNotMatch(html,/id="resenas-catalogo"|id="puntuaciones"/);assert.equal(catalogReviewCard({rating:6,text:null}),'');for(const text of ['MisProfesores','Fuente: MisProfesores','Explica &lt;b&gt;bien&lt;/b&gt;','?before=9#resenas'])assert.ok(html.includes(text),text);
 assert.doesNotMatch(html,/href="javascript/);assert.match(html,/<strong>2\/10<\/strong>/);
 let before;await run('/profes/upc/juan-carlos-morales-arevalo/?before=9',{fetchData:async url=>{before=new URL(url).searchParams.get('before');return Response.json(catalog);}});assert.equal(before,'9');
 const directory=directoryBody({query:'Jonathan',page:1,pages:1,total:1,professors:[{...data.professor,courses:[],publicRatingSourceCount:3,publicAverageRating:6.7}]});
 assert.match(directory,/6.7\/10 · 3 fuentes/);assert.doesNotMatch(directory,/Campus|MisProfesores|ProfeMatch/);
});

test('con dos perfiles de MisProfesores los enlaces no se repiten en cada tarjeta y el total es el real',()=>{
 const two=['https://peru.misprofesores.com/profesores/Ana-Perez_12','https://peru.misprofesores.com/profesores/Ana_13'];
 const mk=sourceUrls=>profileBody({...data,reviews:[],catalogReviews:{stats:{reviewCount:50,ratingCount:50,averageRating:3.1,commentCount:37},sourceUrls,reviews:[{id:3,text:'Uno',rating:4},{id:2,text:'Dos',rating:6}],nextCursor:2}});
 const html=mk(two),section=html.slice(html.indexOf('data-profile-reviews'));
 assert.equal((html.match(/Ver fuente en MisProfesores/g)||[]).length,2,'solo los dos de arriba');
 assert.equal((section.match(/Ver fuente en MisProfesores/g)||[]).length,0,'ninguno dentro de las tarjetas');
 assert.equal((section.match(/<article data-review-key="MisProfesores:(2|3)"/g)||[]).length,2,'cada tarjeta lleva su identidad estable');assert.match(html,/Mostrando 2 de 37 opiniones/);assert.match(html,/data-reviews-label data-total="37"/);assert.match(html,/<a data-catalog-more [^>]*href="[^"]*\?before=2#resenas"/,'el enlace lleva el gancho del scroll infinito y sigue siendo un enlace normal');
 const one=mk([two[0]]);assert.equal((one.match(/Ver fuente en MisProfesores/g)||[]).length,3,'con un solo perfil, cada tarjeta conserva su enlace');
});

test('profile conversations belong only to Campus reviews and sources remain independent',()=>{
 const html=profileBody({...data,catalogReviews:{stats:{reviewCount:1,ratingCount:1,averageRating:9,commentCount:1},sourceUrls:['https://peru.misprofesores.com/profesores/Ana_12'],reviews:[{id:8,text:'Opinión externa',rating:9}],nextCursor:null}});
 assert.match(html,/id="review-1"/);assert.match(html,/data-review-thread="1"/);
 assert.doesNotMatch(html,/data-review-thread="8"/);assert.equal((html.match(/<h1>/g)||[]).length,1);
 assert.doesNotMatch(html,/<h3><a[^>]*>Juan Carlos/);
 assert.match(html,/class="prof-public__catalog-details"/);
 assert.match(profileBody({...data,catalogBefore:9,catalogReviews:{stats:{reviewCount:1,commentCount:1},sourceUrls:['https://peru.misprofesores.com/profesores/Ana_12'],reviews:[],nextCursor:null}}),/Volver a las opiniones recientes/);
});

test('ProfeMatch comments join the feed with a shared ten-point score and source attribution',()=>{
 const html=profileBody({...data,externalRatings:[{...external,commentsStatus:'available',comments:[{text:'Explica <b>bien</b>',rating:4,dateLabel:'agosto de 2026'}]}]});
 assert.match(html,/Opiniones y puntuaciones/);assert.match(html,/Explica &lt;b&gt;bien&lt;\/b&gt;/);assert.match(html,/<strong>8\/10<\/strong>/);
 assert.match(html,/Fuente: ProfeMatch/);assert.match(html,/Ver fuente en ProfeMatch/);
 assert.equal((html.match(/data-review-thread=/g)||[]).length,1);
 const failed=profileBody({...data,externalRatings:[{...external,commentsStatus:'unavailable',comments:[]}]});
 assert.match(failed,/No pudimos mostrar los comentarios de ProfeMatch/);assert.doesNotMatch(failed,/0 comentarios disponibles/);
});

test('imported replies remain nested under the owning review and share the Campus reply design',()=>{
 const html=profileBody({...data,externalRatings:[{...external,commentsStatus:'available',comments:[{id:'profematch-5-review-9',text:'Reseña principal',rating:4,repliesStatus:'available',replies:[{text:'Respuesta <script>bad</script>',dateLabel:'23 oct. 2026',replies:[{text:'Respuesta anidada',replies:[]}]}]},{id:'profematch-5-review-10',text:'Otra reseña',rating:2,repliesStatus:'unavailable',replies:[]}]}]});
 assert.match(html,/id="profematch-5-review-9"/);
 assert.equal((html.match(/class="prof-public__reply"/g)||[]).length,2);
 assert.match(html,/Respuesta &lt;script&gt;bad&lt;\/script&gt;/);
 assert.match(html,/Las respuestas no están disponibles/);
 // ProfeMatch ya no recibe respuestas: se conserva el enlace a la fuente, no la acción de responder.
 assert.doesNotMatch(html,/Responder en ProfeMatch/);
 assert.match(html,/Ver fuente en ProfeMatch/);
 assert.equal((html.match(/data-review-thread=/g)||[]).length,1);
 assert.ok(html.indexOf('Respuesta anidada')<html.indexOf('id="profematch-5-review-10"'));
});

test('published ProfeMatch snapshot remains readable during rollout; live empty threads are authoritative',async()=>{
 const {withProfeMatchSnapshots}=await import('../src/lib/professor-pages.mjs');
 const corpus=(await import('../src/data/profematch-excerpts.json',{with:{type:'json'}})).default;
 const snapshot=corpus.profiles[0],professor={id:snapshot.professorId,slug:snapshot.professorSlug};
 const source={source:'profematch',sourceId:snapshot.sourceId,sourceUrl:snapshot.sourceUrl,courseLabel:snapshot.courseLabel};
 assert.equal(withProfeMatchSnapshots([source],professor)[0].commentsStatus,'snapshot');
 assert.equal(withProfeMatchSnapshots([{...source,commentsStatus:'unavailable',comments:[]}],professor)[0].comments.length,snapshot.comments.length);
 assert.deepEqual(withProfeMatchSnapshots([{...source,commentsStatus:'available',comments:[]}],professor)[0].comments,[]);
 assert.equal(withProfeMatchSnapshots([source],{...professor,id:-1})[0].comments,undefined);
});

test('Banner assignments appear in initial profile HTML by cycle even without catalog courses or reviews',async()=>{
 const profile={...data,courses:[],reviews:[],stats:{reviewCount:0,ratingCount:0,averageRating:null},bannerCourses:[
  {term:'202610',code:'1ADE0158',name:'Razonamiento e Investigación Jurídica',sectionCount:2,source:'banner'},
  {term:'202620',code:'1ADE0158',name:'Razonamiento e Investigación Jurídica',sectionCount:1,source:'banner'},
 ]};
 const response=await run('/profes/upc/juan-carlos-morales-arevalo/',{fetchData:async()=>Response.json(profile)});
 const html=await response.text();assert.equal(response.status,200);
 for(const value of ['Cursos','Ciclo 2026-2','Ciclo 2026-1','1ADE0158','Razonamiento e Investigación Jurídica'])assert.ok(html.includes(value),value);
 assert.doesNotMatch(html,/\b\d+ secci[oó]n(?:es)?\b/);
 assert.ok(html.indexOf('Ciclo 2026-2')<html.indexOf('Ciclo 2026-1'));
 assert.equal((html.match(/id="cursos"/g)||[]).length,1);
 assert.doesNotMatch(html,/Aún no tenemos cursos asociados/);
});

test('Banner absence is distinct from unavailable data and never invents a current teaching assignment',()=>{
 const empty=profileBody({...data,bannerCourses:[]});
 assert.match(empty,/Otros cursos asociados/);
 assert.doesNotMatch(empty,/Ciclo 2026-2/);
 assert.doesNotMatch(profileBody({...data,bannerCourses:undefined}),/Las asignaciones de Banner no están disponibles/);
});

test('Banner course names, codes and unfamiliar cycle labels cannot inject markup',async()=>{
 const {bannerCoursesSection,bannerTermLabel}=await import('../src/lib/professor-pages.mjs');
 const html=bannerCoursesSection([{term:'<img src=x>',name:'<script>alert(1)</script>',code:'<svg onload=alert(1)>',sectionCount:1}]);
 assert.doesNotMatch(html,/<script>|<img src=x>|<svg onload/);
 assert.match(html,/&lt;script&gt;/);assert.equal(bannerTermLabel('202630'),'202630');
});

test('archived syllabus courses appear with their original codes, cycles and sources before any reviews',()=>{
 const html=profileBody({...data,courses:[{id:1,name:'Externado de Cirugía',code:'ME213'}],reviews:[],bannerCourses:[],teachingCourses:[
  {source:'upc_syllabus',term:'202301',code:'ME213',name:'Externado de Cirugía',sourceUrl:'https://repositorioacademico.upc.edu.pe/handle/10757/680050',documentUrl:'https://repositorioacademico.upc.edu.pe/server/api/core/bitstreams/f8fadfa7-de52-54d2-84bd-960c88e7337c/content'},
  {source:'upc_syllabus',term:'201502',code:'ME78',name:'Cirugía (20 Semanas)',sourceUrl:'https://repositorioacademico.upc.edu.pe/handle/10757/626870'},
 ]});
 for(const value of ['ME213','ME78','Ciclo 2023-1','Ciclo 2015-2','Fuente:','Sílabo UPC','PDF original','data-source-term="202301"'])assert.ok(html.includes(value),value);
 assert.doesNotMatch(html,/Ciclo 2026|Aún no hay cursos|Otros cursos asociados|\b\d+ secciones?\b/);
 assert.ok(html.indexOf('Ciclo 2023-1')<html.indexOf('Ciclo 2015-2'));
});

test('Banner EPE and syllabus periods remain distinct and source URLs are restricted',async()=>{
 const {bannerCoursesSection}=await import('../src/lib/professor-pages.mjs');
 const courses=[
  {source:'banner',term:'202615',code:'1FCE0101',name:'Matemática',sourceUrl:'javascript:alert(1)'},
  {source:'upc_syllabus',term:'202601',code:'ME213',name:'Cirugía',sourceUrl:'https://repositorioacademico.upc.edu.pe.evil.test/handle/10757/123',documentUrl:'javascript:alert(2)'},
 ];
 const html=bannerCoursesSection([...courses,courses[0]]);
 assert.equal((html.match(/data-teaching-source=/g)||[]).length,2);
 assert.equal((html.match(/<h3>.*Ciclo 2026-1<\/h3>/g)||[]).length,1);
 assert.match(html,/1FCE0101 · Ciclo 2026-1 · EPE-WS/);
 assert.match(html,/ME213 · Ciclo 2026-1/);
 assert.doesNotMatch(html,/javascript:|evil\.test|Ciclo 202615|Ciclo 202601/);
});

test('sin código (EDGE0000), dos cursos del mismo periodo se distinguen por el nombre',async()=>{
 const {bannerCoursesSection}=await import('../src/lib/professor-pages.mjs');
 const url='https://banner.upc.edu.pe/StudentRegistrationSsb/ssb/classSearch/classSearch';
 const html=bannerCoursesSection([{source:'banner',term:'202690',code:null,name:'Train the trainers',sourceUrl:url},{source:'banner',term:'202690',code:null,name:'TRAIN THE TRAINERS NIVEL I',sourceUrl:url},{source:'banner',term:'202690',code:null,name:'Train the trainers',sourceUrl:url}]);
 assert.equal((html.match(/data-teaching-source=/g)||[]).length,2);
});

test('un instructor clínico sin cursos dice que no da clases, en vez de que faltan cursos',async()=>{
 const {bannerCoursesSection}=await import('../src/lib/professor-pages.mjs');
 const html=bannerCoursesSection([],[],'clinical_instructor');
 assert.match(html,/No da clases, pero es instructor clínico de Medicina/);
 assert.doesNotMatch(html,/Aún no hay cursos/);
 assert.match(bannerCoursesSection([],[]),/Aún no hay cursos asociados/);
 assert.doesNotMatch(bannerCoursesSection([{source:'banner',term:'202610',code:'1AME0001',name:'Anatomía'}],[],'clinical_instructor'),/instructor clínico/);
});

test('sin cursos publicados, la nota revisada dice qué enseña y se escapa',async()=>{
 const {bannerCoursesSection}=await import('../src/lib/professor-pages.mjs');
 const html=bannerCoursesSection([],[],null,'Enseña violonchelo en la carrera de Música. <b>x</b>');
 assert.match(html,/Enseña violonchelo en la carrera de Música\./);
 assert.doesNotMatch(html,/<b>x<\/b>|Aún no hay cursos/);
 assert.match(bannerCoursesSection([],[],null,'   '),/Aún no hay cursos asociados/);
 assert.doesNotMatch(bannerCoursesSection([{source:'banner',term:'202610',code:'1AMS0197',name:'Taller de Instrumento I'}],[],null,'Enseña violonchelo'),/Enseña violonchelo/);
});

test('con varios programas la ficha muestra pestañas, y todo el texto sigue en el HTML',async()=>{
 const {bannerCoursesSection,teachingPrograms}=await import('../src/lib/professor-pages.mjs');
 const courses=[
  {source:'banner',term:'202620',code:'1ASI0771',name:'Diseño y Patrones de Software'},
  {source:'banner',term:'202615',code:'1FCE0101',name:'Matemática para Ejecutivos'},
  {source:'banner',term:'202690',code:'2PMK1423',name:'Ejecución Estratégica en la Dirección de Ventas'},
 ];
 const html=bannerCoursesSection(courses);
 assert.match(html,/data-program-tabs/);
 assert.equal((html.match(/type="radio"/g)||[]).length,3);
 assert.equal((html.match(/class="prof-public__tab-panel"/g)||[]).length,3);
 // El programa más reciente va primero y queda marcado.
 assert.deepEqual(teachingPrograms(courses),['Pregrado','Postgrado','EPE']);
 assert.match(html,/id="program-tab-0" checked/);
 // Las pestañas ocultas no quitan contenido del HTML: eso es lo que indexan los buscadores.
 for(const value of ['Diseño y Patrones de Software','Matemática para Ejecutivos','Ejecución Estratégica','1FCE0101','2PMK1423','Ciclo 2026 Postgrado'])assert.ok(html.includes(value),value);
 assert.match(html,/data-program="Postgrado"/);assert.match(html,/data-program="EPE"/);
});

test('las pestañas cuentan el ciclo más reciente y quien solo figura en un examen no cuenta como dictado',async()=>{
 const {bannerCoursesSection}=await import('../src/lib/professor-pages.mjs');
 const courses=[
  {source:'banner',term:'202620',code:'A1',name:'Curso A',role:'principal'},
  {source:'banner',term:'202620',code:'A2',name:'Programación Orientada a Objetos',role:'puntual'},
  {source:'banner',term:'202620',code:'A3',name:'Curso C',role:'secundario'},
  {source:'banner',term:'202620',code:'A6',name:'Curso F'},
  {source:'banner',term:'202610',code:'A4',name:'Curso D'},
  {source:'banner',term:'202510',code:'A5',name:'Curso E'},
  {source:'banner',term:'202690',code:'2PMK1',name:'Curso Posgrado'},
 ];
 const html=bannerCoursesSection(courses);
 assert.match(html,/Pregrado <span>2 en 2026-2<\/span>/);
 assert.match(html,/Postgrado <span>1<\/span>/);
 // Los cursos con rol aparte van plegados con su explicación, siguen en el HTML y no en la lista principal.
 assert.match(html,/Otras participaciones en Banner \(2\)/);
 assert.equal((html.match(/prof-public__course-role/g)||[]).length,2);
 assert.match(html,/solo la lista en reuniones de un día[^<]*No confirma que dicte el curso/);
 assert.match(html,/docente secundaria\. No confirma/);
 const main=html.slice(html.indexOf('Ciclo 2026-2</h3>'),html.indexOf('prof-public__other-roles'));
 assert.ok(main.includes('Curso A')&&main.includes('Curso F')&&!main.includes('Programación Orientada a Objetos'));
});

test('con un solo programa no hay pestañas',async()=>{
 const {bannerCoursesSection}=await import('../src/lib/professor-pages.mjs');
 const html=bannerCoursesSection([{source:'banner',term:'202620',code:'1ASI0771',name:'Diseño y Patrones de Software'}]);
 assert.doesNotMatch(html,/data-program-tabs|type="radio"/);
 assert.ok(html.includes('Diseño y Patrones de Software'));
});

test('el código decide el programa: 1F es EPE y 2x es Postgrado, aunque el ciclo diga otra cosa',async()=>{
 const {bannerCoursesSection}=await import('../src/lib/professor-pages.mjs');
 const html=bannerCoursesSection([
  {source:'banner',term:'202610',code:'1FAP0122',name:'Organización y Dirección'},
  {source:'banner',term:'202610',code:'2PAD1825',name:'Gerencia de Proyectos de Inversión en Salud'},
 ]);
 assert.match(html,/data-program="EPE"[^]*1FAP0122/);
 assert.match(html,/data-program="Postgrado"[^]*2PAD1825/);
});

test('los ciclos antiguos y los cursos que sobran quedan plegados, no omitidos',async()=>{
 const {bannerCoursesSection}=await import('../src/lib/professor-pages.mjs');
 const terms=['202620','202610','202520','202510'];
 const courses=terms.flatMap(term=>Array.from({length:8},(_,i)=>({source:'banner',term,code:`1ASI0${i}${term.slice(2,4)}`,name:`Curso ${i} ${term}`})));
 const html=bannerCoursesSection(courses);
 assert.match(html,/Ciclos anteriores \(2\)/);
 assert.match(html,/Ver 2 cursos más/);
 for(const term of terms)assert.ok(html.includes(`Curso 7 ${term}`),term);
 assert.ok(html.indexOf('Ciclo 2026-2')<html.indexOf('Ciclo 2026-1'));
 assert.ok(html.indexOf('Ciclos anteriores')>html.indexOf('Ciclo 2026-1'));
});

test('la cabecera muestra los programas en los que enseña',()=>{
 const html=profileBody({...data,courses:[],reviews:[],bannerCourses:[],teachingCourses:[
  {source:'banner',term:'202690',code:'2PMK1423',name:'Ejecución Estratégica'},
  {source:'banner',term:'202615',code:'1FCE0101',name:'Matemática'},
 ]});
 assert.match(html,/<ul class="prof-public__programs"[^>]*><li>Postgrado<\/li><li>EPE<\/li><\/ul>/);
 const sinCursos=profileBody({...data,courses:[],reviews:[],bannerCourses:[],teachingCourses:[]});
 assert.doesNotMatch(sinCursos,/prof-public__programs/);
});

test('los ciclos de Postgrado ocultos de Banner tienen etiqueta y la oferta 2027 es próxima',async()=>{
 const {bannerCoursesSection}=await import('../src/lib/professor-pages.mjs');
 const html=bannerCoursesSection([
  {source:'banner',term:'202590',code:'2PAD1825',name:'Gerencia'},
  {source:'banner',term:'202790',code:'2PAD1830',name:'Dirección',status:'upcoming'},
 ]);
 assert.match(html,/Ciclo 2025 Postgrado/);assert.match(html,/Oferta próxima/);
 assert.doesNotMatch(html,/Ciclo 202590|Ciclo 202790/);
});

test('solo se indexan las fichas con comentarios reales de cualquier fuente',async()=>{
 const {isIndexableProfile,substantiveCommentCount,INDEXABLE_MIN_COMMENTS}=await import('../src/lib/professor-pages.mjs');
 const largo='Explica con ejemplos claros y responde todas las dudas.';
 const catalog=(n,text=largo)=>({stats:{reviewCount:n,commentCount:n,ratingCount:n,averageRating:7},sourceUrls:[],reviews:Array.from({length:n},(_,i)=>({id:i+1,rating:7,text,date:'2024-05-01'}))});
 const base={...data,reviews:[],externalRatings:[],catalogReviews:null};
 assert.equal(INDEXABLE_MIN_COMMENTS,2);
 assert.equal(isIndexableProfile(base),false,'sin comentarios');
 assert.equal(isIndexableProfile({...base,catalogReviews:catalog(1)}),false,'un solo comentario no alcanza');
 assert.equal(isIndexableProfile({...base,catalogReviews:catalog(2)}),true,'dos comentarios de MisProfesores');
 assert.equal(isIndexableProfile({...base,catalogReviews:catalog(5,'Buen profe')}),false,'comentarios demasiado cortos');
 assert.equal(substantiveCommentCount({...base,catalogReviews:{...catalog(1),stats:{reviewCount:9,commentCount:0,ratingCount:9,averageRating:7},reviews:[]}}),0,'puntuaciones sin texto no cuentan');
 const campus={...base,reviews:[{id:1,rating:8,text:largo,createdAt:'2026-01-10T00:00:00Z'}],catalogReviews:catalog(1)};
 assert.equal(isIndexableProfile(campus),true,'Campus y MisProfesores se suman');
});

test('el sitemap suma las fuentes y no lista fichas que la propia ficha dejaría en noindex',async()=>{
 const {indexableProfessors}=await import('../api/professors.js');
 const rows=[
  {slug:'dos-comentarios',comments:2,profematch:false},
  {slug:'uno-solo',comments:1,profematch:false},
  {slug:'suma-fuentes',comments:1,profematch:true},
  {slug:'profematch-sin-vinculo',comments:1,profematch:false},
  {slug:'Slug Inválido',comments:9,profematch:false},
 ];
 const counts=new Map([['suma-fuentes',1],['profematch-sin-vinculo',5]]);
 assert.deepEqual(indexableProfessors(rows,{counts}).map(p=>p.slug),['dos-comentarios','suma-fuentes']);
 assert.deepEqual(indexableProfessors(rows,{counts,minComments:1}).map(p=>p.slug),['dos-comentarios','uno-solo','suma-fuentes','profematch-sin-vinculo']);
});

test('una fuente de ProfeMatch ya sincronizada cuenta lo guardado, aunque el snapshot tenga más',async()=>{
 const {indexableProfessors}=await import('../api/professors.js');
 const sourceCounts=new Map([['vacia-en-vivo|17',5],['sin-sincronizar|30',2]]);
 const rows=[
  {slug:'vacia-en-vivo',comments:0,profematch:true,profematch_sources:[{sourceId:'17',synced:true,comments:0}]},
  {slug:'sin-sincronizar',comments:0,profematch:true,profematch_sources:[{sourceId:'30',synced:false,comments:0}]},
  {slug:'en-vivo-suficiente',comments:1,profematch:true,profematch_sources:[{sourceId:'9',synced:true,comments:1}]},
 ];
 assert.deepEqual(indexableProfessors(rows,{counts:new Map([['vacia-en-vivo',5]]),sourceCounts}).map(p=>p.slug),['sin-sincronizar','en-vivo-suficiente']);
});

test('la ficha sale con noindex o index según sus comentarios, y el sitemap lista solo las indexables',async()=>{
 const {professorsPage}=await import('../api/professors.js');
 const template='<title>__CAMPUS_PUBLIC_TITLE__</title><meta name="description" content="__CAMPUS_PUBLIC_DESCRIPTION__"><link rel="canonical" href="__CAMPUS_PUBLIC_CANONICAL__"><meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"><body>__CAMPUS_PUBLIC_BODY__</body></head>';
 const texto='Explica con ejemplos claros y responde todas las dudas.';
 const profile=(n)=>({professor:{id:7,slug:'ana-prueba',name:'Ana Prueba'},courses:[],reviews:[],stats:{reviewCount:0,professorCount:0,ratingCount:0,averageRating:null},externalRatings:[],teachingCourses:[],bannerCourses:[],
  catalogReviews:{stats:{reviewCount:n,commentCount:n,ratingCount:n,averageRating:7},sourceUrls:[],reviews:Array.from({length:n},(_,i)=>({id:i+1,rating:7,text:texto,date:'2024-05-01'}))}});
 const render=async n=>(await professorsPage(new Request('https://campuscli.com/profes/upc/ana-prueba/'),{loadTemplate:async()=>template,fetchData:async()=>Response.json(profile(n))})).text();
 assert.match(await render(0),/content="noindex,follow"/);
 assert.match(await render(1),/content="noindex,follow"/);
 assert.match(await render(2),/content="index,follow,max-image-preview/);
 const sitemap=await(await professorsPage(new Request('https://campuscli.com/profes/sitemap.xml'),{fetchData:async()=>Response.json({professors:[{slug:'ana-prueba',comments:3,profematch:false,modified:'2026-10-01'},{slug:'sin-comentarios',comments:1,profematch:false}]})})).text();
 assert.ok(sitemap.includes('/profes/upc/ana-prueba/'));assert.ok(!sitemap.includes('sin-comentarios'));
 assert.ok(sitemap.includes('<lastmod>2026-10-01</lastmod>'));
});

test('el título y la descripción llevan los datos reales de la ficha y caben en el resultado de Google',async()=>{
 const {profileSEO}=await import('../src/lib/professor-pages.mjs');
 const texto='Explica con ejemplos claros y responde todas las dudas.';
 const catalog={stats:{reviewCount:11,commentCount:3,ratingCount:11,averageRating:7.1},sourceUrls:[],reviews:Array.from({length:3},(_,i)=>({id:i+1,rating:7,text:texto,date:'2024-05-01'}))};
 const rica=profileSEO({...data,stats:{reviewCount:0,ratingCount:0,averageRating:null},professor:{id:1,slug:'ernesto-ocampo-tello',name:'Ernesto Ocampo Tello'},courses:[],reviews:[],externalRatings:[],catalogReviews:catalog,
  teachingCourses:[{source:'banner',term:'202620',code:'1ASI0771',name:'Diseño y Patrones'},{source:'banner',term:'202615',code:'1FCE0101',name:'Matemática'},{source:'banner',term:'202690',code:'2PMK1423',name:'Dirección de Ventas'}]});
 assert.equal(rica.title,'Ernesto Ocampo Tello (UPC): 7.1/10 · 3 opiniones | Campus');
 assert.match(rica.description,/^Ernesto Ocampo Tello, docente de UPC en Pregrado, Postgrado y EPE\. Nota 7\.1\/10 según 3 opiniones\. 3 cursos con código y ciclo\./);
 assert.ok(rica.title.length<=70);assert.ok(rica.description.length<=160);
 const vacia=profileSEO({...data,stats:{reviewCount:0,ratingCount:0,averageRating:null},professor:{id:2,slug:'sin-datos',name:'Sin Datos Aún'},courses:[],reviews:[],externalRatings:[],catalogReviews:null,teachingCourses:[]});
 assert.equal(vacia.title,'Sin Datos Aún (UPC): reseñas y cursos | Campus');
 assert.doesNotMatch(vacia.description,/undefined|NaN|null/);
 const larga=profileSEO({...data,stats:{reviewCount:0,ratingCount:0,averageRating:null},professor:{id:3,slug:'x',name:'Pedro Antonio de los Santos Ramírez de Arellano Villanueva'},courses:[],reviews:[],externalRatings:[],catalogReviews:catalog,teachingCourses:[]});
 assert.ok(larga.title.length<=70,larga.title);assert.ok(larga.description.length<=160);
 assert.ok(!larga.description.endsWith('…'),'la descripción no se corta a la mitad');
});

test('la ficha indexable lleva ProfilePage y la que no, solo migas de pan',async()=>{
 const {professorsPage}=await import('../api/professors.js');
 const template='<title>__CAMPUS_PUBLIC_TITLE__</title><meta name="description" content="__CAMPUS_PUBLIC_DESCRIPTION__"><link rel="canonical" href="__CAMPUS_PUBLIC_CANONICAL__"><meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"><body>__CAMPUS_PUBLIC_BODY__</body></head>';
 const texto='Explica con ejemplos claros y responde todas las dudas.';
 const profile=n=>({professor:{id:7,slug:'ana-prueba',name:'Ana Prueba'},courses:[],reviews:[],stats:{reviewCount:0,professorCount:0,ratingCount:0,averageRating:null},externalRatings:[],teachingCourses:[],bannerCourses:[],catalogReviews:{stats:{reviewCount:n,commentCount:n,ratingCount:n,averageRating:7},sourceUrls:[],reviews:Array.from({length:n},(_,i)=>({id:i+1,rating:7,text:texto,date:'2024-05-01'}))}});
 const render=async n=>(await professorsPage(new Request('https://campuscli.com/profes/upc/ana-prueba/'),{loadTemplate:async()=>template,fetchData:async()=>Response.json(profile(n))})).text();
 const con=await render(3),sin=await render(0);
 assert.match(con,/"@type":"ProfilePage"/);assert.match(con,/"@type":"BreadcrumbList"/);
 assert.doesNotMatch(sin,/ProfilePage/);assert.match(sin,/BreadcrumbList/);
 assert.doesNotMatch(con,/AggregateRating|"@type":"Review"/);
 assert.match(con,/<title>Ana Prueba \(UPC\): 7\/10 · 3 opiniones \| Campus<\/title>/);
});

test('profile closes its reviews with a Blackboard CTA where Campus reads Blackboard, and only on the profile page',()=>{
 const body=profileBody(data);
 assert.match(body,/data-pass-cta/);assert.match(body,/¿No quieres jalar este curso\?/);
 assert.equal(body.match(/href="\/blackboard-upc\/"/g)?.length,1);assert.match(body,/Conectar mi Blackboard/);
 assert.ok(body.indexOf('data-pass-cta')>body.indexOf('id="resenas"'),'CTA must come after the reviews');
 assert.doesNotMatch(body.match(/data-pass-cta[\s\S]*?<\/aside>/)[0],/ - |—/,'no dash separators in copy');
 for(const slug of ['upn','ulima','palermo','ucv']){const other=profileBody({...data,universitySlug:slug});assert.match(other,/data-pass-cta/);assert.match(other.match(/data-pass-cta[\s\S]*?<\/aside>/)[0],/href="\/app\/"/);assert.doesNotMatch(other,/\/blackboard-upc\//);}
 for(const other of [formBody(data),directoryBody({professors:[],query:'',total:0,page:1,pages:1})]){assert.doesNotMatch(other,/data-pass-cta|\/blackboard-upc\//);}
});
test('profile invites visitors to ask Campus with ready questions and to connect their AI, only on the profile page',()=>{
 const body=profileBody(data);
 assert.equal(body.match(/href="\/app\/asistente\/\?pregunta=/g)?.length,3);assert.match(body,/¿Vas a llevar un curso con Juan Carlos Morales Arevalo\?/);
 assert.equal(body.match(/href="\/app\/copilot\/"/g)?.length,1);assert.match(body,/Conecta Campus a tu IA/);
 assert.match(body,/class="button prof-public__button-secondary"[^>]*>[^<]*<svg[\s\S]*?Escribir una reseña/,'review button stays secondary');
 assert.ok(body.indexOf('prof-public__ask')<body.indexOf('prof-public__columns'),'CTA must appear above the reviews');
 assert.doesNotMatch(body.match(/prof-public__ask[\s\S]*?<\/aside>/)[0],/ - |—/,'no dash separators in copy');
 for(const other of [formBody(data),directoryBody({professors:[],query:'',total:0,page:1,pages:1})]){assert.doesNotMatch(other,/\/app\/copilot\/|\/app\/asistente\/|prof-public__ask/);}
});


test('fichas de otras universidades: ruta, canonical, títulos, migas y worksFor con la universidad de la ruta',async()=>{
 const urls=[];
 const upn={...structuredClone(data),university:'UPN',universitySlug:'upn'};
 const fetchData=async url=>{urls.push(new URL(url));return Response.json(upn);};
 const response=await run('/profes/upn/juan-carlos-morales-arevalo/',{fetchData});const html=await response.text();
 assert.equal(response.status,200);
 assert.equal(urls[0].searchParams.get('university'),'upn');assert.equal(urls[0].searchParams.get('slug'),'juan-carlos-morales-arevalo');
 assert.ok(html.includes('href="https://campuscli.com/profes/upn/juan-carlos-morales-arevalo/"'));
 assert.match(html,/<title>Juan Carlos Morales Arevalo \(UPN\)/);
 assert.match(html,/"name":"Profesores UPN","item":"https:\/\/campuscli.com\/profes\/upn\/"/);
 assert.match(html,/Profesor · UPN/);assert.match(html,/data-university="upn"/);
 assert.match(html,/href="\/profes\/upn\/juan-carlos-morales-arevalo\/escribir\/"/);
 assert.doesNotMatch(html,/\/profes\/upc\//);
 const form=await (await run('/profes/upn/juan-carlos-morales-arevalo/escribir/',{fetchData})).text();
 assert.match(form,/data-university="upn"/);assert.match(form,/Profesor elegido · UPN/);assert.match(form,/href="\/profes\/upn\/">Cambiar/);
 // La UPC no envía el parámetro: su URL al backend no cambia.
 urls.length=0;await run('/profes/upc/juan-carlos-morales-arevalo/',{fetchData:async url=>{urls.push(new URL(url));return Response.json(data);}});
 assert.equal(urls[0].searchParams.has('university'),false);
});

test('worksFor usa el nombre oficial de cada universidad',async()=>{
 const texto='Explica con ejemplos claros y responde todas las dudas.';
 const profile=slug=>({university:'x',universitySlug:slug,professor:{id:7,slug:'ana-prueba',name:'Ana Prueba'},courses:[],reviews:[],stats:{reviewCount:0,ratingCount:0,averageRating:null},externalRatings:[],teachingCourses:[],bannerCourses:[],catalogReviews:{stats:{reviewCount:3,commentCount:3,ratingCount:3,averageRating:7},sourceUrls:[],reviews:Array.from({length:3},(_,i)=>({id:i+1,rating:7,text:texto,date:'2024-05-01'}))}});
 for(const [slug,name] of [['upc','Universidad Peruana de Ciencias Aplicadas (UPC)'],['ulima','Universidad de Lima'],['palermo','Universidad de Palermo'],['ucv','Universidad César Vallejo (UCV)']]){
  const html=await (await run(`/profes/${slug}/ana-prueba/`,{fetchData:async()=>Response.json(profile(slug))})).text();
  assert.ok(html.includes(`"worksFor":{"@type":"CollegeOrUniversity","name":"${name}"}`),slug);
 }
});

test('una universidad fuera de la lista es 404 y una respuesta de otra universidad nunca se publica',async()=>{
 let calls=0;
 assert.equal((await run('/profes/pucp/ana-prueba/',{fetchData:async()=>{calls++;return Response.json(data);}})).status,404);
 assert.equal((await run('/profes/pucp/',{fetchData:async()=>{calls++;return Response.json(data);}})).status,404);
 assert.equal(calls,0);
 // Un backend anterior ignora `university` y responde la UPC sin universitySlug: no se muestra bajo /profes/ulima/.
 const old=await run('/profes/ulima/juan-carlos-morales-arevalo/');assert.equal(old.status,503);assert.equal(old.headers.get('x-robots-tag'),'noindex');
 const mismatch=await run('/profes/ulima/juan-carlos-morales-arevalo/',{fetchData:async()=>Response.json({...data,universitySlug:'upc'})});assert.equal(mismatch.status,503);
 const legacy=await run('/profes/resenas/?professorId=468',{fetchData:async()=>Response.json({...data,universitySlug:'upn'})});assert.equal(legacy.status,503,'el enlace antiguo de la UPC no redirige a otra universidad');
});

test('ProfeMatch, Recomienda Profe y Banner solo se aplican a fichas de la UPC, aunque el slug coincida',async()=>{
 const {profileSEO}=await import('../src/lib/professor-pages.mjs');
 // Este id y slug tienen reseñas en el snapshot de Recomienda Profe (UPC).
 const base={professor:{id:40472,slug:'abraham-sopla-maslucan',name:'Abraham Sopla Maslucan'},courses:[],reviews:[],stats:{reviewCount:0,ratingCount:0,averageRating:null},catalogReviews:null,
  externalRatings:[{source:'profematch',sourceId:'1',sourceUrl:'https://profematchperu.com/u/upc/profesor/1-abraham-sopla',score:4,scale:5,ratingCount:3,observedAt:'2026-10-01T00:00:00Z',courseLabel:'Curso',commentsStatus:'available',comments:[{id:'profematch-1-review-1',text:'Comentario de ProfeMatch con suficiente detalle.',rating:4}]}],
  teachingCourses:[{source:'banner',term:'202620',code:'1ASI0771',name:'Diseño y Patrones'}]};
 const upc=profileBody(base),ulima=profileBody({...base,universitySlug:'ulima'});
 assert.match(upc,/Recomienda Profe/);assert.match(upc,/ProfeMatch/);assert.match(upc,/Ciclo 2026-2/);
 assert.doesNotMatch(ulima,/Recomienda Profe|ProfeMatch|profematchperu|Ciclo 2026-2|1ASI0771/);
 assert.match(ulima,/Reunimos comentarios de Campus y MisProfesores/);
 const seo=profileSEO({...base,universitySlug:'ulima'});assert.match(seo.title,/\(Ulima\): reseñas y cursos/);assert.doesNotMatch(seo.description,/con código y ciclo/);
});

test('MisProfesores se valida con el sitio de cada universidad: Palermo en Argentina',()=>{
 const review={id:1,rating:8,text:'Explica con ejemplos claros y responde todas las dudas.',date:'2024-05-01'};
 const catalog=url=>({stats:{reviewCount:1,commentCount:1,ratingCount:1,averageRating:8},sourceUrls:[url],reviews:[review]});
 const ar='https://argentina.misprofesores.com/profesores/Ana-Prueba_123',pe='https://peru.misprofesores.com/profesores/Ana-Prueba_123';
 const body=(slug,url)=>profileBody({...data,universitySlug:slug,reviews:[],catalogReviews:catalog(url)});
 assert.ok(body('palermo',ar).includes(`href="${ar}"`));assert.ok(!body('palermo',pe).includes(`href="${pe}"`));
 assert.ok(body('upc',pe).includes(`href="${pe}"`));assert.ok(!body('upc',ar).includes(`href="${ar}"`));
});

test('el directorio de cada universidad tiene su búsqueda, sus enlaces y el selector de universidades',async()=>{
 const urls=[];
 const directory={university:'Ulima',universitySlug:'ulima',query:'',page:2,pages:3,total:41,professors:[{...data.professor,courses:[],publicRatingSourceCount:0}]};
 const response=await run('/profes/ulima/?page=2',{fetchData:async url=>{urls.push(new URL(url));return Response.json(directory);}});const html=await response.text();
 assert.equal(response.status,200);assert.equal(urls[0].searchParams.get('university'),'ulima');
 assert.match(html,/<title>Profesores Ulima: cursos y reseñas de estudiantes \| Campus<\/title>/);
 assert.ok(html.includes('href="https://campuscli.com/profes/ulima/?page=2"'));
 assert.match(html,/<h1>Encuentra a tu profesor Ulima<\/h1>/);assert.match(html,/action="\/profes\/ulima\/"/);
 assert.match(html,/href="\/profes\/ulima\/juan-carlos-morales-arevalo\/"/);assert.match(html,/href="\/profes\/ulima\/\?page=3"/);
 assert.match(html,/<span aria-current="page">Ulima<\/span>/);
 for(const slug of ['upc','upn','palermo','ucv'])assert.match(html,new RegExp(`href="/profes/${slug}/"`));
 const upc=await (await run('/profes/upc/',{fetchData:async()=>Response.json({query:'',page:1,pages:1,total:1,professors:[]})})).text();
 assert.match(upc,/<title>Profesores UPC: cursos y reseñas de estudiantes \| Campus<\/title>/);assert.ok(upc.includes('href="https://campuscli.com/profes/upc/"'));assert.match(upc,/<h1>Profesores UPC: opiniones y cursos<\/h1>/);
});

test('el sitemap junta las cinco universidades; la UPC es obligatoria y las demás se omiten si fallan',async()=>{
 const texto={comments:3,profematch:false,modified:'2026-10-01'};
 const responses={upc:{professors:[{slug:'ana-prueba',...texto}]},upn:{university:'UPN',universitySlug:'upn',professors:[{slug:'luis-norte',...texto}]},
  ulima:{university:'Ulima',universitySlug:'ulima',professors:[]},palermo:null,
  // Backend anterior: sin universitySlug devuelve la UPC; no se publica bajo /profes/ucv/.
  ucv:{professors:[{slug:'ana-prueba',...texto}]}};
 const seen=[];
 const fetchData=async url=>{const u=new URL(url);assert.equal(u.searchParams.get('view'),'sitemap');const slug=u.searchParams.get('university')??'upc';seen.push(slug);const body=responses[slug];return body?Response.json(body):Response.json({error:'x'},{status:503});};
 const xml=await (await professorsPage(new Request('https://campuscli.com/profes/sitemap.xml'),{fetchData})).text();
 assert.deepEqual(seen.sort(),['palermo','ucv','ulima','upc','upn']);
 assert.ok(xml.includes('<loc>https://campuscli.com/profes/upc/</loc>'));assert.ok(xml.includes('/profes/upc/ana-prueba/'));
 assert.ok(xml.includes('<loc>https://campuscli.com/profes/upn/</loc>'));assert.ok(xml.includes('/profes/upn/luis-norte/'));
 assert.ok(!xml.includes('/profes/ulima/'),'un directorio sin fichas indexables no entra');
 assert.ok(!xml.includes('/profes/palermo/'));assert.ok(!xml.includes('/profes/ucv/'));
 // Un profe de otra universidad con el slug de un snapshot de la UPC no hereda sus comentarios.
 const snap=await (await professorsPage(new Request('https://campuscli.com/profes/sitemap.xml'),{fetchData:async url=>{const slug=new URL(url).searchParams.get('university')??'upc';return Response.json(slug==='upc'?{professors:[]}:{universitySlug:slug,professors:[{slug:'abraham-sopla-maslucan',comments:0,profematch:false}]});}})).text();
 assert.ok(!snap.includes('abraham-sopla-maslucan'));
 const down=await professorsPage(new Request('https://campuscli.com/profes/sitemap.xml'),{fetchData:async url=>new URL(url).searchParams.has('university')?Response.json({universitySlug:new URL(url).searchParams.get('university'),professors:[]}):Response.json({},{status:503})});
 assert.equal(down.status,503);
});

test('las reseñas enlazan a la ficha de su universidad',async()=>{
 const {reviewCard,professorPath,directoryPath}=await import('../src/lib/professor-pages.mjs');
 {
  assert.match(reviewCard({...data.reviews[0],universitySlug:'ucv'}),/href="\/profes\/ucv\/juan-carlos-morales-arevalo\/"/);
  assert.match(reviewCard(data.reviews[0]),/href="\/profes\/upc\/juan-carlos-morales-arevalo\/"/);
  assert.equal(professorPath('ana','palermo'),'/profes/palermo/ana/');assert.equal(directoryPath('otra'),'/profes/upc/');
 }
});

test('la universidad del alumno se compara con la de la ficha, sin depender de tildes ni mayúsculas',async()=>{
 const {sessionMatchesUniversity}=await import('../src/lib/professor-universities.mjs');
 assert.ok(sessionMatchesUniversity({shortName:'UPC'},'upc'));
 assert.ok(sessionMatchesUniversity({name:'Universidad Cesar Vallejo',shortName:'U. César Vallejo'},'ucv'));
 assert.ok(sessionMatchesUniversity({name:'Universidad de Lima',shortName:'ULIMA'},'ulima'));
 assert.ok(!sessionMatchesUniversity({shortName:'UPC'},'upn'));assert.ok(!sessionMatchesUniversity(null,'upc'));assert.ok(!sessionMatchesUniversity({shortName:'UPC'},'pucp'));
});

test('Ulima: cursos de Transparencia Ulima por ciclo y grado, con la carrera legible y solo enlaces oficiales',async()=>{
 const {profileSEO,teachingPrograms,academicProgramLabel}=await import('../src/lib/professor-pages.mjs');
 const portal='https://www.ulima.edu.pe/la-universidad/transparencia-universitaria';
 const ulima=(label,program,academicProgram,name,sourceUrl=portal)=>({source:'ulima_transparencia',term:`${label.replace('-','')}0`,label,program,academicProgram,code:null,name,sourceLabel:'Transparencia Ulima',sourceUrl,observedAt:'2026-11-30T15:00:00Z'});
 const base={universitySlug:'ulima',professor:{id:9001,slug:'rosa-prueba',name:'Rosa Prueba'},courses:[],reviews:[],stats:{reviewCount:0,ratingCount:0,averageRating:null},externalRatings:[],catalogReviews:null,
  teachingCourses:[
   ulima('2026-1','Pregrado','CARRERA DE INGENIERÍA CIVIL','Estática'),
   ulima('2026-2','Pregrado','CARRERA DE INGENIERÍA CIVIL','Resistencia de Materiales'),
   ulima('2026-2','Pregrado','CARRERA DE INGENIERÍA INDUSTRIAL','Resistencia de Materiales'),
   ulima('2026-0','Pregrado','CARRERA DE ARQUITECTURA','Taller de Verano'),
   ulima('2026-2','Posgrado','MAESTRÍA EN GESTIÓN DE LA CONSTRUCCIÓN','Gestión de Proyectos'),
   // Una URL ajena nunca se enlaza aunque la fuente diga ser la Ulima; tampoco un http ni un dominio parecido.
   ulima('2026-1','Pregrado','CARRERA DE INGENIERÍA CIVIL','Topografía','https://evil.example/la-universidad/transparencia-universitaria'),
   ulima('2026-1','Pregrado','CARRERA DE INGENIERÍA CIVIL','Hidráulica','https://www.ulima.edu.pe.evil.example/la-universidad/transparencia-universitaria'),
   ulima('2026-1','Pregrado','CARRERA DE INGENIERÍA CIVIL','Geotecnia','http://www.ulima.edu.pe/la-universidad/transparencia-universitaria'),
   ulima('2026-1','Pregrado','CARRERA DE INGENIERÍA CIVIL','Concreto Armado','https://creatorapp.zohopublic.com/otrauniversidad/app/report-embed/DOCENTES'),
   ulima('2026-1','Pregrado','CARRERA DE INGENIERÍA CIVIL','Dibujo','https://creatorapp.zohopublic.com/universidaddelima/docentes/report-embed/DOCENTES'),
   // Datos de la UPC que llegaran por error a una ficha Ulima no se muestran.
   {source:'banner',term:'202620',code:'1ASI0771',name:'Diseño y Patrones'},
  ]};
 const html=profileBody(base);
 assert.match(html,/Profesor · Ulima/);assert.doesNotMatch(html,/Profesor · UPC|1ASI0771|Diseño y Patrones|Banner/);
 // Pregrado tiene más cursos: va primero; Posgrado es su propia pestaña.
 assert.deepEqual(teachingPrograms(base.teachingCourses.slice(0,-1)),['Pregrado','Posgrado']);
 assert.match(html,/<label for="program-tab-0">Pregrado <span>\d+( en [\d-]+)?<\/span><\/label><label for="program-tab-1">Posgrado <span>1<\/span><\/label>/);
 const pregrado=html.slice(html.indexOf('data-program="Pregrado"'),html.indexOf('data-program="Posgrado"'));
 // Ciclos del más reciente al más antiguo: 2026-2 > 2026-1 > 2026-0 (el más antiguo, bajo «Ciclos anteriores»).
 const order=['Ciclo 2026-2</h3>','Ciclo 2026-1</h3>','Ciclos anteriores','Ciclo 2026-0</h3>'].map(text=>pregrado.indexOf(text));
 assert.ok(order.every(i=>i>=0),order);assert.deepEqual([...order].sort((a,b)=>a-b),order);
 // Mismo curso y ciclo en dos carreras: un solo elemento con ambas carreras legibles.
 assert.equal((pregrado.match(/<strong>Resistencia de Materiales<\/strong>/g)||[]).length,1);
 assert.match(pregrado,/<strong>Resistencia de Materiales<\/strong><small class="prof-public__course-careers">Ingeniería Civil · Ingeniería Industrial<\/small><small>Ciclo 2026-2 · Pregrado<\/small>/);
 assert.match(html,/<small class="prof-public__course-careers">Maestría en Gestión de la Construcción<\/small><small>Ciclo 2026-2 · Posgrado<\/small>/);
 assert.doesNotMatch(html,/CARRERA DE|Código no publicado/);
 // Solo el portal oficial y el reporte público de la Ulima en Zoho se enlazan.
 const hrefs=[...html.matchAll(/<a href="([^"]+)"[^>]*>Transparencia Ulima/g)].map(m=>m[1].replaceAll('&amp;','&'));
 assert.ok(hrefs.length>=5);assert.ok(hrefs.every(url=>url===portal||url==='https://creatorapp.zohopublic.com/universidaddelima/docentes/report-embed/DOCENTES'),hrefs);
 assert.doesNotMatch(html,/evil\.example|otrauniversidad|http:\/\/www\.ulima/);
 for(const name of ['Topografía','Hidráulica','Geotecnia','Concreto Armado'])assert.match(html,new RegExp(`<strong>${name}</strong>.*?Fuente: Transparencia Ulima</small>`));
 const seo=profileSEO(base);assert.match(seo.description,/docente de Ulima en Pregrado y Posgrado/);assert.match(seo.description,/\d+ cursos asociados/);
 assert.equal(academicProgramLabel('CARRERA DE INGENIERÍA CIVIL'),'Ingeniería Civil');
 assert.equal(academicProgramLabel('CARRERA DE PSICOLOGÍA'),'Psicología');
 assert.equal(academicProgramLabel('CARRERA DE COMUNICACIÓN Y MARKETING'),'Comunicación y Marketing');
 assert.equal(academicProgramLabel('Carrera de Psicología'),'Psicología');
 assert.equal(academicProgramLabel(''),'');
 assert.match(html,/Ciclo y carrera según el portal de transparencia de la Universidad de Lima\./);assert.doesNotMatch(html,/Mostramos el código/);
 // Un grado desconocido («MAESTRÍA») cae en Posgrado, y el enlace sale normalizado aunque llegue con barras invertidas.
 const odd=profileBody({...base,teachingCourses:[ulima('2026-2','MAESTRÍA','MAESTRÍA EN FINANZAS','Riesgos','https:\\www.ulima.edu.pe\\la-universidad\\transparencia-universitaria')]});
 assert.match(odd,/<small>Ciclo 2026-2 · Posgrado<\/small>/);assert.doesNotMatch(odd,/MAESTRÍA</);
 assert.match(odd,new RegExp(`<a href="${portal}"`));assert.doesNotMatch(odd,/href="https:\\/);
});

test('Ulima: los cursos en mayúsculas del portal se muestran con mayúscula inicial',async()=>{
 const {courseNameLabel,academicProgramLabel}=await import('../src/lib/professor-pages.mjs');
 for(const [raw,label] of [
  ['PROCESOS INDUSTRIALES','Procesos Industriales'],
  ['INTRODUCCIÓN A LA INGENIERÍA','Introducción a la Ingeniería'],
  ['DERECHO CIVIL XI (RESPONSABILIDAD CIVIL)','Derecho Civil XI (Responsabilidad Civil)'],
  ['IMPUESTO A LA RENTA II: RENTA EMPRESARIAL','Impuesto a la Renta II: Renta Empresarial'],
  ['LOGÍSTICA Y COMERCIO INTERNACIONAL / LOGISTICS AND INTERNATIONAL TRADE','Logística y Comercio Internacional / Logistics and International Trade'],
  ['DESARROLLO DE PRODUCTOS INTERNACIONALES/INTERNATIONAL PRODUCT DEVELOPMENT','Desarrollo de Productos Internacionales/ International Product Development'],
  ['TECNOLOGÍAS DE LA INFORMACIÓN PARA LA GESTIÓN / I.T. FOR MANAGEMENT','Tecnologías de la Información para la Gestión / I.T. for Management'],
  ['MARKETING B2B','Marketing B2B'],['MODELADO Y ANIMACIÓN 3D','Modelado y Animación 3D'],['SISTEMAS ERP','Sistemas ERP'],
  ['GERENCIA DE PERSONAS/ HR MANAGEMENT','Gerencia de Personas/ HR Management'],['DEVOPS','DevOps'],['CAD AVANZADO','CAD Avanzado'],
  ['Estática','Estática'],['',''],
  ['DERECHO XV','Derecho XV'],['DERECHO CIVIL XIV','Derecho Civil XIV'],['VI CONGRESO','VI Congreso'],['MATEMÁTICA II.','Matemática II.'],['SISTEMAS ERP.','Sistemas ERP.'],
  ['UI/UX','UI/UX'],['ATENCIÓN 24/7','Atención 24/7'],['PLANEAMIENTO ESTRATÉGICO I /STRATEGIC PLANNING I','Planeamiento Estratégico I / Strategic Planning I'],['TEORÍA DE, Y PARA','Teoría de, y para'],
 ])assert.equal(courseNameLabel(raw),label,raw);
 assert.equal(academicProgramLabel('CARRERA DE INGENIERIA INDUSTRIAL'),'Ingeniería Industrial');
 assert.equal(academicProgramLabel('MAESTRIA EN TRIBUTACION Y POLITICA FISCAL'),'Maestría en Tributación y Política Fiscal');
 assert.equal(academicProgramLabel('Gestión y Administracion'),'Gestión y Administración');
 const html=profileBody({universitySlug:'ulima',professor:{id:9002,slug:'p',name:'P'},courses:[],reviews:[],stats:{reviewCount:0,ratingCount:0,averageRating:null},externalRatings:[],catalogReviews:null,
  teachingCourses:[{source:'ulima_transparencia',term:'202610',label:'2026-1',program:'Pregrado',academicProgram:'CARRERA DE INGENIERIA INDUSTRIAL',code:null,name:'PROCESOS INDUSTRIALES',sourceUrl:'https://www.ulima.edu.pe/la-universidad/transparencia-universitaria'}]});
 assert.match(html,/<strong>Procesos Industriales<\/strong><small class="prof-public__course-careers">Ingeniería Industrial<\/small>/);assert.doesNotMatch(html,/PROCESOS INDUSTRIALES/);
 // El catálogo de la Ulima («Otros cursos asociados» y el selector de la reseña) también.
 const catalog={universitySlug:'ulima',professor:{id:9004,slug:'r',name:'R'},courses:[{id:7,name:'GERENCIA B2B',code:null}],reviews:[],stats:{reviewCount:0,ratingCount:0,averageRating:null},externalRatings:[],catalogReviews:null,teachingCourses:[]};
 assert.match(profileBody(catalog),/<strong>Gerencia B2B<\/strong>/);
 const {formBody}=await import('../src/lib/professor-pages.mjs');
 assert.match(formBody(catalog),/<option value="7">Gerencia B2B<\/option>/);
 // Los nombres de la UPC no se tocan.
 const upc=profileBody({professor:{id:9003,slug:'q',name:'Q'},courses:[],reviews:[],stats:{reviewCount:0,ratingCount:0,averageRating:null},externalRatings:[],catalogReviews:null,teachingCourses:[{source:'banner',term:'202620',code:'1ASI0771',name:'DISEÑO Y PATRONES'}]});
 assert.match(upc,/DISEÑO Y PATRONES/);
});

test('UPC: los cursos de la Ulima nunca aparecen y la ficha queda idéntica',()=>{
 const upcCourses=[{source:'banner',term:'202620',code:'1ASI0771',name:'Diseño y Patrones'},{source:'upc_syllabus',term:'202601',code:'1ASI0772',name:'Arquitectura de Software',sourceUrl:'https://repositorioacademico.upc.edu.pe/handle/10757/1'}];
 const base={professor:{id:468,slug:'juan-carlos-morales-arevalo',name:'Juan Carlos Morales Arevalo'},courses:[],reviews:[],stats:{reviewCount:0,ratingCount:0,averageRating:null},externalRatings:[],catalogReviews:null,teachingCourses:upcCourses};
 const intruder={source:'ulima_transparencia',term:'202620',label:'2026-2',program:'Posgrado',academicProgram:'CARRERA DE INGENIERÍA CIVIL',code:null,name:'Estática',sourceLabel:'Transparencia Ulima',sourceUrl:'https://www.ulima.edu.pe/la-universidad/transparencia-universitaria'};
 const clean=profileBody(base),mixed=profileBody({...base,teachingCourses:[...upcCourses,intruder]});
 assert.equal(mixed,clean);assert.match(clean,/Profesor · UPC/);
 assert.doesNotMatch(mixed,/Estática|Transparencia Ulima|ulima\.edu\.pe|Ingeniería Civil|Posgrado/);
 // Sin teachingCourses, la UPC conserva su aviso de datos no disponibles y el fallback a bannerCourses.
 assert.match(profileBody({...base,teachingCourses:undefined}),/No pudimos cargar los cursos/);
 assert.match(profileBody({...base,teachingCourses:undefined,bannerCourses:[upcCourses[0]]}),/Diseño y Patrones/);
 // Otra universidad sin fuente propia (UPN) no muestra ni los de la UPC ni los de la Ulima.
 const upn=profileBody({...base,universitySlug:'upn',teachingCourses:[...upcCourses,intruder]});
 assert.doesNotMatch(upn,/Estática|Diseño y Patrones|Transparencia Ulima/);assert.match(upn,/Aún no hay cursos asociados/);
});

test('una ficha fusionada redirige con 301 a la que la absorbió',async()=>{
 const moved=(movedTo,status=404)=>async(url)=>{
  const u=new URL(url);assert.equal(u.hostname,'profes.campuscli.com');
  return Response.json({error:'Profesor no encontrado.',movedTo},{status});
 };
 const go=(path,fetchData)=>professorsPage(new Request('https://campuscli.com'+path),{fetchData,loadTemplate:async()=>''});
 let r=await go('/profes/ulima/jesus-cossa-cabanillas/',moved('jesus-alberto-cossa'));
 assert.equal(r.status,301);assert.equal(r.headers.get('location'),'/profes/ulima/jesus-alberto-cossa/');
 r=await go('/profes/ulima/jesus-cossa-cabanillas/escribir/',moved('jesus-alberto-cossa'));
 assert.equal(r.status,301);assert.equal(r.headers.get('location'),'/profes/ulima/jesus-alberto-cossa/escribir/');
 r=await go('/profes/upc/ana-vieja/',moved('ana-prueba'));
 assert.equal(r.headers.get('location'),'/profes/upc/ana-prueba/');
 // Un destino inválido, el mismo slug o un 404 sin destino siguen siendo 404.
 for(const target of ['../../evil','https://evil.example/x','jesus-cossa-cabanillas',undefined,42]){
  r=await go('/profes/ulima/jesus-cossa-cabanillas/',moved(target));assert.equal(r.status,404,String(target));assert.equal(r.headers.get('location'),null);
 }
 r=await go('/profes/ulima/jesus-cossa-cabanillas/',async()=>new Response('no json',{status:404}));assert.equal(r.status,404);
 // Solo un 404 del backend redirige; un 503 no.
 r=await go('/profes/ulima/jesus-cossa-cabanillas/',moved('jesus-alberto-cossa',503));assert.equal(r.status,503);
});
test('la ficha ofrece preguntas listas con el profesor y su curso más reciente, que abren el asistente con la pregunta escrita',()=>{
 const withTerms={...data,bannerCourses:[{name:'Taller de Proyecto I',code:'SI100',term:'202520',source:'banner'},{name:'Base de Datos',code:'SI400',term:'202620',source:'banner'}]};
 const html=profileBody(withTerms);
 const urls=[...html.matchAll(/href="(\/app\/asistente\/\?pregunta=[^"]+)"/g)].map(([,url])=>decodeURIComponent(new URL(url.replaceAll('&amp;','&'),'https://campuscli.com').searchParams.get('pregunta')));
 assert.deepEqual(urls,['¿Cómo evalúa Juan Carlos Morales Arevalo en Base de Datos?','¿Quién más dicta Base de Datos y cómo lo califican?','¿Qué dicen los estudiantes de Juan Carlos Morales Arevalo?']);
 assert.equal(html.match(/href="\/app\/asistente\/\?pregunta=[^"]+" rel="nofollow"/g).length,3,'No crawl budget on noindex app URLs'); assert.match(html,/¿Vas a llevar un curso con Juan Carlos Morales Arevalo\?/);assert.match(html,/href="\/app\/copilot\/"/);
 // Un solo bloque: ya no están los dos recuadros genéricos.
 assert.equal(html.replace(/<aside[^>]*data-pass-cta[\s\S]*?<\/aside>/,'').match(/prof-public__connect/g).length,2,'Solo el bloque nuevo (y su ícono) usan la clase, sin contar el CTA de Blackboard');assert.doesNotMatch(html,/Que tu IA te cuente/);
 // Sin cursos, las preguntas usan solo el nombre; el nombre del estudiante no cuenta.
 const bare=profileBody({...data,courses:[],bannerCourses:[]});
 assert.match(bare,/pregunta=%C2%BFC%C3%B3mo%20eval%C3%BAa%20Juan%20Carlos%20Morales%20Arevalo%3F/);assert.doesNotMatch(bare,/Quién más dicta/);
 // Un nombre con HTML no rompe el enlace.
 const hostile=profileBody({...data,professor:{...data.professor,name:'Ana "<b>'}});assert.doesNotMatch(hostile,/<b>/);assert.match(hostile,/pregunta=[^"]*%22%3Cb%3E/);
});

test('el directorio se divide por cursos: casillas combinables, resultados que se pueden reemplazar y paginación que las conserva',async()=>{
 const professors=[{id:1,slug:'ana-perez',name:'Ana Pérez',courses:['Cálculo 1 · 1ACC0001'],publicRatingSourceCount:0,publicAverageRating:null}];
 const chips=directoryBody({query:'calculo',page:1,pages:1,total:3,professors,courseMatches:[{code:'1ACC0001',name:'Cálculo <1>',professors:3},{code:'1ACC0002',name:'Cálculo 2',professors:1},{code:'javascript:x',name:'Malo',professors:9}]});
 assert.match(chips,/Filtra por curso/);assert.match(chips,/<input type="checkbox" name="course" value="1ACC0001">/);assert.match(chips,/Cálculo &lt;1&gt;/);assert.match(chips,/3 profesores/);assert.match(chips,/1 profesor</);assert.doesNotMatch(chips,/javascript:x|Malo/);
 assert.match(chips,/<input type="hidden" name="q" value="calculo">/);assert.match(chips,/data-course-filter/);assert.match(chips,/data-course-clear hidden/);assert.match(chips,/data-directory-results/);
 const facts=directoryBody({query:'calculo',page:1,pages:1,total:2,professors,courseMatches:[{code:'1ACC0001',name:'Cálculo 1',professors:3,credits:7,inCurriculum:true,term:'202620',sections:70},{code:'1ACC0002',name:'Cálculo 1',professors:2,credits:6,inCurriculum:false,term:'202701',sections:1},{code:'1ACC0003',name:'Cálculo 3',professors:1,credits:null,inCurriculum:null,term:null,sections:null}]});
 assert.match(facts,/7 créditos · En las mallas cargadas · 2026-2: 70 secciones/);assert.match(facts,/6 créditos · No figura en las mallas cargadas · Verano 2027: 1 sección</);
 assert.equal((facts.match(/<small>[^<]*(créditos|malla)/g)||[]).length,2);
 const filtered=directoryBody({query:'calculo',courses:[{code:'1ACC0001',name:'Cálculo 1'},{code:'1ACC0002',name:'Cálculo 2'}],courseMatches:[{code:'1ACC0001',name:'Cálculo 1',professors:3},{code:'1ACC0003',name:'Cálculo 3',professors:2}],page:1,pages:3,total:41,professors});
 assert.equal((filtered.match(/name="course" value="[A-Z0-9]+" checked/g)||[]).length,2);assert.match(filtered,/value="1ACC0003"/);assert.equal((filtered.match(/value="1ACC0001"/g)||[]).length,1);
 assert.doesNotMatch(filtered,/data-course-clear hidden/);assert.match(filtered,/que dictan alguno de estos cursos/);assert.match(filtered,/course=1ACC0001&(amp;)?course=1ACC0002&(amp;)?page=2/);assert.doesNotMatch(filtered,/Explora fichas/);
 assert.match(directoryBody({query:'',course:{code:'1ACC0001',name:'Cálculo 1'},page:1,pages:1,total:1,professors}),/que dicta este curso/);
 assert.doesNotMatch(directoryBody({query:'',page:1,pages:1,total:1,professors}),/Filtra por curso|data-course-filter/);
 let asked;const response=await run('/profes/upc/?course=1acc0001&course=1ACC0002,1acc0001&course=../x',{fetchData:async url=>{asked=new URL(url).searchParams.get('course');return Response.json({query:'',courses:[{code:'1ACC0001',name:'Cálculo 1'}],courseMatches:[],page:1,pages:1,total:1,professors});}});
 assert.equal(asked,'1ACC0001,1ACC0002');assert.match(await response.text(),/noindex/);
 let none;await run('/profes/upc/?course=../x',{fetchData:async url=>{none=new URL(url).searchParams.has('course');return Response.json({query:'',page:1,pages:1,total:0,professors:[]});}});assert.equal(none,false);
});

test('el directorio de la UPC se puede filtrar por carrera y la conserva al paginar y al filtrar cursos',async()=>{
 const professors=[{id:1,slug:'ana-perez',name:'Ana Pérez',courses:[],publicRatingSourceCount:0,publicAverageRating:null}];
 const careerOptions=[{slug:'ingenieria-civil',name:'Ingeniería Civil'},{slug:'medicina',name:'Medicina'},{slug:'javascript:x ',name:'Malo'}];
 const none=directoryBody({query:'',page:1,pages:1,total:3,professors,careerOptions,career:null});
 assert.match(none,/<select id="catalog-career" name="career" data-career-select><option value="">Todas las carreras<\/option>/);assert.match(none,/value="medicina">Medicina</);assert.doesNotMatch(none,/Malo|selected/);
 const chosen=directoryBody({query:'',page:1,pages:3,total:41,professors,careerOptions,career:{slug:'ingenieria-civil',name:'Ingeniería <Civil>'},courseMatches:[{code:'1ACC0001',name:'Cálculo 1',professors:3}]});
 assert.match(chosen,/<option value="ingenieria-civil" selected>Ingeniería Civil<\/option>/);assert.match(chosen,/41 profesores que dictan cursos de Ingeniería &lt;Civil&gt;/);
 assert.match(chosen,/<input type="hidden" name="career" value="ingenieria-civil">/);assert.match(chosen,/career=ingenieria-civil&(amp;)?page=2/);assert.match(chosen,/data-course-clear hidden[^>]*>|data-course-clear[^>]*href|href="[^"]*career=ingenieria-civil"[^>]*data-course-clear/);assert.doesNotMatch(chosen,/Explora fichas/);
 assert.doesNotMatch(directoryBody({query:'',page:1,pages:1,total:1,professors}),/data-career-select/);
 let asked;const response=await run('/profes/upc/?career=ingenieria-civil',{fetchData:async url=>{asked=new URL(url).searchParams.get('career');return Response.json({query:'',career:{slug:'ingenieria-civil',name:'Ingeniería Civil'},careerOptions,page:1,pages:1,total:1,professors});}});
 assert.equal(asked,'ingenieria-civil');assert.match(await response.text(),/noindex/);
 let bad;await run('/profes/upc/?career=Ingenieria%20Civil',{fetchData:async url=>{bad=new URL(url).searchParams.has('career');return Response.json({query:'',page:1,pages:1,total:0,professors:[]});}});assert.equal(bad,false);
});

test('los programas del encabezado y de la descripción no cuentan participaciones secundarias o de un día',async()=>{
 const {profileSEO,profileBody}=await import('../src/lib/professor-pages.mjs');
 const input={...data,stats:{reviewCount:0,ratingCount:0,averageRating:null},professor:{id:9,slug:'solo-pregrado',name:'Solo Pregrado'},courses:[],reviews:[],externalRatings:[],catalogReviews:null,
  teachingCourses:[{source:'banner',term:'202620',code:'1ASI0771',name:'Diseño y Patrones',role:'principal'},{source:'banner',term:'202690',code:'2PMK1423',name:'Dirección de Ventas',role:'puntual'}]};
 const seo=profileSEO(input);
 assert.match(seo.description,/docente de UPC en Pregrado\./);
 assert.doesNotMatch(seo.description,/Postgrado/);
 {
  const html=profileBody(input);
  const header=html.slice(html.indexOf('aria-label="Programas en los que enseña"'),html.indexOf('prof-public__summary'));
  assert.ok(header.includes('Pregrado')&&!header.includes('Postgrado'));
 }
});

test('la ficha enlaza a verano solo si el profe de la UPC dicta en ese ciclo',()=>{
 const con=(teachingCourses,extra={})=>profileBody({...data,...extra,teachingCourses});
 const pregrado={source:'banner',term:'202701',code:'1ACC0265',name:'Contabilidad',role:'principal'};
 const epe={source:'banner',term:'202705',code:'1FCE0101',name:'Matemática'};
 assert.match(con([pregrado]),/href="\/upc\/verano-2027\/">Este profe dicta en verano: mira sus secciones/);
 assert.doesNotMatch(con([pregrado]),/verano-2027\/epe/);
 assert.match(con([epe]),/href="\/upc\/verano-2027\/epe\/">Este profe dicta en verano EPE/);
 assert.doesNotMatch(con([{...pregrado,term:'202620'}]),/verano-2027/);
 assert.doesNotMatch(con([{...pregrado,role:'secundario'}]),/verano-2027/);
 assert.doesNotMatch(con([]),/verano-2027/);
 assert.doesNotMatch(con([pregrado],{universitySlug:'ulima'}),/verano-2027/);
});

test('el directorio UPC enlaza a los cursos de verano; las otras universidades no',()=>{
 const base={query:'',page:1,pages:1,total:1,professors:[{id:1,slug:'docente-de-prueba',name:'Docente de prueba',courses:[]}]};
 assert.match(directoryBody(base),/href="\/upc\/verano-2027\/">Cursos de verano UPC 2027/);
 assert.doesNotMatch(directoryBody({...base,universitySlug:'ulima'}),/verano-2027/);
});

{
 // Sedes: la ficha lista cada periodo, la tarjeta solo el más reciente, y fuera de la UPC no se muestran.
 const {sedesBlock,sedesLine}=await import('../src/lib/professor-pages.mjs');
 const sedes=[{period:'2026-2',sedes:['Monterrico','San Miguel','Villa'],virtual:true},{period:'2026-1',sedes:[],virtual:true}];
 const upc={universitySlug:'upc',sedes};
 const block=sedesBlock(upc);
 assert.match(block,/Monterrico, San Miguel y Villa · también virtual/);
 assert.match(block,/Solo clases virtuales/);
 assert.match(sedesLine(upc,sedes),/\(2026-2\)/);
 assert.doesNotMatch(sedesLine(upc,sedes),/2026-1/);
 assert.equal(sedesBlock({universitySlug:'ulima',sedes}),'');
 assert.equal(sedesBlock({universitySlug:'upc'}),'');
 assert.doesNotMatch(sedesBlock({universitySlug:'upc',sedes:[{period:'2026-2',sedes:['<b>'],virtual:false}]}),/<b>/);
 const usual=[{period:'2025-2',sedes:['Villa'],virtual:false,usual:true}];
 assert.match(sedesBlock({universitySlug:'upc',sedes:usual}),/Normalmente en Villa.*según horarios de Banner hasta 2025-2/s);
 assert.match(sedesLine(upc,usual),/Normalmente en Villa \(hasta 2025-2\)/);
}

test('el directorio UPC filtra por sede y conserva la elección',()=>{
 const data={universitySlug:'upc',query:'',page:1,pages:2,total:25,professors:[],sede:{slug:'villa',name:'Villa'},sedeOptions:[{slug:'villa',name:'Villa'},{slug:'monterrico',name:'Monterrico'}]};
 const html=directoryBody(data);
 assert.match(html,/<option value="villa" selected>Villa/);
 assert.match(html,/sede=villa&amp;page=2/);
 assert.match(html,/· sede Villa/);
 assert.doesNotMatch(directoryBody({...data,universitySlug:'ulima'}),/name="sede"/);
});
