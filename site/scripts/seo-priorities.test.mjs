import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {load} from './load-html.mjs';
import {professorsPage} from '../api/professors.js';
import {directoryBody,profileBody,profileSEO} from '../src/lib/professor-pages.mjs';

// Lock the URLs selected from GSC, independently of the editorial link list.
const slugs=['johann-cristian-berny-perez-rojas','rossana-ravines-espinoza','jose-aaron-villa-longa','jose-luis-lovon-alvarez','henry-antonio-mendoza-puerta','walter-juan-requejo-chaname','salazar-ruiz-kevin-edgar','rodolfo-pacco-palomino','peter-jonathan-montalvo-garcia','carlos-grajeda','john-edward-arias-orihuela','luis-alberto-raymundo-chacaltana','elio-jefferrson-navarrete-vilca','juan-carlos-morales-arevalo','jaime-terrones','frias-ureta'];
const fixture=slug=>({
  professor:{id:900000,slug,name:'Docente de prueba'},
  courses:[{id:1,name:'Curso de prueba',code:'PRUEBA'}],
  teachingCourses:[],externalRatings:[],catalogReviews:null,nextCursor:null,
  stats:{reviewCount:2,ratingCount:0,averageRating:null},
  reviews:[1,2].map(id=>({id,text:`Opinión ficticia ${id} para comprobar el contenido renderizado y la conservación de su fuente.`,course:'Curso de prueba',term:'2026-1',createdAt:'2026-10-01'})),
});
const template='<html><head><title>__CAMPUS_PUBLIC_TITLE__</title><meta name="description" content="__CAMPUS_PUBLIC_DESCRIPTION__"><link rel="canonical" href="__CAMPUS_PUBLIC_CANONICAL__"><meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"></head><body>__CAMPUS_PUBLIC_BODY__</body></html>';

for(const slug of slugs)test(`existing profile URL and indexability survive: ${slug}`,async()=>{
  const canonical=`https://campuscli.com/profes/upc/${slug}/`;
  const response=await professorsPage(new Request(canonical),{fetchData:async()=>Response.json(fixture(slug)),loadTemplate:async()=>template});
  const $=load(await response.text());
  assert.equal(response.status,200);
  assert.equal($('link[rel=canonical]').attr('href'),canonical);
  assert.equal($('h1').length,1);
  assert.match($('meta[name=robots]').attr('content'),/^index,/);
  assert.match($('.prof-public__reading-context').text(),/2 opiniones con comentario de Campus/);
  assert.doesNotMatch($('.prof-public__reading-context').text(),/MisProfesores|ProfeMatch|Recomienda/);
  assert.match($('.prof-public__reading-context').text(),/Curso de prueba/);
  assert.ok(profileSEO(fixture(slug)).description.length<=160);
});

test('directory discovery does not replace search results or repeat on pagination',()=>{
  const data={query:'',page:1,pages:2,total:30,professors:[{id:1,slug:'docente-de-prueba',name:'Docente de prueba',courses:[]}]};
  const $=load(directoryBody(data));
  assert.equal($('form').attr('action'),'/profes/upc/');
  for(const slug of slugs)assert.equal($(`.prof-public__discovery a[href="/profes/upc/${slug}/"]`).length,1);
  assert.match($('.prof-public__directory').text(),/Docente de prueba/);
  assert.equal(load(directoryBody({...data,page:2}))('.prof-public__discovery').length,0);
  assert.equal(load(directoryBody({...data,query:'otra búsqueda'}))('.prof-public__discovery').length,0);
});

test('selected profiles do not manufacture opinions or turn empty data into indexable pages',async()=>{
  const data={...fixture(slugs[0]),courses:[],reviews:[],stats:{reviewCount:0,ratingCount:0,averageRating:null}};
  const $=load(profileBody(data));
  assert.doesNotMatch($('.prof-public__reading-context').text(),/2 opiniones|Curso de prueba|sección disponible/);
  const response=await professorsPage(new Request(`https://campuscli.com/profes/upc/${slugs[0]}/`),{fetchData:async()=>Response.json(data),loadTemplate:async()=>template});
  assert.match(load(await response.text())('meta[name=robots]').attr('content'),/^noindex,/);
});

