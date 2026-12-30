import {matchedComments,courseSourceRatings} from './profematch-excerpts.mjs';
import {discoveryProfessors,hasDiscoveryProfile} from '../data/professor-discovery.mjs';
import {recomiendaProfeReviews,validRecomiendaProfeURL,RECOMIENDA_PROFE_LABEL} from './recomiendaprofe-reviews.mjs';
import {PROFESSOR_UNIVERSITIES,DEFAULT_PROFESSOR_UNIVERSITY,professorUniversity,universityOf,hasUPCSources} from './professor-universities.mjs';
export const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const validSlug=slug=>typeof slug==='string'&&slug.length<=180&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
/** Directorio de una universidad de la lista cerrada; sin universidad (o una desconocida), el de la UPC. */
export const directoryPath=universitySlug=>`/profes/${(professorUniversity(universitySlug)??professorUniversity(DEFAULT_PROFESSOR_UNIVERSITY)).slug}/`;
export const professorPath=(slug,universitySlug=DEFAULT_PROFESSOR_UNIVERSITY)=>`${directoryPath(universitySlug)}${slug}/`;
const e=escapeHTML;
export const icon=name=>`<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" focusable="false"><use href="/assets/lucide.svg?v=profes-20261228#${name}"></use></svg>`;
const link=(url,text,cls='')=>`<a class="${cls}" href="${e(url)}">${text}</a>`;
const writingURL=(slug,universitySlug)=>`${professorPath(slug,universitySlug)}escribir/`;
const displayScore=value=>Number.isFinite(Number(value))?Number(Number(value).toFixed(1)).toString():'';
const starRow=value=>{const stars=Math.max(0,Math.min(5,Math.round(Number(value)/2)));return `<span class="prof-public__stars" role="img" aria-label="${stars} de 5 estrellas">${'★'.repeat(stars)}${'☆'.repeat(5-stars)}</span>`;};
const reviewHeader=(label,rating,scale)=>`<div class="prof-public__review-top"><span><span class="prof-public__review-avatar">${icon('user')}</span>${e(label)}</span><span class="prof-public__review-rating">${rating==null?'Sin puntuación':`${starRow(scale===5?Number(rating)*2:rating)}<strong>${e(displayScore(scale===5?Number(rating)*2:rating))}/10</strong>`}</span></div>`;
export function replyCard(reply){
 return `<article class="prof-public__reply"><div class="prof-public__reply-meta"><strong>${e(reply.authorLabel)}</strong>${reply.dateLabel?`<span>${e(reply.dateLabel)}</span>`:''}</div><p>${e(reply.text)}</p></article>`;
}
function externalThread(comment,sourceUrl,depth=0){
 const replies=Array.isArray(comment.replies)?comment.replies.filter(r=>typeof r.text==='string'&&r.text.trim()):[];
 if(depth>4)return '';
 if(!replies.length)return comment.repliesStatus==='unavailable'?'<p class="prof-public__help">Las respuestas no están disponibles aquí. Puedes consultarlas en ProfeMatch.</p>':'';
 return `<details class="prof-public__thread"><summary>${icon('message-circle')}<span>${replies.length} ${replies.length===1?'respuesta':'respuestas'}</span>${icon('arrow-down')}</summary><div class="prof-public__thread-content">${replies.map(reply=>`<div>${replyCard({...reply,authorLabel:'Estudiante de ProfeMatch'})}${externalThread(reply,sourceUrl,depth+1)}</div>`).join('')}</div></details>`;
}
export function reviewCard(r,options={}){
 // La reseña trae su universidad (o la de la página que la lista); sin ella, la UPC como antes.
 const path=validSlug(r.professorSlug)?professorPath(r.professorSlug,r.universitySlug):directoryPath(r.universitySlug);
 const date=new Date(r.createdAt);const dateText=Number.isFinite(date.getTime())?new Intl.DateTimeFormat('es-PE',{day:'numeric',month:'short',year:'numeric',timeZone:'America/Lima'}).format(date):'';
 const thread=options.profile&&Number.isSafeInteger(r.id)&&r.id>0;
 return `<article class="prof-public__review" ${thread?`id="review-${r.id}"`:''}>
 ${reviewHeader('Estudiante de Campus',r.rating,10)}
 ${options.profile?'':`<h3>${link(path,e(r.professor))}</h3>`}
 <div class="prof-public__chips"><span>${e(r.course??(r.courseStatus==='pending'?'Curso por confirmar':'Curso no indicado'))}</span>${r.term?`<span>Ciclo ${e(r.term)}</span>`:''}${options.sourceLabel?`<span class="prof-public__review-source">Fuente: ${e(options.sourceLabel)}</span>`:''}</div>
 <p class="prof-public__comment">${e(r.text)}</p>
 ${r.incentiveDisclosure?`<p class="prof-public__help">${e(r.incentiveDisclosure)}</p>`:''}
 ${options.sourceLinks?`<div class="prof-public__source-links">${options.sourceLinks}</div>`:''}
 <footer><span>${dateText?`Publicada el ${e(dateText)}`:''}${r.editedAt?' · Editada':''}</span>${options.profile?'':link(path,`Ver ficha del profesor ${icon('arrow-right')}`)}</footer>
 ${thread?`<details class="prof-public__thread" data-review-thread="${r.id}"><summary>${icon('message-circle')}<span data-thread-label>Ver respuestas · Responder</span>${icon('arrow-down')}</summary><div class="prof-public__thread-content"><div data-reply-list></div><p data-reply-status role="status" aria-live="polite"></p><button type="button" class="prof-public__text-button" data-reply-more hidden>Ver más respuestas</button><button type="button" class="prof-public__text-button" data-reply-retry hidden>Volver a cargar</button><div data-reply-composer></div><noscript>Activa JavaScript para leer las respuestas y participar.</noscript></div></details>`:''}</article>`;
}
export function externalRatingsSection(ratings=[]){
 const safe=ratings.filter(r=>{
  try{const url=new URL(r.sourceUrl);return r.source==='profematch'&&url.origin==='https://profematchperu.com'&&!url.username&&!url.password&&!url.search&&!url.hash&&/^\/u\/upc\/profesor\/\d+-[a-z0-9-]+\/?$/.test(url.pathname)&&Number.isFinite(r.score)&&r.score>=1&&r.score<=5&&r.scale===5&&Number.isSafeInteger(r.ratingCount)&&r.ratingCount>0&&Number.isFinite(Date.parse(r.observedAt));}catch{return false;}
 });
 if(!safe.length)return '';
 return `<section id="puntuaciones" class="prof-public__panel prof-public__external" aria-label="Puntuaciones en ProfeMatch"><h2>Puntuaciones en ProfeMatch</h2><p class="prof-public__muted">Escala de 1 a 5. No se suma a la nota de Campus.</p><div class="prof-public__external-list">${safe.map(r=>`<article><div class="prof-public__external-row"><h3>${e(r.courseLabel??'Curso no indicado en la fuente')}</h3><strong>${e(r.score)}<small> / 5</small></strong></div><p class="prof-public__help">${e(r.ratingCount)} ${r.ratingCount===1?'valoración reportada':'valoraciones reportadas'} · ${e(new Intl.DateTimeFormat('es-PE',{day:'numeric',month:'short',year:'numeric',timeZone:'America/Lima'}).format(new Date(r.observedAt)))}</p><a href="${e(r.sourceUrl)}" target="_blank" rel="noopener noreferrer">Ver fuente en ProfeMatch ${icon('arrow-up-right')}<span class="visually-hidden"> (abre en otra pestaña)</span></a>${r.comments?.length?`<a href="#profematch-${e(r.sourceId)}-comments">Leer ${r.comments.length} ${r.comments.length===1?'comentario':'comentarios'} ${icon('message-circle')}</a>`:''}</article>`).join('')}</div></section>`;
}

// Keep the verified published snapshot while the companion backend rolls out.
// A successful live response (including an empty one) always takes precedence.
export function withProfeMatchSnapshots(ratings=[],professor){
 return ratings.map(r=>{
  if(r.commentsStatus==='available')return r;
  const snapshot=matchedComments(professor,r);
  return snapshot?{...r,commentsStatus:'snapshot',commentsObservedAt:snapshot.observedAt,comments:snapshot.comments.map(c=>({...c,repliesStatus:'unavailable',replies:[]}))}:r;
 });
}
export function profeMatchCommentsSection(ratings=[]){
 const sources=ratings.filter(r=>externalRatingsSection([r]));
 if(!sources.length)return '';
 return `<section id="resenas-profematch" class="prof-public__catalog"><h2>${icon('message-circle')} Comentarios de ProfeMatch</h2><p class="prof-public__muted">Opiniones publicadas en ProfeMatch · Puntuaciones de 1 a 5.</p>${sources.map(r=>{
  const comments=Array.isArray(r.comments)?r.comments.filter(c=>typeof c.text==='string'&&c.text.trim()&&Number.isInteger(c.rating)&&c.rating>=1&&c.rating<=5):[];
  const sourceLink=`<a href="${e(r.sourceUrl)}" target="_blank" rel="noopener noreferrer">Ver comentarios en ProfeMatch ${icon('arrow-up-right')}<span class="visually-hidden"> (abre en otra pestaña)</span></a>`;
  return `<details class="prof-public__catalog-details prof-public__profematch-comments"><summary><span>${e(r.courseLabel??'Curso no indicado')}<small>${['available','snapshot'].includes(r.commentsStatus)?`${comments.length} ${comments.length===1?'comentario disponible':'comentarios disponibles'}`:'Ver fuente original'}</small></span>${icon('arrow-down')}</summary><div id="profematch-${e(r.sourceId)}-comments"><div class="prof-public__source-links">${sourceLink}</div>${r.commentsStatus==='snapshot'?`<p class="prof-public__help">Copia consultada el ${e(new Intl.DateTimeFormat('es-PE',{day:'numeric',month:'short',year:'numeric',timeZone:'America/Lima'}).format(new Date(r.commentsObservedAt)))}. Las respuestas actuales se consultan en ProfeMatch.</p>`:''}${comments.map(c=>`<article class="prof-public__review" ${/^profematch-\d+-review-\d+$/.test(c.id??'')?`id="${c.id}"`:''}>${reviewHeader('Estudiante de ProfeMatch',c.rating,5)}<div class="prof-public__chips"><span>${e(r.courseLabel??'Curso no indicado')}</span></div><p class="prof-public__comment">${e(c.text)}</p>${c.dateLabel?`<footer>${e(c.dateLabel)}</footer>`:''}${externalThread(c,r.sourceUrl)}<a class="prof-public__text-button" href="${e(r.sourceUrl)}" target="_blank" rel="noopener noreferrer">Responder en ProfeMatch ${icon('arrow-up-right')}<span class="visually-hidden"> (abre en otra pestaña)</span></a></article>`).join('')}${!comments.length?`<p class="prof-public__help">${r.commentsStatus==='available'?'No hay comentarios de texto disponibles en esta página.':'No pudimos cargar los comentarios de esta fuente. Puedes leerlos en ProfeMatch.'}</p>`:''}</div></details>`;
 }).join('')}</section>`;
}

