import {createServer} from 'node:http';
import {readFile,stat,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const root=resolve('dist');
const server=createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://localhost');let path=resolve(root,'.'+url.pathname);
 if(!path.startsWith(root+'/'))throw Error();
 if((await stat(path)).isDirectory())path=resolve(path,'index.html');
 res.writeHead(200,{'content-type':({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'})[extname(path)]??'application/octet-stream'});res.end(await readFile(path));
}catch{res.writeHead(404);res.end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true});

const id='11111111-1111-4111-8111-111111111111';
// `coverage` lo devuelve el backend en GET /api/app/universities (hoy: UPC, UPN y Palermo; Pacífico no).
const university={id:1,name:'Universidad Peruana de Ciencias Aplicadas',shortName:'UPC',coverage:true};
const otherUniversity={id:2,name:'Universidad de prueba',shortName:'PRUEBA',coverage:false};
const addedUniversities=[{id:40,name:'Universidad Privada del Norte',shortName:null,code:'UPN',coverage:true},{id:90,name:'Universidad de Palermo',shortName:'UP',code:'UP',country:'Argentina',coverage:true},{id:25,name:'Universidad del Pacífico',shortName:null,code:'UP',country:'Perú',coverage:false}];
const samples=[
 ['professor_reviews','¿Qué dicen los estudiantes de Luis Vives?'],
 ['course_professors','¿Qué profesores hay para Cálculo I?'],
 ['grade_workbook','Quiero un Excel para calcular mis promedios.'],
];
async function fixture(width,scenario,run,options={}) {
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
 const page=await context.newPage(),errors=[],requests=[];
 page.on('pageerror',error=>errors.push(error.message));
 const state={authenticated:true,remaining:25,unavailable:false,fail:false,catalogFail:false,universityWrites:[],...options};
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());if(url.origin!==base)return route.abort();
  if(url.pathname.startsWith('/app/asistente/c/')&&route.request().isNavigationRequest()){
   return route.fulfill({contentType:'text/html',path:resolve(root,'app/asistente/index.html')});
  }
  if(!url.pathname.startsWith('/api/app/'))return route.continue();
  const path=url.pathname.replace(/\/$/,'');
  const json=data=>route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
  if(path==='/api/app/session'){
   if(state.unavailable)return route.fulfill({status:503,contentType:'application/json',body:'{}'});
   return json({authenticated:false,analyticsAudience:'test',plan:'anon',aiReady:true,profesAvailable:true,usage:{remaining:state.remaining,limit:25,period:'trial'},banner:{connected:false},features:{schedulePlanning:false},...(state.authenticated?{authenticated:true,email:'fixture@example.test',plan:'free',universityConfirmed:!!state.savedUniversity,university:state.savedUniversity,profesAvailable:state.savedUniversity?.coverage===true}:{})});
  }
  if(path==='/api/app/universities'){
   if(state.catalogFail)return route.fulfill({status:503,contentType:'application/json',body:'{}'});
   return json({universities:[university,otherUniversity,...addedUniversities]});
  }
  if(path==='/api/app/university'){
   const input=route.request().postDataJSON();state.universityWrites.push(input);
   await new Promise(resolve=>setTimeout(resolve,50));
   if(state.universityFail)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'No se pudo guardar la universidad sintética.'})});
   state.savedUniversity=input.universityName?{id:null,name:input.universityName,shortName:null}:[university,otherUniversity,...addedUniversities].find(u=>u.id===input.universityId);
   return json({universityConfirmed:true,university:state.savedUniversity});
  }
  if(path==='/api/app/profes/conversations')return json({conversations:state.history??[]});
  if(path==='/api/app/profes/conversation'&&state.loadChat)return state.loadChat(url.searchParams.get('id'),route,json);
  if(path==='/api/app/profes/conversation'&&state.history)return json({
   messages:[{id:'older',role:'user',content:'Pregunta de otro chat'}],hasMore:false,
  });
  if(path==='/api/app/profes/message'){
   requests.push(route.request().postDataJSON());
   // Hold the response long enough to exercise repeated taps during an active turn.
   await (state.hold ?? new Promise(resolve=>setTimeout(resolve,100)));
   if(state.fail)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Fallo sintético',code:'AI_FAILED'})});
   return route.fulfill({contentType:'application/x-ndjson',headers:{'X-Campus-Trace-Id':'22222222-2222-4222-8222-222222222222'},body:JSON.stringify({type:'answer',answer:'Respuesta sintética para comprobar el inicio.',conversationId:'11111111-1111-4111-8111-111111111111',title:'Fixture',usage:{remaining:24,limit:25,period:'trial'}})+'\n'});
  }
  return json({});
 });
 const events=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('campus-analytics-debug')??'[]'));
 const enter=async()=>{
  await page.goto(base+'/app/asistente/');
  await page.getByRole('heading',{name:'¿Dónde estudias?'}).waitFor();
  await page.getByRole('radio',{name:/Universidad Peruana de Ciencias Aplicadas/}).check();
  await page.locator('section.app-profes-ai').waitFor();
 };
 try {await run({page,state,requests,events,enter});assert.deepEqual(errors,[]);console.log(JSON.stringify({width,scenario,result:'passed'}));}
 finally {await context.close();}
}
try {
 for(const choice of addedUniversities.filter(u=>u.code==='UP')){
  await fixture(390,choice.name+' profile rejects ambiguity and saves once after retry',async({page,state})=>{
   await page.goto(base+'/app/perfil/');
   const input=page.getByLabel('Tu universidad',{exact:true});await input.waitFor();
   await page.waitForFunction(()=>Array.from(document.querySelectorAll('[data-app-university-options] option')).some(o=>o.value.includes('Universidad de Palermo')));
   await input.fill('UP');await page.getByRole('button',{name:'Guardar y continuar'}).click();
   await page.locator('[data-app-university-status]').filter({hasText:'UP identifica a dos universidades'}).waitFor();assert.equal(state.universityWrites.length,0);
   await input.fill(choice.name);await page.getByRole('button',{name:'Guardar y continuar'}).click();
   await page.locator('[data-app-university-status]').filter({hasText:'No se pudo guardar la universidad sintética.'}).waitFor();assert.equal(state.universityWrites.length,1);
   state.universityFail=false;
   await page.getByRole('button',{name:'Guardar y continuar'}).click();
   await page.locator('[data-app-university-name]').filter({hasText:choice.name+' · '+choice.country}).waitFor();
   assert.equal(state.universityWrites.length,2);assert.ok(state.universityWrites.every(write=>write.universityId===choice.id));
  },{authenticated:true,universityFail:true});
 }
 for(const width of [390,1100]) {
  for(const choice of addedUniversities)for(const method of ['quick','search']) {
   // Sin cobertura no se sugiere: solo se llega a ella buscándola.
   if(!choice.coverage&&method==='quick')continue;
   await fixture(width,choice.name+' opens chat via '+method,async({page,state,requests,events})=>{
    await page.goto(base+'/app/asistente/');
    if(!choice.coverage)assert.equal(await page.getByRole('radio',{name:new RegExp(choice.name)}).count(),0,'An uncovered university is not suggested');
    const radio=page.getByRole('radio',{name:new RegExp(choice.name)});
    if(choice.coverage)await radio.waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    const continueButton=page.getByRole('button',{name:'Empezar con Campus',exact:true});
    assert.equal(await continueButton.isDisabled(),true);
    if(choice.code==='UPN'&&method==='quick'){
      await mkdir('.test-results/first-question',{recursive:true});
      await page.screenshot({path:`.test-results/first-question/selector-${width}.png`,fullPage:true});
    }
    if(method==='search') {
      await page.getByRole('button',{name:'Buscar',exact:true}).click();
      await page.getByLabel('Busca o elige tu universidad').fill(choice.code);
      if(choice.code==='UP') {
        assert.equal(await page.getByRole('radio').count(),2);
        assert.equal(await continueButton.isDisabled(),true);
        assert.equal(requests.length,0);assert.equal(await page.getByRole('textbox',{name:'Escribe tu pregunta a Campito'}).count(),0);
        if(choice.country==='Argentina')await page.screenshot({path:`.test-results/first-question/up-search-${width}.png`,fullPage:true});
        await page.getByLabel('Busca o elige tu universidad').fill(choice.name);
      }
    }
    await radio.check();
    assert.equal(await page.getByRole('textbox',{name:'Escribe tu pregunta a Campito'}).count(),0,'Selecting a row waits for the same explicit continue action');
    if(choice.country)await radio.locator('..').getByText('UP · '+choice.country,{exact:true}).waitFor();
    await continueButton.click();
    await page.getByRole('group',{name:'Ideas para empezar'}).waitFor();
    if(choice.code==='UP')await page.getByRole('button',{name:new RegExp(choice.name+' · '+choice.country)}).waitFor();
    await page.reload();
    await page.getByRole('group',{name:'Ideas para empezar'}).waitFor();
    await page.getByRole('textbox',{name:'Escribe tu pregunta a Campito'}).fill('Opiniones de profesores');
    await page.getByRole('button',{name:'Enviar pregunta',exact:true}).click();
    await page.getByText('Respuesta sintética para comprobar el inicio.',{exact:true}).waitFor();
    assert.equal(requests.length,1);assert.equal(requests[0].universityId,undefined);assert.equal(state.savedUniversity.id,choice.id);
    assert.ok((await events()).some(e=>e.event==='campus_university_selected'&&e.properties.supported===choice.coverage));
   });
  }
  for(const [example,prompt] of samples) {
   await fixture(width,'UPC selection opens chat and starts '+example,async({page,requests,events,enter})=>{
    await enter();
    const starters=page.getByRole('group',{name:'Ideas para empezar'});
    await starters.waitFor();assert.equal(await starters.getByRole('button').count(),3);
    assert.equal(await page.getByRole('button',{name:'Continuar',exact:true}).count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    if(example==='professor_reviews'){
     await mkdir('.test-results/first-question',{recursive:true});
     await page.screenshot({path:`.test-results/first-question/${width}.png`,fullPage:true});
    }
    // Two synchronous clicks must consume only one question.
    await starters.getByRole('button',{name:prompt,exact:true}).evaluate(button=>{button.click();button.click();});
    await page.getByText('Respuesta sintética para comprobar el inicio.',{exact:true}).waitFor();
    assert.equal(requests.length,1);assert.equal(requests[0].message,prompt);assert.equal(requests[0].universityId,undefined);
    assert.equal(await starters.count(),0);
    const tracked=await events();
    assert.equal(tracked.filter(item=>item.event==='campus_agent_examples_viewed').length,1);
    const started=tracked.filter(item=>item.event==='campus_agent_example_started');
    assert.equal(started.length,1);assert.equal(started[0].properties.example,example);
    assert.equal(tracked.filter(item=>item.event==='campus_question_submitted').length,1);
    assert.ok(tracked.some(item=>item.event==='campus_university_selected'&&item.properties.selection_method==='quick'&&item.properties.supported===true));
    assert.ok(!JSON.stringify(tracked).includes(prompt));
   });
  }
  await fixture(width,'typed questions are preserved and hide examples',async({page,requests,events,enter})=>{
   await enter();const input=page.getByRole('textbox',{name:'Escribe tu pregunta a Campito'});
   await input.fill('Mi consulta propia');assert.equal(await page.getByRole('group',{name:'Ideas para empezar'}).count(),0);
   await page.getByRole('button',{name:'Enviar pregunta',exact:true}).click();
   await page.getByText('Respuesta sintética para comprobar el inicio.',{exact:true}).waitFor();
   assert.equal(requests.length,1);assert.equal(requests[0].message,'Mi consulta propia');
   assert.equal((await events()).filter(item=>item.event==='campus_agent_example_started').length,0);
  });
 }
 for(const width of [390,1100])for(const authenticated of [true])for(const custom of [false,true]){
  await fixture(width,`onboarding ${authenticated?'account':'guest'} ${custom?'unlisted':'uncovered catalog'} university keeps the chat available`,async({page,state,requests,events})=>{
   await page.goto(base+'/app/asistente/');
   await page.getByRole('button',{name:'Buscar',exact:true}).click();
   const input=page.getByLabel('Busca o elige tu universidad');await input.waitFor();
   const name=custom?'Universidad fuera del catálogo':otherUniversity.name;
   await input.fill(name);
   if(custom){
    await page.getByRole('button',{name:/^Añadir/}).click();
    await page.getByLabel('Nombre de tu universidad',{exact:true}).fill(name);
   }else await page.getByRole('radio',{name:new RegExp(name)}).check();
   await page.getByText('Podrás usar el agente para estudiar y preparar tus trabajos.',{exact:false}).waitFor();
   const enter=page.getByRole('button',{name:'Empezar con Campus',exact:true});
   await enter.evaluate(button=>{button.click();button.click();});
   await page.getByRole('group',{name:'Ideas para empezar'}).waitFor();
   assert.equal(state.universityWrites.length,authenticated?1:0);
   await page.reload();await page.getByRole('group',{name:'Ideas para empezar'}).waitFor();
   await page.getByRole('button',{name:'Ayúdame a organizar mi semana de estudio.',exact:true}).click();
   await page.getByText('Respuesta sintética para comprobar el inicio.',{exact:true}).waitFor();
   assert.equal(requests.length,1);
   assert.equal(requests[0].universityName,undefined);assert.equal(requests[0].universityId,undefined);
   assert.equal(state.savedUniversity.name,name);
   assert.ok((await events()).some(e=>e.event==='campus_agent_example_started'&&e.properties.example==='study_plan'));
   assert.equal((await events()).some(e=>JSON.stringify(e).includes(name)),false,'University declarations stay out of analytics');
  },{authenticated});
 }
 await fixture(390,'an unknown search does not guess a university',async({page,requests})=>{
  await page.goto(base+'/app/asistente/');
  await page.getByRole('button',{name:'Buscar',exact:true}).click();
  const input=page.getByLabel('Busca o elige tu universidad');await input.waitFor();
  await input.fill('Universidad inexistente');await page.getByText('No encontramos esa universidad',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Empezar con Campus',exact:true}).isDisabled(),true);assert.equal(requests.length,0);
 });
 await fixture(390,'a declared account university survives reload without returning to onboarding',async({page,state})=>{
  await page.goto(base+'/app/asistente/');
  await page.getByRole('button',{name:'Buscar',exact:true}).click();
  await page.getByLabel('Busca o elige tu universidad').fill('Universidad declarada de prueba');
  await page.getByRole('button',{name:/^Añadir/}).click();
  await page.getByLabel('Nombre de tu universidad',{exact:true}).fill('Universidad declarada de prueba');
  await page.getByRole('button',{name:'Empezar con Campus',exact:true}).click();
  await page.getByRole('group',{name:'Ideas para empezar'}).waitFor();
  state.authenticated=true;
  await page.reload();await page.getByRole('group',{name:'Ideas para empezar'}).waitFor();
  assert.deepEqual(state.universityWrites,[{universityName:'Universidad declarada de prueba'}]);
  assert.equal(state.savedUniversity.id,null);
  assert.ok((await page.locator('.app-university-context').innerText()).includes('Universidad declarada de prueba'));
 });
 await fixture(390,'authenticated onboarding can retry a failed declaration without duplicate saves',async({page,state})=>{
  await page.goto(base+'/app/asistente/');
  await page.getByRole('button',{name:'Buscar',exact:true}).click();
  await page.getByLabel('Busca o elige tu universidad').fill('Universidad declarada de prueba');
  await page.getByRole('button',{name:/^Añadir/}).click();
  await page.getByLabel('Nombre de tu universidad',{exact:true}).fill('Universidad declarada de prueba');
  const button=page.getByRole('button',{name:'Empezar con Campus',exact:true});
  await button.evaluate(button=>{button.click();button.click();});
  await page.getByRole('alert').filter({hasText:'No se pudo guardar'}).waitFor();
  assert.equal(state.universityWrites.length,1);
  state.universityFail=false;await button.click();
  await page.getByRole('group',{name:'Ideas para empezar'}).waitFor();assert.equal(state.universityWrites.length,2);
 },{authenticated:true,universityFail:true});
 await fixture(390,'changing university clears the previous chat context',async({page,state,requests,enter})=>{
  await enter();
  await page.getByRole('button',{name:samples[0][1],exact:true}).click();
  await page.getByText('Respuesta sintética para comprobar el inicio.',{exact:true}).waitFor();
  await page.goto(base+'/app/perfil/');
  await page.getByRole('button',{name:'Cambiar universidad',exact:true}).click();
  // Cambiar universidad abre la pantalla de elección en su propia ruta, sin el formulario inline.
  await page.waitForURL(/\/app\/asistente\/\?universidad=cambiar$/);
  await page.getByRole('heading',{name:'Cambiar universidad'}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Volver a mi perfil'}).getAttribute('href'),'/app/perfil/');
  // Pacífico ya no se sugiere (sin cobertura): se llega buscándola.
  await page.getByRole('button',{name:'Buscar',exact:true}).click();
  await page.getByLabel('Busca o elige tu universidad').fill('Pacífico');
  await page.getByRole('radio',{name:/Universidad del Pacífico/}).check();
  await page.getByRole('button',{name:'Guardar cambio',exact:true}).click();
  await page.waitForURL(/\/app\/perfil\/$/);
  await page.locator('[data-app-university-name]').filter({hasText:'Universidad del Pacífico'}).waitFor();
  await page.goto(base+'/app/asistente/');
  await page.getByRole('group',{name:'Ideas para empezar'}).waitFor();
  assert.equal(await page.getByText('Respuesta sintética para comprobar el inicio.',{exact:true}).count(),0);
  await page.getByRole('textbox',{name:'Escribe tu pregunta a Campito'}).fill('Consulta de prueba para otra universidad');
  await page.getByRole('button',{name:'Enviar pregunta',exact:true}).click();
  await page.getByText('Respuesta sintética para comprobar el inicio.',{exact:true}).waitFor();
  assert.equal(requests.length,2);assert.equal(requests[1].universityId,undefined);assert.equal(state.savedUniversity.id,25);assert.ok(!requests[1].conversationId);
 });
 await fixture(390,'changing university from the chat opens the same screen without leaving it',async({page,state,requests,enter})=>{
  await enter();
  await page.getByRole('button',{name:samples[0][1],exact:true}).click();
  await page.getByText('Respuesta sintética para comprobar el inicio.',{exact:true}).waitFor();
  await page.locator('.app-university-context').click();
  await page.getByRole('heading',{name:'Cambiar universidad'}).waitFor();
  assert.match(page.url(),/\/app\/asistente\//);assert.doesNotMatch(page.url(),/universidad=cambiar/);
  assert.equal(await page.getByRole('link',{name:'Volver a mi perfil'}).count(),0);
  await page.getByRole('button',{name:'Buscar',exact:true}).click();
  await page.getByLabel('Busca o elige tu universidad').fill('Pacífico');
  await page.getByRole('radio',{name:/Universidad del Pacífico/}).check();
  await page.getByRole('button',{name:'Guardar cambio',exact:true}).click();
  await page.getByRole('group',{name:'Ideas para empezar'}).waitFor();
  assert.match(page.url(),/\/app\/asistente\//);
  assert.equal(state.savedUniversity.id,25);
  assert.equal(await page.getByText('Respuesta sintética para comprobar el inicio.',{exact:true}).count(),0);
  assert.ok((await page.locator('.app-university-context').innerText()).includes('Pacífico'));
 });
 await fixture(390,'closing the university screen from the chat keeps the conversation',async({page,state,enter})=>{
  await enter();
  await page.locator('.app-university-context').click();
  await page.getByRole('heading',{name:'Cambiar universidad'}).waitFor();
  await page.getByRole('button',{name:'Volver al chat',exact:true}).click();
  await page.getByRole('group',{name:'Ideas para empezar'}).waitFor();
  assert.equal(state.savedUniversity.id,1);
 });
 await fixture(390,'failed catalog can retry without assuming a university',async({page,state,requests})=>{
  await page.goto(base+'/app/asistente/');await page.getByRole('button',{name:'Volver a intentar',exact:true}).waitFor();
  assert.equal(await page.getByRole('group',{name:'Ideas para empezar'}).count(),0);assert.equal(requests.length,0);
  state.catalogFail=false;await page.getByRole('button',{name:'Volver a intentar',exact:true}).click();
  await page.getByRole('radio',{name:/Universidad Peruana de Ciencias Aplicadas/}).check();
  await page.getByRole('group',{name:'Ideas para empezar'}).waitFor();
 },{catalogFail:true});
 await fixture(390,'only a pointer tap on UPC continues without confirming',async({page,state})=>{
  const confirm=page.getByRole('button',{name:'Empezar con Campus',exact:true});
  await page.goto(base+'/app/asistente/');await page.getByRole('heading',{name:'¿Dónde estudias?'}).waitFor();
  // Otra universidad: solo selecciona y espera confirmación.
  await page.getByRole('radio',{name:/Universidad Privada del Norte/}).check();
  assert.equal(state.universityWrites.length,0);assert.equal(await confirm.isEnabled(),true);
  // Teclado: las flechas llegan a UPC sin guardar ni cambiar de pantalla.
  await page.getByRole('radio',{name:/Universidad Privada del Norte/}).focus();
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.getByRole('radio',{name:/Universidad Peruana de Ciencias Aplicadas/}).isChecked(),true);
  assert.equal(state.universityWrites.length,0);assert.equal(await confirm.isEnabled(),true);
  // Con búsqueda activa, tocar UPC tampoco confirma solo.
  await page.getByRole('button',{name:'Buscar',exact:true}).click();
  await page.getByRole('searchbox').fill('UPC');
  await page.getByRole('radio',{name:/Universidad Peruana de Ciencias Aplicadas/}).click();
  assert.equal(state.universityWrites.length,0);
  // Toque real sobre la tarjeta destacada (sin búsqueda): continúa.
  await page.getByRole('button',{name:'Volver a las más elegidas',exact:true}).click();
  await page.locator('.app-gu2__tile.is-featured').click();
  await page.locator('section.app-profes-ai').waitFor();assert.equal(state.universityWrites.length,1);
 });
 await fixture(390,'failed sample remains visible for retry',async({page,state,requests,events,enter})=>{
  await enter();await page.getByRole('button',{name:samples[2][1],exact:true}).click();
  await page.getByRole('button',{name:'Reintentar consulta',exact:true}).waitFor();
  assert.equal(requests.length,1);assert.equal(await page.getByRole('group',{name:'Ideas para empezar'}).count(),0);
  assert.ok(await page.getByText(samples[2][1],{exact:true}).count());
  state.fail=false;await page.getByRole('button',{name:'Reintentar consulta',exact:true}).click();
  await page.getByText('Respuesta sintética para comprobar el inicio.',{exact:true}).waitFor();
  assert.equal(requests.length,2);assert.equal(requests[1].message,samples[2][1]);
  assert.equal((await events()).filter(item=>item.event==='campus_agent_example_started').length,1);
 },{fail:true});
 await fixture(1440,'a retry cannot follow a user to another chat',async({page,requests})=>{
  await page.goto(base+'/app/asistente/');
  const field=page.locator('#profes-message');
  await field.fill('Mi pregunta original');
  await page.getByRole('button',{name:'Enviar pregunta',exact:true}).click();
  const retry=page.getByRole('button',{name:'Reintentar consulta',exact:true});
  await retry.waitFor();
  await page.getByRole('button',{name:'Ver historial de consultas'}).click();
  await page.getByRole('button',{name:/Consulta guardada/}).first().click();
  await page.locator('#profes-history').waitFor({state:'hidden'}).catch(()=>{});
  await page.getByText('Pregunta de otro chat',{exact:true}).waitFor();
  assert.equal(await retry.count(),0,'AI_FAILED applies only to the question that failed');
  assert.equal(await page.getByText('Fallo sintético',{exact:true}).count(),0);
  assert.equal(requests.length,1);
 },{fail:true,savedUniversity:university,history:[{id,title:'Consulta guardada',updatedAt:new Date().toISOString()}]});
 await fixture(1440,'starting a new chat invalidates a pending retry before React renders',async({page,requests})=>{
  await page.goto(base+'/app/asistente/');
  await page.locator('#profes-message').fill('Pregunta que falló');
  await page.getByRole('button',{name:'Enviar pregunta',exact:true}).click();
  const retry=page.getByRole('button',{name:'Reintentar consulta',exact:true});
  await retry.evaluate(button=>{
   document.querySelector('.app-profes-sidebar-new').click();
   button.click();
  });
  await retry.waitFor({state:'detached'});
  await page.waitForTimeout(150);
  assert.equal(requests.length,1);
  assert.equal(await page.getByText('Fallo sintético',{exact:true}).count(),0);
 },{fail:true,savedUniversity:university});
 for(const outcome of ['forward','offline']){
  await fixture(1440,'slow history after reload: '+outcome,async({page,state,requests})=>{
   const earlier='33333333-3333-4333-8333-333333333333';
   const chatPath=key=>'/app/asistente/c/'+key+'/';
   let hold,finish;
   state.loadChat=async(key,route,json)=>{
    if(key===earlier&&hold){
     await hold;
     if(outcome==='offline')return route.fulfill({status:503,json:{}});
    }
    return json({messages:[{id:key,role:'user',content:key===earlier?'Mensaje anterior':'Mensaje actual'}],hasMore:false});
   };
   await page.goto(base+chatPath(earlier));
   await page.getByText('Mensaje anterior',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Ver historial de consultas'}).click();
   await page.getByRole('button',{name:/Consulta guardada/}).first().click();
   await page.locator('#profes-history').waitFor({state:'hidden'}).catch(()=>{});
   const current=page.getByText('Mensaje actual',{exact:true});
   await current.waitFor();
   // Empty the in-memory cache, leaving both entries in browser history.
   await page.reload();
   await current.waitFor();
   const field=page.locator('#profes-message');
   await field.fill('Borrador actual');
   hold=new Promise(resolve=>{finish=resolve;});
   try {
    const loading=page.waitForRequest(r=>r.url().includes('conversation?id='+earlier));
    await page.goBack();
    await loading;
    if(outcome==='forward')await page.goForward();
    const loaded=page.waitForResponse(r=>r.url().includes('conversation?id='+earlier));
    finish();
    await (await loaded).finished();
    if(outcome==='offline')await page.getByText(/No pudimos cargar la conversación seleccionada/).filter({visible:true}).first().waitFor();
    await page.waitForFunction(()=>document.querySelector('#profes-message')?.disabled===false);
    assert.equal(new URL(page.url()).pathname,chatPath(id));
    assert.equal(await current.count(),1);
    assert.equal(await field.inputValue(),'Borrador actual');
    await page.getByRole('button',{name:'Enviar pregunta',exact:true}).click();
    await page.getByText('Respuesta sintética para comprobar el inicio.',{exact:true}).waitFor();
    assert.deepEqual(requests.map(r=>r.conversationId),[id]);
   } finally {finish();}
  },{savedUniversity:university,history:[{id,title:'Consulta guardada',updatedAt:new Date().toISOString()}]});
 }
 for(const outcome of ['error','success','stop','forward']){
  await fixture(1440,'history while waiting for an answer: '+outcome,async({page,state,requests})=>{
   let finish;
   state.hold=new Promise(resolve=>{finish=resolve;});
   try {
    await page.goto(base+'/app/asistente/');
    const field=page.locator('#profes-message');
    await field.fill('Borrador inicial');
    await page.getByRole('button',{name:'Ver historial de consultas'}).click();
    await page.getByRole('button',{name:/Consulta guardada/}).first().click();
    await page.locator('#profes-history').waitFor({state:'hidden'}).catch(()=>{});
    const previous=page.getByText('Pregunta de otro chat',{exact:true});
    await previous.waitFor();
    await field.fill('Pregunta en curso');
    const posted=page.waitForRequest(r=>r.url().endsWith('/api/app/profes/message'));
    await page.getByRole('button',{name:'Enviar pregunta',exact:true}).click();
    await posted;
    const stop=page.getByRole('button',{name:'Detener respuesta',exact:true});
    await stop.waitFor();
    await page.goBack();
    if(outcome==='forward')await page.goForward();
    if(outcome==='stop')await stop.click();
    finish();
    await stop.waitFor({state:'detached'});
    if(outcome!=='forward'){
     assert.equal(new URL(page.url()).pathname,'/app/asistente/');
     assert.equal(await previous.count(),0);
     assert.equal(await field.inputValue(),'Borrador inicial');
     assert.equal(await page.getByRole('button',{name:'Reintentar consulta'}).count(),0);
     if(outcome==='success')await page.goForward();
    }
    if(outcome==='success'||outcome==='forward'){
     await page.getByText('Respuesta sintética para comprobar el inicio.',{exact:true}).waitFor();
     assert.equal(new URL(page.url()).pathname,'/app/asistente/c/'+id+'/');
    }
    assert.equal(requests.length,1);
    assert.equal(requests[0].conversationId,id);
   } finally {finish();}
  },{fail:outcome==='error',savedUniversity:university,history:[{id,title:'Consulta guardada',updatedAt:new Date().toISOString()}]});
 }
 console.log('First-question activation E2E passed.');
} finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
