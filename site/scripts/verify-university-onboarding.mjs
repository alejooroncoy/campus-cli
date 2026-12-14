import assert from 'node:assert/strict';
import {build} from 'esbuild';
const {outputFiles}=await build({entryPoints:[new URL('../src/scripts/university-onboarding.ts',import.meta.url).pathname],bundle:true,platform:'node',format:'esm',write:false});
const {universityReturnPath,universitySetupHref,universityDoneHref,welcomeReturnPath,welcomeHref}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
const chat='/app/asistente/c/118adac7-9134-4f9e-b751-a145605de41c/';
const legacyChat='/app/profes/c/118adac7-9134-4f9e-b751-a145605de41c/';
const setup=new URL(universitySetupHref(chat),'https://local.test');
assert.equal(setup.pathname,'/app/perfil/');assert.equal(setup.searchParams.get('universidad'),'pendiente');
assert.equal(universityDoneHref(setup.search),chat,'Return to the same saved conversation after choosing a university');
assert.equal(universityDoneHref(`?universidad=pendiente&return=${encodeURIComponent(legacyChat)}`),legacyChat);
const connector=`/app/copilot/?return=${encodeURIComponent(chat)}`;
const guideSetup=new URL(universitySetupHref('/app/copilot/',new URL(connector,'https://local.test').search),'https://local.test');
assert.equal(universityDoneHref(guideSetup.search),connector,'Preserve the connector guide and its own return to the conversation');
assert.equal(universityDoneHref('?universidad=pendiente'),'/app/asistente/');
const modalSetup=new URL(universitySetupHref('/app/asistente/','?modal=review'),'https://local.test');
assert.equal(modalSetup.searchParams.get('return'),'/app/asistente/?modal=review');
assert.equal(universityDoneHref(modalSetup.search),'/app/asistente/?modal=review','Preserve review modal when returning from university onboarding');
assert.equal(universityDoneHref(''),'/app/perfil/');
assert.equal(universityReturnPath('/app/'),'/app/asistente/');
for(const value of ['https://evil.test/','//evil.test/','javascript:alert(1)','/app/asistente/c/not-a-uuid/','/api/app/logout','/app/copilot/../perfil/']){
 assert.equal(universityReturnPath(value),null);assert.equal(universityDoneHref(`?universidad=pendiente&return=${encodeURIComponent(value)}`),'/app/asistente/');
}
assert.equal(universityReturnPath('/app/copilot/?return=https%3A%2F%2Fevil.test'),'/app/copilot/');
for (const program of ['pregrado','epe']) {
  const plus = `/app/plus/?reservar=${program}`;
  const setup = new URL(universitySetupHref('/app/plus/', `?reservar=${program}&extra=1`), 'https://local.test');
  assert.equal(universityDoneHref(setup.search), plus);
}
assert.equal(universityReturnPath('/app/plus/?reservar=otro'), '/app/plus/');
console.log('University onboarding: preserves chat and connector destinations, profile edits and legacy links; external/malformed returns fail closed.');

const review='/profes/upc/juan-carlos-morales-arevalo/escribir/';
assert.equal(universityDoneHref('?universidad=pendiente&return='+encodeURIComponent(review)),review);
assert.equal(universityReturnPath('https://evil.test'+review),null);
assert.equal(universityReturnPath(review+'?next=evil'),null);

// Fichas de las otras universidades con catálogo público también vuelven al formulario.
for (const uni of ['upn','ulima','palermo','ucv']) {
 const back=`/profes/${uni}/maria-perez/escribir/`;
 assert.equal(universityDoneHref('?universidad=pendiente&return='+encodeURIComponent(back)),back);
}
assert.equal(universityReturnPath('/profes/pucp/maria-perez/escribir/'),null);
assert.equal(universityReturnPath('/profes/resena/'),'/profes/resena/');
assert.equal(universityReturnPath('/escribir-mi-resena/'),'/escribir-mi-resena/');

// Bienvenida tras crear la cuenta: el paso de universidad vuelve a ella y ella vuelve a donde iba el alumno.
const profile='/profes/upc/juan-carlos-morales-arevalo/';
const welcome=welcomeHref(profile);
assert.equal(welcome,'/app/bienvenida/?return='+encodeURIComponent(profile));
const welcomeSetup=new URL(universitySetupHref('/app/bienvenida/',new URL(welcome,'https://local.test').search),'https://local.test');
assert.equal(universityDoneHref(welcomeSetup.search),welcome,'La universidad confirmada vuelve a la bienvenida con su destino');
assert.equal(welcomeReturnPath(profile),profile);
assert.equal(welcomeReturnPath('/verano/'),'/verano/');
assert.equal(welcomeReturnPath('/'),'/');
assert.equal(welcomeReturnPath(chat),chat);
assert.equal(welcomeReturnPath('/app/plus/'),'/app/plus/');
for(const value of ['https://evil.test/','//evil.test/','/api/app/logout','/app/bienvenida/','/app/bienvenida/?return=%2F','/profes/upc/x/?next=evil','/app/otra/','javascript:alert(1)','/profes/../api/']){
 assert.equal(welcomeReturnPath(value),null,value);
}
assert.equal(universityReturnPath('/app/bienvenida/?return=https%3A%2F%2Fevil.test'),'/app/bienvenida/','Un destino ajeno se descarta y la bienvenida usa el suyo');
console.log('Bienvenida: vuelve al destino propio después del paso de universidad; destinos ajenos o de la API se descartan.');
