const MAX = 20;
const show = (value: number) => value.toLocaleString('es-PE', { maximumFractionDigits: 2 });
// Hacia arriba: con la nota mostrada siempre se llega. El margen evita subir un centésimo por el error de coma flotante.
const roundUp = (value: number) => Math.ceil(value * 100 - 1e-6) / 100;

/** Nota que hace falta en lo pendiente. `points` es la suma de nota × peso y `weight`, el peso ya calificado (menos de 100). */
export function gradeNeeded(points: number, weight: number, passing: number): { value: string; text: string } {
  const pending = 100 - weight;
  const needed = roundUp((passing * 100 - points) / pending);
  const best = (points + MAX * pending) / 100;
  const left = `el ${show(pending)} % que te falta`;
  if (needed <= 0) return { value: '0.00', text: `Ya llegas a ${show(passing)}, incluso con 0 en ${left}.` };
  // La UPC sube a la unidad siguiente desde 0,50 (Reglamento de Estudios, 2.5); otras universidades pueden no hacerlo.
  const rounded = Math.max(0, roundUp(((passing - 0.5) * 100 - points) / pending));
  const rounding = Number.isInteger(passing) && rounded <= MAX
    ? ` Si tu universidad redondea desde ${show(passing - 0.5)}, te basta ${rounded.toFixed(2)}.` : '';
  if (needed > MAX) return { value: '> 20', text: `Con 20 en ${left} llegarías a ${show(Math.floor(best * 100 + 1e-6) / 100)}, sin alcanzar ${show(passing)}.${rounding}` };
  return { value: needed.toFixed(2), text: `Es lo que necesitas en ${left} para llegar a ${show(passing)}.${rounding}` };
}
