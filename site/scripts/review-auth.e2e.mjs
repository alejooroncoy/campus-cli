// Local-only mobile auth transitions. Google is simulated; review writes stay in memory.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,webkit,devices} from 'playwright';
import {startRaffleFixture} from './review-raffle-fixture.mjs';

const fixture=await startRaffleFixture(),draftKey='campus-review-link:v1';
const output=process.env.CAMPUS_REVIEW_AUTH_SHOTS;
if(output)await mkdir(output,{recursive:true});
try{for(const [engine,device,label] of [[chromium,devices['Pixel 7'],'android'],[webkit,devices['iPhone 13'],'iphone']]){
 const browser=await engine.launch({headless:true});
 const context=await browser.newContext({...device,serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 fixture.state.scenario='guest';fixture.state.universitySlug='upc';fixture.state.noProfessor=false;
 fixture.state.authStarts=0;fixture.state.submissions.length=0;fixture.state.entries.length=0;fixture.state.authNoReferrer=false;
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort());
 const capture=async(name)=>{assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);if(output){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:`${output}/${label}-${name}.png`,fullPage:!(await page.locator('[data-raffle-auth-dialog][open]').count()),scale:'css'});}};
 const login=async()=>{await page.getByRole('button',{name:'Continuar con Google',exact:true}).tap();await page.locator('[data-review-link-form]').waitFor();};
 try{
  await page.goto(fixture.origin+'/escribir-mi-resena/');
  assert.equal(await page.locator('[data-campito-scene]').count(),1);assert.equal(await page.locator('[data-review-link]').count(),0);
  assert.equal(await page.locator('[data-raffle-auth-dialog]').isVisible(),false);
  await capture('00-landing-campito');
  await page.getByRole('link',{name:'Escribir mi reseña',exact:true}).tap();
  const dialog=page.locator('[data-raffle-auth-dialog]');await dialog.waitFor();
  assert.equal(new URL(page.url()).pathname,'/escribir-mi-resena/');assert.equal(await page.locator('[data-review-link-form]').count(),0);
  assert.match(await dialog.innerText(),/Tu experiencia ayuda a elegir mejor/);
  assert.match(await dialog.innerText(),/registrar tus oportunidades y contactarte si ganas/);
  const button=await page.locator('[data-raffle-auth-continue]').boundingBox();assert.ok(button.height>=44);
  await capture('01-antes-de-google');
  await page.setViewportSize({width:320,height:700});await capture('02-acceso-320');await page.setViewportSize(device.viewport);
  await page.getByRole('button',{name:'Cerrar acceso con Google',exact:true}).tap();assert.equal(await dialog.isVisible(),false);
  await page.getByRole('link',{name:'Escribir mi reseña',exact:true}).tap();await dialog.waitFor();await page.keyboard.press('Escape');assert.equal(await dialog.isVisible(),false);
  await page.getByRole('link',{name:'Escribir mi reseña',exact:true}).tap();await dialog.waitFor();

  // Cancelling Google goes back to the landing; re-entering shows the gate without a redirect loop.
  await page.route(/\/api\/app\/auth\/start\?/,r=>r.fulfill({contentType:'text/html',body:'<h1>Acceso local cancelado</h1>'}));
  await page.getByRole('button',{name:'Continuar con Google',exact:true}).tap();await page.getByRole('heading',{name:'Acceso local cancelado'}).waitFor();
  await page.goBack();await page.waitForURL(fixture.origin+'/escribir-mi-resena/');
  await page.getByRole('link',{name:'Escribir mi reseña',exact:true}).tap();await dialog.waitFor();
  assert.equal(fixture.state.submissions.length,0);assert.equal(fixture.state.authStarts,0);
  await page.unroute(/\/api\/app\/auth\/start\?/);
  // A real OAuth provider can suppress the referrer when returning to the plain form URL.
  fixture.state.authNoReferrer=true;

  // Migrate an old pending-submit draft: auth restores every field, but never sends it.
  const draft={professor:{id:7,slug:'docente-ficticio-de-prueba',name:'Docente ficticio de prueba',universitySlug:'upc',university:'UPC'},newProfessor:null,university:'upc',otherUniversity:null,
   course:null,courseQuery:'Curso guardado antes de Google',text:'Explicó los temas con ejemplos claros y evaluó lo practicado en las clases.',rating:'0',term:'2026-2',raffleEntry:true,raffleRulesVersion:'2026-12-07.3',pendingSubmit:true,savedAt:Date.now()};
  await page.evaluate(([key,value])=>sessionStorage.setItem(key,JSON.stringify(value)),[draftKey,draft]);
  await login();
  fixture.state.authNoReferrer=false;
  assert.equal(new URL(page.url()).pathname,'/profes/resena/');assert.equal(fixture.state.authStarts,1);assert.equal(fixture.state.submissions.length,0);
  assert.equal(await page.evaluate(()=>document.referrer),'');
  assert.equal(await page.getByRole('link',{name:'Cerrar',exact:true}).getAttribute('href'),'/escribir-mi-resena/');
  await page.getByRole('link',{name:'Cerrar',exact:true}).tap();await page.waitForURL(fixture.origin+'/escribir-mi-resena/');
  assert.equal(await page.locator('[data-campito-scene]').count(),1);
  await page.getByRole('link',{name:'Escribir mi reseña',exact:true}).tap();await page.locator('[data-review-link-form]').waitFor();
  assert.equal(await page.locator('[data-review-text]').inputValue(),draft.text);
  assert.equal(await page.locator('[data-review-rating]').inputValue(),'0');assert.equal(await page.locator('[data-course-input]').inputValue(),draft.courseQuery);assert.equal(await page.locator('[data-review-term]').inputValue(),'2026-2');
  assert.equal(await page.locator('[data-raffle-consent]').isChecked(),true);
  assert.equal(await page.locator('[data-review-auth]').isVisible(),false);
  await capture('03-borrador-recuperado');
  await page.getByRole('button',{name:'Enviar reseña',exact:true}).tap();await page.locator('[data-review-done]').waitFor();
  assert.equal(fixture.state.submissions.length,1);assert.equal(fixture.state.authStarts,1);assert.equal(fixture.state.submissions[0].rating,0);assert.ok(fixture.state.submissions[0].raffle);
  await capture('04-enviada');

  // An existing session skips the gate. A session lost while writing asks explicitly to reconnect.
  await page.goto(fixture.origin+'/profes/resena/');await page.locator('[data-review-link-form]').waitFor();
  assert.equal(await page.locator('[data-review-auth]').isVisible(),false);
  await page.locator('[data-university-input]').fill('UPC');await page.locator('[data-university-list] li:not(.resena__add)').first().tap();
  await page.locator('[data-professor-input]').fill('Docente');await page.locator('[data-professor-list] li:not(.resena__add)').first().tap();
  const expiredText='Este borrador se conserva cuando la sesión termina mientras escribo.';
  await page.locator('[data-review-text]').fill(expiredText);await page.locator('[data-course-input]').fill('Curso conservado');await page.locator('[data-review-rating]').selectOption('8');await page.locator('[data-review-term]').fill('2026-1');
  fixture.state.scenario='guest';await page.getByRole('button',{name:'Enviar reseña',exact:true}).tap();
  await page.getByText('Tu sesión terminó. Tu borrador está guardado. Vuelve a entrar para revisarlo y enviarlo.',{exact:true}).waitFor();
  assert.equal(fixture.state.authStarts,1);assert.equal(fixture.state.submissions.length,1);
  await login();assert.equal(await page.locator('[data-review-text]').inputValue(),expiredText);assert.equal(await page.locator('[data-review-rating]').inputValue(),'8');assert.equal(await page.locator('[data-review-term]').inputValue(),'2026-1');assert.equal(await page.locator('[data-course-input]').inputValue(),'Curso conservado');
  assert.equal(fixture.state.submissions.length,1);
  await page.getByRole('button',{name:'Enviar reseña',exact:true}).tap();await page.locator('[data-review-done]').waitFor();assert.equal(fixture.state.submissions.length,2);assert.equal(fixture.state.authStarts,2);

  // Session-check outages keep the form hidden and offer a working recovery action.
  await page.route(/\/api\/app\/session\/?$/,r=>r.fulfill({status:503,json:{error:'Fallo local'}}));
  await page.goto(fixture.origin+'/profes/resena/');await page.getByText('No pudimos comprobar tu sesión. Continúa con Google para entrar.',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-review-link-form]').isVisible(),false);assert.equal(await page.locator('[data-review-login]').isEnabled(),true);
  assert.equal(await page.locator('[data-review-auth-raffle]').isVisible(),false);
  fixture.state.scenario='inactive';await page.reload();await page.waitForFunction(()=>document.querySelector('[data-review-auth-raffle]').hidden);
  fixture.state.scenario='active';
  await page.unroute(/\/api\/app\/session\/?$/);await login();assert.equal(fixture.state.submissions.length,2);

  // Search intent and the campaign survive Google even before a review has been started.
  fixture.state.scenario='guest';fixture.state.noProfessor=true;
  await page.evaluate(key=>sessionStorage.removeItem(key),draftKey);
  await page.goto(fixture.origin+'/profes/resena/?q=Ana%20Perez&university=upn&raffle=resenas-2026');await login();
  assert.equal(await page.locator('[data-professor-input]').inputValue(),'Ana Perez');assert.equal(await page.locator('[data-university-chip-text]').textContent(),'Universidad Privada del Norte');
  assert.equal(await page.locator('[data-review-raffle]').isVisible(),true);assert.equal(await page.locator('[data-raffle-consent]').isChecked(),false);
  assert.equal(fixture.state.submissions.length,2);assert.deepEqual(errors,[]);
  // Old links keep their query; newly shared links contain only the readable route.
  for(const alias of ['/profes/resena/','/resena/']){
   await page.goto(fixture.origin+alias+'?q=Ana%20Perez&university=upn');
   assert.equal(new URL(page.url()).pathname,'/profes/resena/');
   assert.equal(new URL(page.url()).searchParams.get('q'),'Ana Perez');
  }
  for(const alias of ['/sorteos/','/sorteo/']){
   await page.goto(fixture.origin+alias);assert.equal(new URL(page.url()).pathname,'/escribir-mi-resena/');
   assert.equal(await page.locator('[data-campito-scene]').count(),1);assert.equal(await page.locator('[data-review-link]').count(),0);
  }
  console.log(JSON.stringify({device:label,result:'passed',simulatedLogins:fixture.state.authStarts,localSubmissions:fixture.state.submissions.length,cancelledLogin:true,expiredSession:true,legacyPendingDraft:true,searchAndRafflePreserved:true}));
 }finally{await context.close();await browser.close();}
}}finally{await fixture.close();}
