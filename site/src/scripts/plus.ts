import { getCampusSession } from './campus-session';
import { analyticsHeaders, track } from './analytics';
import { uploadError } from './turnitin-upload';
import type { CampusSession } from './campus-session';
import { mountPlusSurvey } from './plus-survey.ts';
import { formatMoney as money, showPlusPrice, type PlusCurrency } from './plus-pricing.ts';
import { asProgram, keepInUrl, offerCopy, openProgram, plusReturnPath, requestedProgram, reservationStartCopy, reservedCopy, type ReservationProgram, type ReservationState } from './plus-reservation.ts';
import { universitySetupHref } from './university-onboarding';

/** La encuesta «¿qué te frena?» espera a que la persona haya mirado la oferta sin decidir; nunca compite con el primer clic. */
const PLUS_SURVEY_DELAY_MS=5000;
/** Si Flow no abrió en este tiempo, se muestra la vista con el enlace para continuar. */
const FLOW_FALLBACK_MS=8000;

type Order = {discountPartner?:string;discountPercent?:number;program?:string;startsAt?:string;id:string;accountId:number;kind:string;cohort:string;currency?:PlusCurrency;status:string;amountCents:number;renewalCents:number;expiresAt:string;createdAt:string;activeUntil:string|null;note:string;manualActivation?:boolean;isTest?:boolean;paymentMethod?:'flow';flowCard?:true};
type SubscriptionState='none'|'reserved'|'active'|'expiring'|'expired';
type State = {discountAvailable?:boolean;orders:Order[];currentPlan:string;currency?:PlusCurrency;firstMonthCents?:number;monthlyPriceCents?:number;subscription:{currency?:PlusCurrency;activeUntil:string;renewalCents:number;isTest?:boolean}|null;subscriptionState?:SubscriptionState;renewableFrom?:string|null;planByRole?:boolean;admin:boolean;enabled:boolean;eligible:boolean;blocked:boolean;unavailable:boolean;flowAvailable?:boolean;transferAvailable?:boolean;cardAvailable?:boolean;reservationQrAvailable?:boolean;savedMonthQrAvailable?:boolean;reservation?:ReservationState;savedMonths?:{id:string}[]};
const date=(value:string)=>new Date(value).toLocaleDateString('es-PE',{day:'numeric',month:'long',year:'numeric'});
/** Same rule as the server, used only while an older server does not send subscriptionState. */
const phaseFromDate=(until:string):SubscriptionState=>{const left=new Date(until).getTime()-Date.now();return left<=0?'expired':left<=7*86400000?'expiring':'active';};
const hasSavedMonth=(order:Order)=>order.manualActivation===true&&order.isTest!==true;
const discountLabel=(order:Order)=>order.discountPartner&&order.discountPercent
  ? `${order.discountPercent}% de descuento con ${order.discountPartner}` : '';
