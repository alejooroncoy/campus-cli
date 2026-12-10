// Solo lectura. Ejecutar con DATABASE_URL del catálogo de Campus; nunca guarda reseñas privadas.
import { readFile, writeFile } from 'node:fs/promises';
import postgres from 'postgres';
import { matchInstructors } from '../src/lib/instructor-name.mjs';
const data = JSON.parse(await readFile(new URL('../src/data/upc-verano-2027.json', import.meta.url), 'utf8'));
if (!process.env.DATABASE_URL) throw Error('DATABASE_URL es necesaria para verificar los profesores.');
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {}, connection: { default_transaction_read_only: 'on', statement_timeout: 20000 } });
try {
  const professors = await sql.begin('read only', tx => tx`select id,slug,first_name,last_name,full_name from professor
    where university_id=resolve_university('UPC') and active`);
  const names = Object.values(data.cursos).flatMap(course => course.sections.flatMap(section => section.profesores));
  const byName = matchInstructors(names, professors);
  await writeFile(new URL('../src/data/upc-verano-profes.json', import.meta.url), JSON.stringify({ term: data.term, checkedAt: new Date().toISOString(), byName }, null, 2) + '\n');
  console.log(`Verano: ${Object.keys(byName).length} nombres completos inequívocos de ${new Set(names).size}. Sin escrituras a la base.`);
} finally { await sql.end(); }
