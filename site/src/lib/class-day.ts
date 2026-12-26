// El día de una clase, en hora de Lima: es lo que distingue dos clases del mismo curso.
const format = (iso: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', ...options }).format(new Date(iso)).replace('.', '');

export const classDay = (iso: string) => ({ week: format(iso, { weekday: 'short' }), number: format(iso, { day: 'numeric' }), name: format(iso, { weekday: 'long' }), month: format(iso, { month: 'short' }) });

/** El mismo curso escrito con o sin tildes y mayúsculas es una sola carpeta. */
export const courseKey = (name?: string | null) => (name || 'Otra clase').normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();
