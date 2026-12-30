// Native PostHog renderer + real JS Lite transport, with every request fulfilled locally.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {build} from 'esbuild';
import {chromium,webkit,devices} from 'playwright';

const id='01a25e51-0398-0000-11ff-79dd19fedf91',q1='faafdf6b-dc2e-4379-a1d7-84fad7217a52',q2='0391a488-6d3c-49eb-baf1-829aaa419839';
const key='phc_'+'A'.repeat(43),owner='campus:google:123456789012345678901';
const question='¿Qué tan fácil fue dejar tu reseña?';
const {outputFiles}=await build({stdin:{contents:`
 import {analyticsSession} from './src/scripts/analytics';
 import {createReviewFeedbackPopup} from './src/scripts/review-feedback-popup';
 const popup=createReviewFeedbackPopup();
 let session={authenticated:true,aiReady:false,plan:'free',analyticsAudience:'customer',analyticsId:'${owner}'};
 window.configureFeedback=(patch)=>{session={...session,...patch};analyticsSession(session);};
 window.configureFeedback({});
 document.querySelector('#finish').onclick=()=>void popup.show(session);
 document.querySelector('#leave').onclick=()=>{popup.dispose();document.querySelector('#left').hidden=false;};
 window.ready=true;
`,resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',write:false,
 define:{'import.meta.env':JSON.stringify({DEV:false,PUBLIC_POSTHOG_KEY:key})}});
const definition={id,type:'popover',schedule:'once',current_iteration:null,start_date:'2026-01-01T00:00:00Z',
 targeting_flag_key:'review-audience',internal_targeting_flag_key:'review-unanswered',enable_partial_responses:true,
 conditions:{url:'/app/mis-resenas/',urlMatchType:'icontains'},
 appearance:{position:'right',backgroundColor:'#ffffff',textColor:'#102e3d',borderColor:'#ccdce2',submitButtonColor:'#172e3b',
  fontFamily:'system-ui, sans-serif',maxWidth:'min(320px, calc(100vw - 64px))',boxPadding:'20px',borderRadius:'16px',
  displayThankYouMessage:true,thankYouMessageHeader:'¡Gracias por ayudarnos!',thankYouMessageCloseButtonText:'Listo',skipButtonText:'Saltar'},
 questions:[{id:q1,type:'single_choice',question,choices:['Muy fácil','Más o menos','Difícil'],buttonText:'Continuar'},
  {id:q2,type:'open',question:'¿Qué cambiarías para que sea más fácil?',optional:true,buttonText:'Enviar comentario',validation:[{type:'max_length',value:1000}]}]};
const output=process.env.CAMPUS_NATIVE_POPUP_SHOTS;if(output)await mkdir(output,{recursive:true});
async function until(check){for(let i=0;i<120;i++){if(check())return;await new Promise(resolve=>setTimeout(resolve,50));}assert.fail('Expected native survey event did not arrive');}

for(const [engine,device,label] of [[chromium,devices['Pixel 7'],'android'],[webkit,devices['iPhone 13'],'iphone']]){
 const browser=await engine.launch({headless:true});
 try{for(const scenario of ['answer','dismiss','leave','denied','test','internal','unknown','optout']){
  const context=await browser.newContext({...device,serviceWorkers:'block'}),page=await context.newPage(),events=[],requests=[],errors=[];
  // Inspect the SDK's outgoing bytes without delaying fetch. WebKit's network
  // inspector omits gzip bodies, and cloning a streaming Request can stall it.
  await context.exposeBinding('__captureFeedbackBatch',(_,bytes)=>{
   const raw=Buffer.from(bytes),payload=JSON.parse((raw[0]===0x1f?gunzipSync(raw):raw).toString());events.push(...payload.batch);
  });
  await context.addInitScript(({key,optout,chromium})=>{
   Object.defineProperty(navigator,'webdriver',{get:()=>false});
   if(chromium)Object.defineProperty(navigator,'userAgentData',{get:()=>({brands:[{brand:'Chromium',version:'140'}]})});
   if(optout)localStorage.setItem(`__ph_opt_in_out_${key}`,'0');
   const original=window.fetch.bind(window);window.fetch=async(input,init)=>{
    const response=original(input,init),url=typeof input==='string'||input instanceof URL?String(input):input.url;
    if(new URL(url,location.href).pathname==='/c-events/batch/'){
     const body=init?.body;
     const bytes=typeof body==='string'?Promise.resolve(new TextEncoder().encode(body)):
      body instanceof Blob?body.arrayBuffer():body instanceof ArrayBuffer?Promise.resolve(body):
      ArrayBuffer.isView(body)?Promise.resolve(new Uint8Array(body.buffer,body.byteOffset,body.byteLength)):
      new Request(input,init).arrayBuffer();
     void bytes.then(value=>window.__captureFeedbackBatch(Array.from(value instanceof Uint8Array?value:new Uint8Array(value))));
    }
    return response;
   };
  },{key,optout:scenario==='optout',chromium:engine.name()==='chromium'});
  page.on('pageerror',error=>errors.push(error.message));
  await context.addCookies([{name:'campus_session',value:'private-cookie',url:'https://campus.analytics.test'}]);
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());assert.equal(url.origin,'https://campus.analytics.test');
   if(url.pathname==='/test.js')return route.fulfill({contentType:'text/javascript',body:outputFiles[0].text});
   if(!url.pathname.startsWith('/c-events/'))return route.fulfill({contentType:'text/html',headers:{'content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; object-src 'none'"},
    body:'<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font:16px system-ui;margin:20px;background:#f4f8f8}</style><h1>Mis reseñas</h1><input type="hidden" value="private-form-value"><button id="finish">Terminé</button><button id="leave">Seguir en Campus</button><p id="left" hidden>Otra pantalla</p><script type="module" src="/test.js"></script></html>'});
   requests.push(url.pathname);assert.equal((await req.allHeaders()).cookie,undefined,'Do not forward the Campus session cookie');
   if(url.pathname==='/c-events/batch/')return route.fulfill({json:{status:'Ok'}});
   if(url.pathname.endsWith('/config'))return route.fulfill({json:{hasFeatureFlags:true,surveys:true}});
   if(url.pathname==='/c-events/flags/')return route.fulfill({json:{featureFlags:{'review-audience':scenario!=='denied','review-unanswered':true},surveys:true,supportedCompression:[]}});
   if(url.pathname==='/c-events/api/surveys/')return route.fulfill({json:{surveys:[definition]}});
   throw Error('Unexpected native SDK request '+url.pathname);
  });
  try{
   await page.goto('https://campus.analytics.test/app/mis-resenas/');await page.waitForFunction(()=>window.ready);
   const prompt=page.getByText(question,{exact:true});assert.equal(await prompt.count(),0);
   assert.equal(requests.some(p=>p.includes('surveys')||p.includes('flags')||p.endsWith('/config')),false,'Native popup stays unloaded before finishing');
   if(['test','internal','unknown'].includes(scenario))await page.evaluate(a=>window.configureFeedback({analyticsAudience:a}),scenario);
   await page.getByRole('button',{name:'Terminé',exact:true}).click();
   if(['denied','test','internal','unknown','optout'].includes(scenario)){
    if(scenario==='denied')await until(()=>requests.includes('/c-events/flags/'));else await page.waitForTimeout(120);
    assert.equal(await prompt.count(),0);assert.equal(events.some(e=>e.event.startsWith('survey ')),false);
    if(scenario!=='denied')assert.equal(requests.some(p=>p.includes('surveys')||p.includes('flags')||p.endsWith('/config')),false);
   }else{
    await prompt.waitFor();await until(()=>events.some(e=>e.event==='survey shown')).catch(async cause=>{throw Error(JSON.stringify({label,scenario,requests,events:events.map(e=>({event:e.event,properties:e.properties})),seen:await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('campus-review-feedback-seen:')).map(k=>[k,localStorage.getItem(k)]))}),{cause});});
    const shown=events.find(e=>e.event==='survey shown');assert.equal(shown.properties.$set.campus_review_feedback_seen,true);
    for(const width of [320,390]){
     await page.setViewportSize({width,height:844});const box=await page.getByRole('button',{name:'Close survey',exact:true}).boundingBox();
     assert.ok(box&&box.x>=0&&box.x+box.width<=width&&box.width>=32&&box.height>=32,'Native close button fits and is easy to touch');
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    }
    if(output&&scenario==='answer'){await page.waitForTimeout(500);await page.screenshot({path:`${output}/${label}-popup.png`,fullPage:true,scale:'css'});}
    if(scenario==='answer'){
     await page.getByRole('radio',{name:'Más o menos',exact:true}).check();await page.getByRole('button',{name:'Submit survey',exact:true}).click();
     await page.getByRole('textbox').fill('Comentario ilustrativo. Prueba local sin datos reales.');
     await page.getByRole('button',{name:'Submit survey',exact:true}).click();await until(()=>events.some(e=>e.event==='survey sent'&&e.properties.$survey_completed===true));
     const sent=events.filter(e=>e.event==='survey sent');assert.ok(sent.length>=2);assert.equal(new Set(sent.map(e=>e.properties.$survey_submission_id)).size,1);
     const final=sent.findLast(e=>e.properties.$survey_completed===true);assert.equal(final.properties[`$survey_response_${q1}`],'Más o menos');assert.match(final.properties[`$survey_response_${q2}`],/^Comentario ilustrativo/);
     await page.getByRole('button',{name:'Close survey',exact:true}).first().click();
    }else if(scenario==='dismiss'){
     await page.getByRole('button',{name:'Close survey',exact:true}).click();await until(()=>events.some(e=>e.event==='survey dismissed'));
     assert.equal(events.some(e=>e.event==='survey sent'),false);
    }else{
     await page.getByRole('button',{name:'Seguir en Campus',exact:true}).click();await page.getByText('Otra pantalla',{exact:true}).waitFor();
    }
    await prompt.waitFor({state:'hidden'});
    const before=requests.length;await page.getByRole('button',{name:'Terminé',exact:true}).click();await page.waitForTimeout(100);
    assert.equal(await prompt.isVisible(),false);assert.equal(requests.slice(before).some(p=>p.includes('surveys')||p.includes('flags')),false,'Do not ask this account again');
    await page.reload();await page.waitForFunction(()=>window.ready);await page.getByRole('button',{name:'Terminé',exact:true}).click();await page.waitForTimeout(100);assert.equal(await prompt.count(),0,'A reload does not repeat the popup');
   }
   const feedback=events.filter(e=>e.event.startsWith('survey '));
   assert.ok(feedback.every(e=>e.properties.distinct_id===owner&&e.properties.analytics_audience==='customer'&&e.properties.$survey_id===id));
   assert.equal(JSON.stringify(events).includes('private-form-value'),false);assert.deepEqual(errors,[]);
   console.log(`${label}: native feedback ${scenario} passed`);
  }finally{await context.close();}
 }}finally{await browser.close();}
}
