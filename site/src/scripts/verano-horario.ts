// Armador de horario de la página de verano. Traído del sistema de matrícula de
// campus-profes (MatriculaApp): mismos bloques por día, misma regla de cruce
// (mismo día y los rangos se pisan) y el resumen «A ↔ B» arriba del calendario.
import { initSummerInterest } from './verano-interest';
type Bloque = { dia: number; ini: number; fin: number };
// creditos es opcional: los horarios guardados antes de mostrar créditos no lo traen.
type Elegida = { crn: string; codigo: string; titulo: string; creditos?: number; horario: string; lugar: string; mod: string; bloques: Bloque[] };

// EPE es otro ciclo con NRC propios (algunos iguales a los de Pregrado): su horario se guarda aparte.
const EPE = document.querySelector<HTMLElement>('[data-verano-programa]')?.dataset.veranoPrograma === 'epe';
const SUFIJO = EPE ? '-epe' : '';
const ETIQUETA = EPE ? 'Verano 2027 EPE' : 'Verano 2027';
const CLAVE = `campus-verano-2027${SUFIJO}-horario`;
const INICIO = 7 * 60, FIN = 23 * 60;
const DIAS = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const minutos = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(2, 4));
// "1159" es el bloque que termina a las 12:00.
const finReal = (hhmm: string) => { const m = minutos(hhmm); return m % 30 === 29 ? m + 1 : m; };
const hora = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

const filas = new Map<string, HTMLElement>();
document.querySelectorAll<HTMLElement>('[data-seccion][data-crn]').forEach((li) => filas.set(li.dataset.crn!, li));

// Keep each NRC readable without JavaScript. Copy/add buttons and conflict
// messages share one template instead of repeating it for hundreds of sections.
function iniciarCurso(curso: HTMLDetailsElement) {
  const template = document.querySelector<HTMLTemplateElement>('[data-verano-acciones]');
  if (!template) return;
  curso.querySelectorAll<HTMLElement>('[data-seccion]').forEach(li => {
    const pending = li.querySelector('[data-acciones-pendientes]');
    if (!pending) return;
    const controls = template.content.cloneNode(true) as DocumentFragment;
    const crn = li.dataset.crn ?? '';
    const copy = controls.querySelector<HTMLButtonElement>('[data-nrc]')!;
    copy.dataset.nrc = crn;
    copy.setAttribute('aria-label', `Copiar NRC ${crn}`);
    copy.querySelector('b')!.textContent = crn;
    const add = controls.querySelector<HTMLButtonElement>('[data-agregar]')!;
    add.dataset.agregar = crn;
    add.setAttribute('aria-label', `Agregar ${li.dataset.titulo}, NRC ${crn}, a mi horario`);
    pending.replaceWith(controls);
  });
  pintar();
}
document.addEventListener('toggle', event => {
  const curso = event.target;
  if (curso instanceof HTMLDetailsElement && curso.open && curso.matches('[data-curso]')) iniciarCurso(curso);
}, true);

// Créditos válidos: entero positivo. Lo demás (texto, NaN, negativos) cuenta como desconocido.
const creditosValidos = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x > 0 ? x : undefined);

function desdeFila(li: HTMLElement): Elegida {
  return {
    crn: li.dataset.crn ?? '',
    codigo: li.dataset.codigo ?? '',
    titulo: li.dataset.titulo ?? '',
    creditos: creditosValidos(Number(li.dataset.creditos)),
    horario: li.dataset.horario ?? '',
    lugar: li.dataset.lugar ?? '',
    mod: li.dataset.mod ?? '',
    bloques: (li.dataset.bloques ?? '').split(' ').filter(Boolean).map((b) => {
      const [dia, ini, fin] = b.split('-');
      return { dia: Number(dia), ini: minutos(ini), fin: finReal(fin) };
    }),
  };
}

