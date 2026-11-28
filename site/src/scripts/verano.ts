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
    const pasaTexto = q.every((p) => (curso.dataset.q ?? '').includes(p));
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
  const activos = (carrera ? 1 : 0) + mods.size + sedes.size + diasOk.size;
  const cuenta = document.querySelector<HTMLElement>('[data-cuenta-filtros]');
  if (cuenta) { cuenta.hidden = !activos; cuenta.textContent = String(activos); }
  if (enlaceCarrera) {
    enlaceCarrera.hidden = !carrera;
    if (carrera) {
      enlaceCarrera.href = `/upc/verano-2027/${carrera}/`;
      const nombre = form.querySelector<HTMLSelectElement>('select[name="carrera"]')?.selectedOptions[0]?.text ?? '';
      enlaceCarrera.textContent = `Ver la página de ${nombre} →`;
    }
  }
}

form?.addEventListener('input', aplicar);
form?.addEventListener('change', aplicar);
document.querySelector('[data-limpiar]')?.addEventListener('click', () => {
  form?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((c) => { c.checked = false; });
  form?.querySelectorAll<HTMLSelectElement>('select').forEach((s) => { s.value = ''; });
  aplicar();
});

// En el celular los filtros empiezan cerrados para no tapar la lista.
const panel = form?.querySelector('details');
if (panel && matchMedia('(max-width: 860px)').matches) panel.open = false;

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

aplicar();
