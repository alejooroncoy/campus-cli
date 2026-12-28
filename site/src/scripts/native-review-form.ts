import { track, analyticsSession } from './analytics';
import {DEFAULT_PROFESSOR_UNIVERSITY,professorUniversity,sessionMatchesUniversity} from '../lib/professor-universities.mjs';
// La universidad de la ficha la fija el servidor en data-university; sin ella (HTML anterior), la UPC.
const pageUniversity=(element:HTMLElement|null|undefined)=>professorUniversity(element?.dataset.university)??professorUniversity(DEFAULT_PROFESSOR_UNIVERSITY)!;
import {loadReviewRaffle,raffleConsent,raffleConsentLabel,raffleReviewComplete,raffleRequirement,type RaffleCampaign} from '../lib/review-raffle';
function initReviewForm(){
 const root=document.querySelector<HTMLElement>('[data-review-form-root]');
 if(!root||root.dataset.bound)return;root.dataset.bound='true';
 const find=<T extends HTMLElement>(selector:string)=>root.querySelector<T>(selector)!;
 const editor=find<HTMLFormElement>('[data-review-editor]'),gate=find<HTMLElement>('[data-review-gate]'),confirm=find<HTMLElement>('[data-review-confirm]'),done=find<HTMLElement>('[data-review-done]'),error=find<HTMLElement>('[data-review-error]');
 const field=(name:string)=>editor.elements.namedItem(name) as HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement;
 const preview=root.dataset.preview==='true',university=pageUniversity(root);let sending=false;
 let raffle:RaffleCampaign|null=null;let raffleSelected=false;
 const rafflePanel=document.createElement('section');rafflePanel.className='review-raffle-choice';rafflePanel.hidden=true;
 const raffleTitle=document.createElement('strong');raffleTitle.textContent='Esta reseña puede participar por S/15';
 const raffleLabel=document.createElement('label'),raffleCheck=document.createElement('input'),raffleText=document.createElement('span');
 raffleCheck.type='checkbox';raffleCheck.addEventListener('change',()=>{raffleSelected=raffleCheck.checked;});raffleText.textContent=raffleConsentLabel;raffleLabel.append(raffleCheck,raffleText);
 const raffleHelp=document.createElement('p');raffleHelp.className='review-raffle-choice__help';raffleHelp.textContent='Curso, ciclo y una experiencia de al menos 40 caracteres. Puedes dejar varias reseñas. Tres reseñas válidas y distintas son tres oportunidades. La reseña indicará que se recogió en una campaña con sorteo. ';
 const bases=document.createElement('a');bases.href='/sorteos/bases/';bases.target='_blank';bases.rel='noopener noreferrer';bases.textContent='Leer bases (abre otra pestaña)';raffleHelp.append(bases);rafflePanel.append(raffleTitle,raffleLabel,raffleHelp);
 editor.querySelector('button[type=submit]')!.before(rafflePanel);
 if(!preview)void loadReviewRaffle().then(data=>{if(data.active&&data.universityScope==='all_registered'&&data.rounds.some(r=>r.accepting)){raffle=data;rafflePanel.hidden=false;}}).catch(()=>{raffleHelp.textContent='No pudimos comprobar el sorteo. Recarga antes de enviar si quieres participar.';rafflePanel.replaceChildren(raffleHelp);rafflePanel.hidden=false;});
 const step=(n:number)=>{root.querySelectorAll<HTMLElement>('[data-review-step]').forEach(el=>{if(Number(el.dataset.reviewStep)===n)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');});};
 const showError=(message:string)=>{error.textContent=message;error.hidden=false;};
 // El slug solo es único dentro de una universidad: el borrador se guarda por universidad y profesor.
 // La UPC conserva la clave anterior para no perder borradores ya guardados.
 const key=university.slug==='upc'?`campus-native-review:${root.dataset.professorSlug}`:`campus-native-review:${university.slug}:${root.dataset.professorSlug}`;
 const customCourse=find<HTMLElement>('[data-review-custom-course]');
 const courseSelect=field('courseId') as HTMLSelectElement;
 const courseName=field('courseName') as HTMLInputElement;
 const syncCustomCourse=()=>{const active=courseSelect.value==='__other__';customCourse.hidden=!active;courseName.required=active;};
 courseSelect.addEventListener('change',syncCustomCourse);
 const draft=()=>{try{sessionStorage.setItem(key,JSON.stringify({text:field('text').value,rating:field('rating').value,term:field('term').value,courseId:courseSelect.value,courseName:courseName.value}));}catch{}};
 async function session(){
  try{
   const data=preview?{authenticated:true,universityConfirmed:true,university:{name:university.name,shortName:university.shortName}}:await fetch('/api/app/session/',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw new Error();return r.json();});
   gate.replaceChildren();
   if(!data.authenticated){
    // Sin cuenta: se explica por qué se pide y qué gana con ella antes del botón. El clic lo mide
    // analytics.ts como campus_cta_clicked con location "review_gate" y target "auth".
    const title=document.createElement('h2');title.textContent='Tu reseña es anónima y la cuenta es gratis';
    const list=document.createElement('ul');list.className='prof-public__gate-points';
    for(const text of ['Publicamos tu experiencia sin tu nombre, correo ni teléfono.','Pedimos una cuenta para evitar reseñas falsas o repetidas.','Con la misma cuenta le preguntas a Campus por cualquier profesor o curso.']){const li=document.createElement('li');li.textContent=text;list.append(li);}
    const login=document.createElement('a');login.className='button';login.href=`/api/app/auth/start?return=${encodeURIComponent(location.pathname)}`;login.textContent='Crear cuenta gratis y escribir';
    const note=document.createElement('p');note.className='prof-public__help';note.textContent='¿Ya tienes cuenta? Entra con el mismo botón. Después vuelves a este profesor.';
    gate.append(title,list,login,note);step(1);return;
   }
   // Solo reseña quien confirmó la misma universidad que la ficha (UPC en /profes/upc/, UPN en /profes/upn/…).
   // Se confirma aquí mismo con un toque, con el mismo endpoint que usa Mi perfil.
   if(!data.universityConfirmed||!sessionMatchesUniversity(data.university,university.slug)){
    const other=data.universityConfirmed&&data.university?.name?(data.university.shortName??data.university.name):null;
    const p=document.createElement('p');p.textContent=other?`Tu cuenta dice ${other}. Este profesor es de ${university.shortName}.`:`¿Estudias en ${university.shortName}?`;
    const button=document.createElement('button');button.type='button';button.className='button';button.textContent=other?`Cambiar a ${university.shortName} y seguir`:`Sí, estudio en ${university.shortName}`;
    const note=document.createElement('p');note.className='prof-public__help';note.textContent=other?'También cambia la universidad de tu chat y tus profes.':'';
    const fallback=document.createElement('a');fallback.href=`/app/perfil/?universidad=pendiente&return=${encodeURIComponent(location.pathname)}`;fallback.textContent='Elegir otra universidad en Mi perfil';fallback.className='prof-public__help';
    button.addEventListener('click',async()=>{
     if(button.disabled)return;button.disabled=true;button.setAttribute('aria-busy','true');
     try{
      const list=await fetch('/api/app/universities/',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw new Error();return r.json();});
      const match=(list.universities??[]).find((u:{id:number;name:string;shortName:string|null})=>sessionMatchesUniversity(u,university.slug));
      if(!match)throw new Error('missing');
      const response=await fetch('/api/app/university/',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({universityId:match.id}),signal:AbortSignal.timeout(10000)});
      const result=await response.json().catch(()=>({}));
      if(!response.ok){note.textContent=result.error??'No pudimos guardar tu universidad. Inténtalo de nuevo.';return;}
      void session();
     }catch{note.textContent='No pudimos guardar tu universidad. Puedes elegirla en Mi perfil.';}
     finally{button.disabled=false;button.removeAttribute('aria-busy');}
    });
    gate.append(p,button,note,fallback);step(1);return;
   }
   if (!preview) { analyticsSession(data); track('campus_review_form_started'); }
   gate.hidden=true;editor.hidden=false;step(2);
   try{const saved=JSON.parse(sessionStorage.getItem(key)??'null');if(saved)for(const name of ['text','rating','term','courseId','courseName'])if(typeof saved[name]==='string')field(name).value=saved[name];syncCustomCourse();}catch{}
  }catch{gate.textContent='No pudimos comprobar tu cuenta. Recarga la página para volver a intentarlo.';}
 }
 editor.addEventListener('input',draft);
 editor.addEventListener('submit',event=>{
  event.preventDefault();if(!editor.reportValidity())return;
  const text=field('text').value.trim();if(text.length<10){showError('Escribe al menos 10 caracteres sobre tu experiencia.');return;}
  if(raffleSelected&&!raffleReviewComplete(text,Boolean(courseSelect.value),field('term').value)){showError(raffleRequirement);return;}
  if(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text)||/(?:\+?51)?\s*9(?:[\s-]*\d){8}\b/.test(text)){showError('Quita correos y teléfonos del texto antes de compartirlo.');return;}
  error.hidden=true;find('[data-review-text]').textContent=text;
  const course=courseSelect;
  const courseLabel=course.value==='__other__'?courseName.value.trim():course.value?course.selectedOptions[0].textContent:'Curso no indicado';
  find('[data-review-context]').textContent=[courseLabel,field('term').value?`Ciclo ${field('term').value}`:null,raffleSelected?'Participa en el sorteo semanal de S/15 con las bases aceptadas':null].filter(Boolean).join(' · ');
  find('[data-review-score]').textContent=field('rating').value?`Valoración al profesor: ${field('rating').value}/10`:'Sin puntuación numérica';
  if (!preview) track('campus_review_previewed');
  editor.hidden=true;confirm.hidden=false;step(3);confirm.querySelector('h2')!.setAttribute('tabindex','-1');confirm.querySelector('h2')!.focus();confirm.scrollIntoView({block:'start'});
 });
 find('[data-review-edit]').addEventListener('click',()=>{if(sending)return;confirm.hidden=true;editor.hidden=false;error.hidden=true;step(2);field('text').focus();});
 find<HTMLButtonElement>('[data-review-submit]').addEventListener('click',async()=>{
  if(sending)return;sending=true;error.hidden=true;
  const button=find<HTMLButtonElement>('[data-review-submit]');button.disabled=true;button.setAttribute('aria-busy','true');
  try{
   const input={professorId:Number(root.dataset.professorId),universitySlug:university.slug,text:field('text').value.trim(),...(courseSelect.value&&courseSelect.value!=='__other__'?{courseId:Number(courseSelect.value)}:{}),...(courseSelect.value==='__other__'?{courseName:courseName.value.trim()}:{}),...(field('rating').value?{rating:Number(field('rating').value)}:{}),...(field('term').value?{term:field('term').value}:{}),...(raffleSelected&&raffle?{raffle:raffleConsent(raffle)}:{})};
   let message='Simulación completada. No se ha guardado ni publicado ninguna reseña.';
   if(!preview){const response=await fetch('/api/app/profes/reviews/',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(15000)});const result=await response.json();if(!response.ok)throw new Error(result.error??'No pudimos recibir la reseña.');message=[result.message,result.raffle?.message,result.raffle?.code?`Tu código de participación: ${result.raffle.code}`:result.raffle?.ticket?'Consulta tu código en Mis participaciones.':null].filter(Boolean).join(' ');}
   if (!preview) track('campus_review_received');
   confirm.hidden=true;done.hidden=false;find('[data-review-done-title]').textContent=preview?'Prueba del formulario completada':'Reseña recibida';find('[data-review-done-message]').textContent=message;
   try{sessionStorage.removeItem(key);}catch{}done.scrollIntoView({block:'start'});
  }catch(cause){if (!preview) track('campus_review_failed'); showError(cause instanceof Error&&cause.name==='TimeoutError'?'No pudimos confirmar la recepción. Comprueba la ficha antes de volver a enviar.':cause instanceof Error?cause.message:'No pudimos enviar tu reseña.');}
  finally{sending=false;button.disabled=false;button.removeAttribute('aria-busy');}
 });
 void session();
}
async function initProfileMore(){
 const button=document.querySelector<HTMLButtonElement>('[data-profile-more]'),list=document.querySelector<HTMLElement>('[data-profile-reviews]');
 if(!button||!list||button.dataset.bound)return;button.dataset.bound='true';
 button.addEventListener('click',async()=>{
  if(button.disabled)return;button.disabled=true;const status=document.querySelector<HTMLElement>('[data-profile-status]')!;status.textContent='Cargando reseñas…';
  try{const url=new URL('/api/app/profes/community/',location.origin);const university=pageUniversity(list);url.search=new URLSearchParams({professorId:list.dataset.professorId!,beforeId:button.dataset.cursor!,limit:'12',...university.slug==='upc'?{}:{university:university.slug}}).toString();const response=await fetch(url,{signal:AbortSignal.timeout(10000)});if(!response.ok)throw new Error();const data=await response.json();
   const {reviewCard}=await import('../lib/professor-pages.mjs');const parsed=new DOMParser().parseFromString(data.reviews.map((r:any)=>reviewCard({...r,universitySlug:university.slug},{profile:true}).replace('<article',`<article data-review-key="Campus:${Number(r.id)}"`)).join(''),'text/html');list.append(...Array.from(parsed.body.children).filter(el=>!el.id||!document.getElementById(el.id)));button.hidden=data.nextCursor===null;if(data.nextCursor)button.dataset.cursor=String(data.nextCursor);status.textContent='Reseñas cargadas.';
  }catch{status.textContent='No pudimos cargar más reseñas. Vuelve a intentarlo.';}finally{button.disabled=false;}
 });
}
/**
 * Scroll infinito sobre el enlace "Leer más opiniones". Sin JS (o si algo falla) el enlace sigue
 * funcionando como página normal: esto solo lo mejora. Pide la siguiente página ya renderizada y
 * pasa a la lista solo las tarjetas que todavía no están.
 */