let elegidas: Elegida[] = [];
let guardando = false, autenticado = false;
try {
  const guardado = JSON.parse(localStorage.getItem(CLAVE) ?? '[]');
  if (Array.isArray(guardado)) elegidas = guardado.filter((e) => e && typeof e.crn === 'string' && Array.isArray(e.bloques));
} catch { /* sin almacenamiento: el horario vive solo en esta visita */ }
const guardar = () => { try { localStorage.setItem(CLAVE, JSON.stringify(elegidas)); } catch { /* nada */ } };
// Si la sección está en esta página, sus créditos mandan: completa los horarios guardados antes
// de mostrar créditos y corrige los de una actualización anterior. Si no está, se conserva lo
// guardado solo si es válido. Se guarda para que las otras páginas vean el total.
if (elegidas.length) {
  elegidas = elegidas.map((e) => ({ ...e, creditos: filas.has(e.crn) ? desdeFila(filas.get(e.crn)!).creditos : creditosValidos(e.creditos) }));
  guardar();
}

const seCruzan = (a: Elegida, b: Elegida) => a.crn !== b.crn && a.bloques.some((x) => b.bloques.some((y) => x.dia === y.dia && x.ini < y.fin && y.ini < x.fin));
/** Para cada NRC elegido, con qué cursos se cruza. */
function cruces() {
  const m = new Map<string, Set<string>>();
  for (let i = 0; i < elegidas.length; i++) for (let j = i + 1; j < elegidas.length; j++) {
    const a = elegidas[i], b = elegidas[j];
    if (!seCruzan(a, b)) continue;
    (m.get(a.crn) ?? m.set(a.crn, new Set()).get(a.crn)!).add(b.titulo);
    (m.get(b.crn) ?? m.set(b.crn, new Set()).get(b.crn)!).add(a.titulo);
  }
  return m;
}

const dialogo = document.querySelector<HTMLDialogElement>('[data-horario]');
const contadores = document.querySelectorAll<HTMLElement>('[data-horario-n]');
const resumen = document.querySelector<HTMLElement>('[data-horario-resumen]');
const cajaCruces = document.querySelector<HTMLElement>('[data-horario-cruces]');
const vacio = document.querySelector<HTMLElement>('[data-horario-vacio]');
const marcoCalendario = document.querySelector<HTMLElement>('[data-horario-calendario]');
const lista = document.querySelector<HTMLElement>('[data-horario-lista]');
const pie = document.querySelector<HTMLElement>('[data-horario-pie]');

const texto = (tag: string, clase: string, contenido: string) => { const el = document.createElement(tag); el.className = clase; el.textContent = contenido; return el; };

