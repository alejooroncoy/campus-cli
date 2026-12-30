// Actualiza la programación pública de verano UPC (src/data/upc-verano-2027.json) desde Banner.
//
//   node scripts/sync-verano-banner.mjs            escribe el JSON si algo cambió
//   node scripts/sync-verano-banner.mjs --dry-run  solo muestra el resumen
//   --summary <archivo>                            deja el resumen en Markdown
//   --db                                           lee y escribe la oferta en Postgres (VERANO_DATABASE_URL)
//                                                  en vez del JSON; deja `changed=true` en GITHUB_OUTPUT
//
// Banner responde sin sesión y con datos públicos. El buscador solo lista las secciones con
// cupo libre; las cerradas (llenas o sin cupos) se piden aparte con `chk_open_only=false` y se
// publican marcadas con `estado`, con su horario y docente reales. Una sección que deja de salir
// en ambas listas no se borra: se pregunta por su NRC y solo se retira si Banner dice que el NRC no
// existe y un NRC conocido sí responde.
// Las mallas (`carreras`) no salen de Banner: se conservan y solo se ajusta `en_verano`.
import { randomUUID } from 'node:crypto';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const BANNER = 'https://banner.upc.edu.pe/StudentRegistrationSsb/ssb';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const PAGE_SIZE = 500;
const PAUSE_MS = 400;
const TIMEOUT_MS = 30_000;
const CHECK_TIMEOUT_MS = 15_000;
const DATA_FILE = new URL('../src/data/upc-verano-2027.json', import.meta.url);

// Banner manda «Dise&ntilde;o» y «&Aacute;ngel». Se decodifica a texto plano: la página lo pinta como texto.
const MARKS = { acute: '́', grave: '̀', tilde: '̃', uml: '̈', circ: '̂', cedil: '̧' };
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ordm: 'º', ordf: 'ª', iexcl: '¡', iquest: '¿', deg: '°' };
export function decodeEntities(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z])(acute|grave|tilde|uml|circ|cedil);/gi, (_, letter, mark) => letter + MARKS[mark.toLowerCase()])
    .replace(/&([a-z]+);/gi, (match, name) => NAMED[name.toLowerCase()] ?? match)
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

// Lunes = 1 … domingo = 7, como en la página.
const DAYS = [['monday', 1], ['tuesday', 2], ['wednesday', 3], ['thursday', 4], ['friday', 5], ['saturday', 6], ['sunday', 7]];

/** «MON Pabellón Externo/Virtual» es una clase con horario que no se dicta en el campus. */
export const isVirtualPlace = (place) => /virtual|externo/i.test(place ?? '');
/** «SMI PABELLON C SM» → «SMI». */
export const campusCode = (place) => (place ?? '').trim().split(/\s+/)[0]?.toUpperCase() || null;

/**
 * Por qué una sección no admite inscripción, o null si está abierta.
 * 'sin_cupos': Banner la tiene con capacidad 0; 'llena': sin vacantes; 'cerrada': cerrada con vacantes.
 */
export function sectionState(row) {
  if (row.openSection !== false) return null;
  if (!(Number(row.maximumEnrollment) > 0)) return 'sin_cupos';
  return Number(row.seatsAvailable ?? 0) <= 0 ? 'llena' : 'cerrada';
}

/** Lo abierto manda: una fila cerrada solo entra si su NRC no está ya en la lista abierta. */
export function combineListings(open, closed) {
  const openCrns = new Set(open.map((r) => String(r.courseReferenceNumber)));
  const extra = closed.filter((r) => !openCrns.has(String(r.courseReferenceNumber)));
  return { rows: [...open, ...extra], closedCount: extra.length };
}