const orderStatus:Record<string,string>={active:'Pagado',payment_review:'En revisión',rejected:'Observado'};
let cleanup=()=>{};
let activeRoot:HTMLElement|undefined;
function mount(){
  const candidate=document.querySelector<HTMLElement>('[data-plus-root]');
  if(candidate===activeRoot)return;
  cleanup();
  if(!candidate)return;
  activeRoot=candidate;
  const root=candidate;
  const survey=mountPlusSurvey(root);
  let wanted:ReservationProgram|null=null;try{wanted=requestedProgram(location.search,sessionStorage);}catch{wanted=requestedProgram(location.search);}
  let reserve:ReservationProgram|null=null;let manualActivation=false;let savedCredit:string|undefined;
  let surveySession:CampusSession|undefined;
  const find=<T extends HTMLElement>(key:string)=>root.querySelector<T>(`[data-plus-${key}]`)!;
  const text=(key:string,value:string)=>{find(key).textContent=value;};
  const back = plusReturnPath(wanted);
  find<HTMLAnchorElement>('login').href = `/api/app/auth/start?return=${encodeURIComponent(back)}`;
  find<HTMLAnchorElement>('university-link').href = universitySetupHref(back);
  function renderStart(key:string,program:ReservationProgram|null,startsAt?:string|null){
    const node=find(key);
    node.hidden=!(program&&startsAt);
    node.textContent=program&&startsAt?reservationStartCopy(program,startsAt):'';
  }
  const status=find('message'),form=find<HTMLFormElement>('form'),input=form.elements.namedItem('receipt') as HTMLInputElement;
  let disposed=false,quote:Order|null=null,timer:ReturnType<typeof setInterval>|undefined,busy=false,pendingPayment=false,poll=0,currentOwner:string|undefined;
  const message=(value='',error=false,loading=false)=>{
    status.dataset.error=String(error);status.dataset.loading=String(loading);status.setAttribute('aria-busy',String(loading));
    if(loading){const accessible=document.createElement('span');accessible.className='app-sr-only';accessible.textContent=value;const skeleton=document.createElement('span');skeleton.className='app-skeleton plus-message__skeleton';skeleton.setAttribute('aria-hidden','true');status.replaceChildren(accessible,skeleton);}
    else status.textContent=value;
  };
  const flowLink=find<HTMLAnchorElement>('flow-link'),flowResume=find<HTMLButtonElement>('flow-resume');
  const flowPrice=(order:Order)=>{
    text('flow-amount',money(order.amountCents,order.currency));
    text('flow-renewal',`Luego ${money(order.renewalCents,order.currency)} por mes, solo si renuevas.`);
    renderStart('flow-reservation',asProgram(order.program),order.startsAt);
  };
  /** A started Flow payment reads as unfinished; a new one reads as the next step. */
  const flowCopy=(resuming:boolean,order:Order)=>{
    text('flow-kicker',resuming?'PAGO SIN TERMINAR':order.flowCard?'PAGO ÚNICO':'PAGO CON QR');
    text('flow-title',resuming?'Termina tu pago.':order.flowCard?'Paga con tarjeta.':'Paga con Yape o Plin.');
    text('flow-link',order.flowCard?'Ir a pagar con tarjeta':'Ir a pagar por QR');
    find('flow-fallback').hidden=order.flowCard===true;
    const instructions=order.flowCard
      ? 'Ingresa tu tarjeta en Flow. Es un pago único, sin renovación automática.'
      : 'En Flow verás el QR para pagar con Yape o Plin.';
    text('flow-copy',order.isTest?'Este es un pago de prueba: no guarda un mes ni incluye la semana gratis.':hasSavedMonth(order)?'Al confirmarse el pago tienes una semana gratis. Tu mes queda guardado hasta que pulses «Empezar mi mes». '+instructions:resuming?'Flow todavía no confirma este pago. Si ya pagaste, actualiza el estado; si no, termínalo aquí. No se cobra dos veces.':order.startsAt?instructions:instructions+' Plus se activa cuando Flow confirma el pago.');
  };
  /** Medir la salida a Flow: sin esto no se distingue quien abandonó en Campus de quien abandonó en Flow. */
  let navigating=false,readyQr=false,flowOrder:Order|undefined,fallbackTimer:ReturnType<typeof setTimeout>|undefined;
  const openFlow=(href:string,source:'checkout'|'resume',order:Order)=>{
    track('campus_plus_flow_opened',{flow_source:source,offer:order.cohort,amount_cents:order.amountCents});
    navigating=true;
    // Si Flow no termina de abrir (red lenta o navegación bloqueada), aparece la vista con el enlace para continuar.
    if(fallbackTimer)clearTimeout(fallbackTimer);
    fallbackTimer=setTimeout(()=>{fallbackTimer=undefined;if(disposed||!navigating||document.visibilityState!=='visible')return;navigating=false;show('flow');message();},FLOW_FALLBACK_MS);
    location.assign(href);
  };
  let lastView='';let expiryTracked=false;let surveyTimer:ReturnType<typeof setTimeout>|undefined;
  const surveyFor=(view:string)=>{
    if(surveyTimer)clearTimeout(surveyTimer);surveyTimer=undefined;
    if(view!=='ready'){void survey.update(view,surveySession);return;}
    // Oculta lo que hubiera y vuelve a preguntar solo si la oferta sigue en pantalla tras la espera.
    void survey.update('',surveySession);
    surveyTimer=setTimeout(()=>{surveyTimer=undefined;if(!disposed&&lastView==='ready'&&!busy)void survey.update('ready',surveySession);},PLUS_SURVEY_DELAY_MS);
  };
  const show=(view:string)=>{if(view!=='ready'&&view!=='active')find('cards').hidden=true;root.querySelectorAll<HTMLElement>('[data-plus-view]').forEach(node=>node.hidden=node.dataset.plusView!==view);if(['guest','unavailable','university','loading'].includes(view)){find('subscription').hidden=true;find('history-panel').hidden=true;}if(view!==lastView){lastView=view;track('campus_plus_step_viewed',{plus_step:view});if(view==='ready')track('campus_plus_offer_viewed',{location:'app'});surveyFor(view);}else if(view!=='ready')void survey.update(view,surveySession);};
  async function api(path:string,data?:unknown){
    const response=await fetch(`/api/app/plus/${path}`,{method:data===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(30000),
      headers:{...analyticsHeaders(),...(data===undefined?{}:{'content-type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});
    const body=await response.json();if(!response.ok)throw new Error(body.error??'No pudimos comprobar el pago.');return body;
  }
  function failure(error:unknown){if(disposed)return;message(error instanceof Error?error.message:'No pudimos conectar con Campus. Vuelve a intentarlo sin volver a pagar.',true);track('campus_flow_failed',{step:'plus',plus_step:lastView,error_kind:error instanceof TypeError?'network':'rejected'});}
  function expired(){const ended=quote!==null&&Date.now()>=new Date(quote.expiresAt).getTime();find<HTMLButtonElement>('submit').disabled=busy||ended;find('requote').hidden=!ended;if(ended&&!expiryTracked){expiryTracked=true;track('campus_plus_quote_expired',{plus_step:'payment'});}if(ended)message('Tu reserva de precio venció. Vuelve a comprobarlo antes de pagar. Si ya pagaste, contacta a soporte.',true);return ended;}
  const checkoutButtons=root.querySelectorAll<HTMLButtonElement>('[data-plus-checkout],[data-plus-checkout-card],[data-plus-checkout-qr],[data-plus-renew],[data-plus-renew-qr],[data-plus-renew-card],[data-plus-retry],[data-plus-flow-resume]');
  const discountBox=find('discount'), codeForm=find<HTMLFormElement>('code-form');
  const codeInput=find<HTMLInputElement>('code'), codeDetails=find<HTMLDetailsElement>('code-details');
  const discountResult=find('discount-result'), removeCode=find<HTMLButtonElement>('remove-code');
  const applyCode=find<HTMLButtonElement>('apply');
  let applied:{code:string;amountCents:number}|undefined, discountOrderId:string|undefined, retryDiscount=false;
  let updateOfferPrice:(cents:number)=>void=()=>{};
  let regularPrice=0;
  function codeFeedback(copy:string,invalid=false) {
    discountResult.textContent=copy;
    discountResult.dataset.error=String(invalid);
    codeInput.setAttribute('aria-invalid',String(invalid));
  }
  function resetDiscount() {
    applied=undefined; discountOrderId=undefined;
    codeForm.reset(); codeDetails.open=false; codeDetails.hidden=false;
    removeCode.hidden=true; discountBox.hidden=true; codeFeedback('');
    text('price-period','/mes');
  }
  function showDiscount(renewalCents:number,percentOff:number,partner:string) {
    codeDetails.hidden=true;
    removeCode.hidden=Boolean(discountOrderId);
    text('price-period',' en tu primer pago');
    codeFeedback('');
    const label=document.createElement('strong');
    label.textContent=`${percentOff}% de descuento con ${partner}`;
    discountResult.append(label,document.createElement('br'),`Luego, ${money(renewalCents)} al mes si renuevas.`);
  }
  function lockPayment(locked:boolean) {
    busy=locked;
    checkoutButtons.forEach(button=>button.disabled=locked);
    codeInput.disabled=applyCode.disabled=removeCode.disabled=locked;
  }
  codeForm.onsubmit=async event=>{
    event.preventDefault();
    if(busy||disposed||discountBox.hidden||lastView!=='ready')return;
    const code=codeInput.value.trim();
    if(!code){codeFeedback('Escribe tu código de descuento.',true);return;}
    lockPayment(true); codeFeedback('Comprobando tu código…');
    try {
      const price=await api('discount',{code});
      if(disposed)return;
      if(!price.partner||typeof price.partner!=='string'||price.currency!=='PEN'||price.renewalCents!==regularPrice||!Number.isInteger(price.percentOff)
         ||price.percentOff<1||price.percentOff>99||price.amountCents!==regularPrice-Math.floor(regularPrice*price.percentOff/100))
        throw new Error('Tu precio cambió. Actualiza la página antes de pagar.');
      applied={code,amountCents:price.amountCents};codeInput.value='';
      updateOfferPrice(price.amountCents);showDiscount(price.renewalCents,price.percentOff,price.partner);
      removeCode.focus({preventScroll:true});
    } catch(error) {
      if(!disposed)codeFeedback(error instanceof Error && !(error instanceof TypeError) ? error.message : 'No pudimos comprobar el código. Vuelve a intentarlo.',true);
    } finally {lockPayment(false);}
  };
  removeCode.onclick=()=>{
    if(busy)return;
    resetDiscount();discountBox.hidden=false;codeDetails.open=true;
    updateOfferPrice(regularPrice);codeInput.focus();
  };
  codeInput.oninput=()=>codeFeedback('');
  /** Las reservas y el pago con tarjeta muestran el monto antes de abrir Flow. */
  async function checkout(origin:'offer'|'other'|'resume'='other',payment?:'card'|'qr'|'transfer'){
    const resume=origin==='resume',direct=origin==='offer'&&lastView==='ready'&&readyQr&&!reserve&&!payment;
    if(busy)return;
    if(origin==='offer'&&!discountBox.hidden&&!applied&&codeInput.value.trim()){
      codeDetails.open=true;codeFeedback('Aplica o borra el código antes de pagar.',true);codeInput.focus();return;
    }
    lockPayment(true);message(resume?'Abriendo tu pago…':'Comprobando tu precio…',false,true);
    surveyFor('payment');
    track('campus_plus_checkout_started',{plus_step:lastView});
    try{
      const discount=discountOrderId ? {discountOrderId} : applied ? {discountCode:applied.code,expectedCents:applied.amountCents} : {};
      const value=await api('checkout',{...discount,...(reserve?{reserve:true,program:reserve}:{}),...(payment?{payment}:{})});expiryTracked=false;if(disposed)return;
      quote=value.order;
      find('qa').hidden=!quote!.isTest;
      if(quote!.status==='payment_review'||quote!.status==='active'){quote=null;await load();return;}
      if(applied || discountOrderId){
        if(!quote!.discountPercent||quote!.currency!=='PEN'||(applied&&quote!.amountCents!==applied.amountCents)
            ||(discountOrderId&&quote!.id!==discountOrderId)){
          quote=null;throw new Error('El descuento no se aplicó. Actualiza la página antes de pagar.');
        }
        discountOrderId=quote!.id;applied=undefined;
      }
      if(quote!.paymentMethod==='flow'){
        const url=new URL(value.checkoutUrl);
        if(url.protocol!=='https:'||!(url.hostname==='flow.cl'||url.hostname.endsWith('.flow.cl')))throw Error('No pudimos abrir el pago de Flow.');
        find('qa').hidden=true;
        flowPrice(quote!);flowCopy(resume,quote!);flowLink.href=url.href;flowLink.hidden=false;flowResume.hidden=true;
        track('campus_plus_checkout_viewed',{offer:value.order.cohort,amount_cents:value.order.amountCents});
        const order=quote!;flowOrder=order;quote=null;pendingPayment=true;
        if(resume||(direct&&!order.startsAt&&!order.flowCard)){message('Abriendo Flow…');openFlow(url.href,resume?'resume':'checkout',order);}
        else{show('flow');message();find('flow-title').focus();}
        return;
      }
      form.reset();
      text('filename','Seleccionar comprobante');
      find('file-feedback').hidden=true;input.removeAttribute('aria-invalid');
      text('copy','Copiar número');
      text('offer',discountLabel(quote!)||(quote!.manualActivation?'TU MES GUARDADO':quote!.startsAt?'RESERVA CONFIRMADA':'CAMPUS PLUS'));
      text('payment-title',quote!.startsAt?'Tu pago de la reserva':'Tu pago de este mes');
      find('payment-manual').hidden=!hasSavedMonth(quote!);
      renderStart('payment-reservation',asProgram(quote!.program),quote!.startsAt);
      text('amount',money(quote!.amountCents,quote!.currency));text('pay-amount',money(quote!.amountCents,quote!.currency));text('renewal',`Después, ${money(quote!.renewalCents,quote!.currency)} al mes. Solo si decides renovar; sin cobros automáticos.`);
      text('expiry',`Precio reservado hasta las ${new Date(quote!.expiresAt).toLocaleTimeString('es-PE',{hour:'2-digit',minute:'2-digit'})}. Si vence antes de pagar, vuelve a comprobar tu precio.`);
      text('phone',value.phone);text('holder',value.holder);show('payment');message();
      track('campus_plus_checkout_viewed',{offer:quote!.cohort,amount_cents:quote!.amountCents});
      find('view="payment"')?.scrollIntoView?.({block:'start',behavior:'smooth'});
      find('payment-title').focus({preventScroll:true});
    }catch(error){failure(error);surveyFor(lastView);}finally{lockPayment(false);expired();}
  }
  flowLink.onclick=()=>{if(!flowLink.href||navigating)return;track('campus_plus_flow_opened',{flow_source:'link',...(flowOrder?{offer:flowOrder.cohort,amount_cents:flowOrder.amountCents}:{})});};
  let planPrice:number|undefined;
  /** Lo que cobraría el pago que ofrece la tarjeta Plus a quien está en Gratis. */
  let offerPrice:{cents:number;currency:PlusCurrency}|undefined;
  const changeDialog=find<HTMLDialogElement>('change-dialog');
  find<HTMLButtonElement>('change-free').onclick=()=>{changeDialog.showModal();};
  changeDialog.querySelectorAll<HTMLButtonElement>('[data-plus-change-close]').forEach(button=>{button.onclick=()=>changeDialog.close();});
  changeDialog.onclick=event=>{if(event.target===changeDialog)changeDialog.close();};
  /** One panel for the paid month: where it stands, when renewal opens and what was paid. */
  function renderSubscription(state:State,email:string|undefined){
    const panel=find('subscription');
    const history=state.orders.filter(order=>orderStatus[order.status]&&!order.isTest);
    const facts=find('sub-facts');
    const subscription=state.subscription&&!state.subscription.isTest?state.subscription:null;
    if(['guest','unavailable','university'].includes(lastView)){panel.hidden=true;find('history-panel').hidden=true;return;}
    const phase=subscription?(state.subscriptionState??phaseFromDate(subscription.activeUntil)):'none';
    // Plus por rol (cortesía o admin): el mes pagado no es lo que da el acceso, así que nunca «vence pronto» ni se renueva.
    const byRole=state.planByRole===true&&state.currentPlan==='plus';
    // Una sola tarjeta de plan para todas las cuentas: sin un mes que mostrar, dice de dónde sale el acceso.
    const reserved=state.reservation?.reserved&&state.reservation.startsAt?state.reservation:undefined;
    const accountOnly=lastView==='active'&&!savedCredit&&(phase==='none'||phase==='expired')&&(state.currentPlan==='plus'||Boolean(reserved));
    // Una prueba de QA ya vencida tampoco es el plan actual.
    const testUntil=state.subscription?.isTest&&phaseFromDate(state.subscription.activeUntil)!=='expired'?state.subscription.activeUntil:'';
    const accountRule=reserved?reservedCopy(reserved):testUntil?`Acceso de prueba hasta el ${date(testUntil)}. No se registró ningún pago.`:byRole?'Lo tienes por tu tipo de cuenta. No tienes que pagar nada.':'Tu cuenta tiene acceso a Campus Plus.';
    const badge=find('sub-badge');
    badge.textContent=accountOnly?(reserved?'Reservado':'Activo'):phase==='reserved'?(savedCredit?'Mes guardado':'Reservado'):phase==='expired'?'Plus vencido':phase==='expiring'&&!byRole?'Vence pronto':phase==='active'||phase==='expiring'?'Activo':'';badge.hidden=phase==='none'&&!accountOnly;
    badge.dataset.tone=accountOnly?'ok':phase==='expiring'&&!byRole?'soon':phase==='expired'||phase==='none'?'ended':'ok';
    text('sub-name',!accountOnly&&(phase==='expired'||phase==='none')?'Campus Free':'Campus Plus');
    text('sub-until-label',phase==='reserved'?'Tu mes guardado':byRole?'Mes pagado hasta':'Vigente hasta');
    text('sub-until',phase==='reserved'&&savedCredit?'Sin fecha de vencimiento':subscription?date(subscription.activeUntil):'Sin mes activo');
    text('sub-renewal',byRole?'No la necesitas':subscription&&Number.isFinite(subscription.renewalCents)?`${money(subscription.renewalCents,subscription.currency)} por 30 días`:'');
    const notice=`Te avisaremos${email?` a ${email}`:''} antes de que venza.`;
    facts.hidden=accountOnly||phase==='none'||phase==='expired';
    text('sub-rule',accountOnly?accountRule:phase==='reserved'?(savedCredit?'Tú eliges cuándo empiezan tus 30 días. No necesitas pagar otra vez.':state.reservation?.startsAt?reservedCopy(state.reservation):'Tu mes de verano todavía no empieza. No se renueva solo.'):byRole&&(phase==='active'||phase==='expiring')?'Tu acceso a Campus Plus viene de tu tipo de cuenta y no vence con este mes. No necesitas renovar y no te enviaremos avisos de vencimiento.'
      :phase==='active'?`No se renueva solo. ${state.renewableFrom?`Podrás renovar desde el ${date(state.renewableFrom)} y los días se suman a los que te quedan. `:''}${notice}`
      :phase==='expiring'&&manualActivation?(lastView==='pending'?'Tu renovación está en revisión.':`Ya puedes renovar. Al confirmar el pago tendrás una semana gratis y podrás activar tus 30 días cuando quieras. ${notice}`)
      :phase==='expiring'&&lastView==='pending'?`Tu renovación está en revisión; los 30 días se suman cuando la confirmemos. ${notice}`
      :phase==='expiring'?`Ya puedes renovar: los 30 días nuevos se suman a los que te quedan. Si no renuevas, vuelves a Campus Free. ${notice}`
      :phase==='expired'?`Tu Plus venció el ${date(subscription!.activeUntil)} y tu cuenta volvió a Campus Free.`:'Todavía no tienes un mes de Plus pagado.');
    find('sub-actions').hidden=state.currentPlan!=='plus'||(!subscription&&!accountOnly);
    // Planes a la vista. Nada se renueva solo: bajar es dejar que termine el mes.
    const paid=!byRole&&lastView!=='pending'&&(phase==='active'||phase==='expiring');
    const free=lastView==='ready'&&state.currentPlan!=='plus';
    // Quien ya pagó un mes (guardado o reservado) ve el mismo diseño que los demás.
    const planCards=Boolean(savedCredit)||lastView==='active'&&state.currentPlan==='plus';
    find('cards').hidden=!paid&&!free&&!planCards;
    find('card-plus').hidden=!paid&&!free&&!planCards;
    find('change-free').hidden=!paid&&!planCards;
    // Sin un mes pagado no hay fecha en la que pase a Gratis: el aviso no la promete.
    find('change-paid').hidden=!paid;
    find('change-account').hidden=paid||Boolean(savedCredit);
    find('change-saved').hidden=paid||!savedCredit;
    text('card-plus-current',state.currentPlan==='plus'?'✓ Plan actual':'✓ Ya pagado');
    // En Gratis, ese lugar lo ocupa el pago.
    find('card-plus-current').hidden=free;
    // Con los planes a la vista, el precio ya está en su tarjeta.
    const heading=root.querySelector<HTMLElement>('.app-page-heading [data-plus-price]');
    if(heading&&(paid||planCards||savedCredit))heading.hidden=true;
    find('card-free-current').hidden=!free;
    const currency=subscription?.currency??state.currency??'PEN';
    text('card-zero',money(0,currency));
    const monthly=subscription?.renewalCents??state.monthlyPriceCents??planPrice;
    find('card-price').hidden=!Number.isFinite(monthly);
    if(free&&offerPrice){find('card-price').hidden=false;text('card-amount',money(offerPrice.cents,offerPrice.currency));}
    else if(Number.isFinite(monthly))text('card-amount',money(monthly!,currency));
    if(subscription)text('change-until',date(subscription.activeUntil));
    const usage=surveySession?.usage,showUsage=state.currentPlan==='plus'&&usage?.period==='day'&&Number.isFinite(usage.remaining)&&usage.limit>0;
    find('usage').hidden=!showUsage;
    if(showUsage){
      text('usage-text',`${usage!.remaining} de ${usage!.limit} preguntas a Campito hoy`);
      const meter=find<HTMLMeterElement>('usage-meter');meter.max=usage!.limit;meter.value=usage!.remaining;
    }
    const list=find('sub-history');list.replaceChildren();
    for(const order of history){
      const item=document.createElement('li'),what=document.createElement('div'),amount=document.createElement('strong'),detail=document.createElement('span'),result=document.createElement('span');
      what.className='plus-history__what';
      amount.textContent=money(order.amountCents,order.currency);
      detail.textContent=[date(order.createdAt),discountLabel(order),order.flowCard?'Tarjeta':order.paymentMethod==='flow'?'QR de Flow':'Yape o Plin',order.status==='active'&&order.activeUntil?`cubre hasta el ${date(order.activeUntil)}`:''].filter(Boolean).join(' · ');
      result.className='plus-history__status';result.dataset.status=order.status;result.textContent=orderStatus[order.status];
      what.append(amount,detail);
      if(order.status==='rejected'&&order.note){const note=document.createElement('span');note.className='plus-history__note';note.textContent=`Motivo: ${order.note}`;what.append(note);}
      item.append(what,result);list.append(item);
    }
    find('sub-empty').hidden=history.length>0;
    find('history-panel').hidden=history.length===0;
    // Without a paid month the action panel already says what to do: no empty plan card.
    // Con Plus por rol, un mes vencido no se muestra: diría «volvió a Campus Free» a quien sigue en Plus.
    panel.hidden=!accountOnly&&(!subscription||(phase==='expired'&&state.currentPlan==='plus')||Boolean(savedCredit)&&phase==='reserved');
  }
  // Reintentar una lectura si se cortó la red. Nunca repetir una orden ni la activación de un mes.
  async function readWithRetry<T>(read:()=>Promise<T>):Promise<T>{
    try{return await read();}
    catch(error){
      if(!(error instanceof TypeError)||disposed||!navigator.onLine)throw error;
      await new Promise(resolve=>setTimeout(resolve,400));
      if(disposed)throw error;
      return read();
    }
  }
  async function load(quiet=false){
    if(!quiet)message('Comprobando tu cuenta…',false,true);
    try{
      const [session,config]=await Promise.all([readWithRetry(()=>getCampusSession(true)),readWithRetry(()=>api('config'))]);if(disposed)return;
      surveySession=session;find('saved').hidden=true;savedCredit=undefined;
      planPrice=config.monthlyPriceCents;
      manualActivation=config.manualActivation===true;reserve=manualActivation?null:openProgram(wanted,config);
      find('qa').hidden=true;
      currentOwner=session.authenticated?session.analyticsId??session.email??'account':'guest';
      readyQr=false;
      if(!session.authenticated){
        showPlusPrice(root,config,true);
        find('guest-trial').hidden=!(manualActivation&&config.trialDays===7);
        renderStart('guest-reservation',reserve,reserve?config.reservation?.programs?.[reserve]?.startsAt:null);
        pendingPayment=false;show('guest');message();return;
      }
      if(!config.ordersAvailable){show('unavailable');message('No pudimos comprobar los pagos de Plus. No realices un pago nuevo.',true);return;}
      if(wanted)try{history.replaceState(history.state,'',keepInUrl(wanted,location.href,sessionStorage));}catch{/* Sin almacenamiento sigue en memoria. */}
      const state:State=await readWithRetry(()=>api('state'));if(disposed)return;
      // La oferta es solo para la primera activación: el servidor dice cuánto costará la próxima orden de esta cuenta.
      const openPrice=state.orders.find(order=>order.status==='quoted'||order.status==='payment_review');
      resetDiscount();
      if(openPrice?.discountPercent)discountOrderId=openPrice.id;
      showPlusPrice(root,{...config,currency:state.currency??'PEN',firstMonthCents:state.firstMonthCents??config.firstMonthCents,monthlyPriceCents:state.monthlyPriceCents??config.monthlyPriceCents,...(openPrice?{currency:openPrice.currency??state.currency??'PEN',manualActivation:openPrice.manualActivation===true,monthlyPriceCents:openPrice.renewalCents}:{})});
      savedCredit=state.savedMonths?.[0]?.id;
      find('saved').hidden=!savedCredit;
      if(savedCredit){
        const trial=state.reservation?.trialActive&&state.reservation.trialEndsAt;
        // Una reserva con fecha también se puede adelantar; si no, empieza sola ese día.
        const startsAt=state.reservation?.startsAt;
        text('saved-line',startsAt?`Ya está pagado. Actívalo cuando quieras; si no, empieza solo el ${date(startsAt)}. Al activarlo ya no se puede devolver.`:'Ya está pagado y no vence. Actívalo cuando quieras.');
        find('use-trial').hidden=!trial;find('saved-trial').hidden=!trial;
        if(trial)text('saved-trial',`Tu semana gratis termina el ${date(trial)}. Si activas el mes ahora, conservas esos días.`);
      }
      if(state.blocked||state.unavailable){show('unavailable');message(state.blocked?'Tu cuenta requiere revisión. Contacta a soporte.':'No pudimos verificar tu plan. Vuelve a comprobarlo.',true);return;}
      text('account',`Cuenta: ${session.email??'tu cuenta Campus'}`);
      const pending=state.orders.find(order=>order.status==='payment_review');
      const pendingFlow=state.orders.find(order=>order.status==='quoted'&&order.paymentMethod==='flow');
      pendingPayment=Boolean(pending||pendingFlow);
      // Igual que el servidor: reserva quien no tiene un mes pagado por delante (vencido incluido). Con Plus vigente se renueva como siempre.
      if(state.subscription&&!state.subscription.isTest&&Date.parse(state.subscription.activeUntil)>Date.now())reserve=null;
      // Una orden abierta se retoma como se creó, aunque el enlace de la reserva se haya perdido (otra pestaña o equipo).
      const quoted=state.orders.find(order=>order.status==='quoted');
      if(quoted)manualActivation=quoted.manualActivation===true;
      if(quoted)reserve=asProgram(quoted.program);
      // Renewing is offered only from the active branch below; any other state starts without it.
      const transferAllowed = state.transferAvailable !== false && state.currency !== 'USD';
      const offerQr=!quoted&&transferAllowed&&state.savedMonthQrAvailable===true;
      find('renew').hidden=true;find('renew-qr').hidden=true;find('renew-card').hidden=true;
      if(!pendingFlow){flowLink.removeAttribute('href');flowLink.hidden=true;}
      if(pending){text('pending-copy',hasSavedMonth(pending)?'Recibimos tu comprobante. Al confirmar el abono tendrás la semana gratis y tu mes guardado; no hace falta pagar ni enviarlo otra vez.':pending.startsAt?'Recibimos tu comprobante. Al confirmar el abono tu reserva queda pagada y tu mes empieza en la fecha de inicio; no hace falta pagar ni enviarlo otra vez.':'Recibimos tu comprobante. Al confirmar el abono se activa tu Plus; no hace falta pagar ni enviarlo otra vez.');show('pending');message();track('campus_plus_status_viewed',{plus_status:'payment_review',is_test:pending.isTest===true});}
      else if(pendingFlow){
        flowPrice(pendingFlow);flowCopy(true,pendingFlow);flowResume.hidden=!flowLink.hidden;show('flow');message();
      }
      else if(savedCredit){show('active');message();}
      else if(state.reservation?.reserved&&state.reservation.startsAt){
        show('active');message();
        track('campus_plus_status_viewed',{plus_status:'active'});
      }
      else if(state.currentPlan==='plus'){
        // Plus por rol (cortesía o admin) puede convivir con un mes pagado ya vencido: ese mes no es el plan actual.
        const paidPhase=state.subscription?(state.subscriptionState??phaseFromDate(state.subscription.activeUntil)):'none';
        show('active');message();
        const canRenew = state.planByRole!==true&&state.enabled&&state.eligible&&Boolean(state.subscription)&&paidPhase==='expiring';
        find('renew').hidden=!canRenew||!transferAllowed;
        find('renew-qr').hidden=!canRenew||!offerQr;
        find('renew').classList.toggle('app-button--secondary',offerQr);
        text('renew',quoted?'Retomar instrucciones de pago':offerQr?'Transferir y subir comprobante':'Renovar 30 días');
        find('renew-card').hidden=!canRenew||!state.cardAvailable||Boolean(quoted);
        find('renew-card').classList.toggle('app-button--secondary',transferAllowed);
        track('campus_plus_status_viewed',{plus_status:'active'});
      }else if(!state.enabled){show('unavailable');message('La activación de Plus está pausada. No realices un pago nuevo.',true);}
      else if(!state.eligible){show('university');message();}
      else if(state.orders[0]?.status==='rejected'&&!retryDiscount){
        retryDiscount=Boolean(state.orders[0].discountPercent);
        show('rejected');text('rejection',state.orders[0].note);message();track('campus_plus_status_viewed',{plus_status:'rejected'});
      }else{
        const manualQuote=state.orders.some(order=>order.status==='quoted'&&!order.paymentMethod);
        const qr = Boolean(state.flowAvailable && !manualQuote && transferAllowed);readyQr=qr;
        const effectiveCurrency = openPrice?.currency ?? state.currency ?? 'PEN';
        const effectiveCents = openPrice?.amountCents ?? state.firstMonthCents ?? config.firstMonthCents ?? (effectiveCurrency==='USD'?500:1500);
        regularPrice=effectiveCents;
        discountBox.hidden=!discountOrderId&&(!state.discountAvailable||!!quoted||!!reserve||effectiveCurrency!=='PEN');
        if(openPrice?.discountPercent&&openPrice.discountPartner)showDiscount(openPrice.renewalCents,openPrice.discountPercent,openPrice.discountPartner);
        const headingPrice = root.querySelector<HTMLElement>('.app-page-heading [data-plus-price]');
        if (headingPrice) headingPrice.hidden = true;
        find('ready-copy').hidden = manualActivation || !qr || Boolean(reserve);
        const showTrial=quoted ? hasSavedMonth(quoted) : manualActivation&&config.trialDays===7;
        find('ready-trial').hidden=!showTrial;
        text('ready-trial',showTrial?'7 días gratis':'');
        find('manual-offer').hidden=!showTrial;
        find('ready-reservation').hidden = !reserve;
        if(reserve)text('reservation-copy',offerCopy(reserve,config));
        // The three steps are for a first payment; someone renewing already knows them.
        const offerCard=state.cardAvailable===true&&!quoted;
        find('manual-overview').hidden = !transferAllowed || Boolean(reserve) || qr || offerQr || offerCard || Boolean(state.subscription&&!state.subscription.isTest);
        const qrButton = find<HTMLButtonElement>('checkout-qr');
        const cardButton = find<HTMLButtonElement>('checkout-card');
        const manualButton = find<HTMLButtonElement>('checkout');
        const altWrap = find<HTMLElement>('alt-actions');
        const ctaStack = cardButton.closest<HTMLElement>('.plus-cta-stack') ?? altWrap.parentElement!;

        qrButton.hidden = !offerQr;

        const cardIsPrimary = offerCard && !offerQr;
        cardButton.hidden = !offerCard;
        cardButton.classList.toggle('plus-cta-primary', cardIsPrimary);
        cardButton.classList.toggle('app-button', cardIsPrimary);
        cardButton.classList.toggle('plus-alt-link', !cardIsPrimary);
        if (cardIsPrimary) {
          ctaStack.insertBefore(cardButton, altWrap);
        } else if (offerCard) {
          altWrap.insertBefore(cardButton, manualButton);
        }

        const showManual = transferAllowed || Boolean(quoted);
        const manualIsPrimary = showManual && !offerQr && !cardIsPrimary;
        manualButton.hidden = !showManual;
        manualButton.classList.toggle('plus-alt-link', !manualIsPrimary);
        manualButton.classList.toggle('app-button', manualIsPrimary);
        manualButton.classList.toggle('plus-cta-primary', manualIsPrimary);
        updateOfferPrice = cents => {
          const priceText=money(cents,effectiveCurrency);
          offerPrice={cents,currency:effectiveCurrency};
          text('card-amount',priceText);
          qrButton.textContent=`Pagar ${priceText} con Yape o Plin`;
          cardButton.textContent=cardIsPrimary ? `Pagar ${priceText} con tarjeta` : 'Tarjeta';
          manualButton.textContent=quoted ? 'Retomar instrucciones de pago'
            : manualIsPrimary ? `Pagar ${priceText} con Yape o Plin` : 'Subir comprobante';
        };
        updateOfferPrice(effectiveCents);
        const hasAlt = (offerCard && !cardIsPrimary) || (showManual && !manualIsPrimary);
        altWrap.hidden = !hasAlt;
        if (manualIsPrimary) {
          ctaStack.insertBefore(manualButton, altWrap);
        } else {
          altWrap.appendChild(manualButton);
        }
        show('ready');
        if (!transferAllowed && !offerCard && !quoted) {
          message('El pago con tarjeta en dólares aún no está disponible para tu cuenta.', true);
        } else {
          message();
        }
      }
      // The test notice describes the panel on screen, never a past test the student is not looking at.
      find('qa').hidden=!(lastView==='pending'&&pending?.isTest||lastView==='active'&&state.subscription?.isTest&&phaseFromDate(state.subscription.activeUntil)!=='expired'&&!state.orders.some(order=>order.status==='active'&&order.paymentMethod==='flow'));
      renderSubscription(state,session.email);
      // Con un mes corriendo a la vista, el guardado es el siguiente: no repite el título.
      text('saved-name',find('subscription').hidden?'Campus Plus':'Un mes más');
      find('sub-connect').classList.toggle('app-button--secondary',!find('renew').hidden);
    }catch(error){if(!disposed){show('unavailable');failure(error);}}
  }
  find<HTMLButtonElement>('checkout').onclick=()=>void checkout('offer',find('checkout-qr').hidden?undefined:'transfer');
  find<HTMLButtonElement>('renew').onclick=()=>void checkout('other',find('renew-qr').hidden?undefined:'transfer');
  find<HTMLButtonElement>('renew-qr').onclick=()=>void checkout('other','qr');
  find<HTMLButtonElement>('retry').onclick=()=>retryDiscount ? void load() : void checkout();
  find<HTMLButtonElement>('checkout-card').onclick=()=>void checkout('offer','card');
  find<HTMLButtonElement>('checkout-qr').onclick=()=>void checkout('offer','qr');
  find<HTMLButtonElement>('renew-card').onclick=()=>void checkout('other','card');
  flowResume.onclick=()=>void checkout('resume');
  // Al vencer una transferencia, vuelve a ofrecer los métodos disponibles antes de abrir otra orden.
  find<HTMLButtonElement>('requote').onclick=()=>{if(!busy){quote=null;void load();}};
  find<HTMLButtonElement>('start-month').onclick=async()=>{
    if(!savedCredit||busy)return;const button=find<HTMLButtonElement>('start-month');busy=true;button.disabled=true;
    try{await api('start-month',{creditId:savedCredit});await load();message('Tu mes de Plus ya está activo.');window.dispatchEvent(new Event('campus:session-invalidated'));}
    catch(error){failure(error);}
    finally{busy=false;button.disabled=false;}
  };
  root.querySelectorAll<HTMLButtonElement>('[data-plus-refresh]').forEach(button=>button.onclick=()=>void load());
  find<HTMLButtonElement>('copy').onclick=async()=>{try{await navigator.clipboard.writeText(find('phone').textContent??'');text('copy','Copiado');message('Número copiado. Abre Yape o Plin para realizar el pago.');track('campus_plus_payment_copied');}catch{message('Selecciona el número y cópialo desde tu dispositivo.',true);}};
  input.onchange=()=>{const error=uploadError(Array.from(input.files??[]),'receipt',5*1024*1024);message(error??'',Boolean(error));text('filename',error?'Selecciona otro comprobante':input.files?.[0]?.name??'Seleccionar comprobante');input.setAttribute('aria-invalid',String(Boolean(error)));text('file-feedback',error??'Comprobante listo. Confirma la revisión y envíalo.');find('file-feedback').dataset.error=String(Boolean(error));find('file-feedback').hidden=false;track('campus_plus_receipt_selected',{valid:!error});};
  form.onsubmit=async(event)=>{
    event.preventDefault();if(!quote||busy||expired())return;
    const error=uploadError(Array.from(input.files??[]),'receipt',5*1024*1024);if(error){message(error,true);return;}
    if(!(form.elements.namedItem('consent') as HTMLInputElement).checked){message('Confirma la revisión de tu comprobante.',true);return;}
    busy=true;expired();find<HTMLButtonElement>('submit').setAttribute('aria-busy','true');find<HTMLButtonElement>('submit').setAttribute('aria-label','Enviando comprobante…');find<HTMLElement>('submit-label').hidden=true;find<HTMLElement>('submit-skeleton').hidden=false;message('Enviando comprobante…',false,true);track('campus_plus_submit_started',{offer:quote.cohort,amount_cents:quote.amountCents});
    try{
      const file=input.files![0];const base64=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);});
      await api('orders',{quoteId:quote.id,consent:true,receipt:{name:file.name,base64}});if(disposed)return;form.reset();quote=null;await load();
    }catch(error){failure(error);}finally{busy=false;find<HTMLButtonElement>('submit').removeAttribute('aria-busy');find<HTMLButtonElement>('submit').removeAttribute('aria-label');find<HTMLElement>('submit-label').hidden=false;find<HTMLElement>('submit-skeleton').hidden=true;expired();}
  };
  timer=setInterval(()=>{if(quote)expired();if(pendingPayment&&!busy&&!navigating&&document.visibilityState==='visible'&&++poll%10===0)void load(true);},1000);
  const changed=(event:Event)=>{
    const session=(event as CustomEvent<CampusSession>).detail;
    const owner=session.authenticated?session.analyticsId??session.email??'account':'guest';
    if(currentOwner!==undefined&&owner!==currentOwner){
      survey.dispose();disposed=true;quote=null;form.reset();show('loading');message('Actualizando la cuenta…',false,true);location.reload();
    }
  };
  window.addEventListener('campus:session-updated',changed);
  // Volver con «Atrás» desde Flow restaura la página desde caché: se relee el estado para no quedar en «Abriendo Flow…».
  const restored=(event:PageTransitionEvent)=>{if(!event.persisted||disposed)return;navigating=false;if(pendingPayment){quote=null;void load(true);}};
  window.addEventListener('pageshow',restored);
  void load();
  cleanup=()=>{survey.dispose();disposed=true;if(timer)clearInterval(timer);if(surveyTimer)clearTimeout(surveyTimer);if(fallbackTimer)clearTimeout(fallbackTimer);window.removeEventListener('campus:session-updated',changed);window.removeEventListener('pageshow',restored);};
}
document.addEventListener('astro:page-load',mount);document.addEventListener('astro:before-swap',()=>{cleanup();activeRoot=undefined;});mount();