function pintar() {
  const mapa = cruces();
  const n = elegidas.length;
  contadores.forEach((c) => { c.textContent = String(n); c.closest('.vh-abrir')?.classList.toggle('con-cursos', n > 0); });
  // Total de créditos solo si se conocen todos: un total parcial engaña.
  const conCreditos = elegidas.every((e) => typeof e.creditos === 'number');
  const total = elegidas.reduce((s, e) => s + (e.creditos ?? 0), 0);
  if (resumen) resumen.textContent = n
    ? `${n} ${n === 1 ? 'sección' : 'secciones'}${conCreditos ? ` · ${total} ${total === 1 ? 'crédito' : 'créditos'}` : ''}${mapa.size ? ' · revisa los cruces' : ' · sin cruces'}`
    : 'Agrega secciones con el botón «Agregar».';
  if (vacio) vacio.hidden = n > 0;
  if (marcoCalendario) marcoCalendario.hidden = n === 0;
  if (pie) pie.hidden = n === 0;
  document.querySelectorAll<HTMLButtonElement>('[data-horario-cuenta]').forEach(button => { button.disabled = guardando || n === 0; });
  document.querySelectorAll<HTMLElement>('[data-horario-cuenta-texto]').forEach(node => { node.textContent = guardando ? 'Guardando…' : autenticado ? 'Guardar horario en mi cuenta' : 'Crear cuenta y guardar horario'; });
  document.querySelectorAll<HTMLElement>('[data-cuenta-ayuda]').forEach(node => { node.textContent = n ? 'Tu horario se guardará en tu cuenta Campus.' : 'Agrega al menos una sección para guardar tu horario.'; });

  // Resumen de cruces «A ↔ B», sin repetir pares.
  if (cajaCruces) {
    const pares = new Set<string>();
    const lineas: string[] = [];
    for (const e of elegidas) for (const rival of mapa.get(e.crn) ?? []) {
      const par = [e.titulo, rival].sort().join('␟');
      if (!pares.has(par)) { pares.add(par); lineas.push(`${e.titulo} ↔ ${rival}`); }
    }
    cajaCruces.hidden = !lineas.length;
    cajaCruces.replaceChildren();
    if (lineas.length) {
      cajaCruces.append(texto('strong', '', lineas.length === 1 ? 'Hay un cruce de horario:' : `Hay ${lineas.length} cruces de horario:`));
      const ul = document.createElement('ul');
      lineas.forEach((l) => ul.append(texto('li', '', l)));
      cajaCruces.append(ul);
    }
  }

  // Calendario: un bloque por día y rango, en rojo si se cruza.
  document.querySelectorAll<HTMLElement>('[data-dia]').forEach((col) => {
    const dia = Number(col.dataset.dia);
    const cuerpo = col.querySelector<HTMLElement>('[data-dia-cuerpo]');
    if (!cuerpo) return;
    cuerpo.replaceChildren();
    // Banner repite a veces la misma reunión (mismo día, hora y lugar): un solo bloque por NRC y rango.
    const vistos = new Set<string>();
    const delDia = elegidas.flatMap((e) => e.bloques.filter((x) => x.dia === dia).map((b) => ({ e, b })))
      .filter(({ e, b }) => { const clave = `${e.crn}|${b.ini}|${b.fin}`; if (vistos.has(clave)) return false; vistos.add(clave); return true; })
      .sort((x, y) => x.b.ini - y.b.ini || y.b.fin - x.b.fin);
    // Los bloques que se pisan van lado a lado (carriles), para que se lean los dos.
    // Todo un grupo de bloques encadenados comparte el mismo número de carriles: si
    // cada bloque lo calculara por su cuenta, sus posiciones no coincidirían y se taparían.
    const finCarril: number[] = [];
    const carril: number[] = [];
    const grupo: number[] = [];
    const carrilesDeGrupo: number[] = [];
    let finGrupo = -Infinity;
    delDia.forEach(({ b }, k) => {
      if (b.ini >= finGrupo) { carrilesDeGrupo.push(0); finCarril.length = 0; }
      finGrupo = Math.max(finGrupo, b.fin);
      let i = finCarril.findIndex((f) => f <= b.ini);
      if (i === -1) { i = finCarril.length; finCarril.push(0); }
      finCarril[i] = b.fin;
      carril[k] = i;
      grupo[k] = carrilesDeGrupo.length - 1;
      carrilesDeGrupo[grupo[k]] = Math.max(carrilesDeGrupo[grupo[k]], i + 1);
    });
    delDia.forEach(({ e, b }, k) => {
      const bloque = document.createElement('div');
      const cruza = mapa.has(e.crn);
      const carriles = carrilesDeGrupo[grupo[k]];
      bloque.className = `vh-bloque vh-bloque--${e.mod}${cruza ? ' cruza' : ''}`;
      bloque.style.top = `${((b.ini - INICIO) / (FIN - INICIO)) * 100}%`;
      bloque.style.height = `${Math.max(((b.fin - b.ini) / (FIN - INICIO)) * 100, 4)}%`;
      bloque.style.left = `calc(${(carril[k] / carriles) * 100}% + 2px)`;
      bloque.style.width = `calc(${100 / carriles}% - 4px)`;
      if (cruza) bloque.title = `Se cruza con: ${[...mapa.get(e.crn)!].join(', ')}`;
      bloque.append(texto('b', '', e.titulo), texto('span', '', `${hora(b.ini)}–${hora(b.fin)}`));
      cuerpo.append(bloque);
    });
  });

  // Lista con NRC, cruce y quitar.
  if (lista) {
    lista.replaceChildren();
    for (const e of elegidas) {
      const li = document.createElement('li');
      li.className = `vh-item vs--${e.mod}${mapa.has(e.crn) ? ' cruza' : ''}`;
      const info = document.createElement('div');
      const cr = typeof e.creditos === 'number' ? ` · ${e.creditos} ${e.creditos === 1 ? 'crédito' : 'créditos'}` : '';
      info.append(texto('strong', '', e.titulo), texto('span', 'vh-item-detalle', `${e.horario} · ${e.lugar}${cr}`));
      if (mapa.has(e.crn)) info.append(texto('span', 'vh-item-cruce', `Se cruza con ${[...mapa.get(e.crn)!].join(', ')}`));
      const nrc = document.createElement('button');
      nrc.type = 'button'; nrc.className = 'vs-nrc'; nrc.dataset.nrc = e.crn; nrc.setAttribute('aria-label', `Copiar NRC ${e.crn}`);
      nrc.append(texto('span', '', 'NRC'), texto('b', '', e.crn));
      const quitar = document.createElement('button');
      quitar.type = 'button'; quitar.className = 'vh-quitar'; quitar.dataset.quitar = e.crn;
      quitar.setAttribute('aria-label', `Quitar ${e.titulo} de mi horario`); quitar.textContent = 'Quitar';
      const acciones = document.createElement('div'); acciones.className = 'vh-item-acciones'; acciones.append(nrc, quitar);
      li.append(info, acciones);
      lista.append(li);
    }
  }

  // En la lista de cursos: estado del botón y aviso de cruce antes de agregar.
  const elegidosPorCodigo = new Map(elegidas.map((e) => [e.codigo, e.crn]));
  filas.forEach((li, crn) => {
    const boton = li.querySelector<HTMLButtonElement>('[data-agregar]');
    const etiqueta = li.querySelector<HTMLElement>('[data-agregar-texto]');
    const aviso = li.querySelector<HTMLElement>('[data-cruce]');
    const dentro = elegidas.some((e) => e.crn === crn);
    boton?.setAttribute('aria-pressed', String(dentro));
    boton?.classList.toggle('agregada', dentro);
    if (etiqueta) etiqueta.textContent = dentro ? 'En tu horario' : elegidosPorCodigo.has(li.dataset.codigo ?? '') ? 'Cambiar a esta' : 'Agregar';
    if (aviso) {
      const candidata = desdeFila(li);
      const rivales = dentro ? [...(mapa.get(crn) ?? [])] : elegidas.filter((e) => e.codigo !== candidata.codigo && seCruzan(candidata, e)).map((e) => e.titulo);
      aviso.hidden = !rivales.length;
      aviso.textContent = rivales.length ? `Se cruza con ${rivales.join(', ')}` : '';
    }
  });
}

