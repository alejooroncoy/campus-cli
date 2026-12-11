import {createServer} from 'node:http';
import {readFile,stat,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const root=resolve('dist');
const server=createServer(async(req,res)=>{try{let file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+'/'))throw Error();if((await stat(file)).isDirectory())file=resolve(file,'index.html');res.writeHead(200,{'content-type':({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'})[extname(file)]??'application/octet-stream'});res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${server.address().port}`,now=Date.parse('2026-12-09T15:00:00Z'),day=86400000;
const browser=await chromium.launch({headless:true});
const config={enabled:true,ordersAvailable:true,manualActivation:true,trialDays:7,monthlyPriceCents:1500,firstMonthCents:1000,founders:{limit:25,taken:24,available:true},reservation:{manualActivation:true,trialDays:7,programs:{}}};
const creditId='11111111-1111-4111-8111-111111111111';
async function scenario(width,{saved=false,trial=true,price=1000,failStart=false}={}){
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),page=await context.newPage();
 const errors=[],sent=[];let started=false,starts=0;
 await page.clock.setFixedTime(now);page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/*',route=>{const url=new URL(route.request().url());url.pathname=url.pathname.replace(/\/$/,'');if(url.origin!==base)return route.abort();if(!url.pathname.startsWith('/api/'))return route.continue();const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
 if(url.pathname==='/api/app/session')return json({authenticated:true,email:'fixture@example.test',analyticsId:'fixture',plan:started||saved&&trial?'plus':'free',aiReady:true,universityConfirmed:true,university:{id:1,shortName:'UPC'},usage:{remaining:25,limit:25,period:'trial'}});
 if(url.pathname==='/api/app/plus/config')return json(config);
 if(url.pathname==='/api/app/plus/state')return json({orders:[],enabled:true,eligible:true,blocked:false,currentPlan:started||saved&&trial?'plus':'free',flowAvailable:true,cardAvailable:true,firstMonthCents:price,
 subscription:saved?{renewalCents:price,activeUntil:new Date(started?now+37*day:now-day).toISOString()}:null,subscriptionState:started?'active':saved?'reserved':'none',savedMonths:saved&&!started?[{id:creditId}]:[],reservation:saved&&!started?{reserved:true,manualActivation:true,trialActive:trial,trialEndsAt:new Date(now+(trial?7:-1)*day).toISOString()}:{reserved:false}});
 if(url.pathname==='/api/app/plus/start-month'){starts++;assert.deepEqual(route.request().postDataJSON(),{creditId});if(failStart)return json({error:'No pudimos activar tu mes. Inténtalo de nuevo.'},503);started=true;return json({activeUntil:new Date(now+37*day).toISOString(),alreadyStarted:false});}
 if(url.pathname==='/api/app/plus/checkout'){sent.push(route.request().postDataJSON());return json({order:{id:creditId,accountId:1,kind:'activation',cohort:price===1000?'founder':'standard',status:'quoted',manualActivation:true,amountCents:price,renewalCents:price,paymentMethod:'flow',expiresAt:new Date(now+1800000).toISOString(),createdAt:new Date(now).toISOString(),activeUntil:null,note:''},checkoutUrl:'https://sandbox.flow.cl/pay?token=fixture'});}
 return json({});});
 await page.goto(base+'/app/plus/');return {page,context,errors,sent,starts:()=>starts};
}
try{
 await mkdir('test-results/plus-saved-month',{recursive:true});
 for(const width of [390,1280]){
  for(const price of [1000,1500]){
   const s=await scenario(width,{price});const ready=s.page.locator('[data-plus-view=ready]:visible');await ready.waitFor({timeout:5000}).catch(async e=>{console.log({errors:s.errors,body:(await s.page.locator('[data-plus-root]').innerText()).slice(0,1500)});throw e;});
   assert.match(await ready.innerText(),/una semana gratis/i);assert.match(await ready.innerText(),/cuando quieras/);
   assert.match(await s.page.locator('[data-plus-root] > section:first-child [data-plus-price]').innerText(),new RegExp(`S/${price/100} por mes`));
   await ready.getByRole('button',{name:'Pagar con Yape o Plin',exact:true}).click();
   const payment=s.page.locator('[data-plus-view=flow]:visible');await payment.waitFor();
   assert.equal(new URL(s.page.url()).origin,base,'el monto se revisa antes de salir a Flow');
   assert.equal(await payment.locator('[data-plus-flow-amount]').innerText(),`S/${price/100}`);
   assert.match(await payment.innerText(),/mes queda guardado/);assert.deepEqual(s.sent,[{}]);assert.deepEqual(s.errors,[]);
   await s.context.close();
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
 await page.goto(base+'/upc/verano-2027/');const banner=page.locator('[data-reserva]');assert.match(await banner.innerText(),/activa tus 30 días cuando quieras/);assert.doesNotMatch(await banner.innerText(),/S\/5|19 de diciembre/);
}finally{await browser.close();server.close();}
