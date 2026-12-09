import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {startRaffleFixture} from './review-raffle-fixture.mjs';
const fixture=await startRaffleFixture();
try{for(const engine of [chromium,webkit]){
 const browser=await engine.launch({headless:true});
 try{for(const width of [375,1280]){
  const context=await browser.newContext({viewport:{width,height:900},hasTouch:width===375,serviceWorkers:'block'}),page=await context.newPage(),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
  await page.route('**/*',route=>new URL(route.request().url()).origin===fixture.origin?route.continue():route.abort());
  try{
   await page.goto(fixture.origin+'/escribir-mi-resena/');await page.getByText('Participaciones abiertas',{exact:true}).waitFor();
   const video=page.locator('video'),stage=page.locator('[data-scene-replay]');
   await page.locator('[data-scene-ready]').waitFor();await page.waitForFunction(()=>document.querySelector('video').currentTime>.25);
   assert.equal(await page.locator('canvas').count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   const cta=await page.locator('[data-raffle-enter]').boundingBox();assert.ok(cta.y+cta.height<900);
   assert.deepEqual(await video.evaluate(v=>({muted:v.muted,defaultMuted:v.defaultMuted,volume:v.volume,inline:v.playsInline,loop:v.loop,controls:v.controls})),{muted:true,defaultMuted:true,volume:0,inline:true,loop:false,controls:false});
   await video.evaluate(v=>{v.muted=false;v.defaultMuted=false;v.volume=1;});await page.waitForFunction(()=>{const v=document.querySelector('video');return v.muted&&v.defaultMuted&&v.volume===0;});
   await video.evaluate(v=>{v.currentTime=5.23;});await page.locator('[data-caption-visible]').waitFor();assert.equal(await page.locator('.raffle-scene__caption').textContent(),'Solo por mis reseñas');
   if(width===375)await stage.tap();else await stage.click();await page.waitForFunction(()=>{const v=document.querySelector('video');return !v.paused&&v.currentTime<1;});
   await page.getByRole('button',{name:'Pausar animación',exact:true}).click();const paused=await video.evaluate(v=>v.currentTime);await page.waitForTimeout(230);assert.equal(await video.evaluate(v=>v.currentTime),paused);
   await page.getByRole('button',{name:'Continuar animación',exact:true}).click();await page.waitForFunction(t=>document.querySelector('video').currentTime>t,paused);
   await stage.focus();await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelector('video').currentTime<.8);await page.keyboard.press('Space');
   await page.getByRole('button',{name:'Repetir animación',exact:true}).click();await page.getByRole('button',{name:'Repetir animación',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('video').paused);
   await page.setViewportSize({width,height:400});await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await page.waitForFunction(()=>{const scene=document.querySelector('[data-campito-scene]').getBoundingClientRect();return scene.bottom<=0&&document.querySelector('video').paused;},undefined,{timeout:3000});const outside=await video.evaluate(v=>v.currentTime);await page.waitForTimeout(230);assert.equal(await video.evaluate(v=>v.currentTime),outside);
   await page.evaluate(()=>scrollTo(0,0));await page.setViewportSize({width,height:900});await page.waitForFunction(()=>!document.querySelector('video').paused);
   await page.getByRole('button',{name:'Pausar animación',exact:true}).click();await page.setViewportSize({width,height:400});await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await page.waitForTimeout(120);await page.evaluate(()=>scrollTo(0,0));await page.setViewportSize({width,height:900});await page.waitForTimeout(120);assert.equal(await video.evaluate(v=>v.paused),true);
   await page.getByRole('button',{name:'Continuar animación',exact:true}).click();await video.evaluate(v=>{v.currentTime=7.8;});await page.waitForFunction(()=>document.querySelector('video').ended);await page.waitForTimeout(250);assert.equal(await video.evaluate(v=>v.currentTime),8);
   await stage.click();await page.waitForFunction(()=>!document.querySelector('video').ended&&document.querySelector('video').currentTime<.8);
   await page.emulateMedia({reducedMotion:'reduce'});await page.waitForFunction(()=>!document.querySelector('video').hasAttribute('src'));assert.equal(await video.evaluate(v=>v.paused),true);
   await page.getByRole('button',{name:'Leer mensaje',exact:true}).click();await page.getByText('Campito te dice: «Solo por mis reseñas».',{exact:true}).waitFor();assert.equal(await page.locator('.raffle-scene__caption').evaluate(e=>getComputedStyle(e).visibility),'visible');
   await page.emulateMedia({reducedMotion:'no-preference'});await page.waitForFunction(()=>!document.querySelector('video').paused);
   assert.deepEqual(errors,[]);assert.equal(requests.some(url=>/campito-scene|\.glb(\?|$)/.test(url)),false);console.log(JSON.stringify({engine:engine.name(),width,result:'silent autoplay, tap/keyboard replay, pause, offscreen, end and reduced motion passed'}));
  }finally{await context.close();}
 }
 const reduced=await browser.newContext({reducedMotion:'reduce'}),page=await reduced.newPage(),media=[];
 page.on('request',r=>{if(/\.mp4(\?|$)/.test(r.url()))media.push(r.url());});await page.goto(fixture.origin+'/escribir-mi-resena/');await page.getByRole('button',{name:'Leer mensaje de Campito',exact:true}).click();await page.getByText('Campito te dice: «Solo por mis reseñas».',{exact:true}).waitFor();assert.deepEqual(media,[]);assert.equal(await page.locator('.raffle-scene__poster img').evaluate(i=>i.complete&&i.naturalWidth>0),true);await reduced.close();
 const failed=await browser.newContext(),fallback=await failed.newPage();let deny=true;
 await fallback.route('**/*.mp4',route=>deny?route.abort():route.continue());await fallback.goto(fixture.origin+'/escribir-mi-resena/');await fallback.getByText('Toca a Campito para volver a intentarlo',{exact:true}).waitFor();assert.equal(await fallback.locator('.raffle-scene__poster').evaluate(e=>getComputedStyle(e).visibility),'visible');assert.notEqual(await fallback.locator('[data-raffle-enter]').getAttribute('aria-disabled'),'true');deny=false;await fallback.getByRole('button',{name:'Repetir animación',exact:true}).click();await fallback.locator('[data-scene-ready]').waitFor();await failed.close();
 const noJS=await browser.newContext({javaScriptEnabled:false}),staticPage=await noJS.newPage();await staticPage.goto(fixture.origin+'/escribir-mi-resena/');assert.equal(await staticPage.locator('.raffle-scene__poster img').evaluate(i=>i.complete&&i.naturalWidth>0),true);await noJS.close();
 }finally{await browser.close();}
}}finally{await fixture.close();}
