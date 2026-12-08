import { track } from './analytics';
import { professorUniversity, PROFESSOR_UNIVERSITY_SLUGS } from '../lib/professor-universities.mjs';
import {readReviewSearchEntry} from './review-search-entry';
import {validReviewUniversityChoice,reviewUniversityMatches,reviewUniversityNameKey,type ReviewUniversityChoice} from './review-university-choice';

// Enlace único de reseñas (/profes/resena/). El alumno elige profe y curso con autocompletado y escribe
// sin cuenta. «Enviar reseña» guarda el borrador; si no hay sesión, entra con Google y al volver la
// reseña se envía sola. Si la cuenta no tiene la universidad del profe, se confirma con un toque.

type Professor = { id: number; slug: string; name: string; universitySlug: string; university: string };
type Course = { id?: number; name: string; code?: string | null; linked: boolean };
type Draft = { professor: Professor | null; newProfessor: string | null; university: string | null; otherUniversity:ReviewUniversityChoice|null; course: Course | null;
  text: string; rating: string; pendingSubmit: boolean; savedAt: number };
const DRAFT_KEY = 'campus-review-link:v1';
// Un borrador con envío pendiente solo se envía solo si vuelve del login en este rato.
const PENDING_TTL = 30 * 60 * 1000;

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
  const count = $('[data-review-count]');
  const uniFieldset = $('[data-new-university]');
  const uniPanel = $('[data-university-panel]');
  const done = $('[data-review-done]');
  const legal = $('[data-review-legal]');
  // Mientras se pide la universidad, el único botón es el del panel.
  const showUniversityPanel = (visible: boolean) => { uniPanel.hidden = !visible; submit.hidden = visible; legal.hidden = visible; };

  const state: Draft = { professor: null, newProfessor: null, university: null, otherUniversity:null, course: null, text: '', rating: '', pendingSubmit: false, savedAt: 0 };
  const searchEntry = readReviewSearchEntry(location.search);
  let sending = false, started = false;

  const showError = (message: string) => { error.textContent = message; error.hidden = false; error.scrollIntoView({ block: 'nearest' }); };
  const clearError = () => { error.hidden = true; };
  const universityOfState = () => state.professor?.universitySlug ?? (state.university==='__other__'?null:state.university);
  const startOnce = () => { if (!started) { started = true; track('campus_review_form_started'); } };

  function saveDraft(pendingSubmit = false) {
    state.text = text.value; state.rating = (form.querySelector<HTMLInputElement>('input[name=rating]:checked')?.value) ?? '';
    state.pendingSubmit = pendingSubmit; state.savedAt = Date.now();
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(state)); } catch { /* sin almacenamiento el formulario sigue funcionando */ }
  }
  function readDraft(): Draft | null {
    try { const raw = sessionStorage.getItem(DRAFT_KEY); return raw ? JSON.parse(raw) as Draft : null; } catch { return null; }
  }
  const forgetDraft = () => { try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* nada que borrar */ } };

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
    input.addEventListener('blur', () => window.setTimeout(close, 120));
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
    return { close, refresh };
  }

  const getJSON = async (url: string) => {
    const response = await fetch(url, { credentials: 'same-origin', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('search');
    return response.json();
  };

  // ---- Profe
  const profInput = $<HTMLInputElement>('[data-professor-input]');
  const profCombo = $('[data-professor-combo]'), profChip = $('[data-professor-chip]');
  const otherUniField=$('[data-other-university]'),otherUniInput=$<HTMLInputElement>('[data-university-input]');
  function renderOtherUniversity(){
    otherUniField.hidden=!state.newProfessor||state.university!=='__other__';
    $('[data-university-chip]').hidden=!state.otherUniversity;
    $('[data-university-combo]').hidden=Boolean(state.otherUniversity);
    $('[data-university-chip-text]').textContent=state.otherUniversity?.name??'';
  }
  function setOtherUniversity(choice:ReviewUniversityChoice|null){
    state.otherUniversity=choice;showUniversityPanel(false);clearError();renderOtherUniversity();setCourse(null);saveDraft();
    if(choice)courseInput.focus();else otherUniInput.focus();
  }
  let universityChoices:ReviewUniversityChoice[]|null=null;
  combobox(otherUniInput,$<HTMLUListElement>('[data-university-list]'),async query=>{
    const typed=query.replace(/\s+/g,' ').trim();const key=reviewUniversityNameKey(typed);
    let failed=false;
    try{universityChoices??=(await getJSON('/api/app/universities/')).universities.filter(validReviewUniversityChoice);}catch{failed=true;}
    const found=(universityChoices??[]).filter(u=>reviewUniversityNameKey(`${u.name} ${u.shortName??''}`).includes(key)).slice(0,8);
    const options:Option[]=found.map(u=>({label:u.name,hint:u.shortName??undefined,pick:()=>setOtherUniversity(u)}));
    if(failed)options.push({label:'No pudimos cargar la lista. Puedes escribir el nombre completo.',kind:'note'});
    if(validReviewUniversityChoice({name:typed})&&!found.some(u=>reviewUniversityNameKey(u.name)===key||reviewUniversityNameKey(u.shortName??'')===key))
      options.push({label:`Usar «${typed}»`,kind:'add',pick:()=>setOtherUniversity({name:typed})});
    return options;
  },2);
  $('[data-university-clear]').addEventListener('click',()=>{otherUniInput.value='';setOtherUniversity(null);});
  function renderProfessor() {
    const chosen = state.professor ? `${state.professor.name} · ${state.professor.university}` : state.newProfessor ? `${state.newProfessor} · profe nuevo` : '';
    profChip.hidden = !chosen; profCombo.hidden = Boolean(chosen);
    $('[data-professor-chip-text]').textContent = chosen;
    uniFieldset.hidden = !state.newProfessor;
    form.querySelectorAll<HTMLInputElement>('input[name=universidad]').forEach(radio => { radio.checked = radio.value === state.university; });
    renderOtherUniversity();
  }
  function setProfessor(professor: Professor | null, newName: string | null = null) {
    const changed = professor?.id !== state.professor?.id || newName !== state.newProfessor;
    state.professor = professor; state.newProfessor = newName;
    if (!newName) {state.university = null;state.otherUniversity=null;}
    else state.university ??= searchEntry?.university ?? null;
    if (changed) setCourse(null);
    showUniversityPanel(false); clearError(); renderProfessor(); saveDraft();
    if (newName && !state.university) form.querySelector<HTMLInputElement>('input[name=universidad]')?.focus();
    else if (professor || newName) courseInput.focus();
  }
  const professorCombo = combobox(profInput, $<HTMLUListElement>('[data-professor-list]'), async query => {
    const data = await getJSON(`/api/app/profes/review-search/?q=${encodeURIComponent(query)}`);
    const found: Professor[] = Array.isArray(data.professors) ? data.professors : [];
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
  form.querySelectorAll<HTMLInputElement>('input[name=universidad]').forEach(radio => radio.addEventListener('change', () => {
    // El panel de confirmación apuntaba a la universidad anterior: se cierra y el próximo envío pregunta por esta.
    showUniversityPanel(false); $<HTMLButtonElement>('[data-university-confirm]').onclick = null;
    state.university = radio.value;state.otherUniversity=null;otherUniInput.value='';setCourse(null);renderOtherUniversity();saveDraft();
    if(state.university==='__other__')otherUniInput.focus();else courseInput.focus();
  }));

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
  form.querySelectorAll<HTMLInputElement>('input[name=rating]').forEach(radio => radio.addEventListener('change', () => saveDraft()));

  // ---- Envío
  function payload() {
    const university = universityOfState();
    const rating = form.querySelector<HTMLInputElement>('input[name=rating]:checked')?.value;
    const course = state.course;
    return {
      ...(state.professor ? { professorId: state.professor.id } : { newProfessorName: state.newProfessor }),
      ...(university ? { universitySlug: university } : {}),
      text: text.value.trim(),
      ...(course?.linked && course.id && state.professor ? { courseId: course.id } : course ? { courseName: [course.code, course.name].filter(Boolean).join(' ').slice(0, 120) } : {}),
      ...(rating ? { rating: Number(rating) } : {}),
    };
  }
  function validate(): string | null {
    if (!state.professor && !state.newProfessor) return 'Elige a tu profe de la lista o agrégalo.';
    if (state.newProfessor && !validNewProfessorName(state.newProfessor)) return 'Escribe el nombre y el apellido del profe, solo con letras.';
    if (state.newProfessor && !state.university) return 'Elige la universidad de tu profe.';
    if (state.newProfessor && state.university==='__other__' && !validReviewUniversityChoice(state.otherUniversity))return 'Busca tu universidad o escribe su nombre completo y elígela.';
    const value = text.value.trim();
    if (value.length < 10) return 'Cuenta un poco más: al menos 10 caracteres.';
    if (/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(value) || /(?:\+?51)?\s*9(?:[\s-]*\d){8}\b/.test(value)) return 'Quita correos y teléfonos del texto antes de enviarlo.';
    return null;
  }
  function busy(on: boolean, button = submit) { sending = on; button.toggleAttribute('disabled', on); button.setAttribute('aria-busy', String(on)); }

  async function ensureOtherUniversity():Promise<boolean>{
    const choice=state.otherUniversity!;
    const response=await fetch('/api/app/session/',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error('No pudimos comprobar tu cuenta. Inténtalo de nuevo.');
    const profile=await response.json();
    if(!profile.authenticated){track('campus_cta_clicked',{location:'review_gate',target:'auth'});location.assign(`/api/app/auth/start?return=${encodeURIComponent('/profes/resena/')}`);return false;}
    if(profile.universityConfirmed&&reviewUniversityMatches(choice,profile.university))return true;
    saveDraft(false);
    const mismatch=profile.universityConfirmed&&profile.university?.name;
    $('[data-university-text]').textContent=mismatch?`Tu cuenta dice ${profile.university.shortName??profile.university.name}. Este profe es de ${choice.name}.`:`¿Estudias en ${choice.name}?`;
    $('[data-university-note]').hidden=!mismatch;
    const button=$<HTMLButtonElement>('[data-university-confirm]');button.textContent=mismatch?`Cambiar a ${choice.name} y seguir`:`Sí, estudio en ${choice.name}`;
    button.onclick=async()=>{
      if(sending)return;busy(true,button);clearError();
      try{
        const result=await fetch('/api/app/university/',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(choice.id?{universityId:choice.id}:{universityName:choice.name}),signal:AbortSignal.timeout(10000)});
        const body=await result.json().catch(()=>({}));
        if(!result.ok||!validReviewUniversityChoice(body.university)){showError(body.error??'No pudimos confirmar tu universidad. Inténtalo de nuevo.');return;}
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
    const problem = validate();
    if (problem) { showError(problem); return; }
    clearError(); showUniversityPanel(false); busy(true); saveDraft(true);
    try {
      if(state.newProfessor&&state.university==='__other__'&&!await ensureOtherUniversity())return;
      const response = await fetch('/api/app/profes/reviews/', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload()), signal: AbortSignal.timeout(15000) });
      const body = await response.json().catch(() => ({}));
      if (response.status === 401) {
        // Sin sesión: Google decide si entra o crea la cuenta; al volver, el borrador se envía solo.
        track('campus_cta_clicked', { location: 'review_gate', target: 'auth' });
        location.assign(`/api/app/auth/start?return=${encodeURIComponent('/profes/resena/')}`);
        return;
      }
      saveDraft(false);
      if (response.status === 409 && (body.code === 'UNIVERSITY_REQUIRED' || body.code === 'UNIVERSITY_MISMATCH')) { askUniversity(body); return; }
      if (!response.ok) { track('campus_review_failed'); showError(body.error ?? 'No pudimos enviar tu reseña. Inténtalo de nuevo.'); return; }
      track('campus_review_received');
      showDone(body);
    } catch (cause) {
      saveDraft(false);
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
    const profileLink = $<HTMLAnchorElement>('[data-done-profile]');
    const university = professor ? professorUniversity(professor.universitySlug) : null;
    profileLink.hidden = !professor || !university || body.professorPending;
    if (professor && university) profileLink.href = `/profes/${university.slug}/${professor.slug}/`;
    $('[data-done-title]').focus();
  }
  $('[data-review-another]').addEventListener('click', () => {
    Object.assign(state, { professor: null, newProfessor: null, university: null, otherUniversity:null, course: null, text: '', rating: '' });
    text.value = ''; syncCount(); form.querySelectorAll<HTMLInputElement>('input[name=rating]').forEach(radio => { radio.checked = false; });
    profInput.value = ''; renderProfessor(); setCourse(null); forgetDraft();
    done.hidden = true; form.hidden = false; profInput.focus();
  });

  form.addEventListener('submit', event => { event.preventDefault(); void send(); });

  // ---- Borrador: al volver del login (o al recargar) se recupera lo escrito.
  const saved = readDraft();
  if (saved) {
    const validUni = (slug: string | null) => slug && (PROFESSOR_UNIVERSITY_SLUGS as readonly string[]).includes(slug) ? slug : null;
    state.professor = saved.professor && validUni(saved.professor.universitySlug) ? saved.professor : null;
    state.newProfessor = !state.professor && typeof saved.newProfessor === 'string' ? saved.newProfessor : null;
    state.otherUniversity=state.newProfessor&&validReviewUniversityChoice(saved.otherUniversity)?saved.otherUniversity:null;
    state.university = state.newProfessor ? saved.university==='__other__'?'__other__':validUni(saved.university) : null;
    text.value = typeof saved.text === 'string' ? saved.text : '';
    const rating = form.querySelector<HTMLInputElement>(`input[name=rating][value="${CSS.escape(String(saved.rating ?? ''))}"]`);
    if (rating) rating.checked = true;
    renderProfessor(); syncCount();
    state.course = null;
    if (saved.course && typeof saved.course.name === 'string') setCourse(saved.course);
    if (saved.pendingSubmit && !searchEntry && Date.now() - saved.savedAt < PENDING_TTL) {
      // Solo se envía sola si volvió del login con sesión. Si el alumno cerró Google sin entrar, el
      // borrador se queda y espera su clic: recargar no debe mandarlo otra vez a Google.
      saveDraft(false);
      void fetch('/api/app/session/', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(8000) })
        .then(response => response.ok ? response.json() : null)
        .then(session => { if (session?.authenticated) { started = true; void send(); } })
        .catch(() => { /* sin sesión confirmada, el borrador espera el clic */ });
    } else saveDraft(false);
    if (searchEntry) {
      const note = document.createElement('p'); note.className = 'resena__hint'; note.setAttribute('role', 'status');
      note.textContent = 'Recuperamos la reseña que ya habías empezado. Puedes continuarla o cambiar de profe.';
      form.prepend(note);
    }
  } else if (searchEntry?.query) {
    profInput.value = searchEntry.query;
    // Keep matching profiles visible before the student explicitly chooses to add a new name.
    void professorCombo.refresh();
  }
}

initReviewLink();
document.addEventListener('astro:page-load', initReviewLink);