export function catalogReviewCard(r){
 if(typeof r.text!=='string'||!r.text.trim())return '';
 const date=r.date?new Date(r.date):null;
 const dateText=date&&Number.isFinite(date.getTime())?new Intl.DateTimeFormat('es-PE',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(date):'';
 return `<article class="prof-public__review">${reviewHeader('Estudiante de MisProfesores',r.rating,10)}${r.course?`<div class="prof-public__chips"><span>${e(r.course)}</span><span>${r.courseStatus==='linked'?'Curso del catálogo':'Curso indicado en la fuente'}</span></div>`:''}<p class="prof-public__comment">${e(r.text)}</p>${dateText?`<footer>${e(dateText)}</footer>`:''}</article>`;
}
export function catalogReviewsSection(data){
 const catalog=data.catalogReviews;
 if(!catalog?.stats?.reviewCount)return '';
 const sources=(catalog.sourceUrls??[]).filter(value=>{try{const u=new URL(value);return u.origin===universityOf(data).misProfesoresOrigin&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/profesores\/[A-Za-z0-9-]+_[0-9]+\/?$/.test(u.pathname);}catch{return false;}});
 if(!sources.length)return '';
 return `<section id="resenas-catalogo" class="prof-public__catalog"><h2>${icon('message-circle')} Reseñas de MisProfesores</h2><p class="prof-public__muted">Fuente externa · Escala de 0 a 10, independiente de Campus.</p><div class="prof-public__summary"><span>${icon('message-circle')}<strong>${catalog.stats.reviewCount}</strong> valoraciones de MisProfesores</span>${catalog.stats.ratingCount?`<span>${icon('star')}<strong>${e(catalog.stats.averageRating)}/10</strong> media de ${catalog.stats.ratingCount} puntuaciones</span>`:''}</div><p class="prof-public__help">${catalog.stats.commentCount??catalog.reviews.filter(r=>r.text).length} comentarios públicos disponibles. Las puntuaciones sin comentario solo se incluyen en la media y el total.</p><div class="prof-public__source-links">${sources.map((url,i)=>`<a href="${e(url)}" target="_blank" rel="noopener noreferrer">Ver fuente en MisProfesores${sources.length>1?` (${i+1})`:''} ${icon('arrow-up-right')}<span class="visually-hidden"> (abre en otra pestaña)</span></a>`).join('')}</div>${(catalog.stats.commentCount??catalog.reviews.filter(r=>r.text).length)>0?`<details class="prof-public__catalog-details" ${data.catalogBefore?'open':''}><summary>Leer comentarios de MisProfesores ${icon('arrow-down')}</summary>${data.catalogBefore?link(`${professorPath(data.professor.slug,universityOf(data).slug)}#resenas-catalogo`,`${icon('arrow-left')} Volver a los primeros comentarios`):''}${catalog.reviews.map(catalogReviewCard).join('')}${catalog.nextCursor?link(`${professorPath(data.professor.slug,universityOf(data).slug)}?before=${catalog.nextCursor}#resenas-catalogo`,`Leer más comentarios de MisProfesores ${icon('arrow-right')}`,'prof-public__more'):''}</details>`:''}</section>`;
}

/** Enlaces a los directorios de las otras universidades: navegación entre catálogos sin JavaScript. */
export function universitySwitcher(current){
 return `<nav class="prof-public__universities" aria-label="Profesores por universidad"><span>Universidad:</span><ul>${PROFESSOR_UNIVERSITIES.map(u=>`<li>${u.slug===current?`<span aria-current="page">${e(u.shortName)}</span>`:`<a href="${directoryPath(u.slug)}" title="${e(u.name)}">${e(u.shortName)}</a>`}</li>`).join('')}</ul></nav>`;
}
/** Carrera elegida y lista de carreras (solo universidades con mallas cargadas). */
const careerSlug=/^[a-z0-9-]{2,100}$/;
function careerOptionsOf(data){return (Array.isArray(data.careerOptions)?data.careerOptions:[]).filter(c=>c&&typeof c.slug==='string'&&careerSlug.test(c.slug)&&typeof c.name==='string');}
function selectedCareer(data){return data.career&&typeof data.career.slug==='string'&&careerSlug.test(data.career.slug)&&typeof data.career.name==='string'?data.career:null;}
function careerSelectHTML(data){
 const options=careerOptionsOf(data),chosen=selectedCareer(data);
 if(!options.length)return '';
 return `<div class="prof-public__career"><label for="catalog-career">Carrera <small>(opcional)</small></label><select id="catalog-career" name="career" data-career-select><option value="">Todas las carreras</option>${options.map(c=>`<option value="${e(c.slug)}"${chosen&&chosen.slug===c.slug?' selected':''}>${e(c.name)}</option>`).join('')}</select><p class="prof-public__help">Muestra a los profesores que dictan cursos de la malla de esa carrera.</p></div>`;
}
/** Sede elegida y opciones (solo UPC): las manda el backend. */
function selectedSede(data){return hasUPCSources(data)&&data.sede&&typeof data.sede.slug==='string'&&careerSlug.test(data.sede.slug)&&typeof data.sede.name==='string'?data.sede:null;}
function sedeSelectHTML(data){
 const options=(hasUPCSources(data)&&Array.isArray(data.sedeOptions)?data.sedeOptions:[]).filter(o=>o&&typeof o.slug==='string'&&careerSlug.test(o.slug)&&typeof o.name==='string');
 if(!options.length)return '';
 const chosen=selectedSede(data);
 return `<div class="prof-public__career"><label for="catalog-sede">Sede <small>(opcional)</small></label><select id="catalog-sede" name="sede" data-career-select><option value="">Todas las sedes</option>${options.map(o=>`<option value="${e(o.slug)}"${chosen&&chosen.slug===o.slug?' selected':''}>${e(o.name)}</option>`).join('')}</select><p class="prof-public__help">Muestra a quienes dictan presencial en esa sede, o normalmente lo hacen.</p></div>`;
}
/** Cursos elegidos: el backend manda `courses`; `course` (uno solo) queda por compatibilidad. */
function selectedCourses(data){
 const list=Array.isArray(data.courses)?data.courses:data.course?[data.course]:[];
 return list.filter(c=>c&&typeof c.code==='string'&&/^[A-Z0-9]{3,12}$/.test(c.code));
}
/**
 * Divide el catálogo por cursos: casillas que se pueden combinar (sale quien dicte cualquiera de los
 * elegidos). Sin JavaScript el botón «Aplicar» envía el formulario; con JavaScript el listado se
 * actualiza al marcar, sin recargar la página (initCourseFilter en native-review-form.ts).
 */
/** 202701 es el verano; el resto lo resuelve bannerTermLabel (2026-2). */
function courseTermLabel(term){const m=String(term).match(/^(\d{4})01$/);return m?`Verano ${m[1]}`:bannerTermLabel(term);}
/** Lo que distingue a cursos con el mismo nombre y distinto código, solo lo que el backend comprobó. */
function courseFacts(c){
 const parts=[];
 if(Number.isFinite(c.credits)&&c.credits>0)parts.push(`${c.credits.toLocaleString('es-PE')} ${c.credits===1?'crédito':'créditos'}`);
 if(c.inCurriculum===true)parts.push('En las mallas cargadas');else if(c.inCurriculum===false)parts.push('No figura en las mallas cargadas');
 if(c.term&&Number.isFinite(c.sections)&&c.sections>0)parts.push(`${courseTermLabel(c.term)}: ${c.sections} ${c.sections===1?'sección':'secciones'}`);
 return parts.length?`<small>${e(parts.join(' · '))}</small>`:'';
}
function courseFilterHTML(data,base){
 const chosen=selectedCourses(data),codes=new Set(chosen.map(c=>c.code));
 const keep=new URLSearchParams({...data.query?{q:data.query}:{},...selectedCareer(data)?{career:selectedCareer(data).slug}:{},...selectedSede(data)?{sede:selectedSede(data).slug}:{}}),clearHref=keep.size?`${base}?${keep}`:base;
 const matches=(Array.isArray(data.courseMatches)?data.courseMatches:[]).filter(c=>c&&typeof c.code==='string'&&/^[A-Z0-9]{3,12}$/.test(c.code)&&!codes.has(c.code));
 const options=[...chosen.map(c=>({...c,checked:true})),...matches.map(c=>({...c,checked:false}))];
 if(!options.length)return '';
 const option=c=>`<li><label><input type="checkbox" name="course" value="${e(c.code)}"${c.checked?' checked':''}><span>${e(c.name)} <small>${e(c.code)}${c.professors==null?'':` · ${Number(c.professors)} ${Number(c.professors)===1?'profesor':'profesores'}`}</small>${courseFacts(c)}</span></label></li>`;
 return `<form class="prof-public__course-filter" action="${base}" method="get" data-course-filter aria-labelledby="filtrar-curso">${data.query?`<input type="hidden" name="q" value="${e(data.query)}">`:''}${selectedCareer(data)?`<input type="hidden" name="career" value="${e(selectedCareer(data).slug)}">`:''}${selectedSede(data)?`<input type="hidden" name="sede" value="${e(selectedSede(data).slug)}">`:''}<h2 id="filtrar-curso">Filtra por curso</h2><p class="prof-public__help">Marca uno o varios cursos para ver solo a los profesores que los dictan.</p><ul>${options.map(option).join('')}</ul><div class="prof-public__course-actions"><button class="button" type="submit" data-course-apply>Aplicar</button><a href="${e(clearHref)}" data-course-clear${chosen.length?'':' hidden'}>Quitar filtros ${icon('x')}</a></div></form>`;
}
function directoryDiscovery(data){
 if(universityOf(data).slug!=='upc'||data.query||selectedCareer(data)||selectedCourses(data).length||data.page!==1||!data.total)return '';
 const names=new Map(data.professors.map(professor=>[professor.slug,professor.name]));
 const profiles=discoveryProfessors.map(professor=>({...professor,name:names.get(professor.slug)??professor.name})).sort((a,b)=>a.name.localeCompare(b.name,'es'));
 const items=list=>list.map(professor=>`<li>${link(professorPath(professor.slug),`${e(professor.name)} ${icon('arrow-up-right')}`)}</li>`).join('');
 return `<section class="prof-public__discovery" aria-labelledby="explorar-fichas"><h2 id="explorar-fichas">Explora fichas de profesores UPC</h2><p>Abre una ficha para leer opiniones de estudiantes, consultar sus fuentes y revisar los cursos asociados.</p><ul class="prof-public__discovery-list">${items(profiles.slice(0,8))}</ul><details><summary>Ver más fichas de profesores ${icon('arrow-down')}</summary><ul class="prof-public__discovery-list">${items(profiles.slice(8))}</ul></details><p class="prof-public__help">Para comparar experiencias, busca el mismo curso y revisa cuándo se publicó cada opinión. Los cursos de ciclos anteriores no confirman la oferta de la próxima matrícula.</p></section>`;
}
/** Sedes por periodo que manda el backend (solo UPC): [{period,sedes,virtual}], del más reciente al más antiguo. */
function sedePeriodsOf(data,list){
 if(!hasUPCSources(data)||!Array.isArray(list))return [];
 return list.filter(item=>item&&typeof item.period==='string'&&Array.isArray(item.sedes)).map(item=>({period:item.period,sedes:item.sedes.filter(name=>typeof name==='string'&&name),virtual:item.virtual===true,usual:item.usual===true})).filter(item=>item.sedes.length||item.virtual);
}
function sedeText({sedes,virtual,usual}){
 if(!sedes.length)return usual?'Normalmente solo clases virtuales':'Solo clases virtuales';
 const names=sedes.length>1?`${sedes.slice(0,-1).join(', ')} y ${sedes.at(-1)}`:sedes[0];
 return `${usual?'Normalmente en ':''}${names}${virtual?' · también virtual':''}`;
}
/** Dónde enseña, en la cabecera de la ficha. */
export function sedesBlock(data){
 const periods=sedePeriodsOf(data,data.sedes);
 if(!periods.length)return '';
 return `<ul class="prof-public__sedes" aria-label="Sedes donde enseña">${periods.map(item=>`<li>${icon('map-pin')}<span><strong>${e(sedeText(item))}</strong> <small>${item.usual?`según horarios de Banner hasta ${e(item.period)}`:`${e(item.period)}, según horarios de Banner`}</small></span></li>`).join('')}</ul>`;
}
/** Una línea para la tarjeta del directorio: el periodo más reciente. */
export function sedesLine(data,list){
 const [item]=sedePeriodsOf(data,list);
 return item?`<p class="prof-public__sede-line">${icon('map-pin')}<span>${e(sedeText(item))} (${item.usual?'hasta ':''}${e(item.period)})</span></p>`:'';
}
export function directoryBody(data){
 const university=universityOf(data),base=directoryPath(university.slug);
 const pageURL=n=>{const params=new URLSearchParams();if(data.query)params.set('q',data.query);if(selectedCareer(data))params.set('career',selectedCareer(data).slug);if(selectedSede(data))params.set('sede',selectedSede(data).slug);for(const c of selectedCourses(data))params.append('course',c.code);if(n>1)params.set('page',String(n));return `${base}?${params}`;};
 const courseFilter=courseFilterHTML(data,base);
 const reviewParams=new URLSearchParams({university:university.slug});
 if(data.query?.trim())reviewParams.set('q',data.query.trim());
 const reviewURL=`/profes/resena/?${reviewParams}`;
 const emptyDirectory=`<div class="prof-public__directory-empty"><h2>¿Tu profe todavía no aparece?</h2><p>No encontramos profesores con esta búsqueda. Prueba con otro apellido o agrégalo para contar cómo te fue.</p>${link(reviewURL,`Agregar profesor y escribir reseña ${icon('arrow-right')}`,'button')}</div>`;
 const addProfessor=data.professors.length&&data.query?.trim()?`<p class="prof-public__add-professor">¿Tu profe no está en esta lista? ${link(reviewURL,'Agrégalo y escribe tu reseña.')}</p>`:'';
 return `<nav class="prof-public__crumbs">${link('/profes/resenas/','Reseñas de estudiantes')}${icon('arrow-right')}<span>Profesores ${e(university.shortName)}</span></nav>${universitySwitcher(university.slug)}<header><p class="prof-public__eyebrow">${icon('graduation-cap')} Catálogo de profesores${university.slug==='upc'?'':` · ${e(university.name)}`}</p><h1>${university.slug==='upc'?'Profesores UPC: opiniones y cursos':`Encuentra a tu profesor ${e(university.shortName)}`}</h1><p>${university.slug==='upc'?'Busca a tu profesor por nombre o curso. En su ficha puedes leer opiniones de estudiantes con su fuente y consultar códigos y ciclos cuando están disponibles.':hasTeachingHistory(university.slug)?'Busca su ficha, consulta sus cursos y ciclos, y lee opiniones de estudiantes.':'Busca su ficha, consulta sus cursos y lee opiniones de estudiantes.'}</p></header><aside class="prof-public__review-invite" data-review-invite aria-labelledby="review-invite-title"><div><h2 id="review-invite-title">¿Ya llevaste un curso? Cuenta cómo te fue.</h2><p>Tu experiencia puede ayudar a quien se matricula después. Busca a tu profesor, abre su ficha y elige «Escribir una reseña». Tu nombre no se muestra.</p></div><a href="#catalog-query" class="button">Elegir profesor para mi reseña ${icon('arrow-down')}</a></aside><form class="prof-public__search" action="${base}" method="get"><label for="catalog-query">Nombre del profesor o del curso</label><div><input id="catalog-query" name="q" type="search" maxlength="100" value="${e(data.query)}" placeholder="Ej. Morales o Cálculo"><button class="button">${icon('search')} Buscar</button></div>${careerSelectHTML(data)}${sedeSelectHTML(data)}</form>${courseFilter}${university.slug==='upc'&&data.page===1?`<p class="prof-public__summer">${link('/upc/verano-2027/',`Cursos de verano UPC 2027: horarios y profesores ${icon('arrow-right')}`)}</p>`:''}${directoryDiscovery(data)}<div data-directory-results aria-live="polite"><p class="prof-public__muted">${e(data.total.toLocaleString('es-PE'))} ${data.total===1?'profesor':'profesores'}${!selectedCourses(data).length&&selectedCareer(data)?(data.total===1?' que dicta':' que dictan')+' cursos de '+e(selectedCareer(data).name):selectedCourses(data).length?(data.total===1?' que dicta '+(selectedCourses(data).length===1?'este curso':'alguno de estos cursos'):' que dictan '+(selectedCourses(data).length===1?'este curso':'alguno de estos cursos')):data.query?(data.total===1?' que coincide con tu búsqueda':' que coinciden con tu búsqueda'):' en el catálogo'}${selectedSede(data)?` · sede ${e(selectedSede(data).name)}`:''}. Opiniones y puntuaciones de todas las fuentes aparecen en una sola ficha.</p><section class="prof-public__directory" aria-label="Profesores encontrados">${data.professors.map(p=>{const count=Number(p.publicRatingSourceCount??0),average=p.publicAverageRating==null?null:Number(p.publicAverageRating);return `<article><span class="prof-public__avatar">${icon('graduation-cap')}</span><div><h2>${link(professorPath(p.slug,university.slug),e(p.name))}</h2><p>${p.courses.length?e(p.courses.join(' · ')):'Cursos por completar'}</p>${sedesLine(data,p.sedes)}<small>${count&&average!=null?`${starRow(average)} ${e(displayScore(average))}/10 · ${count} ${count===1?'fuente':'fuentes'}`:'Aún sin puntuaciones públicas'}</small></div>${link(professorPath(p.slug,university.slug),`${icon('arrow-right')}<span class="visually-hidden">Ver ficha de ${e(p.name)}</span>`)}</article>`;}).join('')||emptyDirectory}</section>${addProfessor}<nav class="prof-public__pagination" aria-label="Páginas de profesores">${data.page>1?link(pageURL(data.page-1),`${icon('arrow-left')} Anterior`):'<span></span>'}<span>Página ${data.page} de ${data.pages}</span>${data.page<data.pages?link(pageURL(data.page+1),`Siguiente ${icon('arrow-right')}`):'<span></span>'}</nav></div>`;
}
export function bannerTermLabel(term){
 const match=String(term).match(/^(\d{4})(10|20|15|22|25)$/);
 return match?`${match[1]}-${['10','15'].includes(match[2])?'1':'2'}`:String(term);
}
// Historial docente de otras universidades: cada una solo muestra su fuente oficial y la UPC nunca la ve.
const ULIMA_SOURCE='ulima_transparencia',ULIMA_SOURCE_LABEL='Transparencia Ulima';
const TEACHING_SOURCES=Object.freeze({ulima:Object.freeze([ULIMA_SOURCE])});
const FOREIGN_TEACHING_SOURCES=new Set(Object.values(TEACHING_SOURCES).flat());
/** Cursos dictados que corresponden a la universidad de la ficha; la UPC conserva su fallback a bannerCourses. */
export function teachingCoursesOf(data){
 const list=data?.teachingCourses??data?.bannerCourses,university=universityOf(data);
 if(hasUPCSources(data))return Array.isArray(list)?list.filter(course=>!FOREIGN_TEACHING_SOURCES.has(course?.source)):list;
 const allowed=TEACHING_SOURCES[university.slug]??[];
 return Array.isArray(list)?list.filter(course=>allowed.includes(course?.source)).map(course=>course.source===ULIMA_SOURCE?{...course,name:courseNameLabel(course.name)}:course):[];
}
/** Cursos del catálogo (reseñas, selector): los de la Ulima llegan del portal en mayúsculas. */
function catalogCoursesOf(data){
 const list=data?.courses??[];
 return universityOf(data).slug==='ulima'?list.map(course=>({...course,name:courseNameLabel(course.name)})):list;
}
const hasTeachingHistory=slug=>slug==='upc'||Boolean(TEACHING_SOURCES[slug]);
function teachingTermInfo(course){
 const term=String(course.term??'');
 if(course.status==='upcoming')return {label:'Oferta próxima',sortKey:'9999',program:''};
 if(course.source===ULIMA_SOURCE){
  // La Ulima publica el ciclo como AAAA-N (N = 0, 1 o 2); el backend también manda term AAAAN0.
  const fromLabel=String(course.label??'').trim().match(/^(\d{4})-([0-2])$/),fromTerm=term.match(/^(\d{4})([0-2])0$/),match=fromLabel??fromTerm;
  const program=teachingProgram(course,null);
  return match?{label:`${match[1]}-${match[2]}`,sortKey:`${match[1]}-${match[2]}`,program}:{label:'no publicado',sortKey:'',program};
 }
 if(course.source==='upc_postgrado')return {label:'Ciclo no publicado',sortKey:'',program:''};
 if(course.source==='upc_syllabus'){
  const match=term.match(/^(\d{4})(00|01|02)$/);
  if(match&&match[2]==='00')return {label:`Verano ${match[1]}`,sortKey:`${match[1]}-0`,program:''};
  const label=match?`${match[1]}-${Number(match[2])}`:term;
  return {label,sortKey:label,program:''};
 }
 const match=term.match(/^(\d{4})(01|02|05|10|12|15|20|22|25|90)$/);
 if(!match)return {label:term,sortKey:term,program:''};
 const [,year,part]=match;
 if(part==='90')return {label:`${year} Postgrado`,sortKey:`${year}-2`,program:'Postgrado'};
 if(['01','02','05'].includes(part))return {label:`Verano ${year}`,sortKey:`${year}-0`,program:part==='05'?'EPE-WS':part==='01'?'Pregrado':'Extraacad'};
 const semester=['10','12','15'].includes(part)?1:2;
 return {label:`${year}-${semester}`,sortKey:`${year}-${semester}`,program:['15','25'].includes(part)?'EPE-WS':['12','22'].includes(part)?'Extraacad':'Pregrado'};
}
/** Programa de un curso: el código manda (1F EPE, 2x Postgrado); si no, el ciclo. */
function teachingProgram(course,period){
 if(course.source===ULIMA_SOURCE){
  // La Ulima usa el grado tal cual («Pregrado», «Posgrado»); sin dato, Pregrado.
  const degree=normalizeLabel(course.program);
  if(degree==='pregrado'||!degree)return 'Pregrado';
  // Maestrías, doctorados y cualquier otro grado de la Ulima son posgrado.
  return 'Posgrado';
 }
 const code=String(course.code??'').toUpperCase();
 if(course.source==='upc_postgrado'||/^2[A-Z]/.test(code)||period.program==='Postgrado')return 'Postgrado';
 if(/^1F/.test(code)||period.program==='EPE-WS')return 'EPE';
 if(period.program==='Extraacad')return 'Extraacadémico';
 return 'Pregrado';
}
const PROGRAM_ORDER=['Pregrado','EPE','Postgrado','Posgrado','Extraacadémico'];
const programRank=name=>{const index=PROGRAM_ORDER.indexOf(name);return index<0?PROGRAM_ORDER.length:index;};
/** Programas en los que enseña: el que más cursos tiene primero; el ciclo más reciente desempata. */
export function teachingPrograms(teachingCourses){
 const stats=new Map();
 for(const course of teachingCourses??[]){
  const period=teachingTermInfo(course),program=teachingProgram(course,period);
  const entry=stats.get(program)??{courses:new Set(),latest:''};
  entry.courses.add(`${course.code??''}|${course.name??''}`);
  if(String(period.sortKey).localeCompare(entry.latest)>0)entry.latest=String(period.sortKey);
  stats.set(program,entry);
 }
 return [...stats].sort(([pa,a],[pb,b])=>b.courses.size-a.courses.size||b.latest.localeCompare(a.latest)||programRank(pa)-programRank(pb)).map(([program])=>program);
}
function validTeachingURL(url,source,document=false){
 try{const u=new URL(url);if(u.username||u.password||u.search||u.hash)return false;
  if(source==='upc_syllabus')return u.origin==='https://repositorioacademico.upc.edu.pe'&&(document?/^\/server\/api\/core\/bitstreams\/[a-f0-9-]{36}\/content$/:/^\/handle\/10757\/\d+$/).test(u.pathname);
  if(source==='upc_postgrado')return !document&&u.origin==='https://postgrado.upc.edu.pe'&&u.pathname==='/landings/cursos-de-especializacion/finanzas-y-contabilidad/gestion-del-riesgo/';
  // Solo el portal de transparencia de la Ulima o su reporte público en Zoho Creator.
  if(source===ULIMA_SOURCE)return !document&&(((u.origin==='https://www.ulima.edu.pe'||u.origin==='https://ulima.edu.pe')&&/^\/la-universidad\/transparencia-universitaria(\/[A-Za-z0-9._~-]+)*\/?$/.test(u.pathname))||(u.origin==='https://creatorapp.zohopublic.com'&&/^\/universidaddelima\/[A-Za-z0-9._~\/-]+$/.test(u.pathname)));
  return !document&&u.href==='https://banner.upc.edu.pe/StudentRegistrationSsb/ssb/classSearch/classSearch';
 }catch{return false;}
}
function teachingSourceLinks(course){
 if(course.source===ULIMA_SOURCE){
  // El enlace lleva la URL ya normalizada, no la cadena tal como llegó.
  const href=validTeachingURL(course.sourceUrl,ULIMA_SOURCE)?new URL(course.sourceUrl).href:null;
  const reference=href?`<a href="${e(href)}" target="_blank" rel="noopener noreferrer">${ULIMA_SOURCE_LABEL} ${icon('arrow-up-right')}<span class="visually-hidden"> (abre en otra pestaña)</span></a>`:ULIMA_SOURCE_LABEL;
  return `<small class="prof-public__course-source">Fuente: ${reference}</small>`;
 }
 const syllabus=course.source==='upc_syllabus',postgrado=course.source==='upc_postgrado',source=syllabus?'upc_syllabus':postgrado?'upc_postgrado':'banner',label=syllabus?'Sílabo UPC':postgrado?'UPC Postgrado':'Banner';
 const url=course.sourceUrl??(!syllabus&&!postgrado?'https://banner.upc.edu.pe/StudentRegistrationSsb/ssb/classSearch/classSearch':null);
 const reference=validTeachingURL(url,source)?`<a href="${e(url)}" target="_blank" rel="noopener noreferrer">${label} ${icon('arrow-up-right')}<span class="visually-hidden"> (abre en otra pestaña)</span></a>`:label;
 const pdf=syllabus&&validTeachingURL(course.documentUrl,source,true)?` · <a href="${e(course.documentUrl)}" target="_blank" rel="noopener noreferrer">PDF original<span class="visually-hidden"> (abre en otra pestaña)</span></a>`:'';
 return `<small class="prof-public__course-source">Fuente: ${reference}${pdf}</small>`;
}
const VISIBLE_TERMS=2,VISIBLE_COURSES=6;
const SPANISH_CONNECTORS=new Set(['a','al','con','de','del','e','el','en','la','las','lo','los','o','para','por','u','y']);
const ENGLISH_CONNECTORS=new Set(['and','for','in','of','the','to']);
// Siglas que la Ulima escribe en mayúsculas dentro de nombres de cursos.
const ACRONYMS=new Map([...['bim','btl','cad','crm','erp','esg','hr','ia','iot','kpi','niif','ong','sap','sql','ti','tic','ui','ux'].map(word=>[word,word.toUpperCase()]),['devops','DevOps']]);
const capitalFirst=word=>word.replace(/^([^\p{L}\d]*)(\p{L})/u,(_,lead,letter)=>lead+letter.toLocaleUpperCase('es'));
/** «INGENIERÍA DE COSTOS II» -> «Ingeniería de Costos II»; un texto que ya trae minúsculas se respeta. */
function caseWord(original,first){
 const word=original.toLocaleLowerCase('es'),bare=word.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu,'');
 // Siglas con puntos o dígitos (I.T., B2B, 3D, 5.0) quedan como vienen.
 if(/\d|\p{L}\.\p{L}/u.test(word))return original;
 if(ACRONYMS.has(bare))return word.replace(bare,ACRONYMS.get(bare));
 if(/^(?=[ivx])x{0,3}(ix|iv|v?i{0,3})$/.test(bare)&&!(first&&bare==='i'))return word.toLocaleUpperCase('es');
 if(!first&&(SPANISH_CONNECTORS.has(bare)||ENGLISH_CONNECTORS.has(bare)))return word;
 return word.split('-').map(capitalFirst).join('-');
}
function titleCaseLabel(text){
 if(text!==text.toLocaleUpperCase('es'))return capitalFirst(text);
 let first=true;
 // «INTERNACIONALES/INTERNATIONAL» se lee como dos frases, igual que «MERCADO/ MARKET»; «UI/UX» queda junto.
 return text.replace(/(?<=\p{L}{3}|\s)\/(?=\p{L}{3})/gu,'/ ').split(' ').map(original=>{
  const out=/\p{L}\/\p{L}/u.test(original)?original.split('/').map((part,i)=>caseWord(part,first&&i===0)).join('/'):caseWord(original,first);
  // Tras «:» o «/» empieza otra frase.
  first=/[:/]$/.test(original);
  return out;
 }).join(' ');
}
// El portal escribe algunas carreras sin tildes («CARRERA DE INGENIERIA INDUSTRIAL», «MAESTRIA EN TRIBUTACION»).
const PROGRAM_ACCENTS=new Map(Object.entries({administracion:'administración',comunicacion:'comunicación',economia:'economía',ingenieria:'ingeniería',maestria:'maestría',politica:'política',psicologia:'psicología',tributacion:'tributación'}));
/** «CARRERA DE INGENIERÍA CIVIL» → «Ingeniería Civil». Un texto que ya viene con mayúsculas y minúsculas solo pierde el prefijo. */
export function academicProgramLabel(value){
 const text=String(value??'').replace(/\s+/g,' ').trim().replace(/^carrera\s+(profesional\s+)?de\s+/i,'').slice(0,120);
 if(!text)return '';
 const upper=text===text.toLocaleUpperCase('es');
 const accented=text.split(' ').map(word=>{const fixed=PROGRAM_ACCENTS.get(word.toLocaleLowerCase('es'));return !fixed?word:upper?fixed.toLocaleUpperCase('es'):word[0]!==word[0].toLocaleLowerCase('es')?capitalFirst(fixed):fixed;}).join(' ');
 return titleCaseLabel(accented);
}
/** Nombre de curso de la Ulima, que el portal publica en mayúsculas. */
export function courseNameLabel(value){
 const text=String(value??'').replace(/\s+/g,' ').trim();
 return text?titleCaseLabel(text):'';
}
/** Banner lista a docentes no principales; ni el rol ni una reunión de un día prueban que dicten el curso. */
const isSecondaryRole=course=>course.role==='secundario'||course.role==='puntual';
const roleNote=course=>course.role==='puntual'
 ?'<small class="prof-public__course-role">Banner solo la lista en reuniones de un día (por ejemplo, un examen). No confirma que dicte el curso.</small>'
 :course.role==='secundario'?'<small class="prof-public__course-role">Banner la lista como docente secundaria. No confirma que dicte el curso.</small>':'';
