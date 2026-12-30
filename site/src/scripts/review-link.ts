import { track } from './analytics';
import { rememberReviewFeedback } from './review-feedback-intent';
import { professorUniversity, PROFESSOR_UNIVERSITY_SLUGS, PROFESSOR_UNIVERSITIES } from '../lib/professor-universities.mjs';
import {readReviewSearchEntry} from './review-search-entry';
import {validReviewUniversityChoice,reviewUniversityMatches,reviewUniversitySearchMatches,reviewProfessorMatchesUniversity,type ReviewUniversityChoice} from './review-university-choice';
import {loadReviewRaffle,raffleConsent,raffleReviewComplete,type RaffleCampaign} from '../lib/review-raffle';

// Google precede el formulario. Los borradores se recuperan, pero solo un envío explícito los publica.

type Professor = { id: number; slug: string; name: string; universitySlug: string; university: string };
type Course = { id?: number; name: string; code?: string | null; linked: boolean };
type Draft = { professor: Professor | null; newProfessor: string | null; university: string | null; otherUniversity:ReviewUniversityChoice|null; course: Course | null;
  text: string; rating: string; courseQuery:string; term:string; raffleEntry:boolean; raffleRulesVersion:string|null; professorQuery?:string;professorDraft?:string|null;universityDraft?:string|null;pendingSubmit: boolean; savedAt: number };
const DRAFT_KEY = 'campus-review-link:v1';

import {validNewProfessorName} from './review-professor-name';
export {validNewProfessorName} from './review-professor-name';

