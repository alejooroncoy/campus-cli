export type GradeScale = { min: number; max: number };
const show = (value: number) => value.toLocaleString('es-PE', { maximumFractionDigits: 2 });
// Hacia arriba: con la nota mostrada siempre se llega. El margen evita subir un centésimo por el error de coma flotante.
const roundUp = (value: number) => Math.ceil(value * 100 - 1e-6) / 100;

/** Redondeo que confirma el reglamento de una universidad: `name` va con artículo y `from` es la nota final desde la que sube a la aprobatoria. Con `eachGrade`, también redondea cada evaluación a ese paso (1 es a enteros y 0.1, a décimas). */
export type ConfirmedRounding = { name: string; from: number; eachGrade?: number };

/** Nota que hace falta en lo pendiente. `points` es la suma de nota × peso y `weight`, el peso ya calificado (menos de 100). Con `confirmed`, el resultado principal ya cuenta el redondeo. */
export function gradeNeeded(points: number, weight: number, passing: number, { min, max }: GradeScale = { min: 0, max: 20 }, confirmed?: ConfirmedRounding): { value: string; text: string } {
  const pending = 100 - weight;
  const goal = confirmed?.from ?? passing;
  const needed = roundUp((goal * 100 - points) / pending);
  const best = (points + max * pending) / 100;
  const left = `el ${show(pending)} % que te falta`;
  if (needed <= min) {
    const reachesPassing = roundUp((passing * 100 - points) / pending) <= min;
    return { value: min.toFixed(2), text: reachesPassing || !confirmed ? `Ya llegas a ${show(passing)}, incluso con ${min} en ${left}.`
      : `Ya apruebas, incluso con ${min} en ${left}: llegas al menos a ${show(goal)} y ${confirmed.name} lo sube a ${show(passing)}.` };
  }
  // Sin un reglamento confirmado el redondeo solo se avisa, y en la escala de 0 a 20:
  // en una de 1 a 7 o de 0 a 5, medio punto es demasiado para darlo por hecho.
  const rounded = Math.max(min, roundUp(((passing - 0.5) * 100 - points) / pending));
  const rounding = !confirmed && max === 20 && Number.isInteger(passing) && rounded <= max
    ? ` Si tu universidad redondea desde ${show(passing - 0.5)}, te basta ${rounded.toFixed(2)}.` : '';
  if (needed > max) return { value: `> ${max}`, text: `Con ${max} en ${left} llegarías a ${show(Math.floor(best * 100 + 1e-6) / 100)}, sin alcanzar ${show(goal)}${confirmed ? `, la nota desde la que ${confirmed.name} sube a ${show(passing)}` : ''}.${rounding}` };
  // Si se redondea a enteros, 8.80 se alcanza con 8.5 (cuenta como 9), pero con 8.30 un 8.3 baja a 8.
  const step = confirmed?.eachGrade ?? 0;
  const counted = step && Math.ceil(needed / step - 1e-6) * step;
  const eachGrade = confirmed && step ? ` Como ${confirmed.name} también redondea cada evaluación, si te falta solo una necesitas al menos ${show(counted - step / 2)}, que cuenta como ${show(counted)}.` : '';
  return { value: needed.toFixed(2), text: `Es lo que necesitas en ${left} para llegar a ${show(goal)}${confirmed ? `, que ${confirmed.name} sube a ${show(passing)}` : ''}.${rounding}${eachGrade}` };
}
