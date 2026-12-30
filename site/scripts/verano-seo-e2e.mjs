// Regression coverage for reducing the initial summer document: lazy controls,
// cached/retried opinions and career searches must retain their behavior.
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import data from '../src/data/upc-verano-2027.json' with {type:'json'};
import profiles from '../src/data/upc-verano-profes.json' with {type:'json'};

const root=resolve('dist'),types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webp':'image/webp','.json':'application/json'};
const server=createServer(async(req,res)=>{
  try{
    let file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
    if(file!==root&&!file.startsWith(root+'/'))throw Error('path');
    if((await stat(file)).isDirectory())file=resolve(file,'index.html');
    res.writeHead(200,{'content-type':types[extname(file)]??'application/octet-stream'});res.end(await readFile(file));
  }catch{res.writeHead(404);res.end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const base=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch({headless:true});
const byId=new Map(Object.values(profiles.byName).map(profile=>[profile.id,profile]));
const requests=new Map(),errors=[],results={};
async function checkCareerFilter(page){
  const name='Comunicación Audiovisual y Medios Interactivos';
  const button=page.locator('[data-combo-btn]');
  if(!await button.isVisible())await page.locator('.vf-panel > summary').click();
  await button.click();
  await page.locator('[data-combo-q]').fill(name);
  await page.getByRole('option',{name}).click();
  const label=page.locator('[data-combo-label]');
  assert.equal(await label.innerText(),name);
  assert.ok(await button.evaluate(el=>{
    const group=el.closest('.vf-grupo').getBoundingClientRect(),box=el.getBoundingClientRect();
    return box.left>=group.left && box.right<=group.right;
  }),'The selected career must stay inside the filter column');
  assert.ok(await label.evaluate(el=>el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight),
    'The full career name must be readable');
}
try{
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'});
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  let targetId;
  await page.route('**/api/app/profes/public/**',async route=>{
    const id=Number(new URL(route.request().url()).searchParams.get('id'));
    requests.set(id,(requests.get(id)??0)+1);
    if(id===targetId&&requests.get(id)===1){await route.fulfill({status:503,body:'unavailable'});return;}
    const profile=byId.get(id);
    await route.fulfill({json:{professor:{...profile,universitySlug:'upc'},stats:{reviewCount:1,ratingCount:1,averageRating:8},reviews:[{text:'Opinión ficticia para comprobar que se conserva la consulta bajo demanda.',rating:8,course:'Curso ficticio',createdAt:'2026-12-01'}],externalRatings:[]}});
  });
  await page.route(url=>!url.href.startsWith(base),route=>route.abort());
  await page.goto(base+'/upc/verano-2027/');
  assert.equal(await page.locator('[data-agregar]').count(),0);
  assert.equal(await page.locator('[data-profesor-fuentes]').count(),0);
  assert.equal(requests.size,0);
  // Pick a professor appearing in two different courses, not just two sections.
  targetId=await page.locator('details[data-profesor-id]').evaluateAll(nodes=>{
    const groups=new Map();
    for(const node of nodes){const id=node.dataset.profesorId,set=groups.get(id)??new Set();set.add(node.closest('[data-curso]'));groups.set(id,set);}
    return Number([...groups].find(([,courses])=>courses.size>1)?.[0]);
  });
  assert.ok(Number.isSafeInteger(targetId)&&targetId>0);
  const matching=page.locator('[data-curso]').filter({has:page.locator(`[data-profesor-id="${targetId}"]`)});
  const firstCourse=matching.nth(0),secondCourse=matching.nth(1);
  await firstCourse.locator(':scope > summary').click();
  await firstCourse.locator('[data-agregar]').first().waitFor();
  assert.equal(requests.size,0,'Opening a course does not fetch its instructors');
  const firstPanel=firstCourse.locator(`[data-profesor-id="${targetId}"]`).first();
  await firstPanel.locator(':scope > summary').click();
  await firstPanel.locator('[data-profesor-reintentar]').waitFor({state:'visible'});
  assert.equal(requests.get(targetId),1);
  await firstPanel.locator('[data-profesor-reintentar]').click();
  await firstPanel.locator('[data-profesor-fuentes]').getByText('Opinión ficticia para comprobar que se conserva la consulta bajo demanda.').waitFor();
  assert.equal(requests.get(targetId),2);
  assert.equal(await firstPanel.getAttribute('aria-busy'),null);
  await secondCourse.locator(':scope > summary').click();
  const secondPanel=secondCourse.locator(`[data-profesor-id="${targetId}"]`).first();
  await secondPanel.locator(':scope > summary').click();
  await secondPanel.locator('[data-profesor-fuentes]').getByText('Opinión ficticia para comprobar que se conserva la consulta bajo demanda.').waitFor();
  assert.equal(requests.get(targetId),2,'Another course reuses the successful opinion request');
  const firstSection=firstCourse.locator('[data-seccion]').first();
  const expected=await firstSection.evaluate(node=>({crn:node.dataset.crn,codigo:node.dataset.codigo,titulo:node.dataset.titulo,creditos:Number(node.dataset.creditos)}));
  await firstSection.locator('[data-agregar]').click();
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('campus-verano-2027-horario')??'[]'));
  assert.deepEqual(saved.map(({crn,codigo,titulo,creditos})=>({crn,codigo,titulo,creditos})),[expected]);
  await page.reload();
  const savedCourse=page.locator('[data-curso]').filter({has:page.locator(`[data-seccion][data-crn="${expected.crn}"]`)});
  await savedCourse.locator(':scope > summary').click();
  const savedButton=savedCourse.locator(`[data-agregar="${expected.crn}"]`);
  await savedButton.waitFor();
  assert.equal(await savedButton.getAttribute('aria-pressed'),'true');
  assert.equal(await savedButton.locator('[data-agregar-texto]').innerText(),'En tu horario');
  assert.equal(await savedCourse.locator('[data-agregar]').count(),await savedCourse.locator('[data-seccion]').count());
  await savedCourse.locator(':scope > summary').click();
  await savedCourse.locator(':scope > summary').click();
  assert.equal(await savedCourse.locator('[data-agregar]').count(),await savedCourse.locator('[data-seccion]').count(),'Reopening does not duplicate controls');
  const career=data.carreras.find(c=>c.slug==='ingenieria-de-software');
  const code=career.ciclos.flatMap(c=>c.cursos.flatMap(course=>course.en_verano)).find(code=>data.cursos[code]);
  const searchInput=page.locator('input[name=q]');
  const recordedSearches=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('campus-analytics-debug')??'[]')
    .filter(({event})=>event==='campus_verano_search_used'));
  await searchInput.fill(' ');
  assert.equal((await recordedSearches()).length,0,'Empty searches are outside the search usage metric');
  await searchInput.fill(career.nombre);
  const careerMatch=page.locator('[data-curso]').filter({has:page.locator(`[data-seccion][data-codigo="${code}"]`)});
  await careerMatch.waitFor({state:'visible'});
  await searchInput.fill(expected.crn);
  await savedCourse.waitFor({state:'visible'});
  const searches=await recordedSearches();
  assert.equal(searches.length,1,'Search is recorded once per page');
  assert.equal(searches[0].properties.verano_program,'pregrado');
  assert.ok(!JSON.stringify(searches).includes(career.nombre),'Search text stays in the browser');
  await searchInput.fill('');
  await checkCareerFilter(page);
  assert.deepEqual(errors,[]);
  await mkdir('.test-results/seo',{recursive:true});
  await page.setViewportSize({width:390,height:844});
  await page.reload();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const mobileCourse=page.locator('[data-curso]').filter({has:page.locator(`[data-seccion][data-crn="${expected.crn}"]`)});
  const searchLink=page.getByRole('link',{name:'Buscar cursos y horarios',exact:true});
  await page.evaluate(()=>scrollTo(0,0));
  assert.equal(await searchLink.count(),1);
  await searchLink.focus();
  await page.keyboard.press('Enter');
  await page.waitForURL(url=>url.hash==='#buscar-cursos');
  await page.waitForFunction(()=>{
    const input=document.querySelector('input[name=q]');
    const box=input.getBoundingClientRect();
    return document.elementFromPoint((box.left+box.right)/2,(box.top+box.bottom)/2)===input;
  });
  const searchEvents=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('campus-analytics-debug')??'[]')
    .filter(({event,properties})=>event==='campus_cta_clicked' && properties.page==='verano' &&
      properties.location==='hero' && properties.target==='verano' && properties.activity==='search'));
  assert.equal(searchEvents.length,1,'The search shortcut records one click');
  await page.locator('input[name=q]').fill(expected.crn);
  await mobileCourse.waitFor({state:'visible'});
  await page.locator('input[name=q]').fill('');
  await mobileCourse.locator(':scope > summary').click();
  await mobileCourse.locator('[data-agregar]').first().waitFor();
  await mobileCourse.locator(':scope > summary').scrollIntoViewIfNeeded();
  await page.screenshot({path:'.test-results/seo/verano-mobile.png'});
  const mobilePanel=mobileCourse.locator('details[data-profesor-id]').first();
  await mobilePanel.locator(':scope > summary').click();
  await mobilePanel.locator('[data-profesor-fuentes]').getByText('Opinión ficticia para comprobar que se conserva la consulta bajo demanda.').waitFor();
  await mobilePanel.locator(':scope > summary').scrollIntoViewIfNeeded();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:'.test-results/seo/verano-opiniones-mobile.png'});
  await checkCareerFilter(page);
  const calculator=await context.newPage();
  calculator.on('pageerror',error=>errors.push(error.message));
  await calculator.route(url=>!url.href.startsWith(base),route=>route.abort());
  await calculator.setViewportSize({width:390,height:844});
  await calculator.goto(base+'/herramientas/promedio-ponderado/');
  await calculator.locator('#nota-porcentajes').scrollIntoViewIfNeeded();
  assert.ok(await calculator.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await calculator.screenshot({path:'.test-results/seo/calculadora-porcentajes-mobile.png'});
  assert.deepEqual(errors,[]);
  results.lazyControls=true;results.opinionRetryAndCache=true;results.scheduleRestored=true;results.careerAndNrcSearch=true;results.mobileOverflow=false;
  await writeFile('.test-results/seo/browser.json',JSON.stringify(results,null,2));
  console.log('verano-seo-e2e: lazy controls, retry/cache, saved schedule, searches and mobile layout OK');
}finally{await browser.close();server.close();}
