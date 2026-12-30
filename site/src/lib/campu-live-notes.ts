// Apuntes de Campito en clase (sesiones de UClass que escuchó la extensión).
// Misma lógica que los apuntes de la extensión: turnos por hablante, párrafos
// por minuto y horas de la clase. Sin DOM, para poder probarla en Node.

export type LiveEntry = {
  id: string;
  kind: 'audio' | 'chat' | 'gap' | string;
  startMs: number;
  endMs: number;
  text?: string;
  status?: string;
  author?: string;
  role?: string;
  audioSource?: 'tab' | 'microphone' | 'classmate';
  speaker?: { name?: string | null; role?: string } | null;
};
export type Speaker = { key: string; label: string; kind: 'you' | 'teacher' | 'person' | 'room' | 'classmate' };
export type Paragraph = { start: number; parts: string[] };
export type Turn =
  | { type: 'turn'; who: Speaker; start: number; end: number; paragraphs: Paragraph[]; pending: boolean }
  | { type: 'chat'; start: number; author: string; text: string; role?: string }
  | { type: 'gap'; start: number; end: number; text: string };

/** 0:00 hasta una hora; 1:02:03 en clases largas. */
export function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

export function duration(ms: number) {
  const m = Math.round(ms / 60000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** Fecha y hora de la clase en Perú (UTC-5), con mayúscula inicial. */
export function limaDate(iso: string | undefined) {
  if (!iso) return '';
  try {
    const text = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
    return text.charAt(0).toLocaleUpperCase('es') + text.slice(1);
  } catch {
    return '';
  }
}

// Los formateadores se crean una vez: la lista se vuelve a pintar varias veces por segundo mientras se graba.
const limaParts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Lima', year: 'numeric', month: 'numeric', day: 'numeric' });
const dayThisYear = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', weekday: 'long', day: 'numeric', month: 'short' });
const dayOtherYear = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
const timeOfDay = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', hour: 'numeric', minute: '2-digit' });
/** Día en Perú como año y «año-mes-día», leído por partes (no depende de cómo cada navegador escriba la fecha). */
function limaDay(date: Date) {
  const part = (type: string) => limaParts.formatToParts(date).find((p) => p.type === type)?.value ?? '';
  return { year: part('year'), key: `${part('year')}-${part('month')}-${part('day')}` };
}
/** Hoy y ayer en Perú. Perú no cambia de horario: un día antes son siempre 24 h. */
const limaToday = (now: Date) => ({ today: limaDay(now), yesterday: limaDay(new Date(now.getTime() - 86_400_000)).key });
function dayLabel(iso: string | undefined, { today, yesterday }: ReturnType<typeof limaToday>) {
  const date = new Date(iso ?? '');
  if (!iso || Number.isNaN(date.getTime())) return 'Sin fecha';
  const day = limaDay(date);
  if (day.key === today.key) return 'Hoy';
  if (day.key === yesterday) return 'Ayer';
  const text = (day.year === today.year ? dayThisYear : dayOtherYear).format(date).replace(/\./g, '');
  return text.charAt(0).toLocaleUpperCase('es') + text.slice(1);
}
/** Título del grupo de un día en la lista de clases, en hora de Perú: «Hoy», «Ayer», «Viernes, 27 nov» (año solo si no es el actual). */
export function limaDayLabel(iso: string | undefined, now = new Date()) {
  return dayLabel(iso, limaToday(now));
}
/** Hora de la clase en Perú: «7:03 p. m.». */
export function limaTime(iso: string | undefined) {
  const date = new Date(iso ?? '');
  return !iso || Number.isNaN(date.getTime()) ? '' : timeOfDay.format(date);
}
/** Agrupa por día en el orden en que llegan (más reciente primero). Un día que reaparece más abajo se une a su grupo. */
export function groupByDay<T>(list: T[], when: (item: T) => string | undefined, now = new Date()) {
  const days = limaToday(now), groups = new Map<string, T[]>();
  for (const item of list) {
    const label = dayLabel(when(item), days);
    const group = groups.get(label);
    if (group) group.push(item); else groups.set(label, [item]);
  }
  return [...groups].map(([label, items]) => ({ label, items }));
}

/** Desplazamiento sin animación para quien pidió menos movimiento. Solo en el navegador. */
export const scrollBehavior = (): ScrollBehavior => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';

/** Pestaña con la que abre Mis clases cuando hay clases grabadas y de UClass. */
export function firstSource({ recordedLatest, uclassLatest, needsAttention, opened }: {
  recordedLatest?: string; uclassLatest?: string;
  /** Hay una grabación que aún vive solo en este navegador, se interrumpió o no se pudo transcribir: no se esconde tras otra pestaña. */
  needsAttention: boolean;
  /** El alumno ya abrió una clase grabada: no se le cambia la lista mientras la escucha. */
  opened: boolean;
}): 'recorded' | 'uclass' {
  if (needsAttention || opened) return 'recorded';
  return Date.parse(uclassLatest ?? '') > Date.parse(recordedLatest ?? '') ? 'uclass' : 'recorded';
}

// Quién habla: tu micrófono, la etiqueta docente de UClass, un nombre visible
// (probable, no verificado) o, sin señal, la sala.
export function speakerOf(e: LiveEntry): Speaker {
  if (e.audioSource === 'microphone') return { key: 'you', label: 'Tú', kind: 'you' };
  // Un tramo que no escuchaste, completado por un compañero de tu misma sala.
  if (e.audioSource === 'classmate') return { key: 'classmate', label: 'Mientras no estabas · compartido por un compañero de tu sala', kind: 'classmate' };
  const name = e.speaker?.name;
  if (e.speaker?.role === 'teacher') return { key: 'teacher:' + (name ?? ''), label: name ? `Profesor · ${name}` : 'Profesor', kind: 'teacher' };
  if (name) return { key: 'person:' + name, label: name, kind: 'person' };
  return { key: 'room', label: 'Sala', kind: 'room' };
}

/** Une los fragmentos seguidos del mismo hablante en un turno, partido en párrafos de ~1 minuto. */
export function turns(entries: LiveEntry[]): Turn[] {
  const out: Turn[] = [];
  for (const e of [...entries].sort((a, b) => a.startMs - b.startMs)) {
    if (e.kind === 'chat') { out.push({ type: 'chat', start: e.startMs, author: e.author || 'Chat', text: e.text ?? '', role: e.role }); continue; }
    if (e.kind === 'gap') {
      if (e.endMs - e.startMs >= 30000 && !/Preparación/.test(e.text ?? ''))
        out.push({ type: 'gap', start: e.startMs, end: e.endMs, text: /pausa sin voz/i.test(e.text ?? '') ? 'Silencio' : 'Corte de captura' });
      continue;
    }
    if (e.kind !== 'audio') continue;
    const pending = ['queued', 'processing'].includes(e.status ?? '');
    if (!e.text && !pending) continue;
    let who = speakerOf(e);
    const last = out[out.length - 1];
    // El indicador de UClass parpadea: un fragmento sin nombre pegado al turno
    // anterior (sin pausa) suele ser la misma persona que seguía hablando.
    if (who.kind === 'room' && last?.type === 'turn' && last.who.kind !== 'you' && e.startMs - last.end < 2500) who = last.who;
    if (last?.type === 'turn' && last.who.key === who.key && e.startMs - last.end < 20000) {
      const paragraph = last.paragraphs[last.paragraphs.length - 1];
      if (e.text) {
        if (e.startMs - paragraph.start >= 60000) last.paragraphs.push({ start: e.startMs, parts: [e.text] });
        else paragraph.parts.push(e.text);
      }
      last.end = e.endMs;
      last.pending ||= pending;
    } else {
      out.push({ type: 'turn', who, start: e.startMs, end: e.endMs, paragraphs: [{ start: e.startMs, parts: e.text ? [e.text] : [] }], pending });
    }
  }
  return out;
}

/** Parte un texto en trozos y marca los que coinciden con la búsqueda (sin HTML). */
export function highlight(text: string, query: string): { text: string; match: boolean }[] {
  if (!query) return [{ text, match: false }];
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.split(new RegExp(`(${escaped})`, 'gi')).filter(Boolean)
    .map((part) => ({ text: part, match: part.toLocaleLowerCase('es') === query.toLocaleLowerCase('es') }));
}

export const sessionStateLabel = (state: string) =>
  ({ listening: '● Escuchando', paused: 'En pausa' } as Record<string, string>)[state] ?? 'Clase terminada';

/** Nombre de archivo para descargar los apuntes: «Campito - Curso - 2026-11-27.txt». */
export function downloadName(course: string | undefined, iso: string | null | undefined, ext: 'txt' | 'pdf') {
  const name = (course || 'Clase').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80);
  let day = '';
  try { if (iso) day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date(iso)); } catch {}
  return `Campito - ${name}${day ? ' - ' + day : ''}.${ext}`;
}

/** La transcripción como texto plano: cada turno con su minuto, como en pantalla. */
export function transcriptText(opts: { course: string; recordedAt?: string | null; durationMs?: number; list: Turn[] }) {
  const meta = [limaDate(opts.recordedAt ?? undefined), opts.durationMs ? duration(opts.durationMs) : ''].filter(Boolean).join(' · ');
  const out = [opts.course, meta, 'Transcripción automática de Campito, sin revisión humana. Los nombres salen del indicador de la sala.', ''];
  for (const t of opts.list) {
    if (t.type === 'gap') out.push(`[${clock(t.start)}–${clock(t.end)}] (${t.text})`, '');
    else if (t.type === 'chat') out.push(`[${clock(t.start)}] ${t.author} (chat): ${t.text}`, '');
    else {
      out.push(`[${clock(t.start)}] ${t.who.label}`);
      t.paragraphs.forEach((p, i) => { if (p.parts.length) out.push((i ? `[${clock(p.start)}] ` : '') + p.parts.join(' ')); });
      out.push('');
    }
  }
  return out.join('\n');
}
