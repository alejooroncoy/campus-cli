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
  await page.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort());
  const reset=async()=>{await page.goto(fixture.origin+'/profes/resena/');await page.evaluate(key=>sessionStorage.removeItem(key),draftKey);};
  const professor=async()=>{
   await page.locator('[data-professor-input]').fill('Docente');
   await page.locator('[data-professor-list] li:not(.resena__add)').filter({hasText:'Docente ficticio de prueba'}).click();
  };
  const experience=async()=>{await professor();await page.locator('[data-review-text]').fill('Explicó los temas con ejemplos claros y evaluó lo practicado durante las clases.');};
  try{
   await page.goto(fixture.origin+'/sorteos/');await page.getByText('Participaciones abiertas',{exact:true}).waitFor();
   await page.locator('[data-raffle-enter]').click();await page.locator('[data-review-link-form]').waitFor();
   assert.equal(new URL(page.url()).pathname,'/profes/resena/');assert.equal(await page.getByText('Conectar IA',{exact:false}).count(),0);assert.equal(fixture.state.authStarts,0);
   const consent=page.locator('[data-raffle-consent]');await consent.waitFor();await page.waitForFunction(()=>!document.querySelector('[data-raffle-consent]').disabled);
   assert.equal(await consent.isChecked(),false);assert.equal(await page.locator('[data-raffle-fields]').isVisible(),false);
   await experience();await consent.check();assert.equal(await page.locator('[data-course-input]').isVisible(),true);
   await page.locator('[data-review-submit]').click();await page.getByRole('alert').filter({hasText:'Escribe el curso'}).waitFor();assert.equal(fixture.state.submissions.length,0);
   // Typing is sufficient; no selection from autocomplete is required.
   await page.locator('[data-course-input]').fill('Curso escrito sin seleccionar una sugerencia');
   await page.locator('[data-review-term]').fill('2026-2');
   await page.waitForTimeout(250);assert.equal(await page.locator('[data-course-list]').isVisible(),false);
   await page.locator('[data-review-submit]').click();await page.locator('[data-review-done]').waitFor();
   assert.equal(fixture.state.authStarts,1);assert.equal(fixture.state.submissions.length,1);
   const submitted=fixture.state.submissions[0];assert.equal(submitted.professorId,7);assert.equal(submitted.term,'2026-2');assert.equal(submitted.courseName,'Curso escrito sin seleccionar una sugerencia');
   assert.deepEqual(submitted.raffle,{rulesVersion:'2026-12-07.3',experienceConfirmed:true,eligibilityConfirmed:true});
   await page.getByText('Tu código: CP-000001.',{exact:false}).waitFor();
   await page.getByRole('link',{name:'Ver mis participaciones',exact:true}).click();await page.getByText('Tu código: CP-000001',{exact:true}).waitFor();

   // A second review needs a new explicit opt-in; visiting the landing never silently submits an old draft.
   await page.goto(fixture.origin+'/profes/resena/?raffle=resenas-2026');await experience();await page.waitForFunction(()=>!document.querySelector('[data-raffle-consent]').disabled);
   await consent.check();await page.locator('[data-course-input]').fill('Curso pendiente');await page.locator('[data-review-term]').fill('2026-2');
   await page.evaluate(key=>{const d=JSON.parse(sessionStorage.getItem(key));d.pendingSubmit=true;sessionStorage.setItem(key,JSON.stringify(d));},draftKey);
   await page.goto(fixture.origin+'/profes/resena/?raffle=resenas-2026');await page.locator('[data-review-link-form]').waitFor();assert.equal(fixture.state.submissions.length,1);
   assert.equal(await consent.isChecked(),true);assert.equal(await page.locator('[data-course-input]').inputValue(),'Curso pendiente');
   fixture.state.scenario='closed';await page.locator('[data-review-submit]').click();await page.getByRole('alert').filter({hasText:'El sorteo no está abierto'}).waitFor();
   assert.equal(fixture.state.submissions.length,1);assert.equal(await consent.isChecked(),true);
   await consent.uncheck();await page.locator('[data-review-submit]').click();await page.locator('[data-review-done]').waitFor();
   assert.equal(fixture.state.submissions.length,2);assert.equal(Object.hasOwn(fixture.state.submissions[1],'raffle'),false);assert.equal(await page.locator('[data-done-raffle]').isVisible(),false);
   await page.locator('[data-review-another]').click();assert.equal(await consent.isChecked(),false);assert.equal(await page.locator('[data-raffle-fields]').isVisible(),false);

   // A failed campaign check blocks prize enrollment, not ordinary reviews or navigation.
   await reset();fixture.state.scenario='offline';await page.goto(fixture.origin+'/sorteos/');await page.getByText('No pudimos comprobar el sorteo',{exact:true}).waitFor();await page.locator('[data-raffle-enter]').click();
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
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);
   console.log(JSON.stringify({engine:engine.name(),width,result:'passed',localSubmissions:fixture.state.submissions.length,simulatedLogins:fixture.state.authStarts}));
  }finally{await context.close();}
 }}finally{await browser.close();}
}}finally{await fixture.close();}
