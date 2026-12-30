// Programación pública de verano UPC, cruzada con las mallas oficiales.
// El JSON lo genera campus-profes desde Banner (solo datos públicos).
import data from '../data/upc-verano-2027.json';
import referencia from '../data/upc-verano-explora.json';

export type Bloque = { dia: number; inicio: string; fin: string; lugar: string | null };
// estado: solo en las que Banner tiene cerradas (su buscador las esconde; el actualizador las pide aparte).
export type EstadoSeccion = 'llena' | 'sin_cupos' | 'cerrada';
export type Seccion = { crn: string; modalidad: string; sedes: string[]; profesores: string[]; cupos: number | null; bloques: Bloque[]; estado?: EstadoSeccion };
// creditos: los de Banner. En los cursos de crédito variable («0 o 4») es el valor alto.
export type Curso = { code: string; title: string; creditos: number; sections: Seccion[]; area?: string };
// en_verano_retirado: equivalencias que hoy no tienen secciones; el actualizador las devuelve si el curso reabre.
export type CursoMalla = { codigo: string | null; nombre: string; tipo: string; en_verano: string[]; en_verano_retirado?: string[] };
export type Carrera = { slug: string; nombre: string; anio_malla: number | null; ciclos: { ciclo: number; cursos: CursoMalla[] }[] };

type Programa = { universidad: string; term: string; periodo: string; actualizado: string; secciones: number; cursos: Record<string, Curso> };
export const verano = data as unknown as Programa & { carreras: Carrera[]; epe?: Programa };
/** Verano 2027 EPE (Banner 202705): otro ciclo con sus propios NRC, sin mallas publicadas. */
export const epe = verano.epe;

export const BASE = '/upc/verano-2027/';
export const ORIGIN = 'https://campuscli.com';

const DIAS = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const SEDES: Record<string, string> = {
  MON: 'Monterrico', SIS: 'San Isidro', SMI: 'San Miguel', VIL: 'Villa', HUB: 'Hub San Miguel',
};
const MODALIDADES: Record<string, string> = {
  presencial: 'Presencial', virtual: 'Virtual en vivo', grabado: 'Asíncrono', sin_local: 'Sin aula publicada',
};

/** "0800" → "8:00"; un fin en :59 o :29 es el bloque que acaba a la hora siguiente. */
function hora(hhmm: string, fin = false) {
  let h = Number(hhmm.slice(0, 2)), m = Number(hhmm.slice(2, 4));
  if (fin && (m === 59 || m === 29)) { m += 1; if (m === 60) { m = 0; h += 1; } }
  return `${h}:${String(m).padStart(2, '0')}`;
}

export function horario(bloques: Bloque[]) {
  const grupos = new Map<string, number[]>();
  for (const b of bloques) {
    const rango = `${hora(b.inicio)}–${hora(b.fin, true)}`;
    grupos.set(rango, [...(grupos.get(rango) ?? []), b.dia]);
  }
  return [...grupos].map(([rango, dias]) => `${[...new Set(dias)].sort().map((d) => DIAS[d] ?? '').join(', ')} ${rango}`).join(' · ');
}

// Siempre con «0 cupos» delante: el alumno tiene que ver que hoy no puede matricularse ahí.
const ESTADOS: Record<EstadoSeccion, string> = { llena: '0 cupos · sección llena', sin_cupos: '0 cupos · Banner aún no habilita vacantes', cerrada: '0 cupos · cerrada en Banner' };
export const estadoSeccion = (e: EstadoSeccion) => ESTADOS[e] ?? '0 cupos · cerrada en Banner';
/** Un curso cuenta como ofrecido aunque todas sus secciones estén cerradas, pero se avisa en su cabecera. */
export const sinCuposEnCurso = (curso: Curso) => curso.sections.length > 0 && curso.sections.every((s) => s.estado);

export const creditos = (n: number) => `${n} ${n === 1 ? 'crédito' : 'créditos'}`;
export const sede = (codigo: string) => SEDES[codigo] ?? codigo;
export const modalidad = (m: string) => MODALIDADES[m] ?? m;

export function fechaActualizado() {
  return new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Lima' })
    .format(new Date(verano.actualizado));
}

/** Título de la página de una carrera. Google corta cerca de los 60 caracteres: si el nombre es largo, cede el final. */
export function tituloCarrera(nombre: string) {
  const base = `${nombre} UPC: cursos de verano 2027`;
  return [`${base} y horarios | Campus`, `${base} | Campus`].find((t) => t.length <= 60) ?? base;
}

export function resumenCurso(curso: Curso) {
  const mods = [...new Set(curso.sections.map((s) => modalidad(s.modalidad)))];
  const sedes = [...new Set(curso.sections.flatMap((s) => s.sedes.map(sede)))];
  return { secciones: curso.sections.length, mods, sedes };
}

export const MODALIDADES_FILTRO = [
  { key: 'presencial', label: 'Presencial' },
  { key: 'virtual', label: 'Virtual en vivo' },
  { key: 'grabado', label: 'Asíncrono' },
] as const;
export const DIAS_FILTRO = [1, 2, 3, 4, 5, 6].map((d) => ({ key: d, label: DIAS[d] }));