/** Una fila del buscador de Banner → el curso y su sección, con la forma de `verano.ts`. */
export function toSection(row) {
  const seen = new Set();
  const bloques = [];
  const sedesSet = new Set();
  let presencial = false;
  // meetingsFaculty trae una entrada por docente con el mismo horario: se deduplica por contenido.
  for (const entry of row.meetingsFaculty ?? []) {
    const time = entry.meetingTime ?? {};
    if (!time.beginTime || !time.endTime) continue;
    let lugar = decodeEntities(time.buildingDescription) || null;
    // Banner deja «Presencial» con el pabellón virtual de relleno cuando libera el aula: la clase
    // sigue siendo en la sede, solo que sin aula publicada. No es virtual.
    const enSede = /^presencial/i.test(decodeEntities(time.meetingTypeDescription)) || Boolean(lugar && !isVirtualPlace(lugar));
    if (enSede && isVirtualPlace(lugar)) lugar = null;
    const sede = enSede ? campusCode(lugar) ?? (decodeEntities(time.campus).toUpperCase() || null) : null;
    let added = false;
    for (const [name, dia] of DAYS) {
      if (!time[name]) continue;
      const bloque = { dia, inicio: time.beginTime, fin: time.endTime, lugar };
      const key = `${dia}|${bloque.inicio}|${bloque.fin}|${bloque.lugar}`;
      if (seen.has(key)) continue;
      seen.add(key);
      bloques.push(bloque);
      added = true;
    }
    if (added && enSede) { presencial = true; if (sede) sedesSet.add(sede); }
  }
  bloques.sort((a, b) => a.dia - b.dia || a.inicio.localeCompare(b.inicio) || a.fin.localeCompare(b.fin));

  const modalidad = !bloques.length ? 'grabado'
    : presencial ? 'presencial'
      : bloques.some((b) => !b.lugar) ? 'sin_local'
        : 'virtual';
  const sedes = [...sedesSet].sort();
  // El docente principal primero; el resto, en el orden de Banner.
  const faculty = [...(row.faculty ?? [])].sort((a, b) => Number(Boolean(b.primaryIndicator)) - Number(Boolean(a.primaryIndicator)));
  const profesores = [...new Set(faculty.map((f) => decodeEntities(f.displayName)).filter(Boolean))];
  const cupos = Number.isInteger(row.seatsAvailable) ? Math.max(0, row.seatsAvailable) : null;
  const estado = sectionState(row);

  return {
    code: `${row.subject ?? ''}${row.courseNumber ?? ''}`.replace(/\s+/g, '').toUpperCase(),
    title: decodeEntities(row.courseTitle),
    // Crédito variable («0 o 4»): vale el alto.
    creditos: Number(row.creditHourHigh ?? row.creditHourLow ?? row.creditHours ?? 0) || 0,
    area: decodeEntities(row.subjectDescription),
    section: { crn: String(row.courseReferenceNumber ?? ''), modalidad, sedes, profesores, cupos, bloques, ...(estado ? { estado } : {}) },
  };
}

const byCrn = (a, b) => Number(a.crn) - Number(b.crn) || a.crn.localeCompare(b.crn);
const sortKeys = (obj) => Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)));

/** Filas de Banner → `cursos`, ordenados por código y sus secciones por NRC. */
export function buildCourses(rows) {
  const courses = {};
  for (const row of rows) {
    const { code, title, creditos, area, section } = toSection(row);
    if (!code || !section.crn) continue;
    const course = courses[code] ??= { code, title, creditos, sections: [], area };
    course.creditos = Math.max(course.creditos, creditos);
    if (!course.sections.some((s) => s.crn === section.crn)) course.sections.push(section);
  }
  for (const course of Object.values(courses)) course.sections.sort(byCrn);
  return sortKeys(courses);
}

/**
 * Une lo que lista Banner hoy con lo que ya estaba publicado.
 *
 * `checks` dice qué pasó con cada NRC que dejó de listarse: 'missing' (Banner confirma que no
 * existe), 'exists' (está, pero lleno; `cupos` trae los reales si se pudieron leer) o
 * 'unknown'. Solo 'missing' retira. Lo demás conserva la sección; sus cupos pasan a los leídos o a
 * null (no se muestran), nunca quedan los de cuando tenía cupo.
 */
