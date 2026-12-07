// Oferta de verano en Postgres: la escribe el sync de Banner y la lee el build del sitio.
// Se guardan solo los cursos con sus secciones; las mallas curadas viven en el JSON del repo.
import postgres from 'postgres';
import { updateCurricula } from './sync-verano-banner.mjs';

export const connect = (url) => postgres(url, { max: 1, prepare: false, connect_timeout: 10, idle_timeout: 5, onnotice: () => {} });

/** La fila de un período, o null si todavía no se sembró. */
export async function loadOffering(sql, term) {
  const [row] = await sql`select term, cursos, secciones, actualizado from upc_verano_oferta where term = ${term}`;
  return row ? { term: row.term, cursos: row.cursos, secciones: row.secciones, actualizado: new Date(row.actualizado).toISOString() } : null;
}

export async function saveOffering(sql, doc) {
  await sql`
    insert into upc_verano_oferta (term, cursos, secciones, actualizado)
    values (${doc.term}, ${sql.json(doc.cursos)}, ${doc.secciones}, ${doc.actualizado})
    on conflict (term) do update
      set cursos = excluded.cursos, secciones = excluded.secciones, actualizado = excluded.actualizado, updated_at = now()`;
}

/** Una fila de la base es usable si tiene cursos con secciones y cuenta lo mismo que dice. */
export function validOffering(row, term) {
  if (!row || row.term !== term || !row.cursos || typeof row.cursos !== 'object') return false;
  const total = Object.values(row.cursos).reduce((n, c) => n + (Array.isArray(c?.sections) ? c.sections.length : 0), 0);
  return total > 0 && total === row.secciones && !Number.isNaN(Date.parse(row.actualizado));
}

/** El documento completo de la página: cursos de la base, mallas del repo con `en_verano` recalculado. */
export function mergeIntoDocument(fileDoc, row) {
  return {
    ...fileDoc,
    actualizado: row.actualizado,
    secciones: row.secciones,
    cursos: row.cursos,
    carreras: updateCurricula(fileDoc.carreras, row.cursos).carreras,
  };
}

/** El bloque EPE del documento: los cursos de la base sobre los metadatos del JSON (sin mallas). */
export function mergeEpe(fileEpe, row) {
  return { ...fileEpe, actualizado: row.actualizado, secciones: row.secciones, cursos: row.cursos };
}
