import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startRaffleFixture} from './review-raffle-fixture.mjs';

const fixture=await startRaffleFixture();
const draftKey='campus-review-link:v1';
try{for(const engine of [chromium,webkit]){
 const browser=await engine.launch({headless:true});
 try{for(const width of [375,1280]){
  fixture.state.scenario='guest';fixture.state.universitySlug='upc';fixture.state.noProfessor=false;fixture.state.submissions.length=0;fixture.state.entries.length=0;fixture.state.authStarts=0;
  const context=await browser.newContext({viewport:{width,height:812},serviceWorkers:'block'}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort());
  const reset=async()=>{await page.goto(fixture.origin+'/profes/resena/');await page.evaluate(key=>sessionStorage.removeItem(key),draftKey);};
  const chooseUniversity=async(query=fixture.state.universitySlug==='upn'?'UPN':'UPC')=>{
   await page.locator('[data-university-input]').fill(query);
   await page.locator('[data-university-list] li:not(.resena__add)').first().click();
  };
  const professor=async()=>{
   if(!await page.locator('[data-university-chip]').isVisible())await chooseUniversity();
   await page.locator('[data-professor-input]').fill('Docente');
   await page.locator('[data-professor-list] li:not(.resena__add)').filter({hasText:'Docente ficticio de prueba'}).click();
  };
  const experience=async()=>{await professor();await page.locator('[data-review-text]').fill('Explicó los temas con ejemplos claros y evaluó lo practicado durante las clases.');};
  try{
   const direct=await context.newPage();direct.on('pageerror',e=>errors.push(e.message));
   await direct.goto(fixture.origin+'/profes/resena/');await direct.waitForFunction(()=>document.querySelector('[data-review-link]')?.dataset.bound==='true');
   await direct.getByRole('link',{name:'Cerrar',exact:true}).click();await direct.waitForURL(fixture.origin+'/profes/');await direct.close();
   // A direct visit has no previous page: Close uses the raffle landing as its fallback.
   await page.goto(fixture.origin+'/profes/resena/?raffle=resenas-2026');await page.waitForFunction(()=>document.querySelector('[data-review-link]')?.dataset.bound==='true');
   await page.getByRole('link',{name:'Cerrar',exact:true}).click();await page.waitForURL(fixture.origin+'/escribir-mi-resena/');
   // Close goes back exactly one entry (including its query) and preserves the unfinished review.
   const landing=fixture.origin+'/escribir-mi-resena/?source=back-check';
   await page.goto(landing);await page.getByText('Participaciones abiertas',{exact:true}).waitFor();
   await page.locator('[data-raffle-enter]').click();await page.locator('[data-raffle-auth-dialog][open]').waitFor();
   assert.equal(page.url(),landing);assert.equal(await page.locator('[data-campito-scene]').count(),1);
   assert.equal(await page.locator('[data-review-link-form]').count(),0);
   await page.getByText('Si participas en el sorteo, usamos tu cuenta para registrar tus oportunidades y contactarte si ganas.',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Continuar con Google',exact:true}).click();await page.locator('[data-review-link-form]').waitFor();
   assert.equal(fixture.state.submissions.length,0);
   const unfinished='Mi reseña sigue aquí al volver.';await page.locator('[data-review-text]').fill(unfinished);
   await page.getByRole('link',{name:'Cerrar',exact:true}).click();await page.waitForURL(landing);
   await page.locator('[data-raffle-enter]').click();await page.locator('[data-review-link-form]').waitFor();
   await page.waitForFunction(()=>document.querySelector('[data-review-link]')?.dataset.bound==='true');
   assert.equal(await page.locator('[data-review-text]').inputValue(),unfinished);assert.equal(fixture.state.submissions.length,0);
   const fields=['[data-other-university]','[data-professor-field]','[data-review-experience-field]','[data-review-course-field]','[data-review-rating-field]','[data-review-term-field]'];
   let previous=-1;for(const selector of fields){const field=page.locator(selector);assert.equal(await field.isVisible(),true);const box=await field.boundingBox();assert.ok(box.y>previous);previous=box.y;}
   assert.equal(await page.locator('[data-professor-input]').isDisabled(),true);
   assert.equal(new URL(page.url()).pathname,'/profes/resena/');assert.equal(await page.getByText('Conectar IA',{exact:false}).count(),0);assert.equal(fixture.state.authStarts,1);
   const consent=page.locator('[data-raffle-consent]');await consent.waitFor();await page.waitForFunction(()=>!document.querySelector('[data-raffle-consent]').disabled);
   assert.equal(await consent.isChecked(),false);assert.equal(await page.locator('[data-raffle-fields]').isVisible(),false);
   await experience();const preserved=await page.locator('[data-review-text]').inputValue();
   await page.locator('[data-university-clear]').click();assert.equal(await page.locator('[data-professor-chip]').isVisible(),false);
   await chooseUniversity('UPN');assert.equal(await page.locator('[data-review-text]').inputValue(),preserved);
   await page.locator('[data-university-clear]').click();await chooseUniversity('UPC');await professor();
   await consent.check();assert.equal(await page.locator('[data-course-input]').isVisible(),true);
   await page.locator('[data-review-submit]').click();await page.getByRole('alert').filter({hasText:'Escribe el curso'}).waitFor();assert.equal(fixture.state.submissions.length,0);
   // Typing is sufficient; no selection from autocomplete is required.
   await page.locator('[data-course-input]').fill('Curso escrito sin seleccionar una sugerencia');
   await page.locator('[data-review-term]').fill('2026-2');
   await page.waitForTimeout(250);assert.equal(await page.locator('[data-course-list]').isVisible(),false);
   // The account still needs to confirm the catalog university even for an existing professor.
   const sessionRoute=/\/api\/app\/session\/?$/;
   await page.route(sessionRoute,r=>r.fulfill({json:{authenticated:true,universityConfirmed:false}}));
   await page.locator('[data-review-submit]').click();
   await page.locator('[data-university-panel]').waitFor({timeout:3000});
   assert.equal(fixture.state.submissions.length,0);
   await page.unroute(sessionRoute);
   await page.route(/\/api\/app\/university\/?$/,r=>{
     assert.deepEqual(r.request().postDataJSON(),{universityId:1});
     return r.fulfill({json:{university:{id:1,name:'Universidad Peruana de Ciencias Aplicadas'}}});
   },{times:1});
   await page.locator('[data-university-confirm]').click();await page.locator('[data-review-done]').waitFor();
   assert.equal(fixture.state.authStarts,1);assert.equal(fixture.state.submissions.length,1);
   const submitted=fixture.state.submissions[0];assert.equal(submitted.professorId,7);assert.equal(submitted.term,'2026-2');assert.equal(submitted.courseName,'Curso escrito sin seleccionar una sugerencia');
   assert.deepEqual(submitted.raffle,{rulesVersion:'2026-12-07.3',experienceConfirmed:true,eligibilityConfirmed:true});
   await page.getByText('Tu código: CP-000001.',{exact:false}).waitFor();
   await page.getByRole('link',{name:'Ver mis participaciones',exact:true}).click();await page.getByText('Tu código: CP-000001',{exact:true}).waitFor();

   // Older drafts chose the professor first. Restore its university without losing zero rating or term.
   await page.evaluate(key=>sessionStorage.setItem(key,JSON.stringify({professor:{id:7,slug:'docente-ficticio-de-prueba',name:'Docente ficticio de prueba',universitySlug:'upc',university:'UPC'},newProfessor:null,university:null,otherUniversity:null,text:'Un borrador anterior con comentarios útiles sobre la clase.',rating:'0',term:'2026-2',courseQuery:'Curso del borrador anterior',pendingSubmit:false,savedAt:Date.now()})),draftKey);
   await page.goto(fixture.origin+'/profes/resena/?raffle=resenas-2026');await page.locator('[data-review-link-form]').waitFor();
   assert.equal(await page.locator('[data-university-chip-text]').textContent(),'Universidad Peruana de Ciencias Aplicadas');assert.equal(await page.locator('[data-professor-chip]').isVisible(),true);
   assert.equal(await page.locator('[data-review-rating]').inputValue(),'0');assert.equal(await page.locator('[data-review-term]').inputValue(),'2026-2');assert.equal(await page.locator('[data-course-input]').inputValue(),'Curso del borrador anterior');
   await page.evaluate(key=>sessionStorage.setItem(key,JSON.stringify({professor:null,newProfessor:'María Del Solar',university:null,otherUniversity:null,text:'Un borrador anterior de un profesor que todavía no aparece.',rating:'0',term:'2026-2',pendingSubmit:false,savedAt:Date.now()})),draftKey);
   await page.goto(fixture.origin+'/profes/resena/?raffle=resenas-2026');await page.waitForFunction(()=>!document.querySelector('[data-university-input]').disabled);
   await chooseUniversity('UPN');assert.equal(await page.locator('[data-professor-chip-text]').textContent(),'María Del Solar');
   assert.equal(await page.locator('[data-review-text]').inputValue(),'Un borrador anterior de un profesor que todavía no aparece.');
   await reset();

   // A second review needs a new explicit opt-in; visiting the landing never silently submits an old draft.
   await page.goto(fixture.origin+'/profes/resena/?raffle=resenas-2026');await experience();await page.waitForFunction(()=>!document.querySelector('[data-raffle-consent]').disabled);
   await consent.check();await page.locator('[data-course-input]').fill('Curso pendiente');await page.locator('[data-review-term]').fill('2026-2');
   await page.evaluate(key=>{const d=JSON.parse(sessionStorage.getItem(key));d.pendingSubmit=true;sessionStorage.setItem(key,JSON.stringify(d));},draftKey);
   await page.goto(fixture.origin+'/profes/resena/?raffle=resenas-2026');await page.locator('[data-review-link-form]').waitFor();assert.equal(fixture.state.submissions.length,1);
   assert.equal(await consent.isChecked(),true);assert.equal(await page.locator('[data-course-input]').inputValue(),'Curso pendiente');
   fixture.state.scenario='closed';await page.locator('[data-review-submit]').click();await page.getByRole('alert').filter({hasText:'El sorteo no está abierto'}).waitFor();
   assert.equal(fixture.state.submissions.length,1);assert.equal(await consent.isChecked(),true);
   await consent.uncheck();await page.locator('[data-review-rating]').selectOption('0');await page.locator('[data-review-submit]').click();await page.locator('[data-review-done]').waitFor();
   assert.equal(fixture.state.submissions.length,2);assert.equal(Object.hasOwn(fixture.state.submissions[1],'raffle'),false);assert.equal(fixture.state.submissions[1].rating,0);assert.equal(fixture.state.submissions[1].term,'2026-2');assert.equal(await page.locator('[data-done-raffle]').isVisible(),false);
   await page.locator('[data-review-another]').click();assert.equal(await consent.isChecked(),false);assert.equal(await page.locator('[data-raffle-fields]').isVisible(),false);

   // A failed campaign check blocks prize enrollment, not ordinary reviews or navigation.
   await reset();fixture.state.scenario='offline';await page.goto(fixture.origin+'/escribir-mi-resena/');await page.getByText('No pudimos comprobar el sorteo',{exact:true}).waitFor();await page.locator('[data-raffle-enter]').click();
   await page.locator('[data-raffle-retry]').waitFor();await experience();assert.equal(await consent.isChecked(),false);assert.equal(await consent.isDisabled(),true);
   await page.locator('[data-review-submit]').click();await page.locator('[data-review-done]').waitFor();assert.equal(fixture.state.submissions.length,3);assert.equal(Object.hasOwn(fixture.state.submissions[2],'raffle'),false);

   // An opted-in draft must survive an outage and a retry, with no unconsented plain submission.
   await reset();fixture.state.scenario='active';await page.goto(fixture.origin+'/profes/resena/?raffle=resenas-2026');await experience();await page.waitForFunction(()=>!document.querySelector('[data-raffle-consent]').disabled);await consent.check();await page.locator('[data-course-input]').fill('Curso de recuperación');await page.locator('[data-review-term]').fill('2026-2');
   fixture.state.scenario='offline';await page.locator('[data-review-submit]').click();await page.getByRole('alert').filter({hasText:'No pudimos comprobar el sorteo'}).waitFor();assert.equal(fixture.state.submissions.length,3);assert.equal(await consent.isChecked(),true);
   fixture.state.scenario='active';await page.locator('[data-raffle-retry]').click();await page.locator('[data-raffle-retry]').waitFor({state:'hidden'});assert.equal(await page.locator('[data-review-error]').isVisible(),false);await page.locator('[data-review-submit]').click();await page.locator('[data-review-done]').waitFor();assert.equal(fixture.state.submissions.length,4);assert.ok(fixture.state.submissions[3].raffle);
   // Adding a professor is available in the same form and keeps the selected university.
   await reset();fixture.state.noProfessor=true;fixture.state.universitySlug='upn';
   await page.goto(fixture.origin+'/profes/resena/?q=Ana%20Perez&university=upn&raffle=resenas-2026');
   await page.locator('[data-professor-list] li.resena__add').click();assert.equal(await page.locator('[data-university-chip-text]').textContent(),'Universidad Privada del Norte');
   await page.locator('[data-review-text]').fill('La docente explicó con ejemplos y devolvió comentarios sobre cada trabajo del curso.');
   await page.waitForFunction(()=>!document.querySelector('[data-raffle-consent]').disabled);await consent.check();await page.locator('[data-course-input]').fill('Curso del profe nuevo');await page.locator('[data-review-term]').fill('2026-2');
   await page.locator('[data-review-submit]').click();await page.locator('[data-review-done]').waitFor();
   assert.equal(fixture.state.submissions.length,5);assert.equal(fixture.state.submissions[4].newProfessorName,'Ana Perez');assert.equal(Object.hasOwn(fixture.state.submissions[4],'professorId'),false);
   await page.getByText('Tu participación está pendiente de revisión.',{exact:false}).waitFor();await page.getByText('Tu código: CP-000005.',{exact:false}).waitFor();
   // The production catalog may omit shortName: a known acronym must select its real ID, not create a school.
   await reset();await page.route(/\/api\/app\/universities\/?$/,r=>r.fulfill({json:{universities:[{id:99,name:'Universidad Privada del Norte',shortName:null}]}}));
   await page.goto(fixture.origin+'/escribir-mi-resena/');await page.getByRole('link',{name:'Escribir mi reseña',exact:true}).click();
   await page.locator('[data-university-input]').fill('UPN');await page.locator('[data-university-list] li').filter({hasText:'Universidad Privada del Norte'}).click();
   await page.getByRole('button',{name:'Agregar profesor',exact:true}).click();
   await page.locator('[data-professor-create-input]').fill('María Del Solar');await page.getByRole('button',{name:'Usar este profesor',exact:true}).click();
   assert.equal(await page.locator('[data-university-list] .resena__add').count(),0);
   assert.equal(await page.locator('[data-university-chip-text]').textContent(),'Universidad Privada del Norte');
   assert.equal(await page.evaluate(key=>JSON.parse(sessionStorage.getItem(key)).otherUniversity.id,draftKey),99);
   await page.unroute(/\/api\/app\/universities\/?$/);
   // Visible add actions work even when searching is unavailable, and preserve unfinished names.
   await reset();fixture.state.scenario='guest';let declaredUniversity=null;const declarations=[];
   await page.route(/\/api\/app\/profes\/review-search\/?\?/,r=>r.fulfill({status:503,json:{error:'Búsqueda local no disponible'}}));
   await page.route(/\/api\/app\/universities\/?$/,r=>r.fulfill({status:503,json:{error:'Lista local no disponible'}}));
   await page.route(/\/api\/app\/session\/?$/,r=>r.fulfill({json:{authenticated:fixture.state.scenario!=='guest',universityConfirmed:Boolean(declaredUniversity),university:declaredUniversity}}));
   await page.route(/\/api\/app\/university\/?$/,r=>{const body=r.request().postDataJSON();declarations.push(body);declaredUniversity={id:null,name:body.universityName};return r.fulfill({json:{university:declaredUniversity}});});
   await page.goto(fixture.origin+'/profes/resena/?raffle=resenas-2026');
   await page.getByRole('button',{name:'Continuar con Google',exact:true}).click();await page.locator('[data-review-link-form]').waitFor();
   const addUniversity=page.getByRole('button',{name:'Agregar universidad',exact:true});await addUniversity.waitFor();
   await page.locator('[data-university-input]').fill('Universidad Nueva');await page.locator('[data-university-list] .resena__note').waitFor();await addUniversity.click();
   const manualUniversity=page.getByRole('textbox',{name:'Nombre completo de tu universidad',exact:true});await manualUniversity.fill('');
   await page.getByRole('button',{name:'Usar esta universidad',exact:true}).click();await page.locator('[data-university-create-error]').waitFor();assert.deepEqual(declarations,[]);
   await manualUniversity.fill('Universidad Nueva de Prueba');await page.reload();assert.equal(await manualUniversity.inputValue(),'Universidad Nueva de Prueba');
   for(const checkWidth of [320,width]){await page.setViewportSize({width:checkWidth,height:812});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
   await page.getByRole('button',{name:'Usar esta universidad',exact:true}).click();
   const addProfessor=page.getByRole('button',{name:'Agregar profesor',exact:true});assert.equal(await addProfessor.isVisible(),true);
   await page.locator('[data-professor-input]').fill('No figura');await page.locator('[data-professor-list] .resena__add').waitFor();await addProfessor.click();
   const manualProfessor=page.getByRole('textbox',{name:'Nombre completo del profe',exact:true});await manualProfessor.fill('Ana');
   await page.getByRole('button',{name:'Usar este profesor',exact:true}).click();await page.locator('[data-professor-create-error]').waitFor();assert.equal(fixture.state.submissions.length,5);
   await manualProfessor.fill('María Del Solar');await page.reload();assert.equal(await manualProfessor.inputValue(),'María Del Solar');
   await manualProfessor.press('Escape');assert.equal(await page.locator('[data-professor-input]').inputValue(),'María Del Solar');
   await addProfessor.click();await manualProfessor.press('Enter');assert.equal(await page.locator('[data-professor-chip-text]').textContent(),'María Del Solar');
   await page.locator('[data-review-text]').fill('La docente explicó los temas con ejemplos y devolvió comentarios útiles sobre los trabajos.');
   await page.waitForFunction(()=>!document.querySelector('[data-raffle-consent]').disabled);await consent.check();await page.locator('[data-course-input]').fill('Curso de la universidad nueva');await page.locator('[data-review-term]').fill('2026-2');
   await page.locator('[data-review-submit]').click();await page.locator('[data-university-panel]').waitFor();assert.deepEqual(declarations,[]);
   await page.locator('[data-university-confirm]').click();await page.locator('[data-review-done]').waitFor();
   assert.deepEqual(declarations,[{universityName:'Universidad Nueva de Prueba'}]);assert.equal(fixture.state.submissions.length,6);
   assert.equal(fixture.state.submissions[5].newProfessorName,'María Del Solar');assert.equal(fixture.state.submissions[5].universitySlug,undefined);assert.ok(fixture.state.submissions[5].raffle);
   await page.getByText('Tu código: CP-000006.',{exact:false}).waitFor();assert.equal(fixture.state.authStarts,2);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);
   console.log(JSON.stringify({engine:engine.name(),width,result:'passed',localSubmissions:fixture.state.submissions.length,simulatedLogins:fixture.state.authStarts}));
  }finally{await context.close();}
 }}finally{await browser.close();}
}}finally{await fixture.close();}
