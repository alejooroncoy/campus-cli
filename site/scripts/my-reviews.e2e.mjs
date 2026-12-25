// Local memory only: four consecutive reviews and private history on touch devices.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,webkit,devices} from 'playwright';
import {startRaffleFixture} from './review-raffle-fixture.mjs';
const fixture=await startRaffleFixture(),output=process.env.CAMPUS_MY_REVIEWS_SHOTS;
if(output)await mkdir(output,{recursive:true});
try{for(const [engine,device,label] of [[chromium,devices['Pixel 7'],'android'],[webkit,devices['iPhone 13'],'iphone']]){
 const browser=await engine.launch({headless:true}),context=await browser.newContext({...device,serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await context.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort());
 Object.assign(fixture.state,{scenario:'active',noProfessor:false,ownReviewsOffline:false,universitySlug:'upc',authStarts:0});fixture.state.submissions.length=0;fixture.state.savedReviews.length=0;
 const capture=async name=>{assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);if(output)await page.screenshot({path:`${output}/${label}-${name}.png`,fullPage:true,scale:'css'});};
 try{
  await page.goto(fixture.origin+'/app/mis-resenas/');await page.getByRole('heading',{name:'Aún no enviaste reseñas'}).waitFor();await capture('01-vacio');
  await page.getByRole('link',{name:'Escribir reseña',exact:true}).click();await page.locator('[data-review-link-form]').waitFor();
  await page.locator('[data-university-input]').fill('UPC');await page.locator('[data-university-list] li:not(.resena__add)').first().click();
  const names=['Docente ficticio de prueba','Ana Pérez','Rosa Quispe','Lucía Del Solar'];
  for(let i=0;i<4;i++){
   if(i){assert.equal(await page.locator('[data-university-chip-text]').innerText(),'Universidad Peruana de Ciencias Aplicadas');assert.equal(await page.locator('[data-review-term]').inputValue(),'2026-2');assert.equal(await page.locator('[data-review-text]').inputValue(),'');assert.equal(await page.locator('[data-professor-chip]').isVisible(),false);assert.equal(await page.locator('[data-review-rating]').inputValue(),'');}
   if(i===0){await page.locator('[data-professor-input]').fill('Docente');await page.locator('[data-professor-list] li:not(.resena__add)').first().click();}
   else {await page.getByRole('button',{name:'Agregar profesor',exact:true}).click();await page.locator('[data-professor-create-input]').fill(names[i]);await page.getByRole('button',{name:'Usar este profesor',exact:true}).click();}
   await page.locator('[data-review-text]').fill(`PRUEBA LOCAL ${i+1}. Explicó los temas con ejemplos y devolvió comentarios útiles para preparar los trabajos. Este texto es ilustrativo.`);
   await page.locator('[data-course-input]').fill('Curso de prueba '+(i+1));await page.locator('[data-review-rating]').selectOption(String(i));if(i===0)await page.locator('[data-review-term]').fill('2026-2');
   await page.getByRole('button',{name:'Enviar reseña',exact:true}).click();await page.locator('[data-review-done]').waitFor();
   assert.equal(await page.getByRole('heading',{name:'¿Tienes otra reseña?',exact:true}).isVisible(),true);assert.equal(await page.getByRole('link',{name:'Terminé',exact:true}).isVisible(),true);assert.equal(fixture.state.submissions.length,i+1);
   if(i<3)await page.getByRole('button',{name:'Escribir otra reseña',exact:true}).click();
  }
  assert.equal(fixture.state.authStarts,0);await capture('02-cuarta-enviada');
  await page.getByRole('link',{name:'Terminé',exact:true}).click();await page.locator('.my-review').nth(3).waitFor();
  assert.equal(await page.locator('.my-review').count(),4);assert.equal(await page.getByText('Publicada',{exact:true}).count(),1);assert.equal(await page.getByText('Pendiente',{exact:true}).count(),3);
  assert.deepEqual(await page.locator('.my-review h2').allTextContents(),names.toReversed());await capture('03-cuatro-resenas');
  await page.locator('.my-review').first().getByText('Leer reseña',{exact:true}).click();await page.getByText('Estamos revisando el nombre de tu profe y tu reseña.',{exact:true}).first().waitFor();await capture('04-abierta');
  await page.reload();await page.locator('.my-review').nth(3).waitFor();assert.equal(await page.locator('.my-review').count(),4);
  assert.match(await page.locator('.my-review').last().innerText(),/Nota 0\/10/);
  for(const width of [320,375,device.viewport.width]){await page.setViewportSize({width,height:device.viewport.height});await capture('ancho-'+width);}
  await page.setViewportSize(device.viewport);
  await page.getByRole('link',{name:'Mi perfil',exact:true}).filter({visible:true}).last().click();await page.locator('[data-app-profile-authenticated]').waitFor();
  await page.locator('[data-profile-more] > summary').click();await page.locator('.profile-reviews-link').click();await page.locator('.my-review').nth(3).waitFor();assert.equal(await page.locator('.my-review').count(),4);
  fixture.state.savedReviews=Array.from({length:25},(_,i)=>({...fixture.state.savedReviews[0],id:i+1,professor:{id:i+100,name:i===24?'Docente con un nombre muy largo para comprobar el ajuste en celular':'Docente de prueba '+(i+1)},text:i===24?'<img src=x onerror=alert(1)> Texto ilustrativo, no una imagen.':'Opinión ilustrativa '+(i+1),university:i===24?'Universidad Nueva de Ciencia y Tecnología de Prueba':fixture.state.savedReviews[0].university,status:i===23?'not_published':'pending',statusMessage:i===23?'Esta reseña no se publica.':'Estamos revisando tu reseña.'}));
  await page.reload();await page.locator('.my-review').nth(19).waitFor();assert.equal(await page.locator('.my-review img').count(),0);await capture('05-lista-larga');
  fixture.state.ownReviewsOffline=true;await page.getByRole('button',{name:'Ver más reseñas',exact:true}).click();await page.getByText('No pudimos cargar más reseñas. Las que ya abriste siguen aquí.',{exact:true}).waitFor();assert.equal(await page.locator('.my-review').count(),20);
  fixture.state.ownReviewsOffline=false;await page.getByRole('button',{name:'Volver a intentar',exact:true}).click();await page.locator('.my-review').nth(24).waitFor();assert.equal(await page.locator('.my-review').count(),25);assert.equal(await page.getByRole('button',{name:'Ver más reseñas',exact:true}).isVisible(),false);
  fixture.state.ownReviewsOffline=true;await page.reload();await page.getByText('No pudimos cargar tus reseñas.',{exact:true}).waitFor();await capture('06-error');
  fixture.state.ownReviewsOffline=false;await page.getByRole('button',{name:'Volver a intentar',exact:true}).click();await page.locator('.my-review').nth(19).waitFor();
  fixture.state.scenario='guest';await page.reload();await page.getByRole('heading',{name:'Entra para ver tus reseñas'}).waitFor();assert.equal(await page.locator('.my-review').count(),0);assert.equal(await page.locator('[data-my-reviews-write]').isVisible(),false);assert.match(await page.getByRole('link',{name:'Continuar con Google',exact:true}).getAttribute('href'),/return=%2Fapp%2Fmis-resenas%2F/);await capture('07-sin-sesion');
  assert.deepEqual(errors,[]);console.log(JSON.stringify({device:label,engine:engine.name(),result:'passed',consecutiveReviews:4,repeatedLogins:0,universityAndTermPreserved:true,historyAcrossUniversities:true,pagination:25,retryPreservesList:true,guestPrivacy:true,htmlEscaped:true}));
 }finally{await context.close();await browser.close();}
}}finally{await fixture.close();}
