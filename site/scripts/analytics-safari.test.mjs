import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {gunzipSync} from 'node:zlib';
import {build} from 'esbuild';
import {chromium,webkit,devices} from 'playwright';

// Real SDK and real loopback HTTP, without request interception. The additional
// denied-Blob case reproduces the access-control failure seen in mobile QA.
const key='phc_'+'A'.repeat(43),owner='campus:google:123456789012345678901';
const {outputFiles}=await build({stdin:{contents:`
 import {createAnalyticsClient} from './src/scripts/analytics-client.ts';
 const client=createAnalyticsClient('${key}',{host:location.origin+'/c-events',before_send:event=>event});
 client.identify('${owner}');
 let index=0;
 document.querySelector('button').onclick=()=>client.capture('campus_review_received',{review_index:++index});
 window.ready=true;
`,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,format:'esm',platform:'browser'});
const events=[],errors=[],encodings=[];
const server=createServer(async(req,res)=>{
 try{
  if(req.url==='/fixture.js'){res.writeHead(200,{'content-type':'text/javascript'});return res.end(outputFiles[0].text);}
  if(req.url==='/c-events/batch/'){
   assert.equal(req.headers.cookie,undefined,'Keep the Campus cookie out of analytics');
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const raw=Buffer.concat(chunks),gzip=raw[0]===0x1f&&raw[1]===0x8b;
   if(!gzip)assert.equal(req.headers['content-encoding'],undefined,'Plain JSON must not be labelled as gzip');
   const payload=JSON.parse((gzip?gunzipSync(raw):raw).toString());
   assert.equal(payload.api_key,key);events.push(...payload.batch);encodings.push(gzip?'gzip':'json');
   res.writeHead(200,{'content-type':'application/json'});return res.end('{"status":"Ok"}');
  }
  res.writeHead(200,{'content-type':'text/html','content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'"});
  res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Local analytics QA</title><h1>Prueba local</h1><button>Enviar evento de prueba</button><script type="module" src="/fixture.js"></script></html>');
 }catch(error){errors.push(String(error));res.writeHead(500);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin=`http://localhost:${server.address().port}`;
const chromeIos={...devices['iPhone 13'],userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1'};
try{for(const [engine,device,label,denyBlob] of [[webkit,devices['iPhone 13'],'iphone',true],[webkit,chromeIos,'chrome-ios',true],[webkit,devices['Desktop Safari'],'safari',false],[chromium,devices['Pixel 7'],'android',false]]){
 const browser=await engine.launch({headless:true});
 try{
  events.length=0;encodings.length=0;errors.length=0;
  const context=await browser.newContext({...device,serviceWorkers:'block'});
  await context.addCookies([{name:'campus_session',value:'private-test-cookie',url:origin}]);
  await context.addInitScript(({chromium,denyBlob})=>{
   Object.defineProperty(navigator,'webdriver',{get:()=>false});
   if(chromium)Object.defineProperty(navigator,'userAgentData',{get:()=>({brands:[{brand:'Chromium',version:'140'}]})});
   window.blockedBlobReads=0;
   if(denyBlob)Blob.prototype.arrayBuffer=()=>{window.blockedBlobReads++;return Promise.reject(new DOMException('Cannot load blob due to access control checks.','SecurityError'));};
  },{chromium:engine.name()==='chromium',denyBlob});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
  await page.goto(origin);await page.waitForFunction(()=>window.ready);
  for(let i=0;i<4;i++)await page.getByRole('button',{name:'Enviar evento de prueba',exact:true}).click();
  const deadline=Date.now()+10000;
  while(events.filter(e=>e.event==='campus_review_received').length<4&&Date.now()<deadline)await new Promise(r=>setTimeout(r,50));
  assert.equal(events.filter(e=>e.event==='campus_review_received').length,4,'Each review event reaches the HTTP server');
  assert.ok(events.filter(e=>e.event==='campus_review_received').every(e=>e.distinct_id===owner));
  console.log(JSON.stringify({label,encodings,errors}));
  assert.equal(await page.evaluate(()=>window.blockedBlobReads),0,'WebKit analytics must avoid the native Blob reader that emits access-control errors');
  assert.deepEqual(errors,[],'Safari analytics must not emit browser or console errors');
  await context.close();
 }finally{await browser.close();}
}}finally{await new Promise(resolve=>server.close(resolve));}
