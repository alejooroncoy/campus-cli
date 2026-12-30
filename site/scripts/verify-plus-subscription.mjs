import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
// Mi suscripción: estado, avisos y pagos de Campus Plus con la API simulada. Sirve el sitio ya construido.
const root=fileURLToPath(new URL('../dist', import.meta.url));
const server=createServer(async(req,res)=>{
  try {
    let file=path.join(root,new URL(req.url,'http://localhost').pathname);
    if ((await stat(file)).isDirectory()) file=path.join(file,'index.html');
    const type={'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.webmanifest':'application/manifest+json'}[path.extname(file)]??'application/octet-stream';
    res.writeHead(200,{'content-type':type});res.end(await readFile(file));
  }catch {res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${server.address().port}`;
const out=process.argv[2];
const day=86400000,iso=ms=>new Date(Date.now()+ms).toISOString();
const order=(over)=>({id:crypto.randomUUID(),accountId:1,kind:'activation',cohort:'standard',status:'active',amountCents:1500,renewalCents:1500,expiresAt:iso(0),createdAt:iso(-3*day),activeUntil:iso(27*day),note:'',paymentMethod:'flow',...over});
const scenarios={
  active:{view:'active',plan:'plus',state:{orders:[order({})],subscription:{cohort:'standard',renewalCents:1500,activeUntil:iso(27*day)},subscriptionState:'active',renewableFrom:iso(20*day),currentPlan:'plus',enabled:true,eligible:true,flowAvailable:true},badge:'Activo',renewHidden:true,rule:/No se renueva solo/},
  expiring:{view:'active',plan:'plus',state:{orders:[order({createdAt:iso(-27*day),activeUntil:iso(3*day)})],subscription:{cohort:'founder',renewalCents:1000,activeUntil:iso(3*day)},subscriptionState:'expiring',renewableFrom:iso(-4*day),currentPlan:'plus',enabled:true,eligible:true,flowAvailable:true},badge:'Vence pronto',renewHidden:false,rule:/Ya puedes renovar/},
  pending:{view:'pending',plan:'plus',state:{orders:[order({kind:'renewal',status:'payment_review',paymentMethod:undefined,createdAt:iso(-1*day),activeUntil:null,amountCents:1000}),order({createdAt:iso(-27*day),activeUntil:iso(3*day)})],subscription:{cohort:'founder',renewalCents:1000,activeUntil:iso(3*day)},subscriptionState:'expiring',renewableFrom:iso(-4*day),currentPlan:'plus',enabled:true,eligible:true,flowAvailable:true},badge:'Vence pronto',rule:/renovación está en revisión/},
  expired:{view:'ready',plan:'free',state:{orders:[order({createdAt:iso(-33*day),activeUntil:iso(-3*day)})],subscription:{cohort:'standard',renewalCents:1500,activeUntil:iso(-3*day)},subscriptionState:'expired',renewableFrom:iso(-10*day),currentPlan:'free',enabled:true,eligible:true,flowAvailable:true},badge:'Plus vencido',renewHidden:true,rule:/volvió a Campus Free/,facts:false,name:'Campus Free'},
  legacyexpired:{view:'ready',plan:'free',state:{orders:[order({createdAt:iso(-33*day),activeUntil:iso(-3*day)})],subscription:{cohort:'standard',renewalCents:1500,activeUntil:iso(-3*day)},currentPlan:'free',enabled:true,eligible:true,flowAvailable:true,legacy:true},badge:'Plus vencido',rule:/volvió a Campus Free/,facts:false},
  never:{view:'ready',plan:'free',state:{orders:[],subscription:null,subscriptionState:'none',renewableFrom:null,currentPlan:'free',enabled:true,eligible:true,flowAvailable:true},panel:false},
  // Captura del 2026-11-12: prueba vencida, un pago observado y un QR sin terminar. Sin aviso de prueba ni tres "Sin…".
  unfinished:{view:'flow',plan:'free',state:{orders:[order({status:'quoted',activeUntil:null,createdAt:iso(-1*day),amountCents:500,renewalCents:1000}),order({status:'rejected',paymentMethod:undefined,activeUntil:null,createdAt:iso(-27*day),amountCents:500,note:'El monto no coincide.'}),order({isTest:true,createdAt:iso(-2*day),activeUntil:iso(-1*day)})],subscription:{cohort:'founder',renewalCents:1000,activeUntil:iso(-1*day),isTest:true},subscriptionState:'expired',renewableFrom:null,currentPlan:'free',enabled:true,eligible:true,flowAvailable:true},panel:false,qa:false,history:/Motivo: El monto no coincide\./},
  // Cuenta 770 (2026-11-20): cortesía con un mes pagado ya vencido. Sigue en Plus; nada de «volvió a Campus Free».
  courtesyexpired:{view:'active',plan:'plus',badge:'Activo',renewHidden:true,facts:false,name:'Campus Plus',cards:true,rule:/^Tu cuenta tiene acceso a Campus Plus\.$/,state:{orders:[order({createdAt:iso(-44*day),activeUntil:iso(-14*day)})],subscription:{cohort:'standard',renewalCents:1500,activeUntil:iso(-14*day)},subscriptionState:'expired',renewableFrom:iso(-21*day),currentPlan:'plus',enabled:true,eligible:true,flowAvailable:true},history:/Historial de pagos/},
  // Admin con una prueba de QA ya vencida: no es «acceso de prueba hasta» una fecha pasada ni aviso de prueba.
  adminexpiredtest:{view:'active',plan:'plus',badge:'Activo',renewHidden:true,facts:false,name:'Campus Plus',cards:true,rule:/^Tu cuenta tiene acceso a Campus Plus\.$/,state:{orders:[order({isTest:true,createdAt:iso(-3*day),activeUntil:iso(-2*day)})],subscription:{cohort:'founder',renewalCents:1000,activeUntil:iso(-2*day),isTest:true},subscriptionState:'none',renewableFrom:null,currentPlan:'plus',enabled:true,eligible:true,flowAvailable:true},qa:false},
  // Cortesía con un mes pagado que vence pronto: Plus por rol, sin «Vence pronto», sin renovar ni prometer avisos.
  // Plus por el tipo de cuenta, sin mes pagado: la misma tarjeta y los mismos planes.
  roleonly:{view:'active',plan:'plus',state:{orders:[],subscription:null,subscriptionState:'none',renewableFrom:null,currentPlan:'plus',planByRole:true,enabled:true,eligible:true,monthlyPriceCents:1500},badge:'Activo',renewHidden:true,rule:/tu tipo de cuenta/,facts:false,name:'Campus Plus',cards:true,noText:/Campus Free|Hablar con Campito/},
  courtesyexpiring:{view:'active',plan:'plus',state:{orders:[order({createdAt:iso(-27*day),activeUntil:iso(3*day)})],subscription:{cohort:'standard',renewalCents:1500,activeUntil:iso(3*day)},subscriptionState:'expiring',renewableFrom:iso(-4*day),currentPlan:'plus',planByRole:true,enabled:true,eligible:true,flowAvailable:true},badge:'Activo',renewHidden:true,rule:/viene de tu tipo de cuenta/,facts:'byRole',noText:/Campus Free|Vence pronto|Te avisaremos|Ya puedes renovar/},
  qa:{view:'active',plan:'plus',badge:'Activo',renewHidden:true,facts:false,name:'Campus Plus',cards:true,rule:/^Acceso de prueba hasta el /,state:{orders:[order({isTest:true})],subscription:{cohort:'founder',renewalCents:1000,activeUntil:iso(0.5*day),isTest:true},subscriptionState:'none',renewableFrom:null,currentPlan:'plus',enabled:true,eligible:true,flowAvailable:true}},
};
const browser=await chromium.launch({headless:true});
try{
  for(const [name,sc] of Object.entries(scenarios)){
    for(const viewport of [{width:390,height:844},{width:1280,height:900}]){
      const context=await browser.newContext({viewport,serviceWorkers:'block'}),page=await context.newPage(),errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/api/app/session**',r=>r.fulfill({json:{authenticated:true,email:'estudiante@example.test',plan:sc.plan,aiReady:true,universityConfirmed:true,profesAvailable:true,analyticsId:'campus:fixture'}}));
      await page.route('**/api/app/plus/config',r=>r.fulfill({json:{enabled:true,ordersAvailable:true}}));
      await page.route('**/api/app/plus/state',r=>r.fulfill({json:(()=>{const {legacy,...rest}=sc.state;return {...rest,admin:false,blocked:false,unavailable:false};})()}));
      await page.route('**/api/**',r=>r.request().url().includes('/api/app/plus/')||r.request().url().includes('/api/app/session')?r.fallback():r.fulfill({json:{}}));
      await page.goto(base+'/app/plus/');
      await page.locator('[data-plus-message][data-loading=false]').waitFor({state:'attached',timeout:15000});
      const panel=page.locator('[data-plus-subscription]');
      // One layout for every account: the plan card is the only «you have Plus» view.
      await page.locator(sc.view==='active'&&sc.panel!==false?'[data-plus-subscription]:visible':`[data-plus-view=${sc.view}]:visible`).waitFor({timeout:15000});
      assert.equal(await page.locator('[data-plus-view=active]').count(),0,name+' old plan view');
      if(sc.panel===false){assert.equal(await panel.isVisible(),false,name+' must not show the panel');}
      else{
        await panel.waitFor({state:'visible'});
        assert.equal((await page.locator('[data-plus-sub-badge]').textContent()).trim(),sc.badge,name);
        assert.match(await page.locator('[data-plus-sub-rule]').textContent(),sc.rule,name);
        const renew=page.locator('[data-plus-renew]');
        if(sc.view==='active')assert.equal(await renew.isHidden(),sc.renewHidden,name+' renew button');
        const text=await panel.textContent()+(await page.locator('[data-plus-history-panel]').textContent());
        if(sc.view==='active'&&sc.facts!==false)assert.equal((await page.locator('[data-plus-sub-until-label]').textContent()).trim(),sc.facts==='byRole'?'Mes pagado hasta':'Vigente hasta',name+' until label');
        if(sc.facts==='byRole')assert.equal((await page.locator('[data-plus-sub-renewal]').textContent()).trim(),'No la necesitas',name+' renewal');
        else if(sc.facts!==false)assert.match(text,/estudiante@example\.test/,name+' notice');
        else assert.equal(await page.locator('[data-plus-sub-facts]').isVisible(),false,name+' facts');
        if(sc.noText)assert.doesNotMatch(await page.locator('main').innerText(),sc.noText,name+' wrong promise');
        assert.ok(((text.match(/cobros? autom/g)??[]).length)<=1,name+' repeats the no-autopay notice');
        if(sc.name)assert.equal((await page.locator('[data-plus-sub-name]').textContent()).trim(),sc.name,name);
        if(sc.cards){
          assert.equal(await page.locator('[data-plus-card-plus]').isVisible(),true,name+' plan cards');
          await page.locator('[data-plus-change-free]').click();
          assert.match(await page.locator('[data-plus-change-dialog]').innerText(),/No hay ningún pago ni renovación que cancelar/,name+' downgrade');
          assert.equal(await page.locator('[data-plus-change-paid]').isVisible(),false,name+' no end date');
          await page.locator('[data-plus-change-dialog] [data-plus-change-close]').click();
        }
        assert.match(await page.locator('[data-plus-history-panel]').textContent(),/Historial de pagos/);
        assert.doesNotMatch(text,/[—–]/,'no dash separators');
      }
      if(sc.view==='ready'){
        // Gratis y vencido: las mismas dos tarjetas, con el pago dentro de la de Plus.
        const plus=page.locator('[data-plus-card-plus]');
        assert.equal(await page.locator('[data-plus-card="free"]').isVisible(),true,name+' free card');
        assert.equal(await plus.locator('[data-plus-view=ready]').isVisible(),true,name+' payment inside Plus');
        assert.equal(await plus.locator('[data-plus-card-plus-current]').isVisible(),false,name+' no current plan in Plus');
      }
      if(sc.history)assert.match(await page.locator('[data-plus-history-panel]').textContent(),sc.history,name+' history');
      if(sc.qa===false)assert.equal(await page.locator('[data-plus-qa]').isVisible(),false,name+' must not show the test notice');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,name+' '+viewport.width+' overflows');
      assert.deepEqual(errors,[],name);
      if(out)await page.screenshot({path:`${out}/${name}-${viewport.width}.png`,fullPage:true});
      console.log('ok',name,viewport.width);
      await context.close();
    }
  }
}finally{await browser.close();server.close();}