function alternar(crn: string) {
  const li = filas.get(crn);
  if (!li) return;
  if (elegidas.some((e) => e.crn === crn)) {
    elegidas = elegidas.filter((e) => e.crn !== crn);
  } else {
    // Una sección por curso: elegir otra del mismo curso la reemplaza.
    const nueva = desdeFila(li);
    elegidas = [...elegidas.filter((e) => e.codigo !== nueva.codigo), nueva];
    const abrir = document.querySelector<HTMLElement>('[data-horario-abrir]');
    abrir?.classList.remove('latido'); void abrir?.offsetWidth; abrir?.classList.add('latido');
  }
  guardar();
  pintar();
}

document.addEventListener('click', (e) => {
  const objetivo = e.target as HTMLElement;
  const agregar = objetivo.closest<HTMLElement>('[data-agregar]');
  if (agregar) { alternar(agregar.dataset.agregar!); return; }
  const quitar = objetivo.closest<HTMLElement>('[data-quitar]');
  if (quitar) { elegidas = elegidas.filter((x) => x.crn !== quitar.dataset.quitar); guardar(); pintar(); return; }
  if (objetivo.closest('[data-horario-abrir]')) { dialogo?.showModal(); return; }
  if (objetivo.closest('[data-horario-cerrar]') || objetivo === dialogo) cerrarDialogo();
});

