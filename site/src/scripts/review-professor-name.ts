/**
 * La misma regla que cleanProfessorName en el servidor (campus-profes, reviews.ts): nombre y apellido,
 * solo letras, espacios, apóstrofo, punto o guion, de 5 a 80 caracteres y sin letras repetidas tres
 * veces. Se revisa antes del login para no pedir la cuenta y rechazar el nombre después.
 */
export function validNewProfessorName(value: string): boolean {
  const raw = value.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (raw.length < 5 || raw.length > 80) return false;
  if (!/^\p{L}[\p{L}'. -]*$/u.test(raw)) return false;
  if (/(\p{L})\1{2,}/u.test(raw.toLocaleLowerCase('es'))) return false;
  return raw.split(' ').filter(word => (word.match(/\p{L}/gu)?.length ?? 0) >= 2).length >= 2;
}

