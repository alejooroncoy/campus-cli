// Filtros de la página de verano: todo en el cliente, sobre el HTML estático.
const form = document.querySelector<HTMLFormElement>('[data-filtros]');
const cursos = [...document.querySelectorAll<HTMLElement>('[data-lista] [data-curso]')];
const total = document.querySelector<HTMLElement>('[data-total]');
const vacio = document.querySelector<HTMLElement>('[data-vacio]');
const enlaceCarrera = document.querySelector<HTMLAnchorElement>('[data-enlace-carrera]');
const plano = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const secciones = cursos.map((c) => [...c.querySelectorAll<HTMLElement>('[data-seccion]')].map((s) => ({
  el: s,
  mod: s.dataset.mod ?? '',
  sedes: (s.dataset.sedes ?? '').split(' ').filter(Boolean),
  dias: (s.dataset.dias ?? '').split(' ').filter(Boolean),
})));
const carreras = cursos.map((c) => new Map((c.dataset.carreras ?? '').split(' ').filter(Boolean).map((x) => x.split(':') as [string, string])));
const nombresCarrera = new Map([...document.querySelectorAll<HTMLElement>('[data-combo] [role="option"]')]
  .map(option => [option.dataset.value ?? '', plano(option.querySelector('span')?.textContent ?? '')]));
const textos = cursos.map((curso, i) => `${curso.dataset.q ?? ''} ${[...carreras[i].keys()].map(slug => nombresCarrera.get(slug) ?? '').join(' ')}`);

function aplicar() {
  if (!form) return;
  const f = new FormData(form);
  const q = plano(String(f.get('q') ?? '')).split(/\s+/).filter(Boolean);
  const carrera = String(f.get('carrera') ?? '');
  const mods = new Set(f.getAll('mod').map(String));
  const sedes = new Set(f.getAll('sede').map(String));
  const diasOk = new Set(f.getAll('dia').map(String));
  let nCursos = 0, nSecciones = 0;
  cursos.forEach((curso, i) => {
    const ciclo = carrera ? carreras[i].get(carrera) : undefined;
    const etiqueta = curso.querySelector<HTMLElement>('[data-ciclo]');
    if (etiqueta) { etiqueta.hidden = !ciclo; etiqueta.textContent = ciclo ? `Ciclo ${ciclo}` : ''; }
    const pasaTexto = q.every((p) => textos[i].includes(p));
    const pasaCarrera = !carrera || !!ciclo;
    let visibles = 0;
    for (const s of secciones[i]) {
      const ok = (!mods.size || mods.has(s.mod))
        && (!sedes.size || s.sedes.some((x) => sedes.has(x)))
        && (!diasOk.size || (s.dias.length > 0 && s.dias.every((d) => diasOk.has(d))));
      s.el.hidden = !ok;
      if (ok) visibles++;
    }
    const mostrar = pasaTexto && pasaCarrera && visibles > 0;
    curso.hidden = !mostrar;
    const n = curso.querySelector('[data-n]'), lbl = curso.querySelector('[data-n-label]');
    if (n) n.textContent = String(visibles);
    if (lbl) lbl.textContent = visibles === 1 ? 'sección' : 'secciones';
    if (mostrar) { nCursos++; nSecciones += visibles; }
  });
  if (total) total.textContent = `${nCursos} ${nCursos === 1 ? 'curso' : 'cursos'} · ${nSecciones} ${nSecciones === 1 ? 'sección' : 'secciones'}`;
  if (vacio) vacio.hidden = nCursos > 0;
  const ver = document.querySelector<HTMLElement>('[data-ver]');
  if (ver) ver.textContent = nCursos ? `Ver ${nCursos} ${nCursos === 1 ? 'curso' : 'cursos'}` : 'Sin resultados';
  const activos = (carrera ? 1 : 0) + mods.size + sedes.size + diasOk.size;
  const cuenta = document.querySelector<HTMLElement>('[data-cuenta-filtros]');
  if (cuenta) { cuenta.hidden = !activos; cuenta.textContent = String(activos); }
  if (enlaceCarrera) {
    enlaceCarrera.hidden = !carrera;
    if (carrera) {
      enlaceCarrera.href = `/upc/verano-2027/${carrera}/`;
      const nombre = document.querySelector('[data-combo-label]')?.textContent ?? '';
      enlaceCarrera.textContent = `Ver la página de ${nombre} →`;
    }
  }
}


