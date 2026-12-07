// Antes de compilar: si hay VERANO_DATABASE_URL, trae la oferta de verano de la base y reescribe
// src/data/upc-verano-2027.json en el build. Si falla cualquier cosa, el build sigue con el JSON
// del repo: una base caída no debe tumbar el sitio.
//
//   node scripts/pull-verano-data.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { connect, loadOffering, mergeEpe, mergeIntoDocument, validOffering } from './verano-db.mjs';

const DATA_FILE = new URL('../src/data/upc-verano-2027.json', import.meta.url);

export async function pullVerano({ env = process.env, read = readFile, write = writeFile, open = connect, log = console } = {}) {
  const url = env.VERANO_DATABASE_URL;
  if (!url) { log.log('verano: sin VERANO_DATABASE_URL, se usa el JSON del repo.'); return 'repo'; }
  let sql;
  try {
    const fileDoc = JSON.parse(await read(DATA_FILE, 'utf8'));
    sql = open(url);
    const row = await loadOffering(sql, fileDoc.term);
    if (!validOffering(row, fileDoc.term)) { log.warn('verano: la base no tiene una oferta válida, se usa el JSON del repo.'); return 'repo'; }
    const doc = mergeIntoDocument(fileDoc, row);
    // EPE es opcional: sin fila válida se queda con la del JSON del repo.
    // Un fallo solo de la consulta EPE no debe tirar la oferta de Pregrado que ya se leyó bien.
    if (fileDoc.epe) {
      try {
        const rowEpe = await loadOffering(sql, fileDoc.epe.term);
        if (validOffering(rowEpe, fileDoc.epe.term)) doc.epe = mergeEpe(fileDoc.epe, rowEpe);
        else log.warn('verano: la base no tiene una oferta EPE válida, se usa la del JSON del repo.');
      } catch (error) {
        log.warn(`verano: no se pudo leer la oferta EPE (${error.message}), se usa la del JSON del repo.`);
      }
    }
    await write(DATA_FILE, JSON.stringify(doc) + '\n');
    log.log(`verano: oferta de la base (${row.secciones} secciones, ${row.actualizado}).`);
    return 'base';
  } catch (error) {
    log.warn(`verano: no se pudo leer la base (${error.message}), se usa el JSON del repo.`);
    return 'repo';
  } finally {
    await sql?.end({ timeout: 5 }).catch(() => {});
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await pullVerano();