function cerrarDialogo() {
  if (!dialogo?.open) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { dialogo.close(); return; }
  dialogo.classList.add('cerrando');
  setTimeout(() => { dialogo.close(); dialogo.classList.remove('cerrando'); }, 200);
}
dialogo?.addEventListener('cancel', (e) => { e.preventDefault(); cerrarDialogo(); });

document.querySelector('[data-horario-vaciar]')?.addEventListener('click', () => { elegidas = []; guardar(); pintar(); });
document.querySelector('[data-horario-copiar]')?.addEventListener('click', async (e) => {
  const boton = e.currentTarget as HTMLButtonElement;
  const etiqueta = boton.querySelector('span');
  try {
    await navigator.clipboard.writeText(elegidas.map((x) => x.crn).join(', '));
    if (etiqueta) etiqueta.textContent = 'NRC copiados';
    boton.classList.add('copiado');
    setTimeout(() => { if (etiqueta) etiqueta.textContent = 'Copiar todos los NRC'; boton.classList.remove('copiado'); }, 1600);
  } catch { /* sin portapapeles */ }
});

// «Guardar en mi cuenta Campus»: con sesión, se guarda como un horario de la cuenta
// (el mismo que usa la matrícula de Campus). Sin sesión, se entra y al volver se guarda solo.
const PENDIENTE = `campus-verano-2027${SUFIJO}-guardar`;
const TOKEN = `campus-verano-2027${SUFIJO}-token`;
const botonesCuenta = document.querySelectorAll<HTMLButtonElement>('[data-horario-cuenta]');
const estadosCuenta = document.querySelectorAll<HTMLElement>('[data-horario-cuenta-estado]');
const avisar = (msg: string) => estadosCuenta.forEach(node => { node.hidden = false; node.textContent = msg; });
let pendiente = false;
try { pendiente = localStorage.getItem(PENDIENTE) === '1'; } catch { /* nada */ }
const contacto = initSummerInterest(pendiente, value => { autenticado = value; pintar(); });