// Selector de carrera propio: botón + panel con buscador y lista (patrón combobox).
const combo = document.querySelector<HTMLElement>('[data-combo]');
const comboValor = combo?.querySelector<HTMLInputElement>('input[name="carrera"]');
const comboBtn = combo?.querySelector<HTMLButtonElement>('[data-combo-btn]');
const comboLabel = combo?.querySelector<HTMLElement>('[data-combo-label]');
const comboPop = combo?.querySelector<HTMLElement>('[data-combo-pop]');
const comboQ = combo?.querySelector<HTMLInputElement>('[data-combo-q]');
const comboVacio = combo?.querySelector<HTMLElement>('[data-combo-vacio]');
const opciones = [...(combo?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
let activa = -1;

function visibles() { return opciones.filter((o) => !o.hidden); }
function marcar(i: number) {
  const vs = visibles();
  if (!vs.length) return;
  activa = (i + vs.length) % vs.length;
  opciones.forEach((o) => o.classList.remove('activa'));
  vs[activa].classList.add('activa');
  vs[activa].scrollIntoView({ block: 'nearest' });
  comboQ?.setAttribute('aria-activedescendant', vs[activa].id);
}
function abrir() {
  if (!comboPop || !comboBtn) return;
  comboPop.hidden = false;
  comboBtn.setAttribute('aria-expanded', 'true');
  if (comboQ) { comboQ.value = ''; filtrarOpciones(); comboQ.focus(); }
  const actual = opciones.findIndex((o) => o.getAttribute('aria-selected') === 'true');
  marcar(Math.max(actual, 0));
}
function cerrar(devolverFoco = false) {
  if (!comboPop || comboPop.hidden) return;
  comboPop.hidden = true;
  comboBtn?.setAttribute('aria-expanded', 'false');
  if (devolverFoco) comboBtn?.focus();
}
function elegirCarrera(valor: string) {
  if (!comboValor) return;
  comboValor.value = valor;
  const op = opciones.find((o) => o.dataset.value === valor);
  opciones.forEach((o) => o.setAttribute('aria-selected', String(o === op)));
  if (comboLabel) comboLabel.textContent = op?.querySelector('span')?.textContent ?? 'Todas las carreras';
  comboBtn?.classList.toggle('elegido', !!valor);
}
function filtrarOpciones() {
  const q = plano(comboQ?.value ?? '');
  opciones.forEach((o) => { o.hidden = !!q && !plano(o.textContent ?? '').includes(q); });
  if (comboVacio) comboVacio.hidden = visibles().length > 0;
  marcar(0);
}
comboBtn?.addEventListener('click', () => (comboPop?.hidden ? abrir() : cerrar()));
comboQ?.addEventListener('input', (e) => { e.stopPropagation(); filtrarOpciones(); });
comboQ?.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); marcar(activa + 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); marcar(activa - 1); }
  else if (e.key === 'Enter') { e.preventDefault(); const o = visibles()[activa]; if (o) { elegirCarrera(o.dataset.value ?? ''); cerrar(true); aplicar(); } }
  else if (e.key === 'Escape') { e.preventDefault(); cerrar(true); }
});
opciones.forEach((o) => o.addEventListener('click', () => { elegirCarrera(o.dataset.value ?? ''); cerrar(true); aplicar(); }));
document.addEventListener('click', (e) => { if (combo && !combo.contains(e.target as Node)) cerrar(); });

form?.addEventListener('input', aplicar);
form?.addEventListener('change', aplicar);
// Los filtros se aplican al escribir: Enter no debe enviar el formulario ni recargar la página.
// Va aquí y no como onsubmit en el HTML porque la CSP de producción bloquea los manejadores en línea.
form?.addEventListener('submit', (e) => { e.preventDefault(); aplicar(); });
document.querySelector('[data-limpiar]')?.addEventListener('click', () => {
  form?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((c) => { c.checked = false; });
  elegirCarrera('');
  aplicar();
});