function courseItemHTML(course){
 const careers=[...new Set((course.academicPrograms??[course.academicProgram]).map(academicProgramLabel).filter(Boolean))];
 // La Ulima no publica códigos: repetir «Código no publicado» en cada curso no aporta.
 const code=course.code?`${e(course.code)} · `:course.source===ULIMA_SOURCE?'':'Código no publicado · ';
 return `<li data-teaching-source="${e(course.source??'banner')}" data-source-term="${e(course.term??'')}"><strong>${e(course.name)}</strong>${careers.length?`<small class="prof-public__course-careers">${careers.map(e).join(' · ')}</small>`:''}<small>${code}${course.status==='upcoming'?'Inicio de clases: próximamente':course.period.label?`Ciclo ${e(course.period.label)}`:'Ciclo no publicado'}${course.period.program?` · ${e(course.period.program)}`:''}</small>${roleNote(course)}${teachingSourceLinks(course)}</li>`;
}
function termGroupHTML([label,items]){
 const principal=items.filter(c=>!isSecondaryRole(c)),other=items.filter(isSecondaryRole);
 const sorted=[...principal].sort((a,b)=>String(a.name).localeCompare(String(b.name),'es')),shown=sorted.slice(0,VISIBLE_COURSES),rest=sorted.slice(VISIBLE_COURSES);
 const restHTML=rest.length?`<details class="prof-public__catalog-details"><summary>Ver ${rest.length} ${rest.length===1?'curso más':'cursos más'}${icon('arrow-down')}</summary><ul class="prof-public__courses">${rest.map(courseItemHTML).join('')}</ul></details>`:'';
 const otherHTML=other.length?`<details class="prof-public__catalog-details prof-public__other-roles"><summary>Otras participaciones en Banner (${other.length})${icon('arrow-down')}</summary><p class="prof-public__help">Banner la lista en estas secciones sin ser la docente principal. Es lo que figura en la fuente, no una confirmación de que dicte el curso.</p><ul class="prof-public__courses">${[...other].sort((a,b)=>String(a.name).localeCompare(String(b.name),'es')).map(courseItemHTML).join('')}</ul></details>`:'';
 return `<div class="prof-public__banner-term"><h3>${icon('calendar-days')} ${label==='Oferta próxima'?'Oferta próxima':`Ciclo ${e(label)}`}</h3>${shown.length?`<ul class="prof-public__courses">${shown.map(courseItemHTML).join('')}</ul>`:''}${restHTML}${otherHTML}</div>`;
}
function programPanelHTML(groups){
 const ordered=[...groups].sort(([,a],[,b])=>String(b[0]?.period.sortKey??'').localeCompare(String(a[0]?.period.sortKey??'')));
 const recent=ordered.slice(0,VISIBLE_TERMS),older=ordered.slice(VISIBLE_TERMS);
 const olderHTML=older.length?`<details class="prof-public__catalog-details prof-public__older-terms"><summary>Ciclos anteriores (${older.length})${icon('arrow-down')}</summary>${older.map(termGroupHTML).join('')}</details>`:'';
 return recent.map(termGroupHTML).join('')+olderHTML;
}
export function bannerCoursesSection(teachingCourses,catalogCourses=[],role=null,note=null){
 const programs=new Map(),used=new Set(),seen=new Set();
 for(const course of teachingCourses??[]){
  const period=teachingTermInfo(course),key=[course.source??'banner',course.term,period.label,course.code,course.code?'':normalizeLabel(course.name),course.sourceUrl??'',normalizeLabel(course.academicProgram)].join('|');
  if(seen.has(key))continue;seen.add(key);
  const program=teachingProgram(course,period);
  if(!programs.has(program))programs.set(program,new Map());
  const groups=programs.get(program);
  if(!groups.has(period.label))groups.set(period.label,[]);
  // El mismo curso en el mismo ciclo para varias carreras (Ulima) es un solo elemento con todas sus carreras.
  const same=course.academicProgram?groups.get(period.label).find(item=>item.source===course.source&&!item.code&&!course.code&&normalizeLabel(item.name)===normalizeLabel(course.name)):null;
  if(same){same.academicPrograms.push(course.academicProgram);continue;}
  groups.get(period.label).push({...course,period,academicPrograms:course.academicProgram?[course.academicProgram]:[]});
  if(course.code)used.add(String(course.code).toLowerCase());
 }
 const order=teachingPrograms(teachingCourses);
 const names=order.filter(name=>programs.has(name));
 let content='';
 if(names.length===1)content=programPanelHTML(programs.get(names[0]));
 else if(names.length>1){
  const distinct=list=>new Set(list.filter(c=>!isSecondaryRole(c)).map(c=>`${c.code}|${c.name}`)).size;
  // Con varios ciclos, el número es el del ciclo más reciente: sumar todos los ciclos parecía el total de hoy.
  const count=name=>{
   const groups=programs.get(name),dated=[...groups].filter(([,list])=>list[0]?.period.sortKey&&list[0].period.sortKey!=='9999');
   if(dated.length<2)return String([...groups.values()].reduce((sum,list)=>sum+distinct(list),0));
   const [label,list]=dated.reduce((best,item)=>String(item[1][0].period.sortKey).localeCompare(String(best[1][0].period.sortKey))>0?item:best);
   return `${distinct(list)} en ${e(label)}`;
  };
  content=`<div class="prof-public__tabs" data-program-tabs>${names.map((name,i)=>`<input class="prof-public__tab-input" type="radio" name="program-tab" id="program-tab-${i}"${i===0?' checked':''}>`).join('')}<div class="prof-public__tab-list" role="group" aria-label="Programa">${names.map((name,i)=>`<label for="program-tab-${i}">${e(name)} <span>${count(name)}</span></label>`).join('')}</div><div class="prof-public__tab-panels">${names.map(name=>`<div class="prof-public__tab-panel" data-program="${e(name)}">${programPanelHTML(programs.get(name))}</div>`).join('')}</div></div>`;
 }
 const other=(catalogCourses??[]).filter(course=>!((course.code&&used.has(String(course.code).toLowerCase()))||(!course.code&&(teachingCourses??[]).some(b=>normalizeLabel(b.name)===normalizeLabel(course.name)))));
 const otherHTML=other.length?`<details class="prof-public__catalog-details"><summary>Otros cursos asociados${icon('arrow-down')}</summary><p class="prof-public__help">La fuente no indica el ciclo de estos cursos.</p><ul class="prof-public__courses">${other.map(course=>`<li><strong>${e(course.name)}</strong>${course.code?`<small>${e(course.code)}</small>`:''}</li>`).join('')}</ul></details>`:'';
 const unavailable=!Array.isArray(teachingCourses),empty=!content&&!otherHTML;
 return `<section id="cursos" class="prof-public__panel prof-public__banner-courses"><h2>${icon('book-open')} Cursos</h2>${content?`<p class="prof-public__help">${(teachingCourses??[]).some(course=>course.source===ULIMA_SOURCE)?'Ciclo y carrera según el portal de transparencia de la Universidad de Lima.':'Mostramos el código y el ciclo cuando la fuente los publica.'}</p>${content}`:''}${otherHTML}${empty?`<p class="prof-public__help">${unavailable?'No pudimos cargar los cursos de este profesor.':role==='clinical_instructor'?'No da clases, pero es instructor clínico de Medicina: acompaña a los estudiantes en sus prácticas en hospital.':String(note??'').trim()?e(String(note).trim()):'Aún no hay cursos asociados a este profesor.'}</p>`:''}</section>`;
}
const normalizeLabel=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();