export function mergeOffering(previousCourses, freshCourses, checks = new Map()) {
  const courses = structuredClone(freshCourses);
  const listed = new Set(Object.values(freshCourses).flatMap((c) => c.sections.map((s) => s.crn)));
  // Mismos docentes secundarios en otro orden no es un cambio, pero si cambia el principal (profesores[0]) sí se actualiza.
  const previousTeachers = new Map(Object.values(previousCourses).flatMap((c) => c.sections.map((s) => [s.crn, s.profesores])));
  for (const course of Object.values(courses)) {
    for (const section of course.sections) {
      const before = previousTeachers.get(section.crn);
      if (before && before[0] === section.profesores[0] && before.length === section.profesores.length && before.every((p) => section.profesores.includes(p))) section.profesores = [...before];
    }
  }
  const kept = [];
  const retired = [];
  for (const course of Object.values(previousCourses)) {
    for (const section of course.sections) {
      if (listed.has(section.crn)) continue;
      const check = checks.get(section.crn) ?? { status: 'unknown' };
      if (check.status === 'missing') { retired.push({ code: course.code, crn: section.crn }); continue; }
      const target = courses[course.code] ??= { ...structuredClone(course), sections: [] };
      const copy = structuredClone(section);
      // Oculta por Banner = casi siempre llena. Sin cupos leídos no se muestran los de antes.
      copy.cupos = check.status === 'exists' && Number.isInteger(check.cupos) ? check.cupos : null;
      target.sections.push(copy);
      kept.push({ code: course.code, crn: section.crn, status: check.status });
    }
  }
  for (const course of Object.values(courses)) course.sections.sort(byCrn);
  return { courses: sortKeys(courses), kept, retired };
}

/**
 * Ajusta `en_verano` de las mallas a los cursos de hoy sin inventar equivalencias.
 * Quita los códigos que ya no tienen secciones y agrega el código propio del curso si ahora
 * se dicta. Las equivalencias (un código distinto al de la malla) no se deducen por nombre:
 * los nombres repetidos entre planes dan falsos positivos. Esas quedan como sugerencias.
 */
export function updateCurricula(carreras, courses) {
  const suggestions = [];
  const byTitle = new Map();
  for (const course of Object.values(courses)) {
    const key = plain(course.title);
    byTitle.set(key, [...(byTitle.get(key) ?? []), course.code]);
  }
  const next = carreras.map((carrera) => ({
    ...carrera,
    ciclos: carrera.ciclos.map(({ ciclo, cursos }) => ({
      ciclo,
      cursos: cursos.map((curso) => {
        // Una equivalencia que se queda sin secciones no se pierde: pasa a `en_verano_retirado` y
        // vuelve sola si el curso reabre. Las decidió una persona y no se pueden deducir de Banner.
        const known = [...new Set([...curso.en_verano, ...(curso.en_verano_retirado ?? [])])];
        const enVerano = known.filter((code) => courses[code]);
        if (curso.codigo && courses[curso.codigo] && !enVerano.includes(curso.codigo)) enVerano.unshift(curso.codigo);
        const retirado = known.filter((code) => !courses[code] && code !== curso.codigo);
        if (!enVerano.length) {
          const candidates = (byTitle.get(plain(curso.nombre)) ?? []).filter((code) => code !== curso.codigo);
          if (candidates.length) suggestions.push({ carrera: carrera.slug, ciclo, codigo: curso.codigo, nombre: curso.nombre, candidates });
        }
        const { en_verano_retirado: _, ...rest } = curso;
        return retirado.length ? { ...rest, en_verano: enVerano, en_verano_retirado: retirado } : { ...rest, en_verano: enVerano };
      }),
    })),
  }));
  return { carreras: next, suggestions };
}

export const plain = (text) => (text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();

const countSections = (courses) => Object.values(courses).reduce((n, c) => n + c.sections.length, 0);

/** JSON con las claves ordenadas: jsonb de Postgres reordena las claves y eso no es un cambio. */
export const stable = (value) => JSON.stringify(value, (_, v) => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));

