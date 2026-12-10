import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
await mkdir(new URL('../.test-results/review-raffle/',import.meta.url),{recursive:true});
import {chromium,webkit} from 'playwright';
import {startRaffleFixture} from './review-raffle-fixture.mjs';
const fixture=await startRaffleFixture();
try{for(const engine of [chromium,webkit]){
 const browser=await engine.launch({headless:true});
 try{for(const width of [375,1280]){
  fixture.state.noProfessor=false;fixture.state.universitySlug='upc';fixture.state.scenario='active';fixture.state.entries.length=0;fixture.state.submissions.length=0;
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),page=await context.newPage(),errors=[],outbound=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{if(new URL(route.request().url()).origin!==fixture.origin){outbound.push(route.request().url());return route.abort();}return route.continue();});
  await context.addInitScript(()=>localStorage.setItem('campus-university-choice-v1',JSON.stringify({version:1,university:{id:1,name:'UPC',shortName:'UPC'}})));
  try{
   await page.goto(fixture.origin+'/escribir-mi-resena/');await page.getByText('Participaciones abiertas',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   assert.equal(await page.locator('[data-raffle-count]').isVisible(),false);
   for(const [entries,text] of [[1,null],[4,null],[5,'5 participaciones registradas esta semana'],[12,'12 participaciones registradas esta semana']]){const handler=async route=>{const response=await route.fetch(),data=await response.json();data.rounds[0].validEntries=entries;await route.fulfill({response,json:data});};await page.route('**/api/app/review-raffle/',handler);await page.reload();await page.getByText('Participaciones abiertas',{exact:true}).waitFor();if(text)assert.equal(await page.locator('[data-raffle-count]').textContent(),text);else assert.equal(await page.locator('[data-raffle-count]').isVisible(),false);await page.unroute('**/api/app/review-raffle/',handler);await page.reload();await page.getByText('Participaciones abiertas',{exact:true}).waitFor();}
   await page.getByRole('link',{name:'Leer las bases',exact:true}).click();await page.getByRole('heading',{name:'Bases del sorteo de reseñas',exact:true}).waitFor();assert.equal(await page.getByText(/Solo reseñas nuevas enviadas/).isVisible(),true);
   await page.getByRole('link',{name:'Volver al sorteo',exact:true}).first().click();await page.getByText('Participaciones abiertas',{exact:true}).waitFor();
   // Keep coverage of the legacy chat modal. The landing's direct form is tested in review-link-raffle.e2e.mjs.
   assert.equal(await page.locator('.raffle-hero [data-raffle-enter]').getAttribute('href'),'/profes/resena/?raffle=resenas-2026');
   await page.goto(fixture.origin+'/app/asistente/?modal=review&raffle=resenas-2026');await page.getByRole('dialog').waitFor();
   await page.getByRole('textbox',{name:'Curso',exact:true}).fill('Curso');await page.getByRole('button',{name:/Curso ficticio de prueba/}).click();
   await page.getByRole('button',{name:/Docente ficticio de prueba/}).click();
   await page.getByRole('textbox',{name:'Tu experiencia',exact:true}).fill('Explicó con ejemplos claros y las evaluaciones incluyeron lo practicado.');
   const consent=page.getByRole('checkbox',{name:/Quiero participar/});await consent.waitFor();assert.equal(await consent.isChecked(),false);await consent.check();
   await page.getByRole('button',{name:'Revisar reseña',exact:true}).click();await page.getByRole('button',{name:'Confirmar y enviar',exact:true}).click();
   await page.getByText('Para participar, indica el curso, el ciclo y una experiencia propia de al menos 40 caracteres.',{exact:true}).first().waitFor();assert.equal(fixture.state.submissions.length,0);
   await page.getByRole('textbox',{name:/Ciclo/}).fill('2026-2');await page.getByRole('button',{name:'Revisar reseña',exact:true}).click();
   await page.getByRole('button',{name:'Confirmar y enviar',exact:true}).click();await page.getByRole('heading',{name:'Reseña recibida',exact:true}).waitFor();
   assert.equal(await page.getByText(/Tu código de participación: CP-000001/).isVisible(),true);assert.equal(fixture.state.submissions.length,1);assert.deepEqual(fixture.state.submissions[0].raffle,{rulesVersion:'2026-12-07.3',experienceConfirmed:true,eligibilityConfirmed:true});
   await page.getByRole('link',{name:'Consultar mis participaciones y los sorteos'}).click();await page.getByText('Válida: suma una participación',{exact:true}).waitFor();assert.equal(await page.locator('.raffle-mine__entry').count(),1);assert.equal(await page.getByText('Tu código: CP-000001',{exact:true}).isVisible(),true);assert.ok(!(await page.locator('.raffle-mine__entry').innerText()).includes(fixture.state.entries[0].ticket));
   fixture.state.scenario='offline';await page.reload();await page.getByText('No pudimos comprobar el sorteo',{exact:true}).waitFor();assert.notEqual(await page.locator('.raffle-hero [data-raffle-enter]').getAttribute('aria-disabled'),'true');
   fixture.state.scenario='guest';await page.getByRole('button',{name:'Volver a comprobar',exact:true}).click();await page.getByRole('button',{name:'Volver a cargar mis participaciones',exact:true}).click();await page.getByRole('link',{name:'Iniciar sesión para consultar',exact:true}).waitFor();
   fixture.state.scenario='drawn';await page.reload();await page.getByText('Fechas y resultados',{exact:true}).click();await page.getByRole('link',{name:'Ver acta del sorteo',exact:true}).waitFor();assert.ok((await page.locator('[data-round-status]').first().textContent()).includes('Premio pendiente de entrega'));
   fixture.state.scenario='held';await page.goto(fixture.origin+'/profes/upc/docente-ficticio-de-prueba/escribir/');
   await page.getByRole('combobox',{name:'Curso (opcional)',exact:true}).selectOption('11');
   await page.getByRole('textbox',{name:'Tu experiencia',exact:false}).fill('En esta prueba el docente explica bien, pero devuelve muy tarde los exámenes.');
   await page.getByRole('textbox',{name:'Ciclo (opcional)',exact:true}).fill('2026-2');
   await page.getByRole('checkbox',{name:/Quiero participar/}).check();await page.getByRole('button',{name:'Revisar mi reseña',exact:true}).click();
   await page.getByRole('button',{name:'Confirmar y enviar',exact:true}).click();await page.getByText(/Tu participación está pendiente de revisión/).waitFor();
   assert.equal(fixture.state.submissions.length,2);assert.ok(fixture.state.submissions[1].raffle);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   for(const slug of ['upn','ulima','palermo','ucv']){
    fixture.state.universitySlug=slug;fixture.state.scenario='active';
    await page.goto(fixture.origin+`/profes/${slug}/docente-ficticio-de-prueba/escribir/`);
    await page.getByRole('checkbox',{name:/Quiero participar/}).check();
    await page.getByRole('combobox',{name:'Curso (opcional)',exact:true}).selectOption('11');
    await page.getByRole('textbox',{name:'Tu experiencia',exact:false}).fill(`Experiencia propia de prueba en ${slug}: explicó con ejemplos y evaluó lo practicado.`);
    await page.getByRole('textbox',{name:'Ciclo (opcional)',exact:true}).fill('2026-2');
    await page.getByRole('button',{name:'Revisar mi reseña',exact:true}).click();await page.getByRole('button',{name:'Confirmar y enviar',exact:true}).click();
    await page.getByRole('heading',{name:'Reseña recibida',exact:true}).waitFor();
    const submitted=fixture.state.submissions.at(-1);assert.equal(submitted.universitySlug,slug);assert.equal(submitted.raffle.rulesVersion,'2026-12-07.3');
   }
   fixture.state.universitySlug='upn';await page.goto(fixture.origin+'/app/asistente/?modal=review&raffle=resenas-2026');
   await page.getByRole('dialog').waitFor();
   await page.getByRole('textbox',{name:'Curso',exact:true}).fill('Curso');await page.getByRole('button',{name:/Curso ficticio de prueba/}).click();
   await page.getByRole('button',{name:/Docente ficticio de prueba/}).click();await page.getByRole('checkbox',{name:/Quiero participar/}).check();
   await page.getByRole('textbox',{name:'Tu experiencia',exact:true}).fill('Otra experiencia propia en UPN: las prácticas y la devolución de exámenes me ayudaron bastante.');
   await page.getByRole('textbox',{name:/Ciclo/}).fill('2026-2');await page.getByRole('button',{name:'Revisar reseña',exact:true}).click();
   await page.getByRole('button',{name:'Confirmar y enviar',exact:true}).click();await page.getByRole('heading',{name:'Reseña recibida',exact:true}).waitFor();
   assert.equal(fixture.state.submissions.at(-1).raffle.rulesVersion,'2026-12-07.3');
   fixture.state.universitySlug='other';fixture.state.noProfessor=true;
   await page.goto(fixture.origin+'/app/asistente/?modal=review&raffle=resenas-2026');await page.getByRole('dialog').waitFor();
   await page.getByRole('textbox',{name:'Curso',exact:true}).fill('Curso');await page.getByRole('button',{name:/Curso ficticio de prueba/}).click();
   await page.getByRole('button',{name:'¿No aparece tu docente? Búscalo por nombre',exact:true}).click();
   await page.getByRole('textbox',{name:'Nombre del docente',exact:true}).fill('Ana Perez');
   await page.getByRole('button',{name:'No aparece: añadir «Ana Perez» como profesor nuevo',exact:true}).click();
   await page.getByRole('checkbox',{name:/Quiero participar/}).check();
   await page.getByRole('textbox',{name:'Tu experiencia',exact:true}).fill('Mi experiencia con la docente nueva fue buena: explicó los ejercicios y devolvió comentarios útiles.');
   await page.getByRole('textbox',{name:/Ciclo/}).fill('2026-2');await page.getByRole('button',{name:'Revisar reseña',exact:true}).click();
   await page.getByRole('button',{name:'Confirmar y enviar',exact:true}).click();await page.getByRole('heading',{name:'Reseña recibida',exact:true}).waitFor();
   await page.screenshot({path:new URL(`../.test-results/review-raffle/${engine.name()}-${width}-new-professor-pending.png`,import.meta.url).pathname,fullPage:true});
   const created=fixture.state.submissions.at(-1);assert.equal(created.newProfessorName,'Ana Perez');assert.equal(Object.hasOwn(created,'professorId'),false);assert.equal(created.courseName,'Curso ficticio de prueba');assert.equal(Object.hasOwn(created,'courseId'),false);assert.equal(created.raffle.rulesVersion,'2026-12-07.3');
   await page.getByText(/Tu participación está pendiente de revisión/).waitFor();
   if(engine===chromium&&width===375){
    const onboardingContext=await browser.newContext({viewport:{width:375,height:900},serviceWorkers:'block'}),onboarding=await onboardingContext.newPage();
    onboarding.on('pageerror',error=>errors.push(error.message));
    let confirmed=false,registered=null;
    await onboarding.route(/\/api\/app\/session\/?$/,async route=>{const response=await route.fetch();const original=await response.json();await route.fulfill({json:{...original,universityConfirmed:confirmed,university:registered??original.university}});});
    await onboarding.route(/\/api\/app\/university\/?$/,async route=>{const input=route.request().postDataJSON();registered={id:99,name:input.universityName+' (oficial)',shortName:null,coverage:false};confirmed=true;await route.fulfill({json:{university:registered}});});
    await onboarding.goto(fixture.origin+'/app/asistente/?modal=review&raffle=resenas-2026');
    await onboarding.getByRole('button',{name:'Buscar',exact:true}).click();
    await onboarding.getByRole('searchbox',{name:'Busca o elige tu universidad',exact:true}).fill('Universidad Registrada Nueva');
    await onboarding.getByRole('button',{name:'Añadir «Universidad Registrada Nueva»',exact:true}).click();
    await onboarding.getByRole('button',{name:'Empezar con Campus',exact:true}).click();
    await onboarding.getByRole('dialog').waitFor();await onboarding.getByRole('textbox',{name:'Curso',exact:true}).waitFor();
    assert.equal(registered.id,99);assert.equal(await onboarding.getByRole('alert').count(),0);assert.equal(await onboarding.evaluate(()=>JSON.parse(localStorage.getItem('campus-university-choice-v1')).university.id),99);
    await onboarding.getByRole('button',{name:'Cerrar reseña',exact:true}).click();await onboarding.waitForFunction(()=>document.body.style.overflow!=='hidden');await onboarding.unrouteAll({behavior:'wait'});await onboardingContext.close();
   }
   assert.deepEqual(errors,[]);console.log(JSON.stringify({engine:engine.name(),width,result:'passed',blockedExternalRequests:outbound.length}));
  }finally{await context.close();}
 }}finally{await browser.close();}
}}finally{await fixture.close();}
