import {readFile} from 'node:fs/promises';
import {validSlug,professorPath,directoryPath,directoryBody,profileBody,formBody,renderPublicPage,reviewCard,isIndexableProfile,profileSEO,INDEXABLE_MIN_COMMENTS,SUBSTANTIVE_COMMENT_CHARS} from '../src/lib/professor-pages.mjs';
import {profeMatchCommentCounts,profeMatchSourceCommentCounts} from '../src/lib/profematch-excerpts.mjs';
import {recomiendaProfeCommentCounts} from '../src/lib/recomiendaprofe-reviews.mjs';
import {PROFESSOR_UNIVERSITIES,PROFESSOR_UNIVERSITY_SLUGS,professorUniversity} from '../src/lib/professor-universities.mjs';
const origin='https://campuscli.com';
const reviewsAPI=path=>new URL(path,process.env.CAMPUS_REVIEWS_API_ORIGIN||'https://profes.campuscli.com');
// /profes/<universidad>/ y /profes/<universidad>/<slug>/(escribir/): la universidad sale de la lista cerrada.
const universityRoute=new RegExp(`^/profes/(${PROFESSOR_UNIVERSITY_SLUGS.join('|')})/(?:([a-z0-9-]+)/(escribir/)?)?$`);
/**
 * La respuesta debe ser de la universidad pedida. Un backend anterior ignora `university` y responde con
 * la UPC sin `universitySlug`: se acepta solo para la UPC, nunca como ficha de otra universidad.
 */
