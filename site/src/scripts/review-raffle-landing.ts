import {loadReviewRaffle,type RaffleCampaign} from '../lib/review-raffle';
import {track} from './analytics';
const root=document.querySelector<HTMLElement>('[data-raffle-root]');
if(root){
 const find=<T extends HTMLElement>(selector:string)=>root.querySelector<T>(selector)!;
 const notice=find('[data-raffle-notice]'),status=find('[data-raffle-status]'),next=find('[data-raffle-next]');
 const enter=find<HTMLAnchorElement>('[data-raffle-enter]');
 const dialog=document.querySelector<HTMLDialogElement>('[data-raffle-auth-dialog]');
 if(dialog){
  const google=dialog.querySelector<HTMLButtonElement>('[data-raffle-auth-continue]')!;
  const googleLabel=dialog.querySelector<HTMLElement>('[data-raffle-auth-label]')!;
  const authStatus=dialog.querySelector<HTMLElement>('[data-raffle-auth-status]')!;
  let checking=false;
  const rememberReviewEntry=()=>{
   try{
    let saved:Record<string,unknown>={};
    try{const value=JSON.parse(sessionStorage.getItem('campus-review-link:v1')??'null');if(value&&typeof value==='object'&&!Array.isArray(value))saved=value;}catch{/* recover a corrupt draft without blocking access */}
    sessionStorage.setItem('campus-review-link:v1',JSON.stringify({...saved,raffleEntry:true,pendingSubmit:false,savedAt:Date.now()}));
   }catch{/* the form remains usable when browser storage is unavailable */}
  };
  enter.addEventListener('click',async event=>{
   if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
   event.preventDefault();if(checking)return;checking=true;
   enter.setAttribute('aria-busy','true');find('[data-raffle-enter-label]').textContent='Comprobando sesión…';
   let authenticated=false,failed=false;
   try{
    const response=await fetch('/api/app/session/',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(5000)});
    if(!response.ok&&response.status!==401)throw Error('session');
    authenticated=response.ok&&(await response.json()).authenticated===true;
   }catch{failed=true;}
   finally{checking=false;enter.setAttribute('aria-busy','false');find('[data-raffle-enter-label]').textContent='Escribir mi reseña';}
   if(!root!.isConnected)return;
   if(authenticated){rememberReviewEntry();location.assign(enter.href);return;}
   authStatus.hidden=!failed;authStatus.textContent=failed?'No pudimos comprobar tu sesión. Puedes continuar con Google.':'';
   dialog.showModal();google.focus();
  });
  dialog.querySelector('[data-raffle-auth-close]')!.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',event=>{
   if(event.target!==dialog)return;const bounds=dialog.getBoundingClientRect();
   if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)dialog.close();
  });
  google.addEventListener('click',()=>{
   if(google.disabled)return;rememberReviewEntry();google.disabled=true;google.setAttribute('aria-busy','true');googleLabel.textContent='Abriendo Google…';
   track('campus_cta_clicked',{location:'review_gate',target:'auth'});
   // The landing stays in history so Close from the authenticated form returns here.
   location.assign(`/api/app/auth/start?return=${encodeURIComponent('/profes/resena/')}`);
  });
  window.addEventListener('pageshow',event=>{if(event.persisted){google.disabled=false;google.setAttribute('aria-busy','false');googleLabel.textContent='Continuar con Google';if(dialog.open)dialog.close();}});
 }
 const retry=find<HTMLButtonElement>('[data-raffle-retry]');
 const date=(value:string)=>new Intl.DateTimeFormat('es-PE',{day:'numeric',month:'long',timeZone:'America/Lima'}).format(new Date(value));
 let campaign:RaffleCampaign|null=null,loading=false;
 notice.tabIndex=-1;
 async function load(){
  if(loading)return;loading=true;retry.hidden=true;
  try{
   campaign=await loadReviewRaffle();const open=campaign.rounds.find(r=>r.accepting);
   status.textContent=open?'Participaciones abiertas':campaign.active?'Participaciones cerradas':'Convocatoria en preparación';
   const count=find('[data-raffle-count]'),entries=open?open.validEntries:0;count.hidden=entries<1;count.textContent=entries===1?'1 participación registrada esta semana':`${entries} participaciones registradas esta semana`;
   next.textContent=open?`Próximo sorteo: ${date(open.drawsAt)}, 8:30 p. m.`:'Del 13 de diciembre al 3 de enero';
   notice.textContent=!campaign.active?'La campaña está en preparación. Todavía no se registran participaciones.':open?'Acepta las bases en el formulario para registrar tu participación. Cada experiencia nueva y válida suma una oportunidad.':'El periodo de participación ha terminado. Consulta los resultados de cada semana aquí.';
   notice.hidden=Boolean(campaign.active&&open);
   for(const round of campaign.rounds){
    const row=root!.querySelector<HTMLElement>(`[data-raffle-round="${round.id}"]`);if(!row)continue;
    const label=row.querySelector<HTMLElement>('[data-round-status]')!,manifest=row.querySelector<HTMLAnchorElement>('[data-round-manifest]')!;
    const result=round.result;
    label.textContent=result?(result.participantCount===0?'Sin participaciones válidas':`${result.winnerCode?`Ganador: ${result.winnerCode}`:'Ganador disponible en el acta'} · ${result.paymentStatus==='paid'?'Premio entregado':'Premio pendiente de entrega'}`):round.accepting?`${round.validEntries} ${round.validEntries===1?'participación válida':'participaciones válidas'} · Abierto`:Date.parse(round.closesAt)<Date.now()?'Cerrado · Resultado pendiente':'Próximamente';
    label.style.overflowWrap='anywhere';manifest.hidden=!result;
   }
  }catch(error){status.textContent='No pudimos comprobar el sorteo';notice.textContent=`${error instanceof Error?error.message:'Vuelve a intentarlo.'} Puedes escribir tu reseña; el sorteo se comprobará antes de participar.`;notice.hidden=false;retry.hidden=false;}
  finally{loading=false;}
 }
 retry.addEventListener('click',()=>void load());
 const mineStatus=find('[data-raffle-mine-status]'),mineList=find('[data-raffle-mine-list]'),login=find<HTMLAnchorElement>('[data-raffle-login]'),mineRetry=find<HTMLButtonElement>('[data-raffle-mine-retry]');
 const labels:Record<string,string>={valid:'Válida: suma una participación',pending:'Pendiente de revisión',excluded:'Excluida: consulta las bases o contacta a soporte',entered:'Incluida en el sorteo',not_entered:'No incluida en el sorteo'};
 let mineLoading=false;
 async function loadMine(){
  if(mineLoading)return;mineLoading=true;mineRetry.hidden=true;login.hidden=true;mineList.replaceChildren();
  try{
   const response=await fetch('/api/app/review-raffle/mine/',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)});
   if(response.status===401){mineStatus.textContent='Inicia sesión para ver tus participaciones. Tu lista es privada.';login.hidden=false;return;}
   if(!response.ok)throw Error('No pudimos cargar tus participaciones. Vuelve a intentarlo.');
   const data=await response.json();if(!Array.isArray(data.entries))throw Error('No pudimos comprobar tu lista.');
   mineStatus.textContent=data.entries.length?`${data.entries.length} ${data.entries.length===1?'aporte registrado':'aportes registrados'} en el piloto.`:'Todavía no tienes participaciones registradas. Acepta las bases al enviar una reseña nueva para participar.';
   for(const entry of data.entries){
    const article=document.createElement('article');article.className='raffle-mine__entry';
    const title=document.createElement('strong');title.textContent=entry.professor;
    const context=document.createElement('p');context.textContent=`${entry.course??'Curso por confirmar'} · ${entry.term??''}`;
    const state=document.createElement('p');state.textContent=entry.winner?'Tu participación resultó ganadora. Campus coordinará la entrega contigo.':labels[entry.state]??'Estado por comprobar';
    const code=document.createElement('code');code.textContent=entry.code?`Tu código: ${entry.code}`:'Tu código estará disponible al actualizar tus participaciones.';
    article.append(title,context,state,code);mineList.append(article);
   }
  }catch(error){mineStatus.textContent=error instanceof Error?error.message:'Vuelve a intentarlo.';mineRetry.hidden=false;}
  finally{mineLoading=false;}
 }
 const mineDetails=find<HTMLDetailsElement>('#participaciones');
 const showMine=()=>{if(location.hash==='#participaciones'){mineDetails.open=true;void loadMine();}};
 mineDetails.addEventListener('toggle',()=>{if(mineDetails.open)void loadMine();});
 document.querySelector<HTMLAnchorElement>('a[href="#participaciones"]')?.addEventListener('click',()=>{mineDetails.open=true;void loadMine();});
 window.addEventListener('hashchange',showMine);showMine();
 mineRetry.addEventListener('click',()=>void loadMine());void load();
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){void load();if(mineDetails.open)void loadMine();}});
 const timer=window.setInterval(()=>{if(!document.hidden)void load();},60000);
 window.addEventListener('pagehide',()=>window.clearInterval(timer),{once:true});
}