function combinedRating(data,ratings){
 const means=[];
 const campus=data.stats;
 if(Number(campus?.ratingCount)>0&&Number.isFinite(Number(campus.averageRating)))means.push(Number(campus.averageRating));
 const catalog=data.catalogReviews?.stats;
 if(Number(catalog?.ratingCount)>0&&Number.isFinite(Number(catalog.averageRating)))means.push(Number(catalog.averageRating));
 const safe=(ratings??[]).filter(r=>externalRatingsSection([r]));
 const externalCount=safe.reduce((sum,r)=>sum+Number(r.ratingCount),0);
 const externalSum=safe.reduce((sum,r)=>sum+Number(r.score)*2*Number(r.ratingCount),0);
 if(externalCount)means.push(externalSum/externalCount);
 // Recomienda Profe ya puntúa de 1 a 10: entra como una fuente más, sin convertir.
 const recomienda=hasUPCSources(data)?recomiendaProfeReviews(data.professor)?.reviews??[]:[];
 if(recomienda.length)means.push(recomienda.reduce((sum,r)=>sum+r.rating,0)/recomienda.length);
 return {average:means.length?means.reduce((sum,value)=>sum+value,0)/means.length:null,sourceCount:means.length};
}

function validReviewSourceURL(url,source,university=universityOf(null)){
 try{const value=new URL(url);if(value.username||value.password||value.search||value.hash)return false;
  if(source==='MisProfesores')return value.origin===university.misProfesoresOrigin&&/^\/profesores\/[A-Za-z0-9-]+_[0-9]+\/?$/.test(value.pathname);
  if(source==='ProfeMatch')return value.origin==='https://profematchperu.com'&&/^\/u\/upc\/profesor\/[1-9]\d*-[a-z0-9-]+\/?$/.test(value.pathname);
  if(source===RECOMIENDA_PROFE_LABEL)return validRecomiendaProfeURL(url);
  return false;}catch{return false;}
}
const sourceOfURL=url=>url.includes('profematchperu.com')?'ProfeMatch':url.includes('recomienda-profe-upc-frontend.vercel.app')?RECOMIENDA_PROFE_LABEL:'MisProfesores';
function reviewDateOrder(value,label=''){
 const direct=Date.parse(value??'');if(Number.isFinite(direct))return direct;
 const months={enero:0,febrero:1,marzo:2,abril:3,mayo:4,junio:5,julio:6,agosto:7,septiembre:8,octubre:9,noviembre:10,diciembre:11};
 const match=String(label).toLowerCase().match(/(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre) de (20\d{2})/);
 return match?Date.UTC(Number(match[2]),months[match[1]],1):0;
}
function publicDate(value){const input=String(value??''),date=new Date(input);return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('es-PE',{day:'numeric',month:'short',year:'numeric',timeZone:/^\d{4}-\d{2}-\d{2}$/.test(input)?'UTC':'America/Lima'}).format(date):'';}
function unifiedReviewItems(data,ratings){
 const items=[],university=universityOf(data);
 const sourceUrls=data.catalogReviews?.sourceUrls??[];
 for(const review of data.reviews??[])if(typeof review.text==='string'&&review.text.trim())items.push({source:'Campus',sources:['Campus'],identity:review.id==null?null:`Campus:${review.id}`,rating:review.rating,text:review.text,course:review.course,term:review.term,date:review.createdAt,order:reviewDateOrder(review.createdAt),native:review,urls:[]});
 // Una ficha puede juntar varios perfiles de MisProfesores y la reseña no dice de cuál viene: con más de uno, los enlaces
 // quedan solo arriba de la sección y no se repiten (idénticos) en cada tarjeta.
 const validCatalogUrls=sourceUrls.filter(url=>validReviewSourceURL(url,'MisProfesores',university)),catalogReviewSourceUrls=validCatalogUrls.length===1?validCatalogUrls:[];
 const catalogComments=(data.catalogReviews?.reviews??[]).filter(review=>typeof review.text==='string'&&review.text.trim());
 for(const review of catalogComments)items.push({source:'MisProfesores',sources:['MisProfesores'],identity:review.id==null?null:`MisProfesores:${review.id}`,rating:review.rating,text:review.text,course:review.course,date:review.date,dateLabel:review.date,order:reviewDateOrder(review.date),urls:catalogReviewSourceUrls});
 const catalogStats=data.catalogReviews?.stats;
 if(!catalogComments.length&&Number(catalogStats?.ratingCount)>0&&Number.isFinite(Number(catalogStats.averageRating)))items.push({source:'MisProfesores',sources:['MisProfesores'],identity:'MisProfesores:aggregate',rating:Number(catalogStats.averageRating),course:'',summary:true,ratingCount:Number(catalogStats.ratingCount),order:0,urls:sourceUrls.filter(url=>validReviewSourceURL(url,'MisProfesores',university))});
 for(const source of (ratings??[]).filter(r=>externalRatingsSection([r]))){
  const comments=(source.comments??[]).filter(comment=>typeof comment.text==='string'&&comment.text.trim()&&Number.isInteger(Number(comment.rating))&&Number(comment.rating)>=1&&Number(comment.rating)<=5);
  if(!comments.length)items.push({source:'ProfeMatch',sources:['ProfeMatch'],identity:`ProfeMatch:aggregate:${source.sourceId}`,rating:Number(source.score)*2,course:source.courseLabel,summary:true,ratingCount:Number(source.ratingCount),date:source.observedAt,order:reviewDateOrder(source.observedAt),url:source.sourceUrl});
  for(const comment of comments){
  items.push({source:'ProfeMatch',sources:['ProfeMatch'],identity:comment.id?`ProfeMatch:${comment.id}`:null,rating:Number(comment.rating)*2,text:comment.text,course:source.courseLabel,dateLabel:comment.dateLabel,order:reviewDateOrder(null,comment.dateLabel),url:source.sourceUrl,comment});
  }
 }
 // El snapshot de Recomienda Profe es de la UPC y está indexado por slug: otra universidad no lo hereda.
 const recomienda=hasUPCSources(data)?recomiendaProfeReviews(data.professor):null;
 for(const review of recomienda?.reviews??[])items.push({source:RECOMIENDA_PROFE_LABEL,sources:[RECOMIENDA_PROFE_LABEL],identity:`RecomiendaProfe:${review.id}`,rating:review.rating,text:review.text,course:review.course,date:review.createdAt,order:reviewDateOrder(review.createdAt),url:review.sourceUrl,recommends:review.recommends,sharedWith:review.sharedWith});
 const unique=[],seen=new Set();
 for(const item of items){
  const key=item.identity;
  if(key&&seen.has(key))continue;
  if(key)seen.add(key);
  unique.push(item);
 }
 return unique.sort((a,b)=>b.order-a.order);
}
function unifiedReviewCard(item,university){
 return withReviewKey(renderUnifiedReviewCard(item,university),item.identity);
}
// Identidad estable de la tarjeta (el scroll infinito deduplica por ella, no por el HTML, que cambia al abrir hilos).
function withReviewKey(html,identity){return identity?html.replace('<article',`<article data-review-key="${e(identity)}"`):html;}
function renderUnifiedReviewCard(item,university){
 const labels=item.sources.join(' · '),sources=`<span class="prof-public__review-source">Fuente: ${e(labels)}</span>`;
 const links=[...(item.urls??[]),...(item.url?[item.url]:[])].filter((url,index,list)=>list.indexOf(url)===index);
 const sourceLinks=links.map(url=>{const source=sourceOfURL(url);if(!validReviewSourceURL(url,source,university))return '';return `<a href="${e(url)}" target="_blank" rel="noopener noreferrer">Ver fuente en ${e(source)} ${icon('arrow-up-right')}<span class="visually-hidden"> (abre en otra pestaña)</span></a>`;}).join('');
 if(item.native)return reviewCard({...item.native,universitySlug:university?.slug}, {profile:true,sourceLabel:labels,sourceLinks});
 const date=item.dateLabel||item.date?publicDate(item.dateLabel||item.date)||String(item.dateLabel||item.date):'';
 const chips=`<div class="prof-public__chips">${item.course?`<span>${e(item.course)}</span>`:''}${item.term?`<span>Ciclo ${e(item.term)}</span>`:''}${typeof item.recommends==='boolean'?`<span>${item.recommends?'Lo recomienda':'No lo recomienda'}</span>`:''}${item.sharedWith?.length?`<span>Reseña compartida con ${e(joinList(item.sharedWith))}</span>`:''}${sources}</div>`;
 const replies=item.comment?externalThread(item.comment,item.url):'';
 const summary=item.summary?`<p class="prof-public__help">Media de ${e(item.ratingCount)} ${item.ratingCount===1?'valoración':'valoraciones'}${date?` · Consultada el ${e(date)}`:''}.</p>`:`<p class="prof-public__comment">${e(item.text)}</p>`;
 return `<article class="prof-public__review" ${item.comment?.id&&/^profematch-\d+-review-\d+$/.test(item.comment.id)?`id="${e(item.comment.id)}"`:''}>${reviewHeader(item.summary?'Puntuación media':'Estudiante',item.rating,10)}${chips}${summary}${date&&!item.summary?`<footer>${e(date)}</footer>`:''}${replies}${sourceLinks?`<div class="prof-public__source-links">${sourceLinks}</div>`:''}</article>`;
}
/**
 * Una ficha se indexa solo si muestra comentarios reales: de Campus, de MisProfesores o de ProfeMatch.
 * Las fichas con solo cursos o con puntuaciones sin texto quedan en noindex para no diluir la calidad
 * del dominio con páginas casi vacías. El umbral se sube o baja aquí, en un solo sitio.
 */
