import {getCampusSession, type CampusSession} from './campus-session';

/**
 * Lo mismo que hace el servidor (normalizePhone en campus-profes): nueve dígitos que empiezan en 9 son de Perú;
 * otro país va con "+". Devuelve el número listo para mostrar, o null si no se reconoce.
 */
export function previewPhone(raw:string){
  const text=raw.trim(),digits=text.replace(/[\s().-]/g,'').replace(/^\+/,'');
  if(!/^\d+$/.test(digits))return null;
  const phone=text.startsWith('+')?digits:/^9\d{8}$/.test(digits)?'51'+digits:/^519\d{8}$/.test(digits)?digits:'';
  if(!/^[1-9]\d{7,14}$/.test(phone)||phone==='51937751448')return null;
  return phone.startsWith('51')&&phone.length===11?`+51 ${phone.slice(2,5)} ${phone.slice(5,8)} ${phone.slice(8)}`:'+'+phone;
}

const sessionOwner=(s:CampusSession)=>s.authenticated ? s.analyticsId ?? s.email ?? 'account' : 'guest';
let activeRoot:HTMLElement|undefined;
let cleanup=()=>{};
function mount(){
  const candidate=document.querySelector<HTMLElement>('[data-whatsapp-reminders]');
  if(candidate===activeRoot)return;
  if(activeRoot)cleanup();
  if(!candidate)return;
  activeRoot=candidate;
  const root:HTMLElement=candidate;
  let disposed=false,busy=false,owner:string|undefined,readVersion=0;
  const find=<T extends HTMLElement=HTMLElement>(selector:string)=>root.querySelector<T>(selector)!;
  const summary=find('[data-wa-summary]'),toggle=find<HTMLInputElement>('[data-wa-enabled]'),form=find<HTMLFormElement>('[data-wa-pack]');
  async function api(path='',value?:unknown){
    // Con barra final: el sitio usa trailingSlash y sin ella cada consulta pasa por un 308.
    const r=await fetch('/api/app/whatsapp'+path+'/',{method:value===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',
      headers:value===undefined?{}:{'content-type':'application/json'},body:value===undefined?undefined:JSON.stringify(value),signal:AbortSignal.timeout(25000)});
    const result=await r.json();if(!r.ok)throw Error(result.error??'No pudimos comprobar tus avisos.');return result;
  }
  // El estado va en verde; un error, en rojo.
  const say=(text:string,error=false)=>{summary.textContent=text;if(error)summary.dataset.error='true';else delete summary.dataset.error;};
  let price = "";
  async function load(){
    const version=++readVersion;
    try{
      const session=await getCampusSession();if(disposed||version!==readVersion)return;
      owner=sessionOwner(session);
      if(!session.authenticated){clearPhoneForm();root.hidden=true;return;}
      const s=await api();if(disposed||version!==readVersion)return;
      root.dataset.state=!s.subscribed?'free':!s.available?'unavailable':!s.linked?'link':s.enabled?'on':'off';
      if(!s.subscribed||!s.available)clearPhoneForm();
      // En /app/plus/ una cuenta sin Plus vería solo el título: el plan ya lo anuncia y el botón está arriba.
      if(!s.subscribed&&location.pathname.startsWith('/app/plus')){root.hidden=true;return;}
      root.hidden=false;
      // Una sola acción por estado: Plus, correo mientras WhatsApp no está, vincular el número o encenderlo.
      find('[data-wa-upsell]').hidden=s.subscribed;
      find('[data-wa-unavailable]').hidden=!s.subscribed||s.available;
      find('[data-wa-intro]').hidden=s.subscribed&&(!s.available||s.linked);
      find('[data-wa-optin]').hidden=!s.available||!s.subscribed||!s.linked;
      // Una actualización de preferencias no debe borrar lo que se está escribiendo.
      if(!phoneDialog.open){
        if(s.available&&s.subscribed&&!s.linked)phoneForm.hidden=false;
        else if(!phoneForm.hidden)clearPhoneForm();
      }
      find('[data-wa-number]').hidden=!s.available||!s.subscribed||!s.linked||typeof s.phone!=='string';
      find('[data-wa-phone]').textContent=typeof s.phone==='string'&&/\d/.test(s.phone)?s.phone:'';
      find('[data-wa-label]').textContent=s.pack?'Resumen y alertas':'Resumen semanal';
      find('[data-wa-included]').hidden=!!s.pack;
      toggle.checked=s.enabled;toggle.disabled=false;
      find('[data-wa-pack-wrap]').hidden=!s.available||!s.paymentsAvailable||!s.subscribed||!s.linked||!s.enabled||s.pack;
      const until=new Date(s.resetsAt).toLocaleDateString('es-PE',{timeZone:'America/Lima',day:'numeric',month:'long'});
      // El interruptor ya dice si está activo: aquí solo se cuenta lo que queda del extra pagado.
      say(s.subscribed&&s.available&&s.linked&&s.enabled&&s.pack?`Te quedan ${s.remaining} de ${s.quota} alertas hasta el ${until}.`:'');
      price = 'S/' + ((s.packCents ?? 500) / 100).toLocaleString('es-PE');
      find('[data-wa-buy]').textContent = 'Comprar por ' + price;
      find('[data-wa-limit]').textContent = `Hasta ${s.packMessages ?? 20} este mes · Máximo una al día`;
    }catch(e){if(!disposed&&version===readVersion){
      if(owner&&owner!=='guest')root.hidden=false;
      say(e instanceof Error?e.message:'No pudimos comprobar tus avisos.',true);
      toggle.disabled=true;find('[data-wa-pack-wrap]').hidden=true;
    }}
  }
  toggle.onchange=async()=>{
    if(busy)return;busy=true;++readVersion;toggle.disabled=true;const enabled=toggle.checked;
    try{await api('/preferences',{enabled,...(enabled?{consent:true}:{})});if(!disposed)await load();}
    catch(e){if(!disposed){toggle.checked=!enabled;say(e instanceof Error?e.message:'No pudimos guardar tus preferencias.',true);}}
    finally{busy=false;if(!disposed)toggle.disabled=false;}
  };
  form.onsubmit=async event=>{
    event.preventDefault();if(busy||!form.reportValidity())return;busy=true;++readVersion;
    const button=form.querySelector<HTMLButtonElement>('button')!;button.disabled=true;say(`Preparando tu pago de ${price}…`);
    try{
      const result=await api('/checkout',{consent:true});if(disposed)return;
      const url=new URL(result.checkoutUrl);
      if(url.protocol!=='https:'||url.username||url.password||!(url.hostname==='flow.cl'||url.hostname.endsWith('.flow.cl')))throw Error('No pudimos abrir el pago.');
      location.assign(url.href);
    }catch(e){if(!disposed)say(e instanceof Error?e.message:'No pudimos abrir el pago.',true);}
    finally{busy=false;if(!disposed)button.disabled=false;}
  };
  // Número de WhatsApp: se escribe aquí, se confirma una vez ("¿Es +51 …?") y se guarda. Un error de tipeo
  // mandaría el resumen a un desconocido, por eso el paso de confirmación.
  const phoneForm=find<HTMLFormElement>('[data-wa-phone-form]'),phoneInput=find<HTMLInputElement>('[data-wa-phone-input]'),
    phoneSubmit=find<HTMLButtonElement>('[data-wa-phone-submit]'),phoneHint=find('[data-wa-phone-hint]'),phoneCancel=find<HTMLButtonElement>('[data-wa-phone-cancel]');
  const phoneDialog=find<HTMLDialogElement>('[data-wa-phone-dialog]'),changePhone=find<HTMLButtonElement>('[data-wa-change]');
  const hintText=phoneHint.textContent??'';
  let confirming:string|null=null;
  const hint=(text:string,error=false)=>{phoneHint.textContent=text;if(error){phoneHint.dataset.error='true';phoneInput.setAttribute('aria-invalid','true');}
    else{delete phoneHint.dataset.error;phoneInput.removeAttribute('aria-invalid');}};
  const resetPhone=()=>{confirming=null;phoneSubmit.textContent='Guardar';hint(hintText);};
  function clearPhoneForm(){
    if(phoneDialog.open){
      phoneDialog.close();
      phoneDialog.after(phoneForm);
      changePhone.focus({preventScroll:true});
    }
    phoneForm.hidden=true;
    phoneCancel.hidden=true;
    phoneInput.value='';
    resetPhone();
  }
  changePhone.onclick=()=>{
    if(busy||phoneDialog.open)return;
    phoneDialog.append(phoneForm);
    phoneForm.hidden=false;
    phoneCancel.hidden=false;
    phoneDialog.showModal();
    phoneInput.focus();
  };
  phoneCancel.onclick=()=>clearPhoneForm();
  phoneDialog.oncancel=event=>{
    event.preventDefault();
    if(!busy)clearPhoneForm();
  };
  phoneInput.oninput=()=>{if(confirming!==null||phoneHint.dataset.error)resetPhone();};
  phoneForm.onsubmit=async event=>{
    event.preventDefault();if(busy)return;
    const shown=previewPhone(phoneInput.value);
    if(!shown){hint('Revisa el número: 9 dígitos si es de Perú, o con + y el código de país si es de otro.',true);phoneInput.focus();return;}
    if(confirming!==shown){confirming=shown;phoneSubmit.textContent='Sí, es mi número';hint(`¿Es ${shown}? Ahí te llegarán tus avisos.`);return;}
    busy=true;++readVersion;
    phoneSubmit.disabled=phoneCancel.disabled=phoneInput.readOnly=true;
    phoneSubmit.textContent='Guardando…';
    try{await api('/phone',{phone:phoneInput.value});if(disposed)return;clearPhoneForm();await load();}
    catch(e){if(!disposed){resetPhone();hint(e instanceof Error?e.message:'No pudimos guardar tu número.',true);}}
    finally{busy=false;if(!disposed)phoneSubmit.disabled=phoneCancel.disabled=phoneInput.readOnly=false;}
  };
  // La sesión se vuelve a comprobar cada 15 s y al recuperar el foco. Solo cambia
  // de contexto al cambiar de cuenta, nunca al renovar la misma sesión.
  const changed=(event:Event)=>{
    const session=(event as CustomEvent<CampusSession>).detail;
    if(owner!==undefined&&owner!==sessionOwner(session)){
      root.hidden=true;
      find('[data-wa-number]').hidden=true;
      find('[data-wa-phone]').textContent='';
      find('[data-wa-optin]').hidden=true;
      cleanup();
      mount();
      return;
    }
    if(!busy)void load();
  };
  window.addEventListener('campus:session-updated',changed);
  cleanup=()=>{
    disposed=true;activeRoot=undefined;
    window.removeEventListener('campus:session-updated',changed);
    clearPhoneForm();
    phoneSubmit.disabled=phoneCancel.disabled=phoneInput.readOnly=false;
  };
  void load();
}
document.addEventListener('astro:page-load',mount);document.addEventListener('astro:before-swap',()=>cleanup());mount();