test('profile context escapes course labels from every source',()=>{
  const data=fixture(slugs[0]);data.courses[0].name='<img src=x onerror=alert(1)>';
  const $=load(profileBody(data));
  assert.equal($('.prof-public__reading-context img').length,0);
  assert.match($('.prof-public__reading-context').text(),/<img src=x/);
});

const built=path=>readFile(new URL(`../dist/${path}`,import.meta.url),'utf8');
function checkFaqs(html){
  const $=load(html),schemas=$('script[type="application/ld+json"]').toArray().flatMap(node=>JSON.parse($(node).text()));
  const faq=schemas.find(schema=>schema['@type']==='FAQPage');
  assert.ok(faq,'FAQ schema exists');
  for(const entity of faq.mainEntity){
    const heading=$('main h3').toArray().find(node=>$(node).text().trim()===entity.name);
    assert.ok(heading,`Visible question: ${entity.name}`);
    assert.equal($(heading).next('p').text().trim(),entity.acceptedAnswer.text);
  }
  return $;
}
test('calculator keeps its canonical and visible FAQs match its structured data',async()=>{
  const $=checkFaqs(await built('herramientas/promedio-ponderado/index.html'));
  assert.equal($('link[rel=canonical]').attr('href'),'https://campuscli.com/herramientas/promedio-ponderado/');
  assert.equal($('h1').length,1);
  const rows=$('[data-example-credits] tbody tr').toArray();
  const products=rows.map(row=>$(row).find('td').toArray().map(cell=>Number($(cell).text())));
  for(const [grade,credits,product] of products)assert.equal(grade*credits,product);
  assert.equal((products.reduce((sum,row)=>sum+row[2],0)/products.reduce((sum,row)=>sum+row[1],0)).toFixed(2),'16.22');
  const percentages=$('[data-example-percentages] tbody tr').toArray().map(row=>$(row).find('td').toArray().map(cell=>Number($(cell).text().replace(',','.'))));
  assert.equal(percentages.length,3);
  assert.equal(percentages.reduce((sum,row)=>sum+row[1],0),100);
  for(const [grade,weight,contribution] of percentages)assert.equal(grade*weight/100,contribution);
  assert.equal(percentages.reduce((sum,row)=>sum+row[2],0).toFixed(2),'16.60');
});