export const INDEXABLE_MIN_COMMENTS=2;
export const SUBSTANTIVE_COMMENT_CHARS=40;
/** ProfeMatch (y su snapshot por slug) es solo de la UPC: en otra universidad la ficha no lo muestra. */
const profileRatings=data=>hasUPCSources(data)?withProfeMatchSnapshots(data?.externalRatings??[],data?.professor):[];
export function substantiveCommentCount(data){
 const ratings=profileRatings(data);
 return unifiedReviewItems(data??{},ratings).filter(item=>!item.summary&&String(item.text??'').trim().length>=SUBSTANTIVE_COMMENT_CHARS).length;
}
export const isIndexableProfile=data=>substantiveCommentCount(data)>=INDEXABLE_MIN_COMMENTS;
function profileReviewsSection(data,ratings){
 const items=unifiedReviewItems(data,ratings),count=items.filter(item=>!item.summary).length,summaryCount=items.length-count;
 const university=universityOf(data),upc=university.slug==='upc',profilePath=professorPath(data.professor.slug,university.slug);
 const catalog=data.catalogReviews,returnLink=data.catalogBefore?link(`${profilePath}#resenas`,`${icon('arrow-left')} Volver a las opiniones recientes`):'';
 const more=catalog?.nextCursor?link(`${profilePath}?before=${catalog.nextCursor}#resenas`,`Leer más opiniones ${icon('arrow-right')}`,'prof-public__more').replace('<a ','<a data-catalog-more '):'';
 const references=[...(catalog?.sourceUrls??[]).filter(url=>validReviewSourceURL(url,'MisProfesores',university)).map(url=>({url,source:'MisProfesores'})),...(ratings??[]).filter(r=>externalRatingsSection([r])).map(r=>({url:r.sourceUrl,source:'ProfeMatch'})),...(()=>{const r=upc?recomiendaProfeReviews(data.professor):null,urls=r?.sourceUrls??[];return urls.map(url=>({url,source:RECOMIENDA_PROFE_LABEL,detail:urls.length>1?r.sources?.find(s=>s.sourceUrl===url)?.sourceName:null}));})()];
 const referenceHTML=references.filter((item,index)=>references.findIndex(other=>other.url===item.url)===index).map(item=>`<a href="${e(item.url)}" target="_blank" rel="noopener noreferrer">Ver fuente en ${e(item.source)}${item.detail?` (${e(item.detail)})`:''} ${icon('arrow-up-right')}<span class="visually-hidden"> (abre en otra pestaña)</span></a>`).join('');
 const unavailable=(ratings??[]).filter(r=>externalRatingsSection([r])&&r.commentsStatus==='unavailable').map(r=>`<p class="prof-public__help">No pudimos mostrar los comentarios de ProfeMatch. ${validReviewSourceURL(r.sourceUrl,'ProfeMatch')?`<a href="${e(r.sourceUrl)}" target="_blank" rel="noopener noreferrer">Ver la fuente ${icon('arrow-up-right')}</a>`:''}</p>`).join('');
 const catalogShown=items.filter(item=>item.source==='MisProfesores'&&!item.summary).length,catalogTotal=Number(catalog?.stats?.commentCount),total=Number.isFinite(catalogTotal)&&catalogTotal>catalogShown?count-catalogShown+catalogTotal:count;
 const visibleLabel=`${total>count?`Mostrando ${count} de ${total} opiniones`:`${count} ${count===1?'opinión':'opiniones'}`}${summaryCount?` · ${summaryCount} ${summaryCount===1?'puntuación agregada':'puntuaciones agregadas'}`:''}`;
 return `<section id="resenas" class="prof-public__native"><div class="prof-public__section-heading"><h2>Opiniones y puntuaciones</h2><span class="prof-public__help" data-reviews-label${total>count?` data-total="${total}"`:''}>${visibleLabel}</span></div><p class="prof-public__muted">Reunimos comentarios de ${upc?'Campus, MisProfesores, ProfeMatch y Recomienda Profe':'Campus y MisProfesores'} en una sola lista. Las puntuaciones se muestran en una escala común de 0 a 10 y cada opinión conserva su fuente.</p>${referenceHTML?`<div class="prof-public__source-links">${referenceHTML}</div>`:''}<a class="prof-public__compose" data-review-invite href="${writingURL(data.professor.slug,university.slug)}"><span class="prof-public__review-avatar">${icon('user')}</span><span>Escribir mi experiencia con este profesor</span>${icon('arrow-right')}</a>${returnLink}<div class="prof-public__unified-reviews" data-profile-reviews data-professor-id="${data.professor.id}" data-university="${e(university.slug)}">${items.map(item=>unifiedReviewCard(item,university)).join('')||`<div class="prof-public__empty"><h3>Esta ficha aún no tiene comentarios públicos</h3><p>Tu experiencia puede ayudar a quien está por matricularse.</p>${link(writingURL(data.professor.slug,university.slug),'Escribir la primera reseña','button')}</div>`}</div>${data.nextCursor?`<button class="prof-public__more" data-profile-more data-cursor="${data.nextCursor}">Leer más opiniones de Campus</button><p data-profile-status role="status"></p>`:''}${more}${unavailable}</section>`;
}
const joinList=list=>list.length<2?list.join(''):`${list.slice(0,-1).join(', ')} y ${list.at(-1)}`;
const fit=(text,max)=>text.length<=max?text:`${text.slice(0,max-1).replace(/\s+\S*$/,'')}…`;
function profileCourseNames(data){
 const teaching=(teachingCoursesOf(data)??[]).filter(course=>!isSecondaryRole(course));
 return [...new Set([...teaching,...catalogCoursesOf(data)].map(course=>String(course.name??'').trim()).filter(Boolean))];
}
function profileReadingContext(data,ratings){
 if(universityOf(data).slug!=='upc'||!isIndexableProfile(data))return '';
 const comments=unifiedReviewItems(data,ratings).filter(item=>!item.summary&&String(item.text??'').trim());
 const sources=[...new Set(comments.flatMap(item=>item.sources))];
 const courses=profileCourseNames(data).slice(0,3);
 const relatedCourses=[...new Map([...(teachingCoursesOf(data)??[]),...catalogCoursesOf(data)]
  .filter(course=>typeof course.name==='string'&&course.name.trim()&&/^[A-Z0-9]{3,12}$/.test(course.code??''))
  .map(course=>[course.code,course])).values()].slice(0,3);
 // Un solo listado conserva los cursos asociados y los accesos para comparar,
 // sin repetir los nombres largos en dos párrafos.
 const guideCourses=[...new Map([...courses.map(name=>relatedCourses.find(course=>normalizeLabel(course.name)===normalizeLabel(name))??{name}),...relatedCourses]
  .map(course=>[course.code||normalizeLabel(course.name),course])).values()];
 const courseGuide=guideCourses.length?`<div class="prof-public__course-guide" aria-labelledby="cursos-asociados"><div class="prof-public__course-guide-heading"><h3 id="cursos-asociados">Cursos asociados</h3>${link('#cursos',`Ver códigos, ciclos y fuentes ${icon('arrow-down')}`)}</div>${relatedCourses.length?'<p class="prof-public__help">Compara profesores del mismo curso.</p>':''}<ul class="prof-public__course-guide-list">${guideCourses.map(course=>`<li><div class="prof-public__course-guide-name">${icon('book-open')}<span><strong>${e(course.name)}</strong>${course.code?`<small>${e(course.code)}</small>`:''}</span></div>${course.code?`<a class="prof-public__course-compare" href="${e(`${directoryPath('upc')}?course=${encodeURIComponent(course.code)}`)}" aria-label="Comparar profesores de ${e(course.name)}">Comparar profesores ${icon('arrow-right')}</a>`:''}</li>`).join('')}</ul></div>`:'';
 return `<section class="prof-public__reading-context" aria-labelledby="antes-de-matricularte"><h2 id="antes-de-matricularte">Qué revisar antes de elegir</h2><p>${comments.length?`Esta página muestra ${comments.length} ${comments.length===1?'opinión con comentario':'opiniones con comentario'} de ${e(joinList(sources))}.`:'Comprueba si hay opiniones disponibles y qué fuentes las publican.'} Compara las experiencias del curso que vas a llevar y revisa sus fechas.</p>${courseGuide}<p class="prof-public__help">Las experiencias son opiniones de estudiantes. Un curso de un ciclo anterior no confirma que el docente tenga una sección o vacantes en la próxima matrícula.</p></section>`;
}
/** Título y descripción con los datos reales de la ficha: es lo que se ve en el resultado de Google. */
export function profileSEO(data){
 const name=data.professor.name,ratings=profileRatings(data),university=universityOf(data),short=university.shortName;
 const comments=unifiedReviewItems(data,ratings).filter(item=>!item.summary&&String(item.text??'').trim()).length;
 const average=combinedRating(data,ratings).average,rating=average==null?'':displayScore(average);
 // Banner y los sílabos son de la UPC; la Ulima tiene su portal de transparencia. Cada ficha solo cuenta los suyos.
 const teaching=teachingCoursesOf(data)??[];
 const courses=new Set(teaching.filter(c=>!isSecondaryRole(c)).map(c=>c.code||c.name)).size||(data.courses??[]).length;
 const programs=teachingPrograms((teaching??[]).filter(c=>!isSecondaryRole(c)));
 const opinions=`${comments} ${comments===1?'opinión':'opiniones'}`;
 let title=`${name} (${short}): ${rating?`${rating}/10`:'reseñas'}${comments?` · ${opinions}`:' y cursos'} | Campus`;
 if(title.length>70)title=title.replace(' | Campus','');
 if(title.length>70)title=`${name} (${short}): reseñas y cursos`;
 title=fit(title,70);
 if(university.slug==='upc'&&hasDiscoveryProfile(data.professor.slug)){
  const names=profileCourseNames(data).slice(0,2);
  const parts=[`Opiniones de ${name} en UPC.`,comments?`${opinions} visibles con su fuente.`:'Consulta si hay opiniones disponibles.',...(names.length?[`Cursos asociados: ${joinList(names)}.`]:[]),'Compara experiencias antes de matricularte.'];
  while(parts.length>1&&parts.join(' ').length>160)parts.pop();
  return {title,description:fit(parts.join(' '),160)};
 }
 const parts=[`${name}, docente de ${short}${programs.length?` en ${joinList(programs)}`:''}.`];
 if(rating)parts.push(`Nota ${rating}/10${comments?` según ${opinions}`:''}.`);
 else if(comments)parts.push(`${opinions} de estudiantes.`);
 if(courses)parts.push(`${courses} ${courses===1?'curso':'cursos'} ${university.slug==='upc'?'con código y ciclo':courses===1?'asociado':'asociados'}.`);
 parts.push('Lee qué dicen los estudiantes antes de matricularte.');
 // Si no cabe, se quitan frases del final en vez de cortar una a la mitad.
 while(parts.length>1&&parts.join(' ').length>160)parts.pop();
 return {title,description:fit(parts.join(' '),160)};
}
// Llamado de la ficha: preguntas listas sobre este profesor y su curso más reciente. Cada una abre
// /app/asistente/ con la pregunta escrita (?pregunta=); el invitado sin muestra la ve guardada en la
// pantalla de acceso y la recupera al entrar. El clic lo mide analytics.ts como campus_cta_clicked con
// location "professor_profile", target "assistant" e intent "ask"; el enlace a /app/copilot/ queda con
// target "connect". Los enlaces llevan nofollow: son una URL distinta por profesor hacia una app con noindex.
export const ASK_QUESTION_MAX=300;
export function askQuestionURL(question){return `/app/asistente/?pregunta=${encodeURIComponent(question)}`;}
/** Curso para las preguntas: el del ciclo más reciente (la oferta próxima primero) o, sin historial, el del catálogo. */
function askCourse(data){
 const teaching=(teachingCoursesOf(data)??[]).filter(course=>String(course?.name??'').trim()).map(course=>({name:String(course.name).trim(),key:teachingTermInfo(course).sortKey}));
 teaching.sort((a,b)=>String(b.key).localeCompare(String(a.key)));
 return teaching[0]?.name??catalogCoursesOf(data).map(course=>String(course?.name??'').trim()).find(Boolean)??null;
}
export function askQuestions(name,course){
 const list=course?[`¿Cómo evalúa ${name} en ${course}?`,`¿Quién más dicta ${course} y cómo lo califican?`,`¿Qué dicen los estudiantes de ${name}?`]
  :[`¿Cómo evalúa ${name}?`,`¿Cómo explica ${name} y cuánto exige?`,`¿Qué dicen los estudiantes de ${name}?`];
 return list.filter(question=>question.length<=ASK_QUESTION_MAX);
}
const askPanel=data=>{
 const name=data.professor.name,questions=askQuestions(name,askCourse(data));
 return `<aside class="prof-public__connect prof-public__ask" aria-labelledby="ask-title"><span class="prof-public__connect-icon">${icon('sparkles')}</span><div><h2 id="ask-title">¿Vas a llevar un curso con ${e(name)}?</h2><p>Pregúntale a Campus. Responde con lo que dicen los estudiantes en todas las fuentes y con los cursos que dicta.</p><ul class="prof-public__ask-questions">${questions.map(question=>`<li><a href="${e(askQuestionURL(question))}" rel="nofollow"><span>${e(question)}</span>${icon('arrow-right')}</a></li>`).join('')}</ul><p class="prof-public__ask-connect">¿Usas ChatGPT, Claude o Gemini? ${link('/app/copilot/','Conecta Campus a tu IA')} y pregúntale desde ahí.</p></div></aside>`;
};

