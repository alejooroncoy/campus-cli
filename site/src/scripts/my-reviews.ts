import { getCampusSession } from './campus-session';
import { consumeReviewFeedback } from './review-feedback-intent';
import { createReviewFeedbackPopup } from './review-feedback-popup';

type OwnReview={id:number;professor:{id:number;name:string};university:string;course:string|null;term:string|null;rating:number|null;text:string;createdAt:string;status:'published'|'pending'|'not_published';statusMessage:string;professorUrl:string|null};
function initMyReviews(){
 const host=document.querySelector<HTMLElement>('[data-my-reviews]');if(!host||host.dataset.bound)return;const root=host;root.dataset.bound='true';
 const find=<T extends HTMLElement=HTMLElement>(selector:string)=>root.querySelector<T>(selector)!;
 const list=find('[data-my-reviews-list]'),status=find('[data-my-reviews-status]'),loading=find('[data-my-reviews-loading]'),auth=find('[data-my-reviews-auth]'),empty=find('[data-my-reviews-empty]'),write=find('[data-my-reviews-write]'),more=find<HTMLButtonElement>('[data-my-reviews-more]'),retry=find<HTMLButtonElement>('[data-my-reviews-retry]');
 let cursor:number|null=null,busy=false,failedMore=false;const seen=new Set<number>();
 const feedback=createReviewFeedbackPopup();let checkedFeedback=false,feedbackOwner:string|undefined;
 const showFeedback=async()=>{
  if(checkedFeedback)return;
  const session=await getCampusSession();if(!root.isConnected)return;
  checkedFeedback=true;feedbackOwner=session.analyticsId;
  if(session.authenticated&&consumeReviewFeedback(session.analyticsId))void feedback.show(session);
 };
 const make=<K extends keyof HTMLElementTagNameMap>(tag:K,className:string,text?:string)=>{const node=document.createElement(tag);node.className=className;if(text!==undefined)node.textContent=text;return node;};
 const labels={published:'Publicada',pending:'Pendiente',not_published:'No publicada'};
 function render(review:OwnReview){
  const article=make('article','my-review');article.dataset.reviewId=String(review.id);
  const heading=make('div','my-review__heading'),title=make('h2','',review.professor.name),badge=make('span',`my-review__state my-review__state--${review.status}`,labels[review.status]);
  heading.append(title,badge);
  const context=[review.course,review.term?`Ciclo ${review.term}`:null,review.rating===null?null:`Nota ${review.rating}/10`,review.university].filter(Boolean).join(' · ');
  article.append(heading,make('p','my-review__context',context));
  // Las reseñas cortas se leen sin tocar nada; solo las largas se pliegan.
  if(review.text.length<=220)article.append(make('p','my-review__text',review.text));
  else{
   const details=make('details','my-review__details'),summary=make('summary',''),preview=make('span','my-review__preview',review.text),prompt=make('span','my-review__prompt','Leer reseña');
   summary.append(preview,prompt);details.append(summary,make('p','my-review__text',review.text));
   details.addEventListener('toggle',()=>{prompt.textContent=details.open?'Cerrar reseña':'Leer reseña';});
   article.append(details);
  }
  // Publicada ya lo dice la etiqueta; el motivo importa cuando todavía no se ve.
  if(review.status!=='published'&&review.statusMessage)article.append(make('p','my-review__explanation',review.statusMessage));
  const footer=make('div','my-review__footer'),date=new Date(review.createdAt);
  if(Number.isFinite(date.getTime())){const time=make('time','my-review__date',date.toLocaleDateString('es-PE',{day:'numeric',month:'short',year:'numeric',timeZone:'America/Lima'}));time.dateTime=date.toISOString();footer.append(time);}
  if(review.professorUrl&&/^\/profes\/[a-z]+\/[A-Za-z0-9%_-]+\/$/.test(review.professorUrl)){const link=make('a','my-review__profile','Ver ficha del profesor');link.href=review.professorUrl;footer.append(link);}
  article.append(footer);list.append(article);
 }
 async function load(append=false){
  if(busy)return;busy=true;failedMore=append;more.disabled=true;retry.hidden=true;status.textContent=append?'Cargando más reseñas…':'';loading.hidden=append||seen.size>0;auth.hidden=true;empty.hidden=true;
  try{
   const response=await fetch('/api/app/profes/reviews/mine/'+(append&&cursor?`?beforeId=${cursor}`:''),{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)});
   if(!root.isConnected)return;
   if(response.status===401){feedback.dispose();auth.hidden=false;write.hidden=true;list.replaceChildren();seen.clear();more.hidden=true;return;}
   if(!response.ok)throw Error('load');
   const body=await response.json();if(!Array.isArray(body.reviews))throw Error('response');
   if(!append){list.replaceChildren();seen.clear();}
   for(const review of body.reviews as OwnReview[])if(!seen.has(review.id)){render(review);seen.add(review.id);}
   cursor=Number.isSafeInteger(body.nextCursor)&&body.nextCursor>0?body.nextCursor:null;more.hidden=cursor===null;empty.hidden=seen.size>0;write.hidden=false;
   status.textContent=append?`${seen.size} reseñas cargadas.`:'';
   if(!append)void showFeedback().catch(()=>{});
  }catch{if(root.isConnected){status.textContent=append?'No pudimos cargar más reseñas. Las que ya abriste siguen aquí.':'No pudimos cargar tus reseñas.';retry.hidden=false;more.hidden=true;}}
  finally{busy=false;loading.hidden=true;more.disabled=false;}
 }
 more.addEventListener('click',()=>void load(true));retry.addEventListener('click',()=>void load(failedMore));void load();
 const sessionChanged=(event:Event)=>{const session=(event as CustomEvent<import('./campus-session').CampusSession>).detail;if(!session.authenticated||feedbackOwner&&feedbackOwner!==session.analyticsId)feedback.dispose();};
 window.addEventListener('campus:session-updated',sessionChanged);
 document.addEventListener('astro:before-swap',()=>{feedback.dispose();window.removeEventListener('campus:session-updated',sessionChanged);},{once:true});
}
document.addEventListener('astro:page-load',initMyReviews);initMyReviews();
