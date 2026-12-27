export type GradeScale = { min: number; max: number };
const show = (value: number) => value.toLocaleString('es-PE', { maximumFractionDigits: 2 });
// Hacia arriba: con la nota mostrada siempre se llega. El margen evita subir un centésimo por el error de coma flotante.
const roundUp = (value: number) => Math.ceil(value * 100 - 1e-6) / 100;

/** Nota que hace falta en lo pendiente. `points` es la suma de nota × peso y `weight`, el peso ya calificado (menos de 100). `university` es el nombre con artículo cuando su reglamento confirma que redondea. */
export function gradeNeeded(points: number, weight: number, passing: number, { min, max }: GradeScale = { min: 0, max: 20 }, university?: string): { value: string; text: string } {
  const pending = 100 - weight;
  const needed = roundUp((passing * 100 - points) / pending);
  const best = (points + max * pending) / 100;
  const left = `el ${show(pending)} % que te falta`;
  if (needed <= min) return { value: min.toFixed(2), text: `Ya llegas a ${show(passing)}, incluso con ${min} en ${left}.` };
  // La UPC sube a la unidad siguiente desde 0,50 (Reglamento de Estudios, 2.5). Solo se avisa en la escala de 0 a 20:
  // en una de 1 a 7 o de 0 a 5, medio punto es demasiado para darlo por redondeo.
  const rounded = Math.max(min, roundUp(((passing - 0.5) * 100 - points) / pending));
  const rounding = max === 20 && Number.isInteger(passing) && rounded <= max
    ? ` ${university ? `Como ${university} redondea` : 'Si tu universidad redondea'} desde ${show(passing - 0.5)}, te basta ${rounded.toFixed(2)}.` : '';
  if (needed > max) return { value: `> ${max}`, text: `Con ${max} en ${left} llegarías a ${show(Math.floor(best * 100 + 1e-6) / 100)}, sin alcanzar ${show(passing)}.${rounding}` };
  return { value: needed.toFixed(2), text: `Es lo que necesitas en ${left} para llegar a ${show(passing)}.${rounding}` };
}