function initReviewLink() {
  const root = document.querySelector<HTMLElement>('[data-review-link]');
  if (!root || root.dataset.bound) return;
  root.dataset.bound = 'true';
  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const form = $<HTMLFormElement>('[data-review-link-form]');
  const error = $('[data-review-error]');
  const submit = $<HTMLButtonElement>('[data-review-submit]');
  const text = $<HTMLTextAreaElement>('[data-review-text]');
  const rating = $<HTMLSelectElement>('[data-review-rating]');
  const term = $<HTMLInputElement>('[data-review-term]');
  const raffleBox = $<HTMLInputElement>('[data-raffle-consent]');
  const count = $('[data-review-count]');
  const uniPanel = $('[data-university-panel]');
  const done = $('[data-review-done]');
  const legal = $('[data-review-legal]');
  const auth = $('[data-review-auth]');
  const login = $<HTMLButtonElement>('[data-review-login]');
  const authStatus = $('[data-review-auth-status]');
  const professorDraft=$<HTMLInputElement>('[data-professor-create-input]');
  const universityDraft=$<HTMLInputElement>('[data-university-create-input]');
  let addingProfessor=false,addingUniversity=false;
  // Mientras se pide la universidad, el único botón es el del panel.
  const showUniversityPanel = (visible: boolean) => { uniPanel.hidden = !visible; submit.hidden = visible; legal.hidden = visible; };

  const explicitRaffleEntry = new URLSearchParams(location.search).get('raffle')==='resenas-2026';
  const raffleEntry = explicitRaffleEntry;
  const searchEntry = readReviewSearchEntry(location.search);
  // Dentro de la app puede llegar cualquier universidad por nombre, no solo las del catálogo público.
  const entry=new URLSearchParams(location.search);
  const named={name:(entry.get('uni')??'').trim(),...(Number(entry.get('uni_id'))>0?{id:Number(entry.get('uni_id'))}:{})};
  const initialUniversity=professorUniversity(searchEntry?.university)??(validReviewUniversityChoice(named)?named:null);
  const state: Draft = { professor: null, newProfessor: null, university: initialUniversity?'__other__':null, otherUniversity:initialUniversity, course: null, text: '', rating: '', courseQuery:'',term:'',raffleEntry,raffleRulesVersion:null,pendingSubmit: false, savedAt: 0 };
  let sending = false, started = false, authenticated = false;
  let reviewOwner: string | undefined;

  function showAuth(message = '') {
    reviewOwner = undefined;
    authenticated = false;form.hidden = true;auth.hidden = false;
    $('[data-review-heading]').textContent = 'Tu experiencia ayuda a elegir mejor.';
    $('[data-review-subtitle]').innerText = 'Entra gratis para escribir tu reseña.\nTu nombre no se publica.';
    renderRaffle();
    authStatus.textContent = message;authStatus.hidden = !message;
    login.disabled = false;login.setAttribute('aria-busy', 'false');
    $('[data-review-login-label]').textContent = 'Continuar con Google';
  }
  async function checkSession() {
    try {
      const response = await fetch('/api/app/session/', {credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000)});
      if(!response.ok)throw Error('session');
      const session = await response.json();
      if(session.authenticated !== true){showAuth();return;}
      reviewOwner = session.analyticsId;
      authenticated = true;auth.hidden = true;form.hidden = !done.hidden;
      $('[data-review-heading]').textContent = 'Reseña de tu profe';
      $('[data-review-subtitle]').innerText = 'De cualquier universidad.\nTu nombre no se publica.';
    } catch { showAuth('No pudimos comprobar tu sesión. Continúa con Google para entrar.'); }
  }
  login.addEventListener('click', () => {
    saveDraft();
    login.disabled = true;login.setAttribute('aria-busy', 'true');
    $('[data-review-login-label]').textContent = 'Abriendo Google…';
    track('campus_cta_clicked', {location:'review_gate',target:'auth'});
    // Avoid an extra review-page entry: Close after Google goes back to the referring landing.
    location.replace(`/api/app/auth/start?return=${encodeURIComponent('/profes/resena/')}`);
  });

  const showError = (message: string) => { error.textContent = message; error.hidden = false; error.scrollIntoView({ block: 'nearest' }); };
  const clearError = () => { error.hidden = true; };
  const universityOfState = () => state.professor?.universitySlug ?? (state.university==='__other__'?null:state.university);
  const startOnce = () => { if (!started) { started = true; track('campus_review_form_started'); } };

  function saveDraft() {
    state.text = text.value; state.rating = rating.value; state.term=term.value.trim();state.courseQuery=courseInput.value;
    state.professorDraft=addingProfessor?professorDraft.value:null;state.universityDraft=addingUniversity?universityDraft.value:null;
    state.professorQuery=profInput.value;
    state.pendingSubmit = false; state.savedAt = Date.now();
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(state)); } catch { /* sin almacenamiento el formulario sigue funcionando */ }
  }
  function readDraft(): Draft | null {
    try { const raw = sessionStorage.getItem(DRAFT_KEY); return raw ? JSON.parse(raw) as Draft : null; } catch { return null; }
  }
  const forgetDraft = () => { try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* nada que borrar */ } };

  // The raffle is an explicit choice. A failed check never silently removes consent or promises a ticket.
  let campaign:RaffleCampaign|null=null,campaignRequest:Promise<RaffleCampaign>|null=null,campaignFailed=false;
  function renderRaffle(){
    const selected=Boolean(state.raffleRulesVersion),available=Boolean(campaign?.active&&campaign.rounds.some(r=>r.accepting));
    const showCampaign=state.raffleEntry&&(!campaign||available||selected);
    $('[data-review-raffle]').hidden=!showCampaign;
    $('[data-review-auth-raffle]').hidden=!showCampaign;
    raffleBox.checked=selected;raffleBox.disabled=!selected&&!available;
    $('[data-raffle-fields]').hidden=!selected;
    $('[data-course-optional]').hidden=selected;$('[data-term-optional]').hidden=selected;
    courseInput.required=selected;term.required=selected;text.minLength=selected?40:10;
    $('[data-raffle-status]').textContent=campaignFailed?'No pudimos comprobar el sorteo. Reintenta o desmarca la casilla para enviar solo tu reseña.':!campaign?'Comprobando el sorteo…':available?'Una reseña nueva, válida y distinta suma una oportunidad. Las críticas también cuentan.':'El sorteo no está abierto. Puedes enviar tu reseña sin participar.';
    $('[data-raffle-retry]').hidden=!campaignFailed;
  }
  function fetchCampaign():Promise<RaffleCampaign>{
    if(campaignRequest)return campaignRequest;
    campaignRequest=loadReviewRaffle().then(data=>{campaign=data;campaignFailed=false;renderRaffle();return data;}).catch(error=>{campaign=null;campaignFailed=true;renderRaffle();throw error;}).finally(()=>{campaignRequest=null;});
    return campaignRequest;
  }
  raffleBox.addEventListener('change',()=>{
    state.raffleRulesVersion=raffleBox.checked&&campaign?campaign.rulesVersion:null;
    clearError();renderRaffle();saveDraft();
  });
  $('[data-raffle-retry]').addEventListener('click',()=>{void fetchCampaign().then(clearError).catch(()=>{});});
  term.addEventListener('input',()=>saveDraft());

  // ---- Autocompletado accesible: input + listbox, flechas, Enter y Escape.
  type Option = { label: string; hint?: string; kind?: 'add' | 'note'; pick?: () => void };
  function combobox(input: HTMLInputElement, list: HTMLUListElement, load: (query: string) => Promise<Option[]>, minChars: number) {
    let options: Option[] = [], active = -1, seq = 0, timer: number | undefined;
    const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; };
    const render = () => {
      list.replaceChildren(...options.map((option, i) => {
        const li = document.createElement('li');
        li.id = `${list.id}-${i}`; li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', String(i === active));
        if (option.kind) li.className = option.kind === 'add' ? 'resena__add' : 'resena__note';
        li.textContent = option.label;
        if (option.hint) { const small = document.createElement('small'); small.textContent = option.hint; li.append(small); }
        li.addEventListener('mousedown', event => { event.preventDefault(); choose(i); });
        return li;
      }));
      list.hidden = options.length === 0;
      input.setAttribute('aria-expanded', String(!list.hidden));
      if (active >= 0) input.setAttribute('aria-activedescendant', `${list.id}-${active}`); else input.removeAttribute('aria-activedescendant');
    };
    const choose = (i: number) => { const option = options[i]; if (!option?.pick) return; close(); option.pick(); };
    const refresh = async () => {
      const query = input.value.trim(), mine = ++seq;
      if (query.length < minChars) { if (minChars > 0) { options = []; render(); return; } }
      try {
        const next = await load(query);
        if (mine !== seq) return;
        options = next; active = -1; render();
      } catch { if (mine === seq) { options = [{ label: 'No pudimos buscar. Revisa tu conexión.', kind: 'note' }]; render(); } }
    };
    input.addEventListener('input', () => { startOnce(); window.clearTimeout(timer); timer = window.setTimeout(refresh, 180); });
    input.addEventListener('focus', () => { if (input.value.trim().length >= minChars) void refresh(); });
    input.addEventListener('blur', () => {
      // A delayed search must not reopen above the next field after the student moves on.
      seq++;window.clearTimeout(timer);
      window.setTimeout(()=>{if(document.activeElement!==input)close();},120);
    });
    input.addEventListener('keydown', event => {
      const pickable = options.map((o, i) => o.pick ? i : -1).filter(i => i >= 0);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (list.hidden) { void refresh(); return; }
        const at = pickable.indexOf(active);
        active = pickable[(at + (event.key === 'ArrowDown' ? 1 : pickable.length - 1)) % pickable.length] ?? -1;
        render();
      } else if (event.key === 'Enter' && !list.hidden && active >= 0) { event.preventDefault(); choose(active); }
      else if (event.key === 'Escape') close();
    });
    return { close:()=>{seq++;window.clearTimeout(timer);close();}, refresh };
  }

  const getJSON = async (url: string) => {
    const response = await fetch(url, { credentials: 'same-origin', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('search');
    return response.json();
  };

  // ---- Profe
  const profInput = $<HTMLInputElement>('[data-professor-input]');
  const profCombo = $('[data-professor-combo]'), profChip = $('[data-professor-chip]');
  const otherUniInput=$<HTMLInputElement>('[data-university-input]');
  function renderOtherUniversity(){
    $('[data-university-chip]').hidden=!state.otherUniversity;
    $('[data-university-combo]').hidden=Boolean(state.otherUniversity)||addingUniversity;
    $('[data-university-hint]').hidden=Boolean(state.otherUniversity)||addingUniversity;
    $('[data-university-create-panel]').hidden=Boolean(state.otherUniversity)||!addingUniversity;
    const label=$<HTMLLabelElement>('[data-university-label]');label.htmlFor=addingUniversity?'resena-universidad-nueva':'resena-universidad';label.textContent=addingUniversity?'Nombre completo de tu universidad':'Universidad';
    $('[data-university-chip-text]').textContent=state.otherUniversity?.name??'';
  }
  function setOtherUniversity(choice:ReviewUniversityChoice|null){
    addingUniversity=false;
    const previous=state.otherUniversity;
    const changed=!state.otherUniversity||!choice||!reviewUniversityMatches(state.otherUniversity,choice);
    state.otherUniversity=choice;state.university=choice?'__other__':null;
    // A legacy draft may already name a new professor before its first university choice.
    // Only changing an existing university invalidates that professor selection.
    if(changed&&previous){state.professor=null;state.newProfessor=null;addingProfessor=false;profInput.value='';professorCombo.close();if(state.course?.linked)setCourse(null);}
    showUniversityPanel(false);clearError();renderProfessor();saveDraft();
    if(choice){if(state.professor||state.newProfessor)text.focus();else(addingProfessor?professorDraft:profInput).focus();}else otherUniInput.focus();
  }
  let universityChoices:ReviewUniversityChoice[]|null=null;
  const universityCombo=combobox(otherUniInput,$<HTMLUListElement>('[data-university-list]'),async query=>{
    const typed=query.replace(/\s+/g,' ').trim();
    let failed=false;
    try{universityChoices??=(await getJSON('/api/app/universities/')).universities.filter(validReviewUniversityChoice);}catch{failed=true;}
    const found=(universityChoices??[]).filter(u=>reviewUniversitySearchMatches(u,typed)).slice(0,8);
    const options:Option[]=found.map(u=>({label:u.name,hint:u.shortName??undefined,pick:()=>setOtherUniversity(u)}));
    if(failed)options.push({label:'No pudimos cargar la lista. Puedes escribir el nombre completo.',kind:'note'});
    if(validReviewUniversityChoice({name:typed})&&!found.some(u=>reviewUniversitySearchMatches(u,typed,true)))
      options.push({label:`Usar «${typed}»`,kind:'add',pick:()=>setOtherUniversity({name:typed})});
    return options;
  },2);
  $('[data-university-clear]').addEventListener('click',()=>{otherUniInput.value='';setOtherUniversity(null);});
  function renderProfessor() {
    const chosen = state.professor ? `${state.professor.name} · ${state.professor.university}` : state.newProfessor ?? '';
    profChip.hidden = !chosen; profCombo.hidden = Boolean(chosen)||addingProfessor;
    $('[data-professor-create-entry]').hidden=Boolean(chosen)||addingProfessor;
    $('[data-professor-create-panel]').hidden=Boolean(chosen)||!addingProfessor;
    const label=$<HTMLLabelElement>('[data-professor-label]');label.htmlFor=addingProfessor?'resena-profe-nuevo':'resena-profe';label.textContent=addingProfessor?'Nombre completo del profe':'¿Quién fue tu profe?';
    $('[data-professor-chip-text]').textContent = chosen;
    profInput.disabled=!state.otherUniversity;
    profInput.placeholder=state.otherUniversity?'Nombre o apellido':'Primero elige tu universidad';
    $<HTMLButtonElement>('[data-professor-create]').disabled=!state.otherUniversity;
    $('[data-professor-university-hint]').hidden=Boolean(state.otherUniversity);
    renderOtherUniversity();
  }
  function setProfessor(professor: Professor | null, newName: string | null = null) {
    if(professor&&!reviewProfessorMatchesUniversity(professor,state.otherUniversity)){showError('Elige un profesor de tu universidad.');return;}
    addingProfessor=false;addingUniversity=false;
    const changed = professor?.id !== state.professor?.id || newName !== state.newProfessor;
    state.professor = professor; state.newProfessor = newName;
    if (changed&&state.course?.linked) setCourse(null);
    showUniversityPanel(false); clearError(); renderProfessor(); saveDraft();
    if (professor || newName) text.focus();
  }
  const professorCombo = combobox(profInput, $<HTMLUListElement>('[data-professor-list]'), async query => {
    if(!state.otherUniversity)return[{label:'Elige primero tu universidad.',kind:'note'}];
    const university=PROFESSOR_UNIVERSITIES.find(item=>reviewProfessorMatchesUniversity({universitySlug:item.slug},state.otherUniversity));
    const data=university?await getJSON(`/api/app/profes/review-search/?${new URLSearchParams({q:query,university:university.slug})}`):{professors:[]};
    const found: Professor[] = Array.isArray(data.professors) ? data.professors.filter((p:Professor)=>reviewProfessorMatchesUniversity(p,state.otherUniversity)) : [];
    const typed = query.replace(/\s+/g, ' ').trim();
    const options: Option[] = found.map(p => ({ label: p.name, hint: p.university, pick: () => setProfessor(p) }));
    // Solo se ofrece agregar un nombre con apellido: el servidor exige dos palabras.
    // Mayúscula inicial como la guarda el servidor («rosa quispe» → «Rosa Quispe»).
    const titled = typed.toLocaleLowerCase('es').replace(/(^|[\s'-])(\p{L})/gu, (_, sep: string, letter: string) => sep + letter.toLocaleUpperCase('es'));
    if (validNewProfessorName(typed)) options.push({ label: `Agregar «${titled}» como profe nuevo`, kind: 'add', pick: () => setProfessor(null, titled) });
    else if (!found.length) options.push({ label: 'No lo encontramos. Escribe nombre y apellido, solo con letras, para agregarlo.', kind: 'note' });
    return options;
  }, 2);
  $('[data-professor-clear]').addEventListener('click', () => { setProfessor(null, null); profInput.value = ''; profInput.focus(); });

  // Visible alternatives to autocomplete. They prepare the same draft; nothing is registered until submission.
  const titledProfessor=(name:string)=>name.toLocaleLowerCase('es').replace(/(^|[\s'-])(\p{L})/gu,(_,sep:string,letter:string)=>sep+letter.toLocaleUpperCase('es'));
  function inlineError(input:HTMLInputElement,selector:string,message:string){
    const note=$(selector);note.textContent=message;note.hidden=false;input.setAttribute('aria-invalid','true');input.focus();
  }
  function useProfessorDraft():boolean{
    const name=professorDraft.value.normalize('NFC').replace(/\s+/g,' ').trim();
    if(!validNewProfessorName(name)){inlineError(professorDraft,'[data-professor-create-error]','Escribe el nombre y el apellido del profe, solo con letras.');return false;}
    setProfessor(null,titledProfessor(name));return true;
  }
  function useUniversityDraft():boolean{
    const choice={name:universityDraft.value.normalize('NFC').replace(/\s+/g,' ').trim()};
    if(!validReviewUniversityChoice(choice)){inlineError(universityDraft,'[data-university-create-error]','Revisa el nombre de tu universidad. No incluyas correos ni enlaces.');return false;}
    setOtherUniversity(choice);return true;
  }
  function backToProfessorSearch(){addingProfessor=false;profInput.value=professorDraft.value;professorCombo.close();renderProfessor();saveDraft();profInput.focus();}
  function backToUniversitySearch(){addingUniversity=false;otherUniInput.value=universityDraft.value;universityCombo.close();renderOtherUniversity();saveDraft();otherUniInput.focus();}
  $('[data-professor-create]').addEventListener('click',()=>{
    addingProfessor=true;professorDraft.value=profInput.value;professorDraft.removeAttribute('aria-invalid');$('[data-professor-create-error]').hidden=true;
    clearError();renderProfessor();saveDraft();professorDraft.focus();
  });
  $('[data-university-create]').addEventListener('click',()=>{
    addingUniversity=true;universityDraft.value=otherUniInput.value;universityDraft.removeAttribute('aria-invalid');$('[data-university-create-error]').hidden=true;
    clearError();renderOtherUniversity();saveDraft();universityDraft.focus();
  });
  $('[data-professor-create-confirm]').addEventListener('click',()=>useProfessorDraft());
  $('[data-university-create-confirm]').addEventListener('click',()=>useUniversityDraft());
  $('[data-professor-create-cancel]').addEventListener('click',backToProfessorSearch);
  $('[data-university-create-cancel]').addEventListener('click',backToUniversitySearch);
  for(const [input,selector,use,back] of [
    [professorDraft,'[data-professor-create-error]',useProfessorDraft,backToProfessorSearch],
    [universityDraft,'[data-university-create-error]',useUniversityDraft,backToUniversitySearch],
  ] as const){
    input.addEventListener('input',()=>{input.removeAttribute('aria-invalid');$(selector).hidden=true;saveDraft();});
    input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();use();}else if(event.key==='Escape'){event.preventDefault();back();}});
  }

  // ---- Curso
  const courseInput = $<HTMLInputElement>('[data-course-input]');
  const courseCombo = $('[data-course-combo]'), courseChip = $('[data-course-chip]');
  function setCourse(course: Course | null) {
    state.course = course;
    courseChip.hidden = !course; courseCombo.hidden = Boolean(course);
    $('[data-course-chip-text]').textContent = course ? [course.code, course.name].filter(Boolean).join(' · ') : '';
    if (!course) courseInput.value = '';
    saveDraft();
  }
  // A typed course is enough: choosing an autocomplete suggestion is optional.
  function selectedCourse():Course|null{
    if(state.course)return state.course;
    const name=courseInput.value.replace(/\s+/g,' ').trim();
    return name.length>=2&&name.length<=120?{name,linked:false}:null;
  }
  courseInput.addEventListener('input',()=>saveDraft());
  combobox(courseInput, $<HTMLUListElement>('[data-course-list]'), async query => {
    if(state.newProfessor&&state.university==='__other__'){
      if(!state.otherUniversity)return[{label:'Elige primero tu universidad.',kind:'note'}];
      const name=query.replace(/\s+/g,' ').trim();
      return name.length>=2?[{label:`Agregar «${name}»`,kind:'add',pick:()=>setCourse({name,linked:false})}]:[{label:'Escribe el nombre del curso para agregarlo.',kind:'note'}];
    }
    const university = universityOfState();
    const params = new URLSearchParams({ q: query });
    if (state.professor) params.set('professorId', String(state.professor.id));
    else if (university) params.set('university', university);
    else return [{ label: 'Elige primero a tu profe.', kind: 'note' }];
    if (!state.professor && query.length < 2) return [];
    const data = await getJSON(`/api/app/profes/review-search-courses/?${params}`);
    const found: Course[] = Array.isArray(data.courses) ? data.courses : [];
    const options: Option[] = found.map(c => ({ label: c.name, hint: c.code ?? undefined, pick: () => setCourse(c) }));
    const typed = query.replace(/\s+/g, ' ').trim();
    if (typed.length >= 2 && !found.some(c => c.name.toLowerCase() === typed.toLowerCase()))
      options.push({ label: `Agregar «${typed}»`, kind: 'add', pick: () => setCourse({ name: typed, linked: false }) });
    if (state.professor && found.some(c => c.linked) && !query) options.unshift({ label: 'Cursos de este profe', kind: 'note' });
    return options;
  }, 0);
  $('[data-course-clear]').addEventListener('click', () => { setCourse(null); courseInput.focus(); });

  // ---- Texto y nota
  const syncCount = () => { count.textContent = String(text.value.length); };
  text.addEventListener('input', () => { startOnce(); syncCount(); saveDraft(); });
  rating.addEventListener('change', () => saveDraft());

  // ---- Envío
  function payload() {
    const university = universityOfState();
    const chosenRating = rating.value;
    const course = selectedCourse();
    return {
      ...(state.professor ? { professorId: state.professor.id } : { newProfessorName: state.newProfessor }),
      ...(university ? { universitySlug: university } : {}),
      text: text.value.trim(),
      ...(course?.linked && course.id && state.professor ? { courseId: course.id } : course ? { courseName: [course.code, course.name].filter(Boolean).join(' ').slice(0, 120) } : {}),
      ...(chosenRating ? { rating: Number(chosenRating) } : {}),
      ...(term.value.trim()?{term:term.value.trim()}:{}),
      ...(state.raffleRulesVersion&&campaign?{raffle:raffleConsent(campaign)}:{}),
    };
  }
  function validate(): string | null {
    if(!validReviewUniversityChoice(state.otherUniversity)){otherUniInput.focus();return 'Elige tu universidad o agrégala.';}
    if (!state.professor && !state.newProfessor) return 'Elige a tu profe de la lista o agrégalo.';
    if (state.newProfessor && !validNewProfessorName(state.newProfessor)) return 'Escribe el nombre y el apellido del profe, solo con letras.';
    if (state.newProfessor && !state.university) return 'Elige la universidad de tu profe.';
    if (state.newProfessor && state.university==='__other__' && !validReviewUniversityChoice(state.otherUniversity))return 'Busca tu universidad o escribe su nombre completo y elígela.';
    const value = text.value.trim();
    if (value.length < 10) return 'Cuenta un poco más: al menos 10 caracteres.';
    if (/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(value) || /(?:\+?51)?\s*9(?:[\s-]*\d){8}\b/.test(value)) return 'Quita correos y teléfonos del texto antes de enviarlo.';
    if(state.raffleRulesVersion&&!selectedCourse()){courseInput.focus();return 'Escribe el curso que llevaste para participar.';}
    if((state.raffleRulesVersion||term.value.trim())&&!/^20\d{2}-[0123]$/.test(term.value.trim())){term.focus();return 'Escribe el ciclo en este formato: 2026-2.';}
    if(state.raffleRulesVersion&&!raffleReviewComplete(value,Boolean(selectedCourse()),term.value.trim())){text.focus();return 'Cuenta un poco más para participar: al menos 40 caracteres.';}
    return null;
  }
  function busy(on: boolean, button = submit) { sending = on; button.toggleAttribute('disabled', on); button.setAttribute('aria-busy', String(on)); }

  async function ensureReviewUniversity():Promise<boolean>{
    const selected=state.otherUniversity!;
    let choice=selected;
    const response=await fetch('/api/app/session/',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error('No pudimos comprobar tu cuenta. Inténtalo de nuevo.');
    const profile=await response.json();
    if(!profile.authenticated){saveDraft();showAuth('Tu sesión terminó. Tu borrador está guardado. Vuelve a entrar para revisarlo y enviarlo.');return false;}
    // Los enlaces y borradores antiguos traen el nombre sin ID. Para un profe del catálogo
    // confirmar por nombre crearía una universidad manual y el servidor rechazaría la reseña.
    if(state.otherUniversity!==selected)return false;
    if(profile.universityConfirmed && reviewUniversityMatches(choice,profile.university)
      && (!state.professor || profile.university?.id))return true;
    if(state.professor && !choice.id){
      universityChoices??=(await getJSON('/api/app/universities/')).universities.filter(validReviewUniversityChoice);
      const registered=universityChoices?.find(u=>u.id&&reviewUniversityMatches(choice,u));
      if(!registered){showError('No encontramos esa universidad en el catálogo. Vuelve a elegirla antes de enviar tu reseña.');return false;}
      choice=registered;
    }
    if(state.otherUniversity!==selected)return false;
    saveDraft();
    const mismatch=profile.universityConfirmed&&profile.university?.name;
    $('[data-university-text]').textContent=mismatch?`Tu cuenta dice ${profile.university.shortName??profile.university.name}. Este profe es de ${choice.name}.`:`¿Estudias en ${choice.name}?`;
    $('[data-university-note]').hidden=!mismatch;
    const button=$<HTMLButtonElement>('[data-university-confirm]');button.textContent=mismatch?`Cambiar a ${choice.name} y seguir`:`Sí, estudio en ${choice.name}`;
    button.onclick=async()=>{
      if(sending||state.otherUniversity!==selected)return;busy(true,button);clearError();
      try{
        const result=await fetch('/api/app/university/',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(choice.id?{universityId:choice.id}:{universityName:choice.name}),signal:AbortSignal.timeout(10000)});
        const body=await result.json().catch(()=>({}));
        if(!result.ok||!validReviewUniversityChoice(body.university)){showError(body.error??'No pudimos confirmar tu universidad. Inténtalo de nuevo.');return;}
        if(state.otherUniversity!==selected)return;
        state.otherUniversity=body.university;renderOtherUniversity();saveDraft();showUniversityPanel(false);
      }catch{showError('No pudimos confirmar tu universidad. Revisa tu conexión.');return;}
      finally{busy(false,button);}
      await send();
    };
    showUniversityPanel(true);uniPanel.scrollIntoView({block:'center'});button.focus();return false;
  }

  function askUniversity(body: any) {
    const target = body.university as { id: number; slug: string; shortName: string } | undefined;
    if (!target?.id) { showError(body.error ?? 'Elige tu universidad en Mi perfil para dejar una reseña.'); return; }
    const mismatch = body.code === 'UNIVERSITY_MISMATCH';
    $('[data-university-text]').textContent = mismatch ? `Tu cuenta dice ${body.profileUniversity}. Este profe es de ${target.shortName}.` : `¿Estudias en ${target.shortName}?`;
    const button = $<HTMLButtonElement>('[data-university-confirm]');
    button.textContent = mismatch ? `Cambiar a ${target.shortName} y seguir` : `Sí, estudio en ${target.shortName}`;
    $('[data-university-note]').hidden = !mismatch;
    showUniversityPanel(true);
    button.onclick = async () => {
      if (sending) return;
      busy(true, button); clearError();
      try {
        const response = await fetch('/api/app/university/', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ universityId: target.id }), signal: AbortSignal.timeout(10000) });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) { showError(result.error ?? 'No pudimos guardar tu universidad. Inténtalo de nuevo.'); return; }
        showUniversityPanel(false);
      } catch { showError('No pudimos guardar tu universidad. Revisa tu conexión.'); return; }
      finally { busy(false, button); }
      await send();
    };
    uniPanel.scrollIntoView({ block: 'center' }); button.focus();
  }

  async function send() {
    if (sending) return;
    if (!authenticated) { showAuth();return; }
    if(addingProfessor&&!useProfessorDraft())return;
    if(addingUniversity&&!useUniversityDraft())return;
    const problem = validate();
    if (problem) { showError(problem); return; }
    clearError(); showUniversityPanel(false); busy(true); saveDraft();
    try {
      if(state.raffleRulesVersion){
        try{await fetchCampaign();}catch{saveDraft();showError('No pudimos comprobar el sorteo. Reintenta o desmarca la casilla para enviar solo tu reseña.');return;}
        if(!campaign?.active||!campaign.rounds.some(r=>r.accepting)){saveDraft();showError('El sorteo no está abierto. Desmarca la casilla si quieres enviar solo tu reseña.');return;}
        if(state.raffleRulesVersion!==campaign.rulesVersion){saveDraft();showError('Las bases cambiaron. Desmarca y vuelve a marcar la casilla después de leerlas.');return;}
      }
      if(!await ensureReviewUniversity())return;
      const response = await fetch('/api/app/profes/reviews/', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload()), signal: AbortSignal.timeout(15000) });
      const body = await response.json().catch(() => ({}));
      if (response.status === 401) {
        saveDraft();showAuth('Tu sesión terminó. Tu borrador está guardado. Vuelve a entrar para revisarlo y enviarlo.');
        auth.scrollIntoView({block:'start'});login.focus();
        return;
      }
      saveDraft();
      if (response.status === 409 && (body.code === 'UNIVERSITY_REQUIRED' || body.code === 'UNIVERSITY_MISMATCH')) { askUniversity(body); return; }
      if (!response.ok) { track('campus_review_failed'); showError(body.error ?? 'No pudimos enviar tu reseña. Inténtalo de nuevo.'); return; }
      track('campus_review_received');
      showDone(body);
    } catch (cause) {
      saveDraft();
      track('campus_review_failed');
      showError(cause instanceof Error && cause.name === 'TimeoutError' ? 'No pudimos confirmar el envío. Espera un momento antes de volver a enviar.' : 'No pudimos enviar tu reseña. Revisa tu conexión.');
    } finally { busy(false); }
  }

  function showDone(body: any) {
    const professor = state.professor;
    forgetDraft();
    form.hidden = true; done.hidden = false;
    $('[data-done-title]').textContent = body.professorPending ? 'Reseña guardada' : body.heldForModeration ? 'Reseña recibida' : 'Reseña enviada';
    $('[data-done-message]').textContent = body.message ?? 'Gracias por contarlo.';
    const receipt=$('[data-raffle-receipt]'),raffleLink=$<HTMLAnchorElement>('[data-done-raffle]');
    receipt.hidden=!state.raffleRulesVersion;raffleLink.hidden=!state.raffleRulesVersion;
    const publicCode=typeof body.raffle?.code==='string'&&/^[A-Z0-9-]{2,40}$/i.test(body.raffle.code)?body.raffle.code:null;
    receipt.textContent=state.raffleRulesVersion?(body.raffle?.message??'Tu reseña llegó, pero aún no confirmamos tu participación. Revisa Mis participaciones.')+(publicCode?` Tu código: ${publicCode}.`:''):'';
    const profileLink = $<HTMLAnchorElement>('[data-done-profile]');
    const university = professor ? professorUniversity(professor.universitySlug) : null;
    profileLink.hidden = Boolean(state.raffleRulesVersion) || !professor || !university || body.professorPending;
    if (professor && university) profileLink.href = `/profes/${university.slug}/${professor.slug}/`;
    $('[data-done-title]').focus();
  }
  $('[data-review-another]').addEventListener('click', () => {
    addingProfessor=false;addingUniversity=false;professorDraft.value='';universityDraft.value='';
    Object.assign(state, { professor: null, newProfessor: null, course: null, text: '', rating: '',courseQuery:'',raffleRulesVersion:null });
    text.value = ''; syncCount(); rating.value = '';
    profInput.value = ''; renderProfessor(); setCourse(null);renderRaffle();saveDraft();
    done.hidden = true; form.hidden = false; (state.otherUniversity?profInput:otherUniInput).focus();
  });
  $('[data-done-reviews]').addEventListener('click', event => {
    const click = event as MouseEvent;
    if (click.button === 0 && !click.metaKey && !click.ctrlKey && !click.shiftKey && !click.altKey && authenticated) rememberReviewFeedback(reviewOwner);
  });

  form.addEventListener('submit', event => { event.preventDefault(); void send(); });

  // ---- Borrador: al volver del login (o al recargar) se recupera lo escrito.
  const saved = readDraft();
  if (saved) {
    const validUni = (slug: string | null) => slug && (PROFESSOR_UNIVERSITY_SLUGS as readonly string[]).includes(slug) ? slug : null;
    state.professor = saved.professor && validUni(saved.professor.universitySlug) ? saved.professor : null;
    state.newProfessor = !state.professor && typeof saved.newProfessor === 'string' ? saved.newProfessor : null;
    state.otherUniversity=validReviewUniversityChoice(saved.otherUniversity)?saved.otherUniversity:professorUniversity(state.professor?.universitySlug??validUni(saved.university))??initialUniversity;
    state.university = state.otherUniversity ? '__other__' : null;
    if(state.professor&&!reviewProfessorMatchesUniversity(state.professor,state.otherUniversity))state.professor=null;
    addingProfessor=!state.professor&&!state.newProfessor&&typeof saved.professorDraft==='string';
    addingUniversity=Boolean(!state.otherUniversity&&typeof saved.universityDraft==='string');
    professorDraft.value=typeof saved.professorDraft==='string'?saved.professorDraft.slice(0,80):'';
    universityDraft.value=typeof saved.universityDraft==='string'?saved.universityDraft.slice(0,160):'';
    text.value = typeof saved.text === 'string' ? saved.text : '';
    rating.value = /^(?:[0-9]|10)$/.test(String(saved.rating)) ? String(saved.rating) : '';
    term.value=typeof saved.term==='string'?saved.term.slice(0,6):'';
    state.raffleRulesVersion=typeof saved.raffleRulesVersion==='string'?saved.raffleRulesVersion:null;
    state.raffleEntry=raffleEntry||saved.raffleEntry===true||Boolean(state.raffleRulesVersion);
    renderProfessor(); syncCount();
    state.course = null;
    if (saved.course && typeof saved.course.name === 'string') setCourse(saved.course);
    else if(typeof saved.courseQuery==='string')courseInput.value=saved.courseQuery.slice(0,120);
    if(!state.professor&&!state.newProfessor)profInput.value=typeof saved.professorQuery==='string'?saved.professorQuery.slice(0,80):searchEntry?.query??'';
    // Migration: old pending-submit drafts must also wait for a deliberate Send.
    saveDraft();
    if (saved.text || saved.professor || saved.newProfessor || saved.professorDraft || saved.universityDraft) {
      const note = document.createElement('p'); note.className = 'resena__hint'; note.setAttribute('role', 'status');
      note.textContent = 'Recuperamos la reseña que ya habías empezado. Puedes continuarla o cambiar de profe.';
      form.prepend(note);
    }
  } else if (searchEntry?.query) {
    profInput.value = searchEntry.query;
    // Keep matching profiles visible before the student explicitly chooses to add a new name.
  }
  const close = document.querySelector<HTMLAnchorElement>('#review-close');
  if (close) {
    // Keep a normal link for direct visits and opening in another tab.
    // Google returns without the original query string; the restored draft retains the entry context.
    close.href = state.raffleEntry ? '/escribir-mi-resena/' : '/profes/';
    close.addEventListener('click', event => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      // Some browsers count the initial about:blank tab as a history entry.
      const navigation = (window as Window & { navigation?: { canGoBack: boolean } }).navigation;
      const hasPreviousPage = navigation?.canGoBack ?? Boolean(document.referrer);
      let previousIsCampusPage=false;
      try{const previous=new URL(document.referrer);previousIsCampusPage=previous.origin===location.origin&&!previous.pathname.startsWith('/api/');}catch{/* OAuth can omit the referrer. Use the entry page instead. */}
      // Back may lead to Google or its callback after OAuth. Only reuse local page history for this entry.
      if (window.history.length > 1 && hasPreviousPage && (!state.raffleEntry || previousIsCampusPage)) {
        event.preventDefault();
        window.history.back();
      }
    });
  }
  renderProfessor();renderRaffle();
  otherUniInput.disabled=false;
  $<HTMLButtonElement>('[data-university-create]').disabled=false;
  if(state.raffleEntry)void fetchCampaign().catch(()=>{});
  void checkSession().then(()=>{if(authenticated&&profInput.value&&!state.professor&&!state.newProfessor)void professorCombo.refresh();});
  window.addEventListener('pageshow',event=>{if(event.persisted&&done.hidden)void checkSession();});
}

initReviewLink();
document.addEventListener('astro:page-load', initReviewLink);
