import {createServer} from 'node:http';
import {readFile,stat,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const root=resolve('dist');
async function assertOfferAboveButton(ready,button){
 const offer=ready.locator('[data-plus-manual-offer]:visible');
 assert.equal(await offer.count(),1);
 const terms=await offer.boundingBox(),cta=await button.boundingBox();
 assert.ok(terms && cta && terms.y+terms.height<=cta.y,'el plazo debe quedar encima del botón de pago');
}
const server=createServer(async(req,res)=>{try{let file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(file!==root&&!file.startsWith(root+'/'))throw Error();if((await stat(file)).isDirectory())file=resolve(file,'index.html');res.writeHead(200,{'content-type':({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'})[extname(file)]??'application/octet-stream'});res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${server.address().port}`,now=Date.parse('2026-12-09T15:00:00Z'),day=86400000;
const browser=await chromium.launch({headless:true});
const config={enabled:true,ordersAvailable:true,manualActivation:true,trialDays:7,monthlyPriceCents:1500,firstMonthCents:1000,founders:{limit:25,taken:24,available:true},reservation:{manualActivation:true,trialDays:7,programs:{}}};
const creditId='11111111-1111-4111-8111-111111111111';
async function scenario(width,{saved=false,trial=true,price=1000,failStart=false,qr=true,quoted=false,renew=false,failQr=false,currency="PEN",legacy=false,qa=false}={}){
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),page=await context.newPage();
 const errors=[],sent=[];let started=false,starts=0,paid=saved;
 await page.clock.setFixedTime(now);page.on('pageerror',e=>errors.push(e.message));
 const order={id:creditId,accountId:1,kind:renew?'renewal':'activation',cohort:price===1000?'founder':'standard',status:'quoted',currency,manualActivation:!legacy,isTest:qa,amountCents:price,renewalCents:price,expiresAt:new Date(now+1800000).toISOString(),createdAt:new Date(now).toISOString(),activeUntil:null,note:''};
 await context.route('**/*',route=>{const url=new URL(route.request().url());url.pathname=url.pathname.replace(/\/$/,'');
 if(url.origin==='https://sandbox.flow.cl')return route.fulfill({contentType:'text/html',body:'<title>Flow</title>'});
 if(url.origin!==base)return route.abort();if(!url.pathname.startsWith('/api/'))return route.continue();const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
 if(url.pathname==='/api/app/session')return json({authenticated:true,email:'fixture@example.test',analyticsId:'fixture',plan:started||paid&&trial?'plus':'free',aiReady:true,universityConfirmed:true,university:{id:1,shortName:'UPC'},usage:{remaining:25,limit:25,period:'trial'}});
 if(url.pathname==='/api/app/plus/config')return json(config);
 // Producción admite el QR explícito, pero una solicitud sin método genera una transferencia.
 if(url.pathname==='/api/app/plus/state')return json({orders:quoted&&!paid?[order]:[],currency,transferAvailable:currency==='PEN',enabled:true,eligible:true,blocked:false,currentPlan:renew||started||paid&&trial?'plus':'free',flowAvailable:false,cardAvailable:true,reservationQrAvailable:true,savedMonthQrAvailable:qr,firstMonthCents:price,
 subscription:renew||paid?{renewalCents:price,activeUntil:new Date(renew?now+3*day:started?now+37*day:now-day).toISOString()}:null,subscriptionState:renew?'expiring':started?'active':paid?'reserved':'none',savedMonths:paid&&!started?[{id:creditId}]:[],reservation:paid&&!started?{reserved:true,manualActivation:true,trialActive:trial,trialEndsAt:new Date(now+(trial?7:-1)*day).toISOString()}:{reserved:false}});
 if(url.pathname==='/api/app/plus/start-month'){starts++;assert.deepEqual(route.request().postDataJSON(),{creditId});if(failStart)return json({error:'No pudimos activar tu mes. Inténtalo de nuevo.'},503);started=true;return json({activeUntil:new Date(now+37*day).toISOString(),alreadyStarted:false});}
 if(url.pathname==='/api/app/plus/checkout'){
  const body=route.request().postDataJSON();sent.push(body);
  if(body.payment==='qr'&&failQr)return json({error:'No pudimos abrir el QR. Puedes transferir por Yape o Plin y subir el comprobante.'},422);
  if(quoted||!['qr','card'].includes(body.payment))return json({order,phone:'fixture',holder:'Prueba'});
  return json({order:{...order,paymentMethod:'flow',flowCard:body.payment==='card'},checkoutUrl:'https://sandbox.flow.cl/pay?token=fixture'});
 }
 return json({});});
 await page.goto(base+'/app/plus/');return {page,context,errors,sent,starts:()=>starts,confirmPayment:()=>{paid=true;}};
}
try{
 await mkdir('test-results/plus-saved-month',{recursive:true});
 for(const width of [390,1280]){
  for(const price of [1000,1500]){
   const s=await scenario(width,{price});const ready=s.page.locator('[data-plus-view=ready]:visible');await ready.waitFor({timeout:5000}).catch(async e=>{console.log({errors:s.errors,body:(await s.page.locator('[data-plus-root]').innerText()).slice(0,1500)});throw e;});
   assert.match(await ready.innerText(),/7 días gratis/i);assert.match(await ready.innerText(),/cuando quieras/);
   assert.match(await ready.innerText(),/semana gratis empieza al confirmar el pago/i);
   assert.equal(await ready.locator('[data-plus-ready-amount]').innerText(),`S/${price/100}`);
   assert.ok(await ready.getByRole('button',{name:'Subir comprobante'}).isVisible());
   assert.ok(await ready.getByRole('button',{name:'Tarjeta'}).isVisible());
   assert.equal(await s.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   const qrButton=ready.getByRole('button',{name:`Pagar S/${price/100} con Yape o Plin`});
   await assertOfferAboveButton(ready,qrButton);
   await qrButton.click();
   const payment=s.page.locator('[data-plus-view=flow]:visible');await payment.waitFor();
   assert.equal(new URL(s.page.url()).origin,base,'el monto se revisa antes de salir a Flow');
   assert.equal(await payment.locator('[data-plus-flow-amount]').innerText(),`S/${price/100}`);
   assert.match(await payment.innerText(),/semana gratis.*mes queda guardado/s);
   assert.equal(await s.page.locator('[data-plus-form]').isHidden(),true);
   await payment.getByRole('link',{name:'Ir a pagar por QR'}).click();
   await s.page.waitForURL('https://sandbox.flow.cl/pay?token=fixture');
   assert.deepEqual(s.sent,[{payment:'qr'}]);assert.deepEqual(s.errors,[]);
   await s.context.close();
  }
  for(const settings of [{legacy:true},{qa:true}]){
   const old=await scenario(width,{...settings,quoted:true});
   await old.page.locator('[data-plus-view=ready]:visible').waitFor();
   assert.ok(await old.page.locator('[data-plus-ready-trial]').isHidden());
   assert.ok(await old.page.locator('[data-plus-manual-offer]').isHidden());
   await old.context.close();
  }
  const international=await scenario(width,{currency:'USD',price:500});
  const usdReady=international.page.locator('[data-plus-view=ready]:visible');await usdReady.waitFor();
  assert.ok(await usdReady.getByRole('button',{name:'Pagar US$5 con tarjeta'}).isVisible());
  assert.ok(await international.page.locator('[data-plus-checkout-qr]').isHidden());
  assert.ok(await international.page.locator('[data-plus-checkout]').isHidden());
  assert.doesNotMatch(await usdReady.innerText(),/Yape|Plin/i);
  const cardButton=usdReady.getByRole('button',{name:'Pagar US$5 con tarjeta'});
  await assertOfferAboveButton(usdReady,cardButton);
  await cardButton.click();
  const usdPayment=international.page.locator('[data-plus-view=flow]:visible');await usdPayment.waitFor();
  assert.match(await usdPayment.innerText(),/Al confirmarse el pago tienes una semana gratis/);
  assert.ok(await international.page.locator('[data-plus-saved]').isHidden());
  international.confirmPayment();
  await usdPayment.getByRole('button',{name:'Actualizar estado'}).click();
  const usdSaved=international.page.locator('[data-plus-saved]:visible');await usdSaved.waitFor();
  assert.match(await usdSaved.innerText(),/Tu semana gratis termina.*puedes activar tu mes cuando quieras/s);
  assert.equal(international.starts(),0,'confirmar el pago no inicia los 30 días');
  await usdSaved.getByRole('button',{name:'Empezar mi mes',exact:true}).click();
  await usdSaved.waitFor({state:'hidden'});
  assert.equal(international.starts(),1);
  assert.deepEqual(international.sent,[{payment:'card'}]);assert.deepEqual(international.errors,[]);
  await international.context.close();
  const renewal=await scenario(width,{renew:true});
  await renewal.page.getByRole('button',{name:'Renovar con QR de Yape o Plin'}).click();
  await renewal.page.locator('[data-plus-view=flow]:visible').waitFor();
  assert.deepEqual(renewal.sent,[{payment:'qr'}]);await renewal.context.close();
  const fallback=await scenario(width,{failQr:true});
  await fallback.page.locator('[data-plus-checkout-qr]').click();
  await fallback.page.getByText(/No pudimos abrir el QR/).waitFor();
  await fallback.page.getByRole('button',{name:'Subir comprobante'}).click();
  await fallback.page.locator('[data-plus-form]:visible').waitFor();
  assert.deepEqual(fallback.sent,[{payment:'qr'},{payment:'transfer'}]);
  await fallback.page.clock.setFixedTime(now+31*60000);
  await fallback.page.locator('[data-plus-requote]').click({timeout:5000});
  await fallback.page.locator('[data-plus-checkout-qr]:visible').waitFor();
  assert.equal(fallback.sent.length,2,'volver a elegir tras el vencimiento no crea otra orden');
  await fallback.context.close();
  for(const options of [{quoted:true},{qr:false}]){
   const manual=await scenario(width,options);
   await manual.page.locator('[data-plus-view=ready]:visible').waitFor();
   assert.ok(await manual.page.locator('[data-plus-checkout-qr]').isHidden());
   await manual.page.locator('[data-plus-checkout]').click();
   await manual.page.locator('[data-plus-form]:visible').waitFor();
   assert.deepEqual(manual.sent,[{}]);await manual.context.close();
  }
  for(const trial of [true,false]){
   const s=await scenario(width,{saved:true,trial});const card=s.page.locator('[data-plus-saved]:visible');await card.waitFor();
   assert.match(await card.innerText(),trial?/semana gratis termina/:/no vence/);
   assert.equal(await s.page.locator('[data-plus-view=ready]:visible').count(),0);
   assert.equal(await s.page.locator('[data-plus-renew]:visible').count(),0);
   assert.equal(await s.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   if(trial)await s.page.screenshot({path:`test-results/plus-saved-month/saved-${width}.png`,fullPage:true});
   await card.getByRole('button',{name:'Empezar mi mes',exact:true}).click();
   await s.page.waitForFunction(()=>document.querySelector('[data-plus-saved]').hidden);
   assert.equal(s.starts(),1);assert.equal(s.sent.length,0);assert.deepEqual(s.errors,[]);
   assert.match(await s.page.locator('[data-plus-subscription]:visible').innerText(),/Activo/);
   await s.context.close();
  }
  const failure=await scenario(width,{saved:true,failStart:true});
  await failure.page.locator('[data-plus-saved]:visible').waitFor();await failure.page.getByRole('button',{name:'Empezar mi mes',exact:true}).click();
  await failure.page.getByText('No pudimos activar tu mes. Inténtalo de nuevo.',{exact:true}).waitFor();
  assert.equal(await failure.page.getByRole('button',{name:'Empezar mi mes',exact:true}).isEnabled(),true);assert.equal(failure.starts(),1);await failure.context.close();
  console.log(`${width}px: S/10 y S/15, revisión de pago, semana vigente/vencida, activación y reintento.`);
 }
 const page=await browser.newPage();await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 const home=await page.goto(base+'/');
 assert.equal(home?.status(),200,'la ruta de la portada sirve el HTML de la prueba');
 const plans=page.locator('#planes');
 assert.match(await plans.innerText(),/En Perú, paga con Yape, Plin o tarjeta\. Fuera de Perú, paga con tarjeta\. Sin renovación automática\./);
 for(const copy of await page.locator('.trial-line').allTextContents())assert.doesNotMatch(copy,/sin tarjeta/i);
 const faqQuestion='¿Cómo activo Campus Plus?';
 const faq=page.locator('details').filter({hasText:faqQuestion});
 const answer=(await faq.locator('p').textContent()).trim();
 assert.match(answer,/Si tu compra incluye una semana gratis, empieza cuando se confirma el pago/);
 assert.match(answer,/mes guardado, los 30 días no vencen y empiezan cuando pulses «Empezar mi mes»/);
 assert.doesNotMatch(answer,/comprobante|Yape|Plin/i);
 const scripts=await page.locator('script[type="application/ld+json"]').allTextContents();
 const faqSchema=scripts.flatMap(s=>{ const value=JSON.parse(s); return Array.isArray(value)?value:value['@graph']??[value]; }).find(s=>s['@type']==='FAQPage');
 assert.equal(faqSchema?.mainEntity.find(q=>q.name===faqQuestion)?.acceptedAnswer.text,answer);
 assert.ok((await readFile(resolve(root,'index.md'),'utf8')).includes(answer),'el Markdown repite la FAQ visible');
 await page.goto(base+'/upc/verano-2027/');const banner=page.locator('[data-reserva]');assert.match(await banner.innerText(),/activa tus 30 días cuando quieras/);assert.doesNotMatch(await banner.innerText(),/S\/5|19 de diciembre/);
}finally{await browser.close();server.close();}