// Universidades donde Campus ya lee Blackboard.
// La UPC tiene su página propia; las demás entran por la app, que pide su universidad.
const PASS_TARGETS=Object.freeze({upc:'/blackboard-upc/',upn:'/app/',ulima:'/app/',palermo:'/app/',ucv:'/app/'});
const passPanel=data=>{const target=PASS_TARGETS[universityOf(data).slug];return !target?'':`<aside class="prof-public__connect prof-public__pass" data-pass-cta aria-labelledby="pass-title"><span class="prof-public__connect-icon">${icon('graduation-cap')}</span><div><h2 id="pass-title">¿No quieres jalar este curso?</h2><p>Conecta tu Blackboard a tu IA con Campus. Mira tus notas, entregas y materiales sin abrir el aula, y entérate a tiempo de lo que te falta para aprobar.</p></div>${link(target,`Conectar mi Blackboard ${icon('arrow-right')}`,'button')}</aside>`;};

// Verano 2027 en Banner: Pregrado (202701) y EPE (202705). El enlace solo sale si el profe figura en ese ciclo.
const SUMMER_PAGES=Object.freeze({202701:['/upc/verano-2027/',''],202705:['/upc/verano-2027/epe/',' EPE']});
const summerPanel=(data,teaching)=>{
 if(universityOf(data).slug!=='upc')return '';
 const terms=new Set((teaching??[]).filter(c=>(c?.source??'banner')==='banner'&&!isSecondaryRole(c)).map(c=>String(c.term)));
 const links=Object.entries(SUMMER_PAGES).filter(([term])=>terms.has(term)).map(([,[path,label]])=>link(path,`Este profe dicta en verano${label}: mira sus secciones ${icon('arrow-right')}`));
 return links.length?`<p class="prof-public__summer">${links.join('')}</p>`:'';
};

