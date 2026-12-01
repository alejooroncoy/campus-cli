// Pregunta escrita desde otra página (por ejemplo, una ficha de profesor): /app/asistente/?pregunta=...
// Solo llena el cuadro de texto; nunca se envía sola.
export const PREFILLED_QUESTION_PARAM = 'pregunta';
// El mismo tope que usan las fichas al armar sus preguntas.
export const PREFILLED_QUESTION_MAX = 300;

export function readPrefilledQuestion(search: string): string {
  const value = new URLSearchParams(search).get(PREFILLED_QUESTION_PARAM);
  if (!value) return '';
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length <= PREFILLED_QUESTION_MAX ? text : '';
}

type PrefillLocation = Pick<Location, 'href' | 'search'>;
type PrefillHistory = Pick<History, 'state' | 'replaceState'>;

// Lee la pregunta y la quita de la URL: una recarga no la vuelve a escribir y no queda en el historial.
export function takePrefilledQuestion(location: PrefillLocation = window.location, history: PrefillHistory = window.history): string {
  const text = readPrefilledQuestion(location.search);
  const url = new URL(location.href);
  if (url.searchParams.has(PREFILLED_QUESTION_PARAM)) {
    url.searchParams.delete(PREFILLED_QUESTION_PARAM);
    try { history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`); } catch { /* La pregunta sirve aunque la URL no cambie. */ }
  }
  return text;
}
