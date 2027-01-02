import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('../src/scripts/miupc-profile.ts',import.meta.url))],bundle:true,platform:'node',format:'esm',write:false,
 plugins:[{name:'session',setup(b){
  b.onResolve({filter:/campus-session$/},()=>({path:'session',namespace:'stub'}));
  b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export const getCampusSession=async()=>({});export const canConnectMiupc=()=>true;'}));
 }}]});
const source=outputFiles[0].text;
const loginUrl='https://www.browserbase.com/e2e/verify';
const settle=()=>new Promise(resolve=>setTimeout(resolve,20));
let run=0;

async function profile({native,status}){
 const element=()=>Object.assign(new EventTarget(),{dataset:{},attributes:{},textContent:'',hidden:false,disabled:false,
  setAttribute(name,value){this.attributes[name]=value;},removeAttribute(name){delete this[name];},
  replaceChildren(...children){this.textContent=children[0].textContent;}});
 const parts={'[data-miupc-connect]':element(),'[data-miupc-status]':element(),'[data-miupc-login]':element()};
 const document=Object.assign(new EventTarget(),{querySelector:selector=>parts[selector]??null,createElement:element});
 const window=new EventTarget();
 const sent=[];const state={status,posts:0};
 if(native){window.CampusNative={recorder:2,portal:1};window.ReactNativeWebView={postMessage:data=>sent.push(JSON.parse(data))};}
 globalThis.document=document;globalThis.window=window;
 globalThis.fetch=async(url,init)=>{
  assert.equal(url,'/api/app/miupc/connect/');
  if(init?.method==='POST'){state.posts++;return Response.json({status:'pending_login',loginUrl});}
  return Response.json({status:state.status,...(state.status==='pending_login'?{loginUrl}:{})});
 };
 await import(`data:text/javascript;base64,${Buffer.from(`${source}\n//${run++}`).toString('base64')}`);
 await settle();
 const [button,text,link]=Object.values(parts);
 return {button,text,link,sent,state,
  click:async()=>{button.dispatchEvent(new Event('click'));await settle();},
  app:async detail=>{window.dispatchEvent(new CustomEvent('campus-native',{detail:{type:'campus:portal:state',persistentAccess:false,...detail}}));await settle();},
  close:()=>document.dispatchEvent(new Event('astro:before-swap'))};
}

test('en la app, conectar abre el acceso de la universidad en el teléfono',async()=>{
 const page=await profile({native:true,status:'upc_reconnect_required'});
 assert.match(page.text.textContent,/cuenta UPC/);
 assert.equal(page.button.disabled,false);
 await page.click();
 assert.deepEqual(page.sent,[{type:'campus:portal:connect'}]);
 assert.equal(page.state.posts,0);
 assert.equal(page.button.disabled,false);
 page.close();
});

test('al terminar en la app se comprueba el acceso en el servidor',async()=>{
 const page=await profile({native:true,status:'upc_reconnect_required'});
 await page.click();
 await page.app({status:'connected'});
 assert.equal(page.button.textContent,'Conectar Mi UPC');
 page.state.status='not_connected';
 await page.app({status:'connected'});
 assert.match(page.text.textContent,/acceso UPC está activo/);
 assert.equal(page.button.textContent,'Renovar conexión');
 page.close();
});

test('un error de la app se muestra y cerrar sin conectar vuelve al estado real',async()=>{
 const page=await profile({native:true,status:'upc_reconnect_required'});
 const initial=page.text.textContent;
 await page.click();
 await page.app({status:'error',message:'Termina de iniciar sesión en el portal antes de continuar.'});
 assert.equal(page.text.textContent,'Termina de iniciar sesión en el portal antes de continuar.');
 await page.app({status:'idle'});
 assert.equal(page.text.textContent,initial);
 page.close();
});

test('la app no enseña el enlace externo de una verificación abierta en otro equipo',async()=>{
 const page=await profile({native:true,status:'pending_login'});
 assert.equal(page.link.hidden,true);
 assert.equal(page.button.disabled,false);
 page.close();
});

test('en el navegador sigue la ventana segura',async()=>{
 const page=await profile({native:false,status:'not_connected'});
 assert.match(page.text.textContent,/Conecta Mi UPC una vez/);
 await page.click();
 assert.equal(page.state.posts,1);
 assert.equal(page.link.hidden,false);
 assert.equal(page.link.href,loginUrl);
 assert.equal(page.button.disabled,true);
 page.close();
});

test('sin acceso UPC el navegador pide conectar la cuenta, no informa un fallo al guardar',async()=>{
 const page=await profile({native:false,status:'upc_reconnect_required'});
 assert.match(page.text.textContent,/Primero conecta tu cuenta UPC/);
 page.close();
});