const universities={
  utp:{passing:'12',host:'www.utp.edu.pe',average:'10,10',needed:'12,25',unrounded:'13,50'},
  upn:{passing:'12',host:'www.upn.edu.pe',average:'14,10',needed:'11,50',unrounded:'12,75'},
  cientifica:{passing:'13',host:'www.cientifica.edu.pe',average:'14,50',needed:'12,40',unrounded:'13,40'},
  continental:{passing:'10.5',host:'ucontinental.edu.pe',average:'14,00',needed:'10,75'},
  usil:{passing:'11',host:'files.usil.edu.pe',average:'10,30',needed:'9,50',unrounded:'10,50'},
  usmp:{passing:'11',host:'usmp.edu.pe',average:'13,00',needed:'11,00',unrounded:'12,67',sources:2},
  upao:{passing:'11',host:'static.upao.edu.pe',average:'12,80',needed:'10,34',unrounded:'12,00'},
  unsa:{passing:'11',hosts:['transparencia.unsa.edu.pe','fec.unsa.edu.pe'],average:'13,70',needed:'12,00',unrounded:'13,25'},
  upsjb:{passing:'11',host:'www.upsjb.edu.pe',average:'13,25',needed:'11,50',unrounded:'12,50',sources:2},
  unicesar:{passing:'3',host:'www.unicesar.edu.co',average:'3,30',needed:'3,25',unrounded:'3,38',from:'2.95',title:'Calculadora de notas Universidad Popular del Cesar (UPC) | Campus'},
};
test('home links to the calculator',async()=>{
  assert.equal(load(await built('index.html'))('footer a[href="/herramientas/promedio-ponderado/"]').length,1);
});
test('university calculators cite their regulation, solve their own example and link to each other',async()=>{
  const base='/herramientas/promedio-ponderado/',sitemap=await built('sitemap-0.xml'),seen=new Set();
  const main=load(await built(`${base.slice(1)}index.html`));
  assert.equal(main('title').text(),'Calcular promedio ponderado UPC con créditos | Campus');
  for(const [slug,expected] of Object.entries(universities)){
    const $=checkFaqs(await built(`${base.slice(1)}${slug}/index.html`)),url=`https://campuscli.com${base}${slug}/`;
    assert.equal($('link[rel=canonical]').attr('href'),url);
    assert.ok(sitemap.includes(`<loc>${url}</loc>`),`${slug} in sitemap`);
    assert.equal($('h1').length,1);
    if(expected.title)assert.equal($('title').text(),expected.title);
    else assert.match($('title').text(),/^Calculadora de notas .+: promedio ponderado y nota mínima \| Campus$/);
    assert.equal($('[data-grade-scale] option[selected]').attr('value'),slug==='unicesar'?'0-5':'0-20');
    assert.equal($('[data-calculator]').attr('data-passing'),expected.passing);
    assert.equal($('[data-target] input').attr('value'),expected.passing);
    const links=$('[data-official-source] a').toArray().map(link=>new URL($(link).attr('href')).host);
    assert.deepEqual(links,expected.hosts??Array(expected.sources??1).fill(expected.host));
    const rows=$('[data-example-credits] tbody tr').toArray().map(row=>$(row).find('td').toArray().map(cell=>Number($(cell).text().replace(',','.'))));
    for(const [grade,credits,product] of rows)assert.ok(Math.abs(grade*credits-product)<1e-9);
    const average=rows.reduce((sum,row)=>sum+row[2],0)/rows.reduce((sum,row)=>sum+row[1],0);
    assert.equal(average.toFixed(2).replace('.',','),expected.average);
    const example=$('[data-example-needed]').text();
    assert.ok(example.includes(`= ${expected.needed}.`),example);
    if(expected.unrounded)assert.ok(example.includes(`Sin ese redondeo necesitarías ${expected.unrounded}.`),example);
    else assert.doesNotMatch(example,/redondeo necesitarías/);
    assert.equal($('[data-calculator]').attr('data-rounds-from'),expected.from??(expected.unrounded?String(Number(expected.passing)-0.5):undefined));
    for(const text of [$('title').text(),$('meta[name=description]').attr('content'),$('[data-example-needed]').text()]){assert.ok(!seen.has(text),text);seen.add(text);}
    assert.ok($(`main a[href="${base}"]`).length,'links to the main calculator');
    assert.ok(main(`main a[href="${base}${slug}/"]`).length,'linked from the main calculator');
    assert.equal($('[data-caution]').length,['usmp','upao','unsa','upsjb','unicesar'].includes(slug)?1:0,'only an old or incomplete source carries a warning');
    for(const other of Object.keys(universities))assert.equal($(`main a[href="${base}${other}/"]`).length,other===slug?0:1);
  }
});

