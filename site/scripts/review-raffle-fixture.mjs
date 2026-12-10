// Local-only fixture. In-memory submissions; no database, login, payment or AI.
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {randomUUID} from 'node:crypto';
import {PROFESSOR_UNIVERSITIES} from '../src/lib/professor-universities.mjs';
import {raffleCampaign} from '../src/data/review-raffle.mjs';
import {formBody,renderPublicPage} from '../src/lib/professor-pages.mjs';
export async function startRaffleFixture(port=0){
 const root=resolve(import.meta.dirname,'../dist'),state={scenario:'active',universitySlug:'upc',submissions:[],savedReviews:[],ownReviewsOffline:false,entries:[],noProfessor:false,authStarts:0,authNoReferrer:false};
 const legacyRedirects=JSON.parse(await readFile(resolve(import.meta.dirname,'../vercel.json'),'utf8')).redirects.filter(r=>['/resena','/resena/','/sorteos','/sorteos/','/sorteo','/sorteo/'].includes(r.source));
 const universities=[...PROFESSOR_UNIVERSITIES.map((u,i)=>({...u,id:i+1})),{id:6,slug:'other',name:'Universidad adicional registrada',shortName:'OTRA'}];
 const university=()=>universities.find(u=>u.slug===state.universitySlug)??universities[0];
 const campaign=()=>({slug:raffleCampaign.slug,rulesVersion:raffleCampaign.rulesVersion,active:state.scenario!=='inactive',timeZone:'America/Lima',universityScope:'all_registered',universities:universities.filter(u=>u.slug!=='other'),rounds:raffleCampaign.rounds.map((r,i)=>({...r,opensAt:i?'2026-12-13T21:00:00-05:00':'2026-12-07T00:00:00-05:00',prizeCents:1500,validEntries:i?0:state.entries.filter(e=>e.state==='valid').length,accepting:i===0&&!['closed','inactive','drawn'].includes(state.scenario),result:i===0&&state.scenario==='drawn'?{drawnAt:r.drawsAt,participantCount:1,manifestSha256:'fixture-manifest-not-real',winnerTicket:'00000000-0000-4000-8000-000000000001',winnerCode:'CP-000001',paymentStatus:'pending',paidAt:null}:null}))});
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost'),path=url.pathname.replace(/\/$/,'');
  const legacy=legacyRedirects.find(r=>r.source===url.pathname);
  if(legacy){res.writeHead(302,{location:legacy.destination+url.search});res.end();return;}
  const json=(value,status=200)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(value));};
  const native=/^\/profes\/(upc|upn|ulima|palermo|ucv)\/docente-ficticio-de-prueba\/escribir$/.exec(path);
  if(native){
   const template=await readFile(resolve(root,'../.generated/professors.html'),'utf8');
   const html=renderPublicPage(template,{body:formBody({universitySlug:native[1],professor:{id:7,name:'Docente ficticio de prueba',slug:'docente-ficticio-de-prueba'},courses:[{id:11,name:'Curso ficticio de prueba',code:'QA100'}]}),title:'Formulario local de prueba',description:'Solo datos ficticios',canonical:'http://localhost/fixture/',noindex:true});
   res.writeHead(200,{'content-type':'text/html','cache-control':'no-store','x-robots-tag':'noindex'});res.end(html.replace(/<body([^>]*)>/,'<body$1><aside role="note">Vista previa local. Docente y reseñas ficticios; no se publica nada.</aside>'));return;
  }
  if(path==='/__e2e/state')return json(state);
  if(path==='/__e2e/scenario'){state.scenario=url.searchParams.get('value')??'active';return json({ok:true});}
  if(path==='/api/app/auth/start'){
   state.authStarts++;state.scenario='active';res.writeHead(302,{location:'/profes/resena/',...(state.authNoReferrer?{'referrer-policy':'no-referrer'}:{})});res.end();return;
  }
  if(path==='/api/app/review-raffle')return state.scenario==='offline'?json({error:'Fallo sintético de conexión'},503):json(campaign());
  if(path==='/api/app/review-raffle/mine')return state.scenario==='guest'?json({},401):state.scenario==='offline'?json({},503):json({entries:state.entries});
  if(path==='/api/app/session')return json({authenticated:state.scenario!=='guest',email:'fixture@example.test',analyticsAudience:'test',plan:'free',aiReady:true,profesAvailable:university().slug!=='other',universityConfirmed:true,university:university(),usage:{remaining:25,limit:25,period:'trial'},banner:{connected:false},features:{schedulePlanning:false}});
  if(path==='/api/app/universities')return json({universities});
  if(path==='/api/app/profes/conversations')return json({conversations:[]});
  if(path==='/api/app/profes/review-search')return json({professors:state.noProfessor?[]:[{id:7,name:'Docente ficticio de prueba',slug:'docente-ficticio-de-prueba',universitySlug:university().slug,university:university().shortName}]});
  if(path==='/api/app/profes/review-search-courses')return json({courses:[{id:11,name:'Curso ficticio de prueba',code:'QA100',linked:true}]});
  if(path==='/api/app/profes/review-courses')return json({courses:[{id:11,name:'Curso ficticio de prueba',code:'QA100'}]});
  if(path==='/api/app/profes/review-professors')return json({professors:state.noProfessor?[]:[{id:7,name:'Docente ficticio de prueba',university:university().shortName},{id:8,name:'Segundo docente ficticio',university:university().shortName}]});
  if(path==='/api/app/profes/reviews/mine'){
   if(state.scenario==='guest')return json({},401);
   if(state.ownReviewsOffline)return json({error:'Fallo local de carga'},503);
   const before=Number(url.searchParams.get('beforeId'))||Infinity,limit=20,rows=state.savedReviews.filter(r=>r.id<before).sort((a,b)=>b.id-a.id);
   return json({reviews:rows.slice(0,limit),nextCursor:rows.length>limit?rows[limit-1].id:null});
  }
  if(path==='/api/app/profes/reviews'&&req.method==='POST'){
   if(state.scenario==='guest')return json({error:'Sesión local de prueba requerida'},401);
   let text='';for await(const chunk of req){text+=chunk;if(text.length>10000)return json({},413);}
   const input=JSON.parse(text);state.submissions.push(input);
   state.savedReviews.unshift({id:state.submissions.length,professor:{id:input.professorId??100+state.submissions.length,name:input.newProfessorName??'Docente ficticio de prueba'},university:university().name,course:input.courseName??null,term:input.term??null,rating:input.rating??null,text:input.text,createdAt:new Date().toISOString(),editedAt:null,status:input.newProfessorName?'pending':'published',statusMessage:input.newProfessorName?'Estamos revisando el nombre de tu profe y tu reseña.':'Tu reseña está publicada.',professorUrl:input.newProfessorName?null:'/profes/upc/docente-ficticio-de-prueba/'});
   const ticket=randomUUID(),code='CP-'+String(state.submissions.length).padStart(6,'0'),status=state.scenario==='held'||input.newProfessorName?'pending':'valid';
   if(input.raffle)state.entries.push({ticket,code,roundId:'resenas-2026-1',professor:'Docente ficticio de prueba',course:'Curso ficticio de prueba',term:input.term,state:status,winner:false});
   return json({reviewId:state.submissions.length,professorPending:Boolean(input.newProfessorName),professor:'Docente ficticio de prueba',message:'Reseña de prueba recibida; no se ha publicado.',...(input.raffle?{raffle:{status,ticket,code,message:status==='pending'?'Tu participación está pendiente de revisión.':'Tu reseña suma una participación de prueba.'}}:{})},201);
  }
  if(path.startsWith('/api/app/'))return json({});
  try{
   let file=resolve(root,'.'+decodeURIComponent(url.pathname));if(!file.startsWith(root+sep))throw Error('outside root');
   if((await stat(file)).isDirectory())file=resolve(file,'index.html');let data=await readFile(file);
   if(extname(file)==='.html')data=Buffer.from(data.toString().replace(/<body([^>]*)>/,'<body$1><aside role="note" style="padding:10px 20px;background:#fff0cb;color:#493400;font:14px/1.4 sans-serif;text-align:center">Vista previa local · Datos de prueba. No se publican reseñas ni se sortean premios reales.</aside>'));
   const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json','.webp':'image/webp','.woff2':'font/woff2','.png':'image/png','.mp4':'video/mp4'};
   if(extname(file)==='.mp4'&&req.headers.range){
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
    if(range){
     const start=Number(range[1]),end=Math.min(range[2]?Number(range[2]):data.length-1,data.length-1);
     if(start> end){res.writeHead(416,{'content-range':`bytes */${data.length}`});res.end();return;}
     res.writeHead(206,{'content-type':'video/mp4','accept-ranges':'bytes','content-range':`bytes ${start}-${end}/${data.length}`,'content-length':end-start+1,'cache-control':'no-store'});res.end(data.subarray(start,end+1));return;
    }
   }
   res.writeHead(200,{'content-type':types[extname(file)]??'application/octet-stream','cache-control':'no-store','x-robots-tag':'noindex'});res.end(data);
  }catch{res.writeHead(404);res.end('Local fixture: not found');}
 });
 await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
 return {server,state,origin:'http://127.0.0.1:'+server.address().port,close:async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}
if(import.meta.main){const fixture=await startRaffleFixture(Number(process.env.CAMPUS_RAFFLE_PREVIEW_PORT??4367));console.log('Vista previa local: '+fixture.origin+'/escribir-mi-resena/');for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>void fixture.close().then(()=>process.exit(0)));}