const sameUniversity=(data,slug)=>data?.universitySlug===slug||(slug==='upc'&&data?.universitySlug==null);
async function fetchPublic(fetchData,params){
 const api=reviewsAPI('/api/app/profes/public/');api.search=params.toString();
 return fetchData(api,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(10000),redirect:'error'});
}
export async function professorsPage(request,{fetchData=fetch,loadTemplate=()=>readFile(new URL('../.generated/professors.html',import.meta.url),'utf8'),preview=false}={}){
 const url=new URL(request.url),path=(url.searchParams.get('route')||url.pathname).replace(/\/?$/,url.pathname.endsWith('.xml')||url.searchParams.get('route')?.endsWith('.xml')?'':'/');
 if(!['GET','HEAD'].includes(request.method))return new Response('Método no permitido',{status:405,headers:{Allow:'GET, HEAD'}});
 const route=path.match(universityRoute),university=route?professorUniversity(route[1]):null;
 const match=route?.[2]?[route[0],route[2],route[3]]:null;
 const community=path==='/profes/resenas/';
 const legacy=community&&url.searchParams.has('professorId');
 const sitemap=path==='/profes/sitemap.xml';
 const directory=!!route&&!route[2];
 if(!directory&&!sitemap&&!community&&(!match||!validSlug(match[1])))return new Response('Página no encontrada',{status:404});
 if(sitemap)return professorsSitemap(request,fetchData);
 const params=new URLSearchParams();
 if(community&&!legacy){
  try{const upstream=reviewsAPI('/api/app/profes/community/');upstream.searchParams.set('q',url.searchParams.get('q')??'');
   const result=await fetchData(upstream,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(10000),redirect:'error'});if(!result.ok)throw new Error();const data=await result.json();
   let html=await readFile(new URL('../.generated/community.html',import.meta.url),'utf8');
   html=html.replace('</head>','<link rel="stylesheet" href="/native-professor-pages.css"></head>').replace(/(<div[^>]*data-native-list[^>]*>)(<\/div>)/,'$1<div class="prof-public" style="padding:0">'+data.reviews.map(r=>reviewCard({...r,universitySlug:r.universitySlug??data.universitySlug})).join('')+'</div>$2');
   if(url.searchParams.get('q'))html=html.replace('index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1','noindex,follow');
   return new Response(request.method==='HEAD'?null:html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'public, max-age=30'}});
  }catch{return new Response('No pudimos cargar las reseñas. Vuelve a intentarlo.',{status:503,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}});}
 }
 if(legacy){const id=url.searchParams.get('professorId');if(!/^[1-9]\d{0,8}$/.test(id??''))return new Response('Profesor no encontrado',{status:404});params.set('id',id);}
 else if(match){params.set('slug',match[1]);if(url.searchParams.has('before'))params.set('before',url.searchParams.get('before'));}
 else{params.set('q',url.searchParams.get('q')??'');params.set('page',url.searchParams.get('page')??'1');
  // Cursos del plan (1ASI0730), varios a la vez: se repiten (course=A&course=B) o van con comas. El backend los valida;
  // aquí solo se descarta lo que no parece un código y se limita a 10.
  const courses=[...new Set(url.searchParams.getAll('course').flatMap(v=>v.split(',')).map(v=>v.trim().toUpperCase()).filter(c=>/^[A-Z0-9]{3,12}$/.test(c)))].slice(0,10);
  if(courses.length)params.set('course',courses.join(','));
  const career=(url.searchParams.get('career')??'').trim();if(/^[a-z0-9-]{2,100}$/.test(career))params.set('career',career);
  const sede=(url.searchParams.get('sede')??'').trim();if(/^[a-z-]{2,30}$/.test(sede))params.set('sede',sede);}
 // La UPC no envía el parámetro: así su URL al backend es la misma que antes de haber varias universidades.
 if(university&&university.slug!=='upc')params.set('university',university.slug);
 try{
  const result=await fetchPublic(fetchData,params);
  // Ficha fusionada con otra: el backend responde 404 con movedTo y la URL vieja pasa a la que quedó.
  if(result.status===404&&match&&!legacy){
   const moved=await result.clone().json().then(body=>body?.movedTo,()=>null);
   if(typeof moved==='string'&&validSlug(moved)&&moved!==match[1])return new Response(null,{status:301,headers:{Location:`${professorPath(moved,university.slug)}${match[2]?'escribir/':''}`,'Cache-Control':'public, max-age=3600'}});
  }
  if(!result.ok)return new Response(result.status===404?'Profesor o página no encontrados':'No pudimos cargar esta página. Vuelve a intentarlo.',{status:[400,404].includes(result.status)?result.status:503,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
  const data=await result.json();
  // El enlace antiguo ?professorId= era de la UPC: la redirección no sale de ella.
  if(legacy){if(!sameUniversity(data,'upc'))throw new Error('university');return new Response(null,{status:308,headers:{Location:professorPath(data.professor.slug,'upc')}});}
  if(!sameUniversity(data,university.slug))throw new Error('university');
  data.universitySlug=university.slug;
  const write=!!match?.[2];
  if(match)data.catalogBefore=url.searchParams.has('before');
  if(match&&(!data.professor||!validSlug(data.professor.slug)||data.professor.slug!==match[1]||!Array.isArray(data.reviews)||!Array.isArray(data.courses)))throw new Error('invalid profile');
  if(directory&&!Array.isArray(data.professors))throw new Error('invalid directory');
  const canonical=directory?`${origin}${directoryPath(university.slug)}${data.page>1?`?page=${data.page}`:''}`:`${origin}${professorPath(data.professor.slug,university.slug)}${write?'escribir/':''}`;
  const seo=match&&!write?profileSEO(data):null;
  const short=university.shortName;
  const title=directory?`Profesores ${short}: cursos y reseñas de estudiantes | Campus`:write?`Escribe tu reseña de ${data.professor.name} | Campus`:seo.title;
  const description=directory?`Busca profesores ${short} por nombre o curso. Lee reseñas de estudiantes y comparte tu experiencia en Campus.`:write?`Cuenta cómo te fue con ${data.professor.name}, profesor ${short}. Tu nombre no se muestra.`:seo.description;
  let html=renderPublicPage(await loadTemplate(),{title,description,canonical,body:directory?directoryBody(data):write?formBody(data,{preview}):profileBody(data),noindex:write||url.searchParams.has('before')||!!url.searchParams.get('q')||!!url.searchParams.get('course')||!!url.searchParams.get('career')||!!url.searchParams.get('sede')||(!directory&&!write&&!isIndexableProfile(data))});
  if(match&&!write){
   const schema={'@context':'https://schema.org','@type':'BreadcrumbList',itemListElement:[
    {'@type':'ListItem',position:1,name:`Profesores ${short}`,item:origin+directoryPath(university.slug)},
    {'@type':'ListItem',position:2,name:data.professor.name,item:canonical}]};
   // ProfilePage + Person: describe quién es la ficha sin marcar reseñas ni valoraciones, que Google restringe.
   const profile={'@context':'https://schema.org','@type':'ProfilePage',url:canonical,name:seo.title,description:seo.description,
    mainEntity:{'@type':'Person',name:data.professor.name,jobTitle:'Profesor',worksFor:{'@type':'CollegeOrUniversity',name:university.schemaName}}};
   const blocks=[schema,...(isIndexableProfile(data)?[profile]:[])].map(item=>`<script type="application/ld+json">${JSON.stringify(item).replaceAll('<','\\u003c')}</script>`).join('');
   html=html.replace('</head>',`${blocks}</head>`);
  }
  return new Response(request.method==='HEAD'?null:html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':write?'no-store':'public, max-age=30','X-Content-Type-Options':'nosniff'}});
 }catch{return new Response('No pudimos cargar esta página. Vuelve a intentarlo.',{status:503,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}});}
}
export default {fetch:professorsPage};

/**
 * Un solo sitemap con las cinco universidades: el que ya conoce Google (/profes/sitemap.xml). Pide cada
 * catálogo en paralelo (cinco consultas). La UPC es obligatoria: si falla, 503 y Google conserva el
 * anterior. Otra universidad que falle o que el backend todavía no conozca (responde sin su
 * `universitySlug`) se omite en vez de publicar fichas de la UPC bajo otra ruta.
 */
async function professorsSitemap(request,fetchData){
 const results=await Promise.all(PROFESSOR_UNIVERSITIES.map(async university=>{
  const params=new URLSearchParams({view:'sitemap'});
  if(university.slug!=='upc')params.set('university',university.slug);
  try{
   const result=await fetchPublic(fetchData,params);if(!result.ok)return null;
   const data=await result.json();
   if(!sameUniversity(data,university.slug)||!Array.isArray(data.professors))return null;
   // Los snapshots de ProfeMatch y Recomienda Profe son de la UPC: otra universidad cuenta solo lo del backend.
   const rows=indexableProfessors(data.professors,university.slug==='upc'?{}:{counts:new Map(),sourceCounts:new Map(),recomiendaCounts:new Map()});
   return {university,rows};
  }catch{return null;}
 }));
 if(!results[0])return new Response('No pudimos cargar esta página. Vuelve a intentarlo.',{status:503,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
 // El directorio de la UPC siempre entra (como antes); el de otra universidad, cuando ya tiene fichas indexables.
 const urls=results.filter(Boolean).flatMap(({university,rows})=>[
  ...(university.slug==='upc'||rows.length?[`<url><loc>${origin}${directoryPath(university.slug)}</loc></url>`]:[]),
  ...rows.map(p=>`<url><loc>${origin}${professorPath(p.slug,university.slug)}</loc>${/^\d{4}-\d{2}-\d{2}$/.test(p.modified??'')?`<lastmod>${p.modified}</lastmod>`:''}</url>`),
 ]);
 const xml=`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`;
 return new Response(request.method==='HEAD'?null:xml,{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'public, max-age=300'}});
}

/**
 * Fichas que el sitio indexaría, con los mismos comentarios que mostraría la ficha: los del backend más
 * los de ProfeMatch. Una fuente ya sincronizada cuenta lo guardado (aunque sea cero), como hace
 * withProfeMatchSnapshots; si no, cuenta el snapshot de esa fuente. Sin el detalle por fuente (backend
 * anterior) se usa el snapshot de la ficha.
 */
export function indexableProfessors(rows=[],{minComments=INDEXABLE_MIN_COMMENTS,counts=profeMatchCommentCounts(SUBSTANTIVE_COMMENT_CHARS),sourceCounts=profeMatchSourceCommentCounts(SUBSTANTIVE_COMMENT_CHARS),recomiendaCounts=recomiendaProfeCommentCounts(SUBSTANTIVE_COMMENT_CHARS)}={}){
 const profeMatch=p=>{
  if(!p.profematch)return 0;
  if(!Array.isArray(p.profematch_sources)||!p.profematch_sources.length)return counts.get(p.slug)??0;
  return p.profematch_sources.reduce((sum,s)=>sum+(s?.synced?Math.max(0,Number(s.comments)||0):sourceCounts.get(`${p.slug}|${s?.sourceId}`)??0),0);
 };
 // Recomienda Profe se vincula por slug de Campus en el snapshot: no depende de una marca del backend.
 return rows.filter(p=>validSlug(p.slug)&&Number(p.comments??0)+profeMatch(p)+(recomiendaCounts.get(p.slug)??0)>=minComments);
}