async function conSesion() {
  try {
    const r = await fetch('/api/matricula/sesion/', { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) throw Error('session_unavailable');
    return (await r.json())?.authenticated === true;
  } catch { throw Error('session_unavailable'); }
}

async function guardarEnCuenta() {
  if (!elegidas.length || guardando) return;
  guardando = true; pintar();
  const seleccion = [...elegidas];
  try {
    if (!(await conSesion())) {
      try {
        localStorage.setItem(CLAVE, JSON.stringify(seleccion));
        localStorage.setItem(PENDIENTE, '1');
        contacto.beforeLogin();
      } catch {
        avisar('No pudimos conservar el horario para iniciar sesión. Permite el almacenamiento de este sitio e inténtalo de nuevo.');
        return;
      }
      location.href = `/api/app/auth/start?return=${encodeURIComponent('/upc/verano-2027/matricula/')}`;
      return;
    }
    contacto.authenticated(true);
    let token: string | undefined;
    try { token = localStorage.getItem(TOKEN) || undefined; } catch { /* nada */ }
    const r = await fetch('/api/matricula/horarios/guardar/', {
      method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, label: ETIQUETA, crns: seleccion.map((e) => e.crn), courses: seleccion.map((e) => ({ codigo: e.codigo, titulo: e.titulo })) }),
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) throw new Error(String(r.status));
    const data = await r.json().catch(() => ({}));
    try { if (data?.token) localStorage.setItem(TOKEN, data.token); localStorage.removeItem(PENDIENTE); } catch { /* nada */ }
    estadosCuenta.forEach(estadoCuenta => {
      estadoCuenta.hidden = false;
      estadoCuenta.textContent = seleccion.map(e => e.crn).join(',') === elegidas.map(e => e.crn).join(',')
        ? `Listo: tu horario «${ETIQUETA}» quedó en tu cuenta Campus. `
        : 'Guardamos tu selección anterior. Hay cambios nuevos pendientes de guardar. ';
      const ver = document.createElement('a');
      ver.href = '?horario=1';
      ver.textContent = 'Ver mis horarios guardados';
      estadoCuenta.append(ver);
    });
    void contacto.save();
  } catch {
    avisar('No pudimos guardarlo. Revisa que los NRC sigan disponibles e inténtalo otra vez.');
  } finally {
    guardando = false; pintar();
  }
}
botonesCuenta.forEach(button => button.addEventListener('click', () => void guardarEnCuenta()));

// De vuelta del login con un guardado pendiente: se guarda y se muestra el horario.
if (pendiente && elegidas.length) {
  dialogo?.showModal();
  void conSesion().then((dentro) => {
    if (dentro) void guardarEnCuenta();
    else { try { localStorage.removeItem(PENDIENTE); } catch { /* nada */ } }
  }).catch(() => avisar('No pudimos comprobar tu sesión. Tu selección sigue aquí; vuelve a pulsar Guardar.'));
}

document.querySelectorAll<HTMLDetailsElement>('[data-curso][open]').forEach(iniciarCurso);
pintar();

// «Mis horarios» de la app llega con ?horario=1: se abre el panel. Si este navegador no tiene nada,
// se trae el horario de verano guardado en la cuenta (o se pasa a la página EPE si es de allí).
async function abrirMiHorario() {
  dialogo?.showModal();
  if (elegidas.length) return;
  const otra = EPE ? '/upc/verano-2027/' : '/upc/verano-2027/epe/';
  const otraClave = EPE ? 'campus-verano-2027-horario' : 'campus-verano-2027-epe-horario';
  try { if (JSON.parse(localStorage.getItem(otraClave) ?? '[]').length) { location.replace(`${otra}?horario=1`); return; } } catch { /* nada */ }
  try {
    const r = await fetch('/api/matricula/sesion/', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw Error('session_unavailable');
    const sesion = await r.json();
    if (!sesion?.authenticated) return;
    const planes: { plan_id: number | string; label: string | null }[] = sesion.plans ?? [];
    const plan = planes.find(p => p.label === ETIQUETA);
    if (!plan) {
      if (planes.some(p => p.label === (EPE ? 'Verano 2027' : 'Verano 2027 EPE'))) location.replace(`${otra}?horario=1`);
      return;
    }
    const detalle = await fetch('/api/matricula/horarios/abrir/', {
      method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: sesion.schedule_token, plan_id: String(plan.plan_id) }), signal: AbortSignal.timeout(12000),
    });
    if (!detalle.ok) throw Error('plan_unavailable');
    const secciones: { crn?: string }[] = (await detalle.json()).secciones ?? [];
    if (elegidas.length) return;
    elegidas = secciones.flatMap(s => { const li = filas.get(String(s.crn)); return li ? [desdeFila(li)] : []; });
    guardar(); pintar();
  } catch {
    avisar('No pudimos traer tu horario guardado. Inténtalo otra vez.');
  }
}
if (new URLSearchParams(location.search).has('horario') && !dialogo?.open) void abrirMiHorario();
export {};
