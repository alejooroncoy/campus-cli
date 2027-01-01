// El día de una clase, en hora de Lima: es lo que distingue dos clases del mismo curso.
const format = (iso: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', ...options }).format(new Date(iso)).replace('.', '');

export const classDay = (iso: string) => ({ week: format(iso, { weekday: 'short' }), number: format(iso, { day: 'numeric' }), name: format(iso, { weekday: 'long' }), month: format(iso, { month: 'short' }) });

// La universidad añade la modalidad al nombre del mismo curso («Calidad - Virtual»).
const MODALITY = /\s*-\s*(virtual|presencial|semipresencial)\s*$/i;
export const courseName = (name: string) => name.replace(MODALITY, '');

/** El mismo curso escrito con o sin tildes, mayúsculas o modalidad es una sola carpeta. */
export const courseKey = (name?: string | null) => courseName(name || 'Otra clase').normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase();