function initCatalogScroll(){
 const list=document.querySelector<HTMLElement>('[data-profile-reviews]');
 const link=document.querySelector<HTMLAnchorElement>('a[data-catalog-more]');
 if(!list||!link||link.dataset.bound||!('IntersectionObserver' in window))return;
 link.dataset.bound='true';
 const label=document.querySelector<HTMLElement>('[data-reviews-label]');
 // Las de Campus que el lector cargue con su propio botón suman al total, que arranca solo con las visibles al cargar.
 const campusCards=()=>list.querySelectorAll(':scope > [data-review-key^="Campus:"]').length,campusAtStart=campusCards();
 let loading=false;
 const observer=new IntersectionObserver(async entries=>{
  if(loading||!entries.some(entry=>entry.isIntersecting))return;
  loading=true;observer.unobserve(link);
  try{
   const response=await fetch(link.href,{signal:AbortSignal.timeout(10000),headers:{Accept:'text/html'}});
   if(!response.ok)throw new Error('page');
   const doc=new DOMParser().parseFromString(await response.text(),'text/html');
   const next=doc.querySelector('[data-profile-reviews]');if(!next)throw new Error('page');
   const known=new Set(Array.from(list.querySelectorAll(':scope > [data-review-key]')).map(el=>(el as HTMLElement).dataset.reviewKey));
   list.append(...Array.from(next.querySelectorAll(':scope > [data-review-key]')).filter(el=>!known.has((el as HTMLElement).dataset.reviewKey)));
   const total=Number(label?.dataset.total)+(campusCards()-campusAtStart);const shown=list.querySelectorAll(':scope > [data-review-key]:not([data-review-key*="aggregate"])').length;
   if(label&&Number.isFinite(total))label.textContent=shown<total?`Mostrando ${shown} de ${total} opiniones`:`${total} opiniones`;
   const following=doc.querySelector<HTMLAnchorElement>('a[data-catalog-more]');
   if(following){link.href=following.href;observer.observe(link);}else link.remove();
  }catch{/* se queda el enlace manual: no se reintenta solo para no hacer bucles */}
  finally{loading=false;}
 },{rootMargin:'500px 0px'});
 observer.observe(link);
}
/**
 * Filtro por cursos del directorio: al marcar o desmarcar un curso pide la misma página con los cursos
 * elegidos y cambia solo el listado, sin recargar. Sin JS el botón «Aplicar» envía el formulario; si la
 * petición falla, se navega a esa misma dirección como página normal.
 */