test('substantive UPC profiles outside the editorial list link to real course comparisons',()=>{
  const data={...fixture('docente-fuera-de-la-seleccion'),courses:[{name:'Cálculo <avanzado>',code:'1MA1234'},{name:'Código inválido',code:'x\" onclick=alert(1)'}]};
  const $=load(profileBody(data));
  const context=$('.prof-public__reading-context');
  assert.equal(context.length,1);
  const link=context.find('a[href="/profes/upc/?course=1MA1234"]');
  assert.equal(link.text().trim(),'Comparar profesores');
  assert.equal(link.attr('aria-label'),'Comparar profesores de Cálculo <avanzado>');
  assert.equal(context.find('.prof-public__course-guide-name strong').first().text(),'Cálculo <avanzado>');
  assert.equal(context.find('a[onclick], avanzado').length,0);
  assert.equal(context.find('a[href*="onclick"]').length,0);
  assert.equal(load(profileBody({...data,reviews:[]}))('.prof-public__reading-context').length,0);
  assert.equal(load(profileBody({...data,universitySlug:'ulima'}))('.prof-public__reading-context').length,0);
});
test('MCP FAQs, HTML and Markdown share the same answers and preserve the canonical',async()=>{
  const html=await built('blackboard-mcp/index.html'),$=checkFaqs(html),markdown=await built('blackboard-mcp/index.md');
  assert.equal($('link[rel=canonical]').attr('href'),'https://campuscli.com/blackboard-mcp/');
  assert.equal($('h1').length,1);
  assert.doesNotMatch(html,/__CAMPUS_BLACKBOARD_MCP_FAQ__|mismo relay|no incluye un motor local/);
  const configuration=JSON.parse($('#configuracion-local').nextAll('pre').eq(1).text());
  assert.deepEqual(configuration.mcpServers.campus,{command:'campus',args:['mcp']});
  assert.ok(markdown.includes('https://mcp.campuscli.com/mcp'));
  const comparison=checkFaqs(await built('blackboard-mcp/alternativas/index.html'));
  assert.match(comparison('#oficial').next('p').text(),/Viene desactivado por defecto/);
  for(const heading of $('main h3').toArray()){
    const answer=$(heading).next('p').text().trim();
    if(answer)assert.ok(markdown.includes(answer),$(heading).text());
  }
});
test('linked client guides retain their URLs and document verified local queries',async()=>{
  for(const slug of ['cursor','claude-code','claude-desktop','codex','github-copilot','windsurf']){
    const html=await built(`blackboard-mcp/${slug}/index.html`),$=checkFaqs(html);
    assert.equal($('link[rel=canonical]').attr('href'),`https://campuscli.com/blackboard-mcp/${slug}/`);
    assert.doesNotMatch($('main').text(),/campus-cli@2\.0\.0|no pasa por ningún servidor/);
    assert.match($('main').text(),/copia local verificada y consulta Blackboard desde tu equipo/);
    assert.doesNotMatch($('main').text(),/Ambas opciones consultan el servicio|las consultas utilizan el relay/);
    assert.match($('main').text(),/Node\.js 22\.13/);
  }
});

test('UPC discovery and profile context do not leak to another university',()=>{
  const data={...fixture(slugs[0]),university:'Ulima',universitySlug:'ulima'};
  assert.equal(load(profileBody(data))('.prof-public__reading-context').length,0);
  assert.doesNotMatch(profileSEO(data).description,/en UPC/);
  const directory={university:'Ulima',universitySlug:'ulima',query:'',page:1,pages:1,total:1,professors:[]};
  const $=load(directoryBody(directory));
  assert.equal($('.prof-public__discovery').length,0);
  assert.equal($('form').attr('action'),'/profes/ulima/');
});

test('the public sitemap lists discovery pages and skips noindex forms',async()=>{
  const sitemap=load(await built('sitemap-0.xml'),{xml:true});
  const paths=sitemap('url > loc').toArray().map(node=>new URL(sitemap(node).text()).pathname);
  for(const path of ['/profes/','/escribir-mi-resena/','/upc/verano-2027/','/blackboard-upc/','/blackboard-mcp/']){
    assert.ok(paths.includes(path),path);
  }
  for(const path of ['/profes/resena/','/upc/verano-2027/matricula/']){
    assert.ok(!paths.includes(path),path);
    const $=load(await built(`${path.slice(1)}index.html`));
    assert.match($('meta[name=robots]').attr('content'),/^noindex/);
  }
});