/** El JSON nuevo, o null si no cambió nada más que la hora. */
export function nextDocument(previous, courses, carreras, now = new Date()) {
  // EPE no tiene mallas publicadas: sin `carreras` el documento queda sin ellas.
  const next = { ...previous, actualizado: previous.actualizado, secciones: countSections(courses), cursos: courses, ...(carreras ? { carreras } : {}) };
  if (stable(next) === stable(previous)) return null;
  return { ...next, actualizado: now.toISOString() };
}

/** Texto de Banner dentro de Markdown: sin enlaces, menciones ni marcado. */
export const md = (text) => String(text ?? '').replace(/[\\`*_[\]()<>#|!~@]/g, '\\$&');

/** Resumen en Markdown para el PR y la consola. */
export function summarize(previous, next, { kept = [], retired = [], suggestions = [], listed = 0, closed = 0 } = {}) {
  const before = new Set(Object.keys(previous.cursos));
  const after = new Set(Object.keys(next.cursos));
  const added = [...after].filter((c) => !before.has(c));
  const removed = [...before].filter((c) => !after.has(c));
  const crns = (doc) => new Set(Object.values(doc.cursos).flatMap((c) => c.sections.map((s) => s.crn)));
  const [oldCrns, newCrns] = [crns(previous), crns(next)];
  const newSections = [...newCrns].filter((c) => !oldCrns.has(c)).length;
  const label = (doc, code) => `\`${code}\` ${md(doc.cursos[code].title)} (${doc.cursos[code].sections.length})`;
  const lines = [
    `**${previous.periodo ?? previous.term}**: ${previous.secciones} → ${next.secciones} secciones, ` +
      `${before.size} → ${after.size} cursos. Banner lista hoy ${listed}.`,
    '',
    `- Secciones nuevas: ${newSections}`,
    `- Cerradas en Banner (llenas o sin cupos), con su horario: ${closed}`,
    `- Ocultas por Banner y conservadas (llenas o sin confirmar): ${kept.length}` +
      (kept.some((k) => k.status !== 'exists') ? ` (${kept.filter((k) => k.status !== 'exists').length} sin confirmar)` : ''),
    `- Retiradas (NRC inexistente, con control positivo): ${retired.length}` +
      (retired.length ? ` — ${retired.map((r) => `${r.code}/${r.crn}`).join(', ')}` : ''),
  ];
  if (added.length) lines.push('', `**Cursos nuevos (${added.length})**`, ...added.map((c) => `- ${label(next, c)}`));
  if (removed.length) lines.push('', `**Cursos retirados (${removed.length})**`, ...removed.map((c) => `- ${label(previous, c)}`));
  if (suggestions.length) {
    lines.push('', '**Posibles equivalencias de malla por revisar** (mismo nombre, otro código; no se agregan solas)');
    const seen = new Set();
    for (const s of suggestions) {
      const key = `${s.codigo}|${s.candidates.join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push(`- ${md(s.nombre)} (${s.codigo ?? 'electivo'}, ${s.carrera} ciclo ${s.ciclo}) → ${s.candidates.map((c) => `\`${c}\``).join(', ')}`);
    }
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- red

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Banner fija el ciclo en la sesión y el filtro se queda pegado: una sesión nueva por consulta. */
async function openSession(term, fetchImpl) {
  const jar = [];
  const collect = (response) => { for (const c of response.headers.getSetCookie?.() ?? []) jar.push(c.split(';')[0]); };
  const uniqueSessionId = randomUUID();
  const first = await fetchImpl(`${BANNER}/classSearch/classSearch`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!first.ok) throw Error(`Banner respondió ${first.status} al abrir la búsqueda.`);
  collect(first);
  const termResponse = await fetchImpl(`${BANNER}/term/search?mode=search`, {
    method: 'POST',
    headers: { 'user-agent': UA, cookie: jar.join('; '), 'content-type': 'application/x-www-form-urlencoded', 'x-requested-with': 'XMLHttpRequest' },
    body: new URLSearchParams({ term, studyPath: '', studyPathText: '', startDatepicker: '', endDatepicker: '', uniqueSessionId }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!termResponse.ok) throw Error(`Banner respondió ${termResponse.status} al elegir el ciclo ${term}.`);
  collect(termResponse);
  return { cookie: jar.join('; '), uniqueSessionId };
}

/**
 * Todas las secciones que lista el buscador para el ciclo. Falla antes que devolver media oferta.
 * Con `openOnly: false` pide `chk_open_only=false`: Banner devuelve entonces solo las cerradas.
 */
export async function fetchTerm(term, fetchImpl = fetch, { openOnly = true } = {}) {
  const { cookie, uniqueSessionId } = await openSession(term, fetchImpl);
  const rows = [];
  let total = Infinity;
  while (rows.length < total) {
    const url = `${BANNER}/searchResults/searchResults?txt_term=${encodeURIComponent(term)}&startDatepicker=&endDatepicker=` +
      `&uniqueSessionId=${uniqueSessionId}&pageOffset=${rows.length}&pageMaxSize=${PAGE_SIZE}&sortColumn=subjectDescription&sortDirection=asc` +
      (openOnly ? '' : '&chk_open_only=false');
    const response = await fetchImpl(url, { headers: { 'user-agent': UA, cookie, 'x-requested-with': 'XMLHttpRequest' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw Error(`Banner respondió ${response.status} en la página ${rows.length}.`);
    const body = await response.json();
    if (body.success === false) throw Error('Banner rechazó la búsqueda (success=false).');
    if (total === Infinity) total = Number(body.totalCount ?? 0);
    const page = body.data ?? [];
    if (!page.length) break;
    rows.push(...page);
    await sleep(PAUSE_MS);
  }
  // Son varias consultas ordenadas por un campo con empates: una página puede repetir filas de
  // otra y dejar fuera algunas. Se cuenta por NRC, no por filas.
  const unique = [...new Map(rows.map((r) => [String(r.courseReferenceNumber), r])).values()];
  if (unique.length < total) throw Error(`Descarga incompleta: ${unique.length} NRC distintos de ${total}. No se toca el JSON.`);
  const wrongTerm = unique.find((r) => r.term && r.term !== term);
  if (wrongTerm) throw Error(`Banner devolvió secciones de ${wrongTerm.term} al pedir ${term}.`);
  return unique;
}

/**
 * Qué dice Banner de un NRC que el buscador ya no lista.
 * getClassDetails con la etiqueta del NRC → existe; HTTP 500 con «SectionDecorator … [null]» →
 * no existe (un ciclo inválido da lo mismo, por eso el control positivo). Lo demás, inconcluso.
 */
export async function checkCrn(term, crn, fetchImpl = fetch) {
  const query = `term=${encodeURIComponent(term)}&courseReferenceNumber=${encodeURIComponent(crn)}`;
  try {
    const details = await fetchImpl(`${BANNER}/searchResults/getClassDetails?${query}`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    const html = await details.text();
    if (details.status === 500 && /SectionDecorator/.test(html) && /\[null\]/.test(html)) return { status: 'missing' };
    const escaped = crn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!details.ok || !new RegExp(`id="courseReferenceNumber">\\s*${escaped}\\s*<`).test(html)) return { status: 'unknown' };
    const enrollment = await fetchImpl(`${BANNER}/searchResults/getEnrollmentInfo?${query}`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    const seats = enrollment.ok ? (await enrollment.text()).match(/Enrollment Seats Available:\s*<\/span>\s*<span[^>]*>\s*(-?\d+)/) : null;
    return { status: 'exists', cupos: seats ? Math.max(0, Number(seats[1])) : undefined };
  } catch {
    return { status: 'unknown' };
  }
}

/** Comprueba los NRC ocultos. Sin un control positivo que funcione, ningún 'missing' vale. */
export async function checkHidden(term, crns, controlCrn, check = checkCrn) {
  const checks = new Map();
  if (!crns.length) return { checks, controlOk: true };
  const controlWorks = async () => Boolean(controlCrn) && (await check(term, controlCrn)).status === 'exists';
  // El control va antes y después: si Banner se degrada a mitad y responde el mismo error a todo,
  // ningún «no existe» de esta corrida vale.
  let controlOk = await controlWorks();
  for (const crn of crns) {
    await sleep(PAUSE_MS);
    checks.set(crn, await check(term, crn));
  }
  if (controlOk) controlOk = await controlWorks();
  if (!controlOk) for (const [crn, result] of checks) if (result.status === 'missing') checks.set(crn, { status: 'unknown' });
  return { checks, controlOk };
}

// ---------------------------------------------------------------- ejecución

/**
 * Un programa del verano (Pregrado o EPE): lee su ciclo de Banner y lo une a lo ya publicado.
 * `previous` es el documento vigente; con `curricula` también ajusta `en_verano` de las mallas.
 */
async function syncProgram(previous, { curricula, label }) {
  const term = previous.term;
  const open = await fetchTerm(term);
  // Las cerradas son un extra: si su lista falla, esas secciones siguen por el camino de antes (NRC por NRC).
  let closedRows = [];
  try { closedRows = await fetchTerm(term, fetch, { openOnly: false }); } catch (error) {
    console.warn(`${label}: no se pudieron leer las secciones cerradas (${error.message}); se comprueban por NRC.`);
  }
  const { rows, closedCount } = combineListings(open, closedRows);
  const fresh = buildCourses(rows);
  const listedCount = Object.values(fresh).reduce((n, c) => n + c.sections.length, 0);
  // Una caída así no es la universidad cerrando cursos: es una descarga mala. Se mide sobre la lista
  // abierta sola: las cerradas no deben tapar una lista abierta vacía o recortada.
  const openCount = new Set(open.map((r) => String(r.courseReferenceNumber))).size;
  if (openCount < previous.secciones * 0.5) {
    throw Error(`${label}: Banner lista ${openCount} secciones abiertas y había ${previous.secciones}. Se aborta sin tocar nada.`);
  }

  const listed = new Set(rows.map((r) => String(r.courseReferenceNumber)));
  const hidden = Object.values(previous.cursos).flatMap((c) => c.sections.map((s) => s.crn)).filter((crn) => !listed.has(crn));
  const { checks, controlOk } = await checkHidden(term, hidden, open[0] && String(open[0].courseReferenceNumber));
  if (!controlOk) console.warn(`${label}: el NRC de control no respondió: no se retira ninguna sección hoy.`);

  const { courses, kept, retired } = mergeOffering(previous.cursos, fresh, checks);
  let carreras;
  let suggestions = [];
  if (curricula) {
    const updated = updateCurricula(previous.carreras, courses);
    carreras = updated.carreras;
    // Solo se sugiere lo que trae un curso nuevo; las equivalencias viejas ya las decidió una persona.
    suggestions = updated.suggestions
      .map((s) => ({ ...s, candidates: s.candidates.filter((code) => !previous.cursos[code]) }))
      .filter((s) => s.candidates.length);
  }
  const next = nextDocument(previous, courses, carreras);
  const summary = next ? summarize(previous, next, { kept, retired, suggestions, listed: openCount, closed: closedCount }) : null;
  return { next, summary, listedCount };
}

async function main(args) {
  const dryRun = args.includes('--dry-run');
  const summaryAt = args.indexOf('--summary');
  const summaryFile = summaryAt >= 0 ? args[summaryAt + 1] : null;
  const fileDoc = JSON.parse(await readFile(DATA_FILE, 'utf8'));
  // EPE vive en `epe` del mismo JSON: otro ciclo de Banner (202705) con sus propios NRC.
  const { epe: fileEpe, ...filePregrado } = fileDoc;
  // Con --db la oferta vigente es la de la base; la primera vez (sin fila) se siembra con el JSON del repo.
  const useDb = args.includes('--db');
  let db = null;
  let sql = null;
  let previous = filePregrado;
  let previousEpe = fileEpe ?? null;
  const seeding = { pregrado: false, epe: false };
  if (useDb) {
    const url = process.env.VERANO_DATABASE_URL;
    if (!url) throw Error('Falta VERANO_DATABASE_URL para usar --db.');
    db = await import('./verano-db.mjs');
    sql = db.connect(url);
    try {
      const row = await db.loadOffering(sql, fileDoc.term);
      if (row && db.validOffering(row, fileDoc.term)) previous = db.mergeIntoDocument(filePregrado, row);
      else if (row) throw Error('La fila de la base no es válida: se aborta sin tocarla.');
      else { seeding.pregrado = true; console.log('La base no tiene esta oferta todavía: se siembra con el JSON del repo.'); }
      if (fileEpe) {
        const rowEpe = await db.loadOffering(sql, fileEpe.term);
        if (rowEpe && db.validOffering(rowEpe, fileEpe.term)) previousEpe = db.mergeEpe(fileEpe, rowEpe);
        else if (rowEpe) throw Error('La fila EPE de la base no es válida: se aborta sin tocarla.');
        else { seeding.epe = true; console.log('La base no tiene la oferta EPE todavía: se siembra con el JSON del repo.'); }
      }
    } catch (error) {
      await sql.end({ timeout: 5 });
      throw error;
    }
  }

  // Un programa que falla no deja al otro sin guardar: se guarda lo que salió bien y la corrida termina en error.
  const failures = [];
  const attempt = async (label, run) => {
    try { return await run(); } catch (error) { failures.push(`${label}: ${error.message}`); console.error(`${label}: ${error.message}`); return null; }
  };
  const results = {
    pregrado: await attempt('Pregrado', () => syncProgram(previous, { curricula: true, label: 'Pregrado' })),
    epe: previousEpe ? await attempt('EPE', () => syncProgram(previousEpe, { curricula: false, label: 'EPE' })) : null,
  };
  if (!results.pregrado && !results.epe) {
    await sql?.end({ timeout: 5 });
    throw Error(failures.join(' | '));
  }
  const { pregrado, epe } = results;
  const parts = [['Pregrado', pregrado], ['EPE', epe]].filter(([, r]) => r);
  for (const [label, r] of parts) {
    if (!r.next) console.log(`${label}: sin cambios, Banner lista ${r.listedCount} secciones y la página ya las tiene.`);
    else console.log(r.summary);
  }
  const summary = parts.filter(([, r]) => r.summary).map(([label, r]) => `### ${label}\n\n${r.summary}`).join('\n\n');
  if (summaryFile && summary) await writeFile(summaryFile, summary + '\n');

  const docPregrado = pregrado ? (pregrado.next ?? (seeding.pregrado ? previous : null)) : null;
  const docEpe = epe ? (epe.next ?? (seeding.epe ? previousEpe : null)) : null;
  if (useDb) {
    try {
      // Sin fila previa se guarda aunque Banner coincida con el JSON: es la siembra.
      if (!dryRun) {
        if (docPregrado) await db.saveOffering(sql, docPregrado);
        if (docEpe) await db.saveOffering(sql, docEpe);
      }
      const changed = Boolean(docPregrado || docEpe) && !dryRun;
      if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
    } finally {
      await sql.end({ timeout: 5 });
    }
  } else if ((pregrado?.next || epe?.next) && !dryRun) {
    const out = { ...(pregrado?.next ?? previous), ...(previousEpe ? { epe: epe?.next ?? previousEpe } : {}) };
    await writeFile(DATA_FILE, JSON.stringify(out) + '\n');
  }
  if (failures.length) throw Error(`Falló ${failures.length} de ${failures.length + parts.length} programas: ${failures.join(' | ')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exit(1); });
}