function initCourseFilter(){
 const form=document.querySelector<HTMLFormElement>('form[data-course-filter]');
 if(!form||form.dataset.bound)return;form.dataset.bound='true';
 form.querySelector<HTMLElement>('[data-course-apply]')?.setAttribute('hidden','');
 const clear=form.querySelector<HTMLElement>('[data-course-clear]');
 let controller:AbortController|null=null;
 form.addEventListener('change',async()=>{
  const params=new URLSearchParams();
  const query=(form.elements.namedItem('q') as HTMLInputElement|null)?.value;if(query)params.set('q',query);
  const career=(form.elements.namedItem('career') as HTMLInputElement|null)?.value;if(career)params.set('career',career);
  const sede=(form.elements.namedItem('sede') as HTMLInputElement|null)?.value;if(sede)params.set('sede',sede);
  const checked=Array.from(form.querySelectorAll<HTMLInputElement>('input[name="course"]:checked'));
  for(const input of checked)params.append('course',input.value);
  clear?.toggleAttribute('hidden',!checked.length);
  const url=`${new URL(form.action,location.href).pathname}${params.size?`?${params}`:''}`;
  controller?.abort();controller=new AbortController();
  const current=document.querySelector<HTMLElement>('[data-directory-results]');current?.setAttribute('aria-busy','true');
  try{
   const response=await fetch(url,{signal:controller.signal,headers:{Accept:'text/html'}});
   if(!response.ok)throw new Error('page');
   const next=new DOMParser().parseFromString(await response.text(),'text/html').querySelector('[data-directory-results]');
   if(!next||!current)throw new Error('page');
   current.replaceWith(next);history.replaceState(null,'',url);
  }catch(error){if((error as Error).name!=='AbortError')location.href=url;}
 });
}
/** Al elegir una carrera o una sede se aplica sola; sin JS queda el botón Buscar. */
function initCareerSelect(){
 for(const select of document.querySelectorAll<HTMLSelectElement>('select[data-career-select]')){
  if(select.dataset.bound)continue;select.dataset.bound='true';
  select.addEventListener('change',()=>{
   const form=select.form;if(!form)return;
   // Los cursos marcados viven en otro formulario: al cambiar de sede se copian para no perderlos.
   form.querySelectorAll('input[data-kept-course]').forEach(input=>input.remove());
   if(select.name==='sede')for(const course of document.querySelectorAll<HTMLInputElement>('form[data-course-filter] input[name="course"]:checked')){
    const input=document.createElement('input');input.type='hidden';input.name='course';input.value=course.value;input.dataset.keptCourse='';form.append(input);
   }
   form.requestSubmit();
  });
 }
}
initReviewForm();void initProfileMore();initCatalogScroll();initCourseFilter();initCareerSelect();document.addEventListener('astro:page-load',()=>{initReviewForm();void initProfileMore();initCatalogScroll();initCourseFilter();initCareerSelect();});