// En el celular los filtros son una hoja que sube desde abajo: empiezan cerrados, no
// dejan hacer scroll detrás y se cierran con «Ver resultados», Esc o tocando el fondo.
const panel = form?.querySelector<HTMLDetailsElement>('details');
const movil = matchMedia('(max-width: 860px)');
if (panel && movil.matches) panel.open = false;
panel?.addEventListener('toggle', () => {
  document.documentElement.classList.toggle('v-hoja-abierta', movil.matches && panel.open);
});
// La barra fija tapa el hueco hasta el encabezado solo cuando ya está pegada.
const lado = document.querySelector<HTMLElement>('.v-lado');
const pegar = () => { if (lado) lado.classList.toggle('pegado', movil.matches && lado.getBoundingClientRect().top <= 85); };
addEventListener('scroll', pegar, { passive: true });
pegar();
// El cierre también se anima: se marca «cerrando», la hoja baja y recién ahí se cierra.
const sinMovimiento = matchMedia('(prefers-reduced-motion: reduce)');
function cerrarHoja(despues?: () => void) {
  if (!panel?.open) return;
  if (!movil.matches || sinMovimiento.matches) { panel.open = false; despues?.(); return; }
  panel.classList.add('cerrando');
  setTimeout(() => { panel.open = false; panel.classList.remove('cerrando'); despues?.(); }, 220);
}
panel?.querySelector('summary')?.addEventListener('click', (e) => {
  if (movil.matches && panel.open) { e.preventDefault(); cerrarHoja(); }
});
document.querySelector('[data-ver]')?.addEventListener('click', () => {
  cerrarHoja(() => document.querySelector('.v-resultados')?.scrollIntoView({ block: 'start', behavior: sinMovimiento.matches ? 'auto' : 'smooth' }));
});
panel?.addEventListener('click', (e) => { if (movil.matches && e.target === panel) cerrarHoja(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel?.open && movil.matches && comboPop?.hidden !== false) cerrarHoja(); });

document.addEventListener('click', async (e) => {
  const boton = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-nrc]');
  if (!boton) return;
  try {
    await navigator.clipboard.writeText(boton.dataset.nrc ?? '');
    boton.classList.add('copiado');
    boton.setAttribute('aria-label', `NRC ${boton.dataset.nrc} copiado`);
    setTimeout(() => { boton.classList.remove('copiado'); boton.setAttribute('aria-label', `Copiar NRC ${boton.dataset.nrc}`); }, 1600);
  } catch { /* sin portapapeles: el NRC se ve igual */ }
});

// Un enlace con ?q= abre la página ya filtrada (para mandarle a alguien su curso).
const buscado = new URLSearchParams(location.search).get('q');
const campo = form?.querySelector<HTMLInputElement>('input[name="q"]');
if (buscado && campo) campo.value = buscado;

aplicar();

// Con un solo resultado se abren sus secciones y se baja hasta él.
const hallados = cursos.filter((c) => !c.hidden);
if (buscado && hallados.length === 1) {
  hallados[0].setAttribute('open', '');
  hallados[0].scrollIntoView({ block: 'center' });
}

// Deslizar hacia abajo para cerrar la hoja de filtros (celular).
// Se arrastra desde la barrita o desde cualquier parte si la hoja ya está arriba del todo.
const hoja = panel?.querySelector<HTMLElement>('.vf-grupos');
if (hoja && panel) {
  let inicioY = 0, ultimoY = 0, ultimoT = 0, velocidad = 0, arrastrando = false;
  const fondo = () => panel; // el fondo oscuro es el ::before del panel
  hoja.addEventListener('touchstart', (e) => {
    if (!movil.matches || !panel.open) return;
    const t = e.touches[0];
    const enBarrita = t.clientY - hoja.getBoundingClientRect().top < 36;
    if (!enBarrita && hoja.scrollTop > 0) return;
    if ((e.target as HTMLElement).closest('.vf-combo-pop')) return;
    inicioY = ultimoY = t.clientY; ultimoT = performance.now(); velocidad = 0; arrastrando = true;
    hoja.style.transition = 'none';
  }, { passive: true });
  hoja.addEventListener('touchmove', (e) => {
    if (!arrastrando) return;
    const y = e.touches[0].clientY;
    const delta = y - inicioY;
    if (delta <= 0) { hoja.style.transform = ''; return; }
    const ahora = performance.now();
    velocidad = (y - ultimoY) / Math.max(ahora - ultimoT, 1);
    ultimoY = y; ultimoT = ahora;
    e.preventDefault();
    hoja.style.transform = `translateY(${delta}px)`;
    fondo().style.setProperty('--v-fondo', String(Math.max(0.15, 1 - delta / 400)));
  }, { passive: false });
  const soltar = () => {
    if (!arrastrando) return;
    arrastrando = false;
    const delta = ultimoY - inicioY;
    hoja.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)';
    if (delta > 110 || (delta > 30 && velocidad > 0.6)) {
      hoja.style.transform = 'translateY(100%)';
      setTimeout(() => {
        panel.open = false;
        hoja.style.transition = ''; hoja.style.transform = '';
        fondo().style.removeProperty('--v-fondo');
      }, 220);
    } else {
      hoja.style.transform = '';
      fondo().style.removeProperty('--v-fondo');
      setTimeout(() => { hoja.style.transition = ''; }, 220);
    }
  };
  hoja.addEventListener('touchend', soltar);
  hoja.addEventListener('touchcancel', soltar);
}

// Módulo propio: sus variables no chocan con las de otros scripts de página (form, etc.).
export {};