/** Sedes presentes en la programación, de más a menos secciones. */
export function sedesFiltro(cursos: Record<string, Curso> = verano.cursos) {
  const n = new Map<string, number>();
  for (const c of Object.values(cursos)) for (const s of c.sections) for (const sd of s.sedes) n.set(sd, (n.get(sd) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([key]) => ({ key, label: sede(key) }));
}

/** Para cada código, en qué carreras y ciclo de la malla aparece ("slug:ciclo"). */
let porCursoCache: Map<string, Set<string>> | null = null;
export function carrerasPorCurso() {
  if (porCursoCache) return porCursoCache;
  const m = new Map<string, Set<string>>();
  for (const c of verano.carreras) for (const { ciclo, cursos } of c.ciclos) for (const x of cursos) for (const code of x.en_verano) {
    m.set(code, (m.get(code) ?? new Set()).add(`${c.slug}:${ciclo}`));
  }
  porCursoCache = m;
  return m;
}

const nombres = new Map(verano.carreras.map((c) => [c.slug, c.nombre]));
/** Carreras de un curso, sin repetir (con el primer ciclo en que aparece), ordenadas por nombre. */
export function carrerasDeCurso(code: string) {
  const porSlug = new Map<string, number>();
  for (const par of carrerasPorCurso().get(code) ?? []) {
    const [slug, ciclo] = par.split(':');
    const n = Number(ciclo);
    if (!porSlug.has(slug) || n < porSlug.get(slug)!) porSlug.set(slug, n);
  }
  return [...porSlug].map(([slug, ciclo]) => ({ slug, ciclo, nombre: nombres.get(slug) ?? slug }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

export const dias = (s: Seccion) => [...new Set(s.bloques.map((b) => b.dia))].sort();
export const diaCorto = (d: number) => DIAS[d] ?? '';
export const rango = (b: Bloque) => `${hora(b.inicio)}–${hora(b.fin, true)}`;

/** Cursos de la malla con secciones en verano, en orden de ciclo, sin repetir código. */
export function cursosDeCarrera(carrera: Carrera) {
  const vistos = new Set<string>();
  const ofrecidos: { ciclo: number; curso: CursoMalla; codigos: string[] }[] = [];
  const pendientes: { ciclo: number; curso: CursoMalla }[] = [];
  for (const { ciclo, cursos } of carrera.ciclos) {
    for (const curso of cursos) {
      const codigos = curso.en_verano.filter((c) => verano.cursos[c] && !vistos.has(c));
      if (curso.en_verano.length) {
        codigos.forEach((c) => vistos.add(c));
        if (codigos.length) ofrecidos.push({ ciclo, curso, codigos });
      } else if (curso.codigo || curso.tipo !== 'electivo') {
        pendientes.push({ ciclo, curso });
      }
    }
  }
  const total = carrera.ciclos.reduce((n, c) => n + c.cursos.filter((x) => x.codigo || x.tipo !== 'electivo').length, 0);
  return { ofrecidos, pendientes, total };
}


// Área de la materia en Banner (subjectDescription), legible: «CIENCIAS DE LA COMPUTACION» → «Ciencias de la Computación».
const TILDES: Record<string, string> = {
  computacion: 'Computación', administracion: 'Administración', comunicacion: 'Comunicación', economia: 'Economía',
  ingenieria: 'Ingeniería', psicologia: 'Psicología', musica: 'Música', diseno: 'Diseño', gestion: 'Gestión',
  informacion: 'Información', matematica: 'Matemática', matematicas: 'Matemáticas', fisica: 'Física', quimica: 'Química',
  biologia: 'Biología', nutricion: 'Nutrición', educacion: 'Educación', politicas: 'Políticas', electronica: 'Electrónica',
  mecatronica: 'Mecatrónica', hoteleria: 'Hotelería', gastronomia: 'Gastronomía', odontologia: 'Odontología',
  traduccion: 'Traducción', interpretacion: 'Interpretación', arquitectura: 'Arquitectura', humanidades: 'Humanidades',
  tecnologia: 'Tecnología', estadistica: 'Estadística', enfermeria: 'Enfermería', farmacia: 'Farmacia', escenicas: 'Escénicas',
  basicas: 'Básicas', idiomas: 'Idiomas', investigacion: 'Investigación', fotografia: 'Fotografía', publicidad: 'Publicidad',
};
const MENORES = new Set(['y', 'e', 'de', 'del', 'el', 'la', 'las', 'los', 'en', 'para']);
export function areaLegible(raw?: string) {
  if (!raw) return '';
  return raw.toLowerCase().split(/(\s+)/).map((w, i) => {
    if (!/[a-záéíóúñ]/.test(w)) return w;
    const base = w.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (i > 0 && MENORES.has(base)) return w;
    return TILDES[base] ?? w.charAt(0).toUpperCase() + w.slice(1);
  }).join('');
}


// La UPC publica una lista referencial por programa, distinta de la programación de Banner.
export type ProgramaReferencia = 'pregrado' | 'epe';
const codigosPorPrograma = {
  pregrado: new Set<string>(referencia.codigosPorPrograma.pregrado),
  epe: new Set<string>(referencia.codigosPorPrograma.epe),
};
const equivalencias = referencia.equivalencias as Record<string, string>;
export const REFERENCIA_UPC_URL = referencia.fuente;

/** Solo cuenta un código exacto o una equivalencia curada que figure en el mismo programa. */
export function listadoEnReferenciaUPC(codigo: string, programa: ProgramaReferencia) {
  const codigos = codigosPorPrograma[programa];
  return codigos.has(codigo) || codigos.has(equivalencias[codigo] ?? '');
}
export const sinReferenciaUPC = (cursos: Curso[], programa: ProgramaReferencia) =>
  cursos.filter((curso) => !listadoEnReferenciaUPC(curso.code, programa));