export function profileBody(data){
 const p=data.professor,ratings=profileRatings(data),score=combinedRating(data,ratings),university=universityOf(data);
 const teaching=teachingCoursesOf(data);
 return `<div class="prof-public__profile" data-professor-profile data-university="${e(university.slug)}">
 <nav class="prof-public__crumbs" aria-label="Ruta de navegación">${link(directoryPath(university.slug),`${icon('arrow-left')} Profesores ${e(university.shortName)}`)}<span>/</span><span>${e(p.name)}</span></nav>
 <header class="prof-public__profile-header"><div><p class="prof-public__eyebrow">Profesor · ${e(university.shortName)}</p><h1>${e(p.name)}</h1><p class="prof-public__muted">Experiencias de estudiantes para elegir mejor.</p>${sedesBlock(data)}${(()=>{const programs=teachingPrograms((teaching??[]).filter(c=>!isSecondaryRole(c)));return programs.length?`<ul class="prof-public__programs" aria-label="Programas en los que enseña">${programs.map(name=>`<li>${e(name)}</li>`).join('')}</ul>`:'';})()}<div class="prof-public__summary"><span>${score.average===null?icon('star'):`${starRow(score.average)} <strong>${e(displayScore(score.average))}/10</strong>`}${score.average===null?'Sin puntuaciones públicas':'promedio conjunto de fuentes'}</span><span>${score.sourceCount} ${score.sourceCount===1?'fuente':'fuentes'} con puntuaciones</span></div></div><div class="prof-public__header-actions">${link(writingURL(p.slug,university.slug),`${icon('file-text')} Escribir una reseña`,'button prof-public__button-secondary')}<span class="prof-public__help">Tu nombre no se muestra.</span></div></header>
 ${summerPanel(data,teaching)}${askPanel(data)}
 <nav class="prof-public__section-nav" aria-label="En esta ficha">${link('#resenas','Opiniones y puntuaciones')}${link('#cursos','Cursos')}</nav>
 <div class="prof-public__columns"><div class="prof-public__feed">${profileReadingContext(data,ratings)}${profileReviewsSection(data,ratings)}${passPanel(data)}</div>
 <aside class="prof-public__sidebar" aria-label="Información del profesor">${bannerCoursesSection(teaching,catalogCoursesOf(data),p.role,p.teachingNote)}<section class="prof-public__panel prof-public__about"><h2>Sobre estas opiniones</h2><p>Las reseñas y respuestas de Campus se escriben con una cuenta. El nombre del estudiante es privado.</p><p class="prof-public__muted">El promedio combina las fuentes en escala de 0 a 10; las notas de 1 a 5 se convierten proporcionalmente. Cada opinión indica su fuente.</p></section>
 </aside></div></div>`;
}
export function formBody(data,{preview=false}={}){
 const p=data.professor,university=universityOf(data),path=professorPath(p.slug,university.slug);
 return `<nav class="prof-public__crumbs">${link(path,e(p.name))}${icon('arrow-right')}<span>Escribir una reseña</span></nav><header><p class="prof-public__eyebrow">${icon('file-text')} Reseña de estudiante</p><h1>Cuenta cómo te fue</h1><p>Tu experiencia con <strong>${e(p.name)}</strong> puede ayudar a otro estudiante.</p></header><div class="prof-public__form-layout" data-review-form-root data-professor-id="${p.id}" data-professor-slug="${e(p.slug)}" data-university="${e(university.slug)}" data-university-name="${e(university.shortName)}" ${preview?'data-preview="true"':''}>${preview?'<p class="prof-public__preview" role="note">Vista previa interactiva · Puedes recorrer el formulario completo. El envío se simula y no guarda reseñas.</p>':''}<ol class="prof-public__progress" aria-label="Pasos de la reseña"><li data-review-step="1"><span>1</span>Profesor</li><li data-review-step="2"><span>2</span>Tu experiencia</li><li data-review-step="3"><span>3</span>Revisar</li></ol><div class="prof-public__panel" data-review-gate><p role="status">Comprobando tu cuenta…</p></div><form class="prof-public__panel prof-public__form" data-review-editor hidden><div class="prof-public__chosen">${icon('graduation-cap')}<div><small>Profesor elegido · ${e(university.shortName)}</small><strong>${e(p.name)}</strong></div>${link(directoryPath(university.slug),'Cambiar')}</div><label for="review-course">Curso <small>(opcional)</small></label><select id="review-course" name="courseId"><option value="">Selecciona el curso que llevaste</option>${catalogCoursesOf(data).map(c=>`<option value="${c.id}">${e(c.name)}${c.code?` (${e(c.code)})`:''}</option>`).join('')}<option value="__other__">No aparece: añadir un curso</option></select><div data-review-custom-course hidden><label for="review-course-name">Nombre del curso</label><input id="review-course-name" name="courseName" type="text" maxlength="120" autocomplete="off" placeholder="Escribe el nombre del curso" aria-describedby="review-course-help"><p class="prof-public__help" id="review-course-help">El curso quedará por confirmar hasta que podamos verificarlo.</p></div><label for="review-experience">Tu experiencia <span aria-hidden="true">*</span></label><textarea id="review-experience" name="text" required minlength="10" maxlength="1500" rows="6" aria-describedby="review-text-help" placeholder="¿Cómo explica? ¿Cómo evalúa? ¿Qué te sirvió para aprender?"></textarea><p class="prof-public__help" id="review-text-help">De 10 a 1500 caracteres. Cuenta una experiencia propia y evita insultos, correos o teléfonos.</p><div class="prof-public__form-two"><div><label for="review-rating">Valoración al profesor <small>(opcional)</small></label><input id="review-rating" name="rating" type="number" min="0" max="10" step="0.5" placeholder="De 0 a 10" aria-describedby="rating-help"></div><div><label for="review-term">Ciclo <small>(opcional)</small></label><input id="review-term" name="term" pattern="20[0-9]{2}-[0123]" maxlength="6" placeholder="Ej. 2026-2"></div></div><p class="prof-public__help" id="rating-help">0 = muy mala experiencia · 10 = excelente. No es tu nota del curso.</p><p class="prof-public__privacy">${icon('lock-keyhole')} Publicamos tu reseña sin mostrar tu nombre, correo o teléfono de la cuenta.</p><button class="button" type="submit">${icon('eye')} Revisar mi reseña</button></form><section class="prof-public__panel" data-review-confirm hidden><h2>Revisa antes de enviar</h2><p class="prof-public__muted">Comprueba el profesor, el curso y lo que quieres compartir.</p><h3>${e(p.name)}</h3><p data-review-context></p><blockquote data-review-text></blockquote><p data-review-score></p><p>Al confirmar, compartes esta experiencia para que otros estudiantes puedan leerla en Campus. Tu nombre no se muestra públicamente.</p><div class="prof-public__form-actions"><button type="button" data-review-edit>${icon('arrow-left')} Editar</button><button class="button" data-review-submit type="button">${icon('check')} Confirmar y enviar</button></div></section><section class="prof-public__panel" data-review-done hidden><span class="prof-public__success">${icon('check')}</span><h2 data-review-done-title>Reseña recibida</h2><p data-review-done-message></p>${link(path,`Volver a la ficha del profesor ${icon('arrow-right')}`,'button')}</section><p class="prof-public__error" data-review-error role="alert" hidden></p><p class="prof-public__muted">La cuenta identifica a quien escribe. Cada estudiante declara qué curso llevó.</p></div>`;
}
export function renderPublicPage(template,{body,title,description,canonical,noindex=false}){
 return template.replaceAll('__CAMPUS_PUBLIC_BODY__',body).replaceAll('__CAMPUS_PUBLIC_TITLE__',e(title)).replaceAll('__CAMPUS_PUBLIC_DESCRIPTION__',e(description)).replaceAll('__CAMPUS_PUBLIC_CANONICAL__',e(canonical)).replace('index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1',noindex?'noindex,follow':'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1');
}
