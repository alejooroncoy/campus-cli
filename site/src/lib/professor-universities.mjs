// Universidades con fichas públicas de profesores (/profes/<slug>/). Lista cerrada y la misma que
// acepta el backend (campus-profes, public-universities.ts): un slug que no esté aquí es un 404,
// nunca el catálogo de otra universidad.
//
// La UPC es la universidad por defecto: el backend anterior no enviaba `universitySlug` y sus
// respuestas siguen siendo de la UPC. Sus fuentes propias (ProfeMatch, Banner, sílabos y el snapshot
// de Recomienda Profe) solo se aplican a fichas de la UPC, aunque otra universidad tenga el mismo slug.
//
// `misProfesoresOrigin` es el sitio de MisProfesores de cada universidad: Palermo está en el de
// Argentina; las peruanas, en el de Perú.
const peru='https://peru.misprofesores.com';
export const PROFESSOR_UNIVERSITIES=Object.freeze([
 Object.freeze({slug:'upc',shortName:'UPC',name:'Universidad Peruana de Ciencias Aplicadas',schemaName:'Universidad Peruana de Ciencias Aplicadas (UPC)',misProfesoresOrigin:peru}),
 Object.freeze({slug:'upn',shortName:'UPN',name:'Universidad Privada del Norte',schemaName:'Universidad Privada del Norte (UPN)',misProfesoresOrigin:peru}),
 Object.freeze({slug:'ulima',shortName:'Ulima',name:'Universidad de Lima',schemaName:'Universidad de Lima',misProfesoresOrigin:peru}),
 Object.freeze({slug:'palermo',shortName:'Palermo',name:'Universidad de Palermo',schemaName:'Universidad de Palermo',misProfesoresOrigin:'https://argentina.misprofesores.com'}),
 Object.freeze({slug:'ucv',shortName:'UCV',name:'Universidad César Vallejo',schemaName:'Universidad César Vallejo (UCV)',misProfesoresOrigin:peru}),
]);
export const DEFAULT_PROFESSOR_UNIVERSITY='upc';
export const PROFESSOR_UNIVERSITY_SLUGS=Object.freeze(PROFESSOR_UNIVERSITIES.map(u=>u.slug));
/** La universidad de la lista cerrada con ese slug, o null. */
export const professorUniversity=slug=>PROFESSOR_UNIVERSITIES.find(u=>u.slug===slug)??null;
/** La universidad de una respuesta del backend; sin `universitySlug` (backend anterior) es la UPC. */
export const universityOf=data=>professorUniversity(data?.universitySlug)??professorUniversity(DEFAULT_PROFESSOR_UNIVERSITY);
/** ProfeMatch, Banner, sílabos y Recomienda Profe existen solo para la UPC. */
export const hasUPCSources=data=>universityOf(data).slug==='upc';
const nameKey=value=>String(value??'').normalize('NFD').replace(/[̀-ͯ]/g,'').trim().toLowerCase();
/**
 * ¿La universidad confirmada en el perfil del alumno es la de esta ficha? Se compara por nombre
 * oficial (con o sin tildes) o por nombre corto, sin distinguir mayúsculas: la base puede guardar
 * "Cesar" o "César" y "ULIMA" o "Ulima".
 */
export function sessionMatchesUniversity(sessionUniversity,slug){
 const university=professorUniversity(slug);
 if(!university||!sessionUniversity)return false;
 return nameKey(sessionUniversity.name)===nameKey(university.name)||nameKey(sessionUniversity.shortName)===nameKey(university.shortName);
}
