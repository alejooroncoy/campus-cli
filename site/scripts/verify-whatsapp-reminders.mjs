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

const initial={available:true,paymentsAvailable:true,subscribed:true,linked:true,enabled:false,pack:false,packCents:500,packMessages:20,weeklyIncluded:true,weeklySent:1,quota:0,used:0,remaining:0,resetsAt:'2026-12-01T05:00:00Z'};
const browser=await chromium.launch({headless:true});
try{
 for(const width of [390,1280]){
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),page=await context.newPage(),errors=[],writes=[];
  let state={...initial},rejectPhone=false;page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/**',async r=>{
   const u=new URL(r.request().url());u.pathname=u.pathname.replace(/\/+$/,'');
   if(u.pathname==='/api/app/session')return r.fulfill({json:{authenticated:true,email:'fixture@example.test',plan:'plus',universityConfirmed:true,analyticsId:'campus:fixture'}});
   if(u.pathname==='/api/app/whatsapp')return r.fulfill({json:state});
   if(u.pathname==='/api/app/whatsapp/preferences'){const input=r.request().postDataJSON();writes.push(input);state.enabled=input.enabled;return r.fulfill({json:{enabled:state.enabled}});}
   if(u.pathname==='/api/app/whatsapp/phone'){
    const input=r.request().postDataJSON();writes.push(input);
    if(rejectPhone)return r.fulfill({status:409,json:{error:'No se pudo guardar. Inténtalo de nuevo.'}});
    state={...state,linked:true,phone:'+51 ••• ••• 321'};return r.fulfill({json:{phone:state.phone}});
   }
   if(u.pathname==='/api/app/whatsapp/checkout'){writes.push(r.request().postDataJSON());return r.fulfill({status:409,json:{error:'Pago de prueba sin cobro'}});}
   // Tu calendario (/app/novedades/) no es lo que se prueba aquí: responde como servicio no disponible.
   if(u.pathname.startsWith('/api/app/proactive'))return r.fulfill({status:503,json:{error:'PROACTIVE_UNAVAILABLE'}});
   if(u.pathname==='/api/app/plus/config')return r.fulfill({json:{enabled:true,ordersAvailable:true}});
   if(u.pathname==='/api/app/plus/state')return r.fulfill({json:{orders:[],subscription:null,subscriptionState:'none',currentPlan:'plus',enabled:true,eligible:true,flowAvailable:true}});
   return r.fulfill({json:{}});
  });
  const panel=page.locator('[data-whatsapp-reminders]'),summary=page.locator('[data-wa-summary]'),pack=page.locator('[data-wa-pack-wrap]');
  // Espera a que la tarjeta pinte el estado que devuelve la API (data-state), no un texto concreto.
  const load=async(expected,url='/app/plus/')=>{await page.goto(base+url);await page.locator(`[data-whatsapp-reminders][data-state="${expected}"]`).waitFor({state:'attached'});};
  // Sin el campo phone (servicio anterior) no se inventa un número; con él, se muestra enmascarado y se puede cambiar.
  await load('off');assert.equal(await page.locator('[data-wa-number]').isVisible(),false);
  state={...initial,phone:'+51 ••• ••• 585'};await load('off');
  assert.equal(await page.locator('[data-wa-phone]').textContent(),'+51 ••• ••• 585');
  // El diálogo se abre sobre la tarjeta y no mueve el resumen semanal.
  assert.equal(await page.locator('[data-whatsapp-reminders] a[href*="wa.me"]').count(),0);
  const change=page.locator('[data-wa-change]'),dialog=page.getByRole('dialog',{name:'Cambiar número'});
  const phone=page.locator('[data-wa-phone-input]'),optin=page.locator('[data-wa-optin]');
  await page.evaluate(()=>document.fonts.ready);
  const beforeHeight=(await panel.boundingBox()).height;
  await change.click();
  await dialog.waitFor();
  await dialog.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
  assert.ok(await dialog.evaluate(el=>el.matches(':modal')));
  assert.ok(await phone.evaluate(el=>el===document.activeElement));
  assert.equal((await panel.boundingBox()).height,beforeHeight);
  assert.equal(await page.locator('[data-wa-number]').isVisible(),true);
  const editor=page.locator('[data-wa-phone-form]'),cancel=editor.getByRole('button',{name:'Cancelar'}),save=editor.getByRole('button',{name:'Guardar'});
  const [labelBox,fieldBox,hintBox,cancelBox,saveBox]=await Promise.all([
    editor.locator('label').boundingBox(),editor.getByRole('textbox').boundingBox(),
    editor.locator('[data-wa-phone-hint]').boundingBox(),cancel.boundingBox(),save.boundingBox()
  ]);
  assert.ok(labelBox.x===fieldBox.x && fieldBox.x===hintBox.x,'el campo queda alineado con su etiqueta y su ayuda');
  assert.ok(cancelBox.y>=hintBox.y+hintBox.height,'las acciones del diálogo van debajo de la ayuda');
  assert.ok(cancelBox.height>=44 && cancelBox.height===saveBox.height && cancelBox.y===saveBox.y,'Guardar y Cancelar se ven juntos y a la misma altura');
  assert.ok(saveBox.x+saveBox.width<=cancelBox.x,'Guardar aparece antes de Cancelar');
  await editor.getByRole('textbox').press('Tab');
  assert.ok(await save.evaluate(el=>el===document.activeElement));
  await page.keyboard.press('Tab');
  assert.ok(await cancel.evaluate(el=>el===document.activeElement));
  // Recuperar el foco dispara la misma actualización que el temporizador de sesión.
  const refresh=async masked=>{
    state.phone=masked;
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await page.locator('[data-wa-phone]').filter({hasText:masked}).waitFor();
  };
  await phone.fill('987 654');
  await refresh('+51 ••• ••• 111');
  assert.equal(await phone.inputValue(),'987 654');
  assert.ok(await phone.evaluate(el=>el===document.activeElement));
  await phone.fill('987 654 321');await save.click();
  await refresh('+51 ••• ••• 585');
  assert.equal(await dialog.getByRole('button',{name:'Sí, es mi número'}).isVisible(),true);
  await cancel.click();
  assert.equal(await editor.isVisible(),false);
  assert.equal(await page.locator('[data-wa-phone]').innerText(),'+51 ••• ••• 585');
  assert.equal(await page.locator('[data-wa-change]').evaluate(el=>el===document.activeElement),true);
  assert.equal(writes.length,0,'cancelar durante la confirmación conserva el número anterior');
  state={...initial,phone:'Usuario de WhatsApp'};await load('off');assert.equal(await page.locator('[data-wa-phone]').textContent(),'');
  await change.click();
  assert.equal(await phone.inputValue(),'');
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  assert.ok(await change.evaluate(el=>el===document.activeElement));
  assert.equal(await page.locator('[data-wa-included]').innerText(),'Incluido en Plus');assert.equal(await summary.textContent(),'');assert.equal(await pack.isVisible(),false,'el paquete se ofrece después de encender el resumen');assert.equal(writes.length,0);
  const saved=page.waitForResponse(r=>r.url().endsWith('/api/app/whatsapp/preferences/'));
  await page.locator('[data-wa-enabled]').check();await saved;assert.deepEqual(writes[0],{enabled:true,consent:true});
  await page.locator('[data-whatsapp-reminders][data-state="on"]').waitFor({state:'attached'});
  await page.waitForFunction(()=>!document.querySelector('[data-wa-enabled]').disabled);
  assert.equal(await summary.textContent(),'','el interruptor ya dice que está activo');
  assert.equal(await page.locator('[data-wa-label]').textContent(),'Resumen semanal');
  assert.equal(await pack.locator('details,summary,[role="switch"]').count(),0);
  const buy=pack.getByRole('button',{name:'Comprar por S/5'});
  assert.equal(await buy.isVisible(),true);
  const background=await buy.evaluate(el=>getComputedStyle(el).backgroundColor);
  await buy.hover();
  await buy.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished));});
  assert.notEqual(await buy.evaluate(el=>getComputedStyle(el).backgroundColor),background);
  assert.ok(await buy.evaluate(el=>parseFloat(getComputedStyle(el).transitionDuration)>0),'la compra responde al cursor con una transición');
  await page.mouse.move(0,0);
  assert.match(await pack.innerText(),/Hasta 20 este mes · Máximo una al día/);
  assert.equal(writes.length,1,'mostrar la oferta no inicia un pago');
  if(process.argv[2]){
    await panel.evaluate(el=>el.scrollIntoView({behavior:'instant',block:'center'}));
    await panel.screenshot({path:process.argv[2]+'/whatsapp-simple-'+width+'.png'});
  }
  await page.locator('[data-wa-pack] button').click();
  await summary.filter({hasText:'Pago de prueba sin cobro'}).waitFor();assert.deepEqual(writes[1],{consent:true});assert.equal(await summary.getAttribute('data-error'),'true');
  if(process.argv[2])await page.screenshot({path:process.argv[2]+'/whatsapp-'+width+'.png',fullPage:true});
  state={...initial,enabled:true,pack:true,quota:20,used:20,remaining:0};await load('on');
  assert.equal(await page.locator('[data-wa-label]').textContent(),'Resumen y alertas');
  assert.equal(await page.locator('[data-wa-included]').isVisible(),false);
  assert.match(await summary.textContent(),/Te quedan 0 de 20 alertas hasta el 1 de diciembre/);assert.equal(await summary.getAttribute('data-error'),null);assert.equal(await pack.isVisible(),false);
  state={...initial,linked:false,phone:null};await load('link');assert.equal(await page.locator('[data-wa-phone-form]').isVisible(),true);assert.equal(await page.locator('[data-wa-phone-cancel]').isVisible(),false);assert.equal(await page.locator('[data-wa-number]').isVisible(),false);assert.equal(await page.locator('[data-wa-optin]').isVisible(),false);
  // Un número que no se reconoce no se manda; uno válido se confirma antes de guardarse.
  const writesBefore=writes.length,input=page.locator('[data-wa-phone-input]'),submit=page.locator('[data-wa-phone-submit]'),hintEl=page.locator('[data-wa-phone-hint]');
  await input.fill('12345');await submit.click();assert.equal(await hintEl.getAttribute('data-error'),'true');assert.equal(writes.length,writesBefore);
  await input.fill('987 654 321');await submit.click();assert.equal(await hintEl.textContent(),'¿Es +51 987 654 321? Ahí te llegarán tus avisos.');assert.equal(await submit.textContent(),'Sí, es mi número');assert.equal(writes.length,writesBefore);
  const savedPhone=page.waitForResponse(r=>r.url().endsWith('/api/app/whatsapp/phone/'));await submit.click();await savedPhone;
  assert.deepEqual(writes.at(-1),{phone:'987 654 321'});
  await page.locator('[data-whatsapp-reminders][data-state="off"]').waitFor({state:'attached'});
  assert.equal(await page.locator('[data-wa-phone]').textContent(),'+51 ••• ••• 321');assert.equal(await page.locator('[data-wa-phone-form]').isVisible(),false);assert.equal(await page.locator('[data-wa-optin]').isVisible(),true);
  // Un error del servidor deja el número editable. Solo un guardado exitoso cierra el diálogo.
  state={...initial,phone:'+51 ••• ••• 585',enabled:true};await load('on');
  await change.click();await phone.fill('987 654 321');await save.click();
  rejectPhone=true;
  const confirm=dialog.getByRole('button',{name:'Sí, es mi número'});
  await confirm.click();await hintEl.filter({hasText:'Inténtalo de nuevo'}).waitFor();
  assert.equal(await phone.inputValue(),'987 654 321');
  assert.equal(await dialog.isVisible(),true);
  rejectPhone=false;
  await save.click();await confirm.click();await dialog.waitFor({state:'hidden'});
  await page.locator('[data-wa-phone]').filter({hasText:'+51 ••• ••• 321'}).waitFor();
  assert.equal(await optin.getByRole('switch').isChecked(),true);
  assert.deepEqual(writes.slice(writesBefore),Array(3).fill({phone:'987 654 321'}));
  // El calendario ya tiene una hoja abierta: Escape solo cierra el diálogo de edición.
  await load('on','/app/novedades/?ver=avisos#avisos');
  await page.locator('.campu-channel[data-channel="whatsapp"]').click();await change.click();
  await dialog.waitFor();await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  assert.ok(await page.locator('[data-wa-sheet]').isVisible());
  state={...initial,available:false};await load('unavailable');assert.equal(await page.locator('[data-wa-unavailable]').isVisible(),true);assert.equal(await page.locator('[data-wa-unavailable] a').getAttribute('href'),'/app/novedades/?ver=avisos#avisos');assert.equal(await pack.isVisible(),false);
  // Sin Plus: en Mi suscripción el pago ya está arriba; en Tu calendario la tarjeta lleva a Plus.
  state={...initial,subscribed:false,linked:false,enabled:false};await load('free');assert.equal(await page.locator('[data-whatsapp-reminders]').isVisible(),false);
  // En Tu calendario la tarjeta se abre desde la fila de WhatsApp de los avisos, en una hoja.
  await load('free','/app/novedades/?ver=avisos#avisos');
  await page.locator('.campu-channel[data-channel="whatsapp"]').click();
  const upsell=page.locator('[data-wa-sheet] [data-wa-upsell]');await upsell.waitFor();
  assert.equal(await upsell.locator('a').getAttribute('href'),'/app/plus/');assert.equal(await page.locator('[data-wa-unavailable]').isVisible(),false);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
  console.log('ok whatsapp quota, opt-in, one-click purchase, unavailable, linked identity',width);await context.close();
 }
}finally{await browser.close();server.close();}
