import CampitoWait from './CampitoWait';
import ClassCoursePicker, { AssignCourseDialog, type CourseChoice } from './ClassCoursePicker';
import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import UClassNotes, { type UClassSummary } from './UClassNotes';
import ClassFiles, { removeClassFiles } from './ClassFiles';
import { classDay, courseKey, courseName } from '../lib/class-day';
import { firstSource, groupByDay, limaTime, scrollBehavior } from '../lib/campu-live-notes';
import ClassesSurvey from './ClassesSurvey';
import ClassFeedback from './ClassFeedback';
import { CampitoListening, EmptyClasses, LevelBars, SignedOutClasses, TranscriptionSteps } from './ClassRecorderVisuals';
import { appendClassAudio, assignLocalClassCourse, automaticClassTitle, clockLabel, deleteLocalClass, localClassAudio, localClasses, movedClassTitle, recordingMime, sameClassCourse, saveClass, type ClassRecording, type ClassSegment } from '../lib/class-recordings';

type Config = { authenticated: boolean; owner: string | null; readable: boolean; enabled: boolean; transcribing: boolean; transcriptionLive?: boolean; liveTranscription?: boolean; liveQuestions?: boolean; preview?: boolean; model?: string; audioEnhancement?: boolean; audioEnhancementMethod?: 'voice_leveling' | 'elevenlabs_voice_isolator' | null; partBytes: number; maxBytes: number; maxSeconds: number };
const API = '/api/app/classes';
const MAX_BYTES = 96 * 1024 * 1024;
const MAX_SECONDS = 10800;
type Course = { id: string; name: string; source: 'blackboard' | 'banner'; code?: string };
const statusLabel: Record<string, string> = { draft: 'Sin transcribir', queued: 'Esperando transcripción', processing: 'Transcribiendo en español', ready: 'Texto listo', failed: 'No se pudo transcribir' };
/** Duración legible: «11 s», «45 min», «1 h 32 min». */
function durationLabel(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const minutes = Math.round(s / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
}
const errorText = (e: unknown) => e instanceof Error ? e.message : 'No se pudo completar la acción.';
async function json(response: Response) {
  // Una página de error del proxy (HTML) no debe llegar al alumno como un error de JSON.
  const value = await response.json().catch(() => { throw new Error(response.ok ? 'No pudimos leer la respuesta de Mis clases. Vuelve a intentarlo en un momento.' : 'Mis clases no está disponible en este momento. Tus grabaciones de este dispositivo siguen guardadas.'); });
  if (!response.ok) throw new Error(value.error ?? 'No se pudo completar la acción.');
  return value;
}
function extension(mime: string) { return mime.includes('mp4') || mime.includes('m4a') ? 'm4a' : mime.includes('ogg') ? 'ogg' : mime.includes('mpeg') ? 'mp3' : mime.includes('wav') ? 'wav' : 'webm'; }
// Las ventanas duran entre 8 y 12 s y se cortan en una pausa de la voz, no a mitad de palabra.
const LIVE_RATE = 16000, LIVE_MIN_SECONDS = 8, LIVE_MAX_SECONDS = 12, LIVE_PAUSE_RMS = 0.01;
type LiveLine = { startSeconds: number; text: string; review: boolean };
/** Continuación de una clase cuya captura cortó el sistema (pantalla bloqueada, llamada, otra app con el micrófono). */
// Clase completa cuando la captura se cortó en partes: segmentos en una sola línea de tiempo.
type FullSegment = ClassSegment & { partId: string; partSeconds: number };
type FullClass = { groupId: string; parts: { id: string; title: string; status: string; offsetSeconds: number; durationSeconds: number }[]; segments: FullSegment[]; gaps: { fromSeconds: number; toSeconds: number }[] };
type Continuation = { firstId: string; firstRecordedAt: string; baseTitle: string; part: number; course: string; courseRef: { courseId?: string; courseSource?: 'blackboard' | 'banner' }; tried: boolean };
/** WAV PCM mono de 16 bits: cada ventana es un archivo completo que el servidor puede transcribir sola. */
function wavBlob(samples: Int16Array) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const tag = (offset: number, text: string) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
  tag(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); tag(8, 'WAVE'); tag(12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, LIVE_RATE, true); view.setUint32(28, LIVE_RATE * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); tag(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => view.setInt16(44 + i * 2, sample, true));
  return new Blob([view], { type: 'audio/wav' });
}
/** Estado que envía la app de Campus (Expo) cuando el teléfono graba la clase. */
type NativeRecorderState = { status: 'idle' | 'starting' | 'recording' | 'paused' | 'interrupted' | 'stopping'; elapsedSeconds: number; part: number; firstId: string | null; message?: string; uploads: { pending: number; uploading: boolean; done: number; error?: string };
  /** Texto en vivo de la app: `liveId` es la parte en curso (la app sube el audio; la web lee el texto y pregunta). */
  live?: { liveId: string | null; note?: string } };
type NativeBridge = { CampusNative?: { recorder?: number }; ReactNativeWebView?: { postMessage(data: string): void } };
/** Dentro de la app, la grabación la hace el teléfono: sigue con la pantalla bloqueada y sube cada parte sola. */
const nativeRecorder = () => typeof window !== 'undefined' && Boolean((window as NativeBridge).CampusNative?.recorder && (window as NativeBridge).ReactNativeWebView);
/** La app acepta pausar y reanudar desde la web (CampusNative.recorder ≥ 2, APK 0.1.2+). */
const nativeCanPause = () => nativeRecorder() && ((window as NativeBridge).CampusNative?.recorder ?? 0) >= 2;
const toNative = (message: unknown) => (window as NativeBridge).ReactNativeWebView?.postMessage(JSON.stringify(message));
/**
 * Dónde se graba: la laptop graba en la web (aguanta con la pantalla en reposo), el celular con la app.
 * En iPhone la web pierde el micrófono al bloquear o al salir de Campus, así que ahí no se ofrece grabar.
 */
type RecordDevice = 'native' | 'ios' | 'android' | 'desktop';
function recordDevice(): RecordDevice {
  if (nativeRecorder()) return 'native';
  const ua = navigator.userAgent;
  // iPadOS se presenta como Mac: se distingue por la pantalla táctil.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return /Android/.test(ua) ? 'android' : 'desktop';
}
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** Si las notas de UClass fallan al dibujarse, se ocultan; la grabación en curso no se desmonta. */
class NotesBoundary extends Component<{ children: ReactNode; onError?: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  // Si los apuntes fallan, Mis clases deja de contar con ellos (sin pestaña vacía).
  componentDidCatch() { this.props.onError?.(); }
  render() { return this.state.failed ? null : this.props.children; }
}
// paused: la app 0.1.2+ pausa la misma parte (desde la web o la notificación).
const NATIVE_STATUS = ['idle', 'starting', 'recording', 'paused', 'interrupted', 'stopping'];
/** El estado que manda la app se valida antes de usarlo: una versión vieja o un script de la página no deben romper la vista. */
function nativeState(value: unknown): NativeRecorderState | null {
  const v = value as NativeRecorderState | null, n = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
  if (!v || !NATIVE_STATUS.includes(v.status) || !n(v.elapsedSeconds) || !n(v.part) || !v.uploads || !n(v.uploads.pending) || !n(v.uploads.done)) return null;
  return { status: v.status, elapsedSeconds: v.elapsedSeconds, part: v.part, firstId: typeof v.firstId === 'string' ? v.firstId : null,
    message: typeof v.message === 'string' ? v.message.slice(0, 300) : undefined,
    uploads: { pending: v.uploads.pending, done: v.uploads.done, uploading: Boolean(v.uploads.uploading), error: typeof v.uploads.error === 'string' ? v.uploads.error.slice(0, 200) : undefined },
    live: v.live && typeof v.live === 'object' ? { liveId: typeof v.live.liveId === 'string' && /^[0-9a-f-]{36}$/i.test(v.live.liveId) ? v.live.liveId : null, note: typeof v.live.note === 'string' ? v.live.note.slice(0, 200) : undefined } : undefined };
}

export default function ClassRecorder() {
  const [config, setConfig] = useState<Config | null>(null), [loading, setLoading] = useState(true);
  // Se decide en el cliente para que el HTML inicial sea el mismo en todos los dispositivos.
  const [device, setDevice] = useState<RecordDevice>('desktop');
  useEffect(() => { setDevice(recordDevice()); }, []);
  const [items, setItems] = useState<ClassRecording[]>([]), [selected, setSelected] = useState<ClassRecording | null>(null);
  const [title, setTitle] = useState(''), [course, setCourse] = useState('');
  const [courses, setCourses] = useState<Course[]>([]), [courseId, setCourseId] = useState(''), [coursesLoading, setCoursesLoading] = useState(false);
  const [courseStatus, setCourseStatus] = useState('');
  const [mode, setMode] = useState<'idle' | 'starting' | 'testing' | 'recording' | 'paused' | 'saving'>('idle');
  const [elapsed, setElapsed] = useState(0), [level, setLevel] = useState(0), [low, setLow] = useState(false);
  const [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [audioUrl, setAudioUrl] = useState('');
  const [audioVersion, setAudioVersion] = useState<'original' | 'clean'>('original');
  const [sampleUrl, setSampleUrl] = useState(''), [rescue, setRescue] = useState<Blob | null>(null), [deleteId, setDeleteId] = useState('');
  const audioPicker = useRef<HTMLInputElement>(null);
  const [manualAudio, setManualAudio] = useState<File | null>(null);
  const [uploadMinutes, setUploadMinutes] = useState('');
  const [liveId, setLiveId] = useState(''), [liveLines, setLiveLines] = useState<LiveLine[]>([]), [liveUntil, setLiveUntil] = useState(0), [liveNote, setLiveNote] = useState('');
  /** Partes de la clase grabadas por la app: su desfase en la clase y el texto en vivo de cada una. */
  const nativeParts = useRef<{ id: string; offset: number; until: number; lines: LiveLine[] }[]>([]);
  // La clase que se acaba de terminar: mientras haya una, se muestra la pantalla de «quedó guardada».
  const [doneId, setDoneId] = useState('');
  // Los adjuntos de una clase por partes van siempre con la primera, que es la que se abre después.
  const firstPartId = useRef('');
  const [resume, setResume] = useState<Continuation | null>(null), [full, setFull] = useState<FullClass | null>(null), [playingPart, setPlayingPart] = useState('');
  const microphoneRef = useRef<(test: boolean, continuation?: Continuation) => Promise<void>>(async () => {});
  const [question, setQuestion] = useState(''), [asking, setAsking] = useState(false), [thread, setThread] = useState<{ question: string; text: string; untilSeconds: number }[]>([]);
  const chatEnd = useRef<HTMLDivElement>(null);
  const recorder = useRef<MediaRecorder | null>(null), stream = useRef<MediaStream | null>(null);
  const alive = useRef(true), owner = useRef<string | null>(null), active = useRef(false), audio = useRef<HTMLAudioElement>(null);
  // Audio que todavía no está a salvo: se está guardando o quedó solo en memoria tras un fallo. Cerrar la pestaña lo perdería.
  const unsaved = useRef(false), autoplay = useRef(false);
  // Clase abierta y el estado de sus partes al abrirla, para refrescarla cuando termine de transcribirse.
  const openClass = useRef<{ firstId: string; statuses: Record<string, string | undefined> } | null>(null), busyRef = useRef(false);
  useEffect(() => { busyRef.current = busy; }, [busy]);
  useEffect(() => { if (!selected) openClass.current = null; }, [selected]);
  const cleanupAudio = useRef<() => void>(() => {}), requestController = useRef(new AbortController());
  const detail = useRef<HTMLElement>(null), playbackPosition = useRef<number | null>(null);
  const awaitingTranscript = useRef<string | null>(null);
  const [native, setNative] = useState<NativeRecorderState | null>(null), refreshRef = useRef<() => Promise<void>>(async () => {});
  const nativeActive = Boolean(native && native.status !== 'idle');
  const locked = mode !== 'idle';
  const feedbackClass = useRef<ClassRecording | undefined>(undefined);
  const [menuId, setMenuId] = useState('');
  const [assigning, setAssigning] = useState<ClassRecording | null>(null);
  const assignmentVersion = useRef(0);
  const [opening, setOpening] = useState('');
  // Partes cuyo audio sube desde aquí ahora mismo. Son varias porque al cortarse el micrófono una subida puede solaparse con la siguiente.
  const [syncing, setSyncing] = useState<string[]>([]);
  const library = useRef<HTMLElement>(null);
  const [picked, setPicked] = useState<{ key: string; name: string } | null>(null);
  const recordPanel = useRef<HTMLElement>(null);
  const [uclass, setUclass] = useState<UClassSummary>({ loaded: false, count: 0 }), [uclassTry, setUclassTry] = useState(0);
  const [source, setSource] = useState<'recorded' | 'uclass' | null>(null);
  const chosenCourse = courses.find(c => c.id === courseId);
  const courseRef = chosenCourse ? { courseId: chosenCourse.id, courseSource: chosenCourse.source } : {};

  async function request(path: string, init: RequestInit = {}) {
    const response = await fetch(API + path + '/', { ...init, credentials: 'same-origin', cache: 'no-store', signal: requestController.current.signal,
      headers: { 'x-campus-class-owner': owner.current ?? '', ...init.headers } });
    // Si la sesión vence en plena clase, la grabación sigue en el dispositivo: solo se pausa el envío.
    if (response.status === 401 && active.current) {
      setMessage('Tu sesión venció. La grabación sigue guardándose en este dispositivo: al terminar, inicia sesión otra vez para sincronizarla.');
      throw new Error('Tu sesión venció. La grabación continúa en este dispositivo.');
    }
    if (response.status === 401 || response.status === 409 && (await response.clone().text()).includes('cuenta cambió')) {
      if (recorder.current?.state !== 'inactive') recorder.current?.stop();
      owner.current = null; setConfig(null); setItems([]); setSelected(null); setAudioUrl('');
      throw new Error('La sesión cambió. Actualiza la página para continuar con tu cuenta.');
    }
    return response;
  }
  async function refresh(settings = config) {
    if (!settings?.owner) return;
    const expectedOwner = settings.owner;
    const version = assignmentVersion.current;
    // Sin almacenamiento del navegador (bloqueado o privado) igual se muestran las clases de la cuenta.
    const local = await localClasses(expectedOwner).catch(() => [] as ClassRecording[]);
    // Mientras llega la lista de la cuenta se conservan sus filas y sus estados: si no, la clase abierta (solo en la
    // cuenta) desaparecería un instante, desmontando su reproductor y perdiendo la posición del audio.
    if (!alive.current || expectedOwner !== owner.current || version !== assignmentVersion.current) return;
    setItems(previous => {
      const before = new Map(previous.map(r => [r.id, r]));
      const fresh = local.map(r => {
        const saved = before.get(r.id);
        const latest = saved?.cloud ? { ...r, ...saved } : r;
        return { ...latest, state: r.state === 'recording' && !active.current ? 'interrupted' as const : r.state };
      });
      const ids = new Set(fresh.map(r => r.id));
      return [...fresh, ...previous.filter(r => r.cloud && !ids.has(r.id))].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
    });
    let remote: ClassRecording[] = [];
    if (settings.readable) remote = (await json(await request(''))).recordings;
    if (!alive.current || expectedOwner !== owner.current || version !== assignmentVersion.current) return;
    const merged = new Map(local.map(r => [r.id, { ...r, state: r.state === 'recording' && !active.current ? 'interrupted' as const : r.state }]));
    // La asignación puede haber cambiado en otro dispositivo. La copia local aporta el audio, no el curso anterior.
    for (const r of remote) merged.set(r.id, {
      ...r, ...merged.get(r.id), owner: expectedOwner, status: r.status, attempts: r.attempts, cloud: r.status,
      title: r.title, course: r.course, courseId: r.courseId, courseSource: r.courseSource, audioPending: r.audioPending,
    });
    setItems([...merged.values()].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)));
    const completed = merged.get(awaitingTranscript.current ?? '');
    if (completed?.status === 'ready') { awaitingTranscript.current = null; void select(completed, true); return; }
    // La clase abierta se actualiza sola cuando una de sus partes termina de transcribirse, sin tener que cerrarla y abrirla.
    const open = openClass.current;
    if (open) {
      const group = [...merged.values()].filter(p => p.id === open.firstId || p.continuesId === open.firstId);
      const newlyReady = group.some(p => p.status === 'ready' && open.statuses[p.id] !== 'ready');
      const first = merged.get(open.firstId);
      if (newlyReady && first && !busyRef.current) void select(first);
    }
  }
  async function loadCourses(expectedOwner = owner.current, manual = false) {
    const courseFallback = 'No pudimos cargar tus cursos. Puedes agregar uno manualmente.';
    setCoursesLoading(true);
    try {
      const result = await json(await request('/courses'));
      if (owner.current !== expectedOwner || !alive.current) return;
      setCourses(result.courses ?? []);
      setCourseStatus(result.status !== 'available' ? courseFallback : result.source === 'demo' ? 'Cursos de ejemplo de la vista previa.' : result.source === 'saved_banner_snapshot' ? 'Cursos de tu matrícula guardada. No confirma cambios recientes.' : result.complete === false ? 'Cursos de tu Aula Virtual. La lista puede estar incompleta.' : manual ? 'Cursos actualizados desde tu Aula Virtual.' : 'Cursos de tu Aula Virtual.');
    } catch { if (alive.current) setCourseStatus(courseFallback); }
    finally { if (alive.current) setCoursesLoading(false); }
  }
  useEffect(() => {
    alive.current = true;
    void fetch(API + '/config/', { credentials: 'same-origin', cache: 'no-store', signal: requestController.current.signal }).then(json).then(async settings => {
      if (!alive.current) return;
      owner.current = settings.owner; setConfig(settings);
      if (settings.owner) void loadCourses(settings.owner);
      await refresh(settings);
    }).catch(e => { if (alive.current) setMessage(errorText(e)); }).finally(() => { if (alive.current) setLoading(false); });
    const unload = (e: BeforeUnloadEvent) => { if (active.current || unsaved.current) { e.preventDefault(); e.returnValue = ''; } };
    const identityChanged = () => {
      requestController.current.abort();
      if (recorder.current?.state !== 'inactive') recorder.current?.stop();
      owner.current = null; setConfig(null); setItems([]); setSelected(null); setAudioUrl(''); setSampleUrl(''); setRescue(null); setCourses([]); setCourseId(''); setCourse(''); setDoneId(''); setLiveId(''); setLiveLines([]); setThread([]);
      setMessage('La cuenta cambió. Actualiza la página para continuar.');
    };
    // Se verifica la cookie antes de cortar nada: los avisos de la misma cuenta son comunes y no deben detener una grabación.
    const verifyIdentity = () => { void fetch(API + '/config/', { cache: 'no-store' }).then(json).then(settings => { if (owner.current && settings.owner !== owner.current) identityChanged(); }).catch(() => {}); };
    const storage = (e: StorageEvent) => { if (e.key === 'campus-session-revision-v1') verifyIdentity(); };
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('campus-session-events-v1');
    if (channel) channel.onmessage = verifyIdentity;
    // Los enlaces internos navegan sin recargar (ClientRouter de Astro) y no disparan beforeunload: se pregunta aquí.
    const navigate = (e: Event) => { if ((active.current || unsaved.current) && !confirm('Tu clase todavía se está grabando o guardando. Si sales, puedes perder audio. ¿Salir igual?')) e.preventDefault(); };
    document.addEventListener('astro:before-preparation', navigate);
    window.addEventListener('beforeunload', unload); window.addEventListener('storage', storage);
    return () => {
      alive.current = false; requestController.current.abort(); active.current = false;
      if (recorder.current?.state !== 'inactive') recorder.current?.stop();
      cleanupAudio.current(); stream.current?.getTracks().forEach(t => t.stop());
      document.removeEventListener('astro:before-preparation', navigate);
      window.removeEventListener('beforeunload', unload); window.removeEventListener('storage', storage); channel?.close();
    };
  }, []);
  // En la app: el teléfono informa estado, tiempo, parte y subidas; al confirmarse una parte se actualiza Mis clases.
  useEffect(() => {
    if (!nativeRecorder()) return;
    let lastDone = -1, lastStatus: NativeRecorderState['status'] = 'idle';
    const onNative = (event: Event) => {
      const state = nativeState((event as CustomEvent<unknown>).detail);
      if (!alive.current || !state) return;
      setNative(state);
      // La app transcribe en vivo cada parte; la web muestra su texto y permite preguntar sobre la clase.
      // Una clase nueva empieza sin texto, aunque la app avise su id en vivo un poco después.
      if (lastStatus === 'idle' && state.status !== 'idle') { nativeParts.current = []; setDoneId(''); setLiveId(''); setLiveLines([]); setLiveUntil(0); setThread([]); }
      if (state.status !== 'idle' && state.live?.liveId) {
        const next = state.live.liveId;
        // Una parte nueva empieza en el minuto de la clase que informa la app; mientras la app cierra la parte anterior ese
        // total puede no incluirla todavía, así que nunca empieza antes del final conocido de la anterior.
        if (!nativeParts.current.some(p => p.id === next)) nativeParts.current.push({ id: next, offset: nativeParts.current.length ? Math.max(state.elapsedSeconds, ...nativeParts.current.map(p => p.offset + p.until)) : 0, until: 0, lines: [] });
        setLiveId(next);
      }
      if (state.live?.note !== undefined) setLiveNote(state.live.note ?? '');
      if (state.status !== 'idle') { active.current = true; setMode(state.status === 'starting' ? 'starting' : state.status === 'stopping' ? 'saving' : state.status === 'paused' ? 'paused' : 'recording'); setElapsed(state.elapsedSeconds); }
      else if (lastStatus !== 'idle') { active.current = false; setMode('idle'); setDoneId(nativeParts.current[0]?.id ?? ''); }
      if (state.message && state.status !== lastStatus) setMessage(state.message);
      if (lastDone >= 0 && state.uploads.done !== lastDone) void refreshRef.current().catch(() => {});
      lastDone = state.uploads.done; lastStatus = state.status;
    };
    window.addEventListener('campus-native', onNative);
    toNative({ type: 'campus:hello' });
    return () => window.removeEventListener('campus-native', onNative);
  }, []);
  useEffect(() => {
    // La clase se abre dentro de su tarjeta: se lleva a la vista la tarjeta completa, no el medio del detalle.
    if (selected) (detail.current?.closest('.classes-row') ?? detail.current)?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
  }, [selected]);
  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);
  useEffect(() => () => { if (sampleUrl) URL.revokeObjectURL(sampleUrl); }, [sampleUrl]);
  useEffect(() => {
    if (!config?.enabled || !items.some(i => ['queued','processing'].includes(i.status ?? ''))) return;
    const timer = setInterval(() => { if (!document.hidden && !active.current) void refresh().catch(() => {}); }, 7000);
    return () => clearInterval(timer);
  }, [config, items]);

  /**
   * Segundo proceso de la grabación: copia el micrófono en ventanas de 8 a 12 s y las envía para el texto en vivo.
   * El audio completo lo sigue guardando MediaRecorder en este dispositivo; si esto falla, la grabación no se afecta.
   * La copia corre en un AudioWorklet (hilo de audio), que sigue recibiendo muestras con la página en segundo plano.
   */
  function startLive(id: string, courseName: string, recordedAt: string, context: AudioContext, source: MediaStreamAudioSourceNode, recording: () => boolean, continuesId?: string, offsetSeconds = 0) {
    // En una parte nueva, los minutos siguen contando desde el inicio de la clase (reloj real), como en la transcripción unida.
    const windowSamples = LIVE_RATE * LIVE_MAX_SECONDS, minSamples = LIVE_RATE * LIVE_MIN_SECONDS, block = LIVE_RATE / 10, ratio = context.sampleRate / LIVE_RATE;
    let energy = 0, energyCount = 0, samples = new Int16Array(windowSamples), filled = 0, sentSamples = 0, sequence = 0, stopped = false;
    let sum = 0, count = 0, phase = 0, pausedUntil = 0, sending = false, retry: ReturnType<typeof setTimeout> | undefined;
    // Ventanas por enviar. Sin conexión se guardan hasta 30 (unos 5 min); las más antiguas quedan para la transcripción final.
    const queue: { index: number; startMs: number; endMs: number; pcm: Int16Array; tries: number }[] = [];
    const note = (text: string) => { if (alive.current) setLiveNote(text); };
    const started = request('/live/' + id, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ course: courseName, recordedAt, consent: true, ...(continuesId ? { continuesId } : {}) }) }).then(json);
    started.catch(() => { stopped = true; queue.length = 0; note('El texto en vivo no está disponible ahora. Tu grabación continúa en este dispositivo.'); });
    const pump = async () => {
      if (sending || !queue.length) return;
      if (Date.now() < pausedUntil) { clearTimeout(retry); retry = setTimeout(() => void pump(), pausedUntil - Date.now()); return; }
      sending = true;
      const item = queue[0];
      try {
        await started;
        const response = await request(`/live/${id}/audio/${item.index}`, { method: 'POST', headers: { 'content-type': 'audio/wav', 'x-campus-start-ms': String(item.startMs), 'x-campus-end-ms': String(item.endMs) }, body: wavBlob(item.pcm) });
        if (response.status === 429) {
          const value = await response.json().catch(() => ({}));
          pausedUntil = Date.now() + (Number(value.retryAfterSeconds) || 600) * 1000;
          note('El texto en vivo está en pausa por un momento. Tu grabación continúa.');
        } else {
          const value = await json(response);
          queue.shift();
          if (alive.current) {
            setLiveUntil(until => Math.max(until, offsetSeconds + item.endMs / 1000)); setLiveNote('');
            if (value.text) setLiveLines(lines => [...lines, { startSeconds: offsetSeconds + item.startMs / 1000, text: value.text, review: Boolean(value.review) }].sort((x, y) => x.startSeconds - y.startSeconds));
          }
        }
      } catch {
        // Sin conexión o error pasajero: se reintenta con espera creciente; tras 4 intentos la ventana queda para la pasada final.
        if (++item.tries >= 4) queue.shift();
        note(navigator.onLine === false ? 'Sin conexión: guardamos el texto en vivo pendiente y lo enviamos al volver. Tu grabación continúa.' : 'No pudimos enviar un fragmento. Lo reintentamos; tu grabación continúa.');
        pausedUntil = Math.max(pausedUntil, Date.now() + 2000 * 2 ** Math.min(item.tries, 4));
      } finally { sending = false; }
      if (queue.length) void pump();
    };
    const online = () => { pausedUntil = 0; void pump(); };
    window.addEventListener('online', online);
    const flush = () => {
      const pcm = samples.slice(0, filled), startMs = Math.round(sentSamples / LIVE_RATE * 1000), index = sequence++;
      sentSamples += filled; filled = 0;
      if (index > 1100 || stopped) return;
      queue.push({ index, startMs, endMs: Math.round(sentSamples / LIVE_RATE * 1000), pcm, tries: 0 });
      if (queue.length > 30) queue.shift();
      void pump();
    };
    const take = (input: Float32Array) => {
      if (stopped || !recording()) return;
      // Baja a 16 kHz promediando las muestras de cada paso.
      for (let i = 0; i < input.length; i++) {
        sum += input[i]; count++; phase++;
        if (phase < ratio) continue;
        phase -= ratio;
        const value = Math.max(-1, Math.min(1, sum / count));
        samples[filled++] = value * 32767;
        sum = 0; count = 0; energy += value * value; energyCount++;
        // Cada 100 ms se mira si hay pausa; pasados 8 s, la primera pausa cierra la ventana.
        if (energyCount === block) {
          const pause = Math.sqrt(energy / energyCount) < LIVE_PAUSE_RMS;
          energy = 0; energyCount = 0;
          if (pause && filled >= minSamples) { flush(); continue; }
        }
        if (filled === windowSamples) flush();
      }
    };
    const silent = context.createGain(); silent.gain.value = 0; silent.connect(context.destination);
    let node: AudioNode | undefined;
    const legacy = () => {
      const tap = context.createScriptProcessor(4096, 1, 1);
      tap.onaudioprocess = event => take(event.inputBuffer.getChannelData(0));
      source.connect(tap); tap.connect(silent); node = tap;
    };
    if (context.audioWorklet) void context.audioWorklet.addModule('/class-live-worklet.js').then(() => {
      if (stopped) return;
      const tap = new AudioWorkletNode(context, 'class-live-tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
      tap.port.onmessage = event => take(event.data as Float32Array);
      source.connect(tap); tap.connect(silent); node = tap;
    }).catch(legacy);
    else legacy();
    return () => {
      if (stopped) return;
      if (filled >= LIVE_RATE) flush(); // El último tramo también cuenta si dura al menos 1 s.
      stopped = true; window.removeEventListener('online', online);
      // Lo que quede en la fila se intenta enviar una vez más; lo que no llegue lo cubre la transcripción final.
      void pump().finally(() => clearTimeout(retry));
      try { node?.disconnect(); silent.disconnect(); } catch { /* El contexto ya puede estar cerrado. */ }
    };
  }
  // Con la app grabando, la web lee cada pocos segundos el texto en vivo de la parte en curso.
  useEffect(() => {
    if (!liveId || !native || native.status === 'idle' || !config?.liveTranscription) return;
    let stopped = false;
    const poll = async () => {
      const part = nativeParts.current.find(p => p.id === liveId);
      if (!part || document.hidden) return;
      try {
        const value = await json(await request(`/live/${liveId}`));
        if (stopped || !alive.current) return;
        part.until = Number(value.untilSeconds) || part.until;
        part.lines = (Array.isArray(value.segments) ? value.segments : []).filter((x: { text?: unknown }) => typeof x.text === 'string' && x.text)
          .map((x: { startSeconds: number; text: string; review?: boolean }) => ({ startSeconds: part.offset + x.startSeconds, text: x.text, review: Boolean(x.review) }));
        setLiveLines(nativeParts.current.flatMap(p => p.lines).sort((a, b) => a.startSeconds - b.startSeconds));
        setLiveUntil(part.offset + part.until);
      } catch { /* El texto en vivo es opcional: la grabación sigue en el teléfono. */ }
    };
    void poll();
    const timer = setInterval(() => void poll(), 5000);
    return () => { stopped = true; clearInterval(timer); };
  }, [liveId, native?.status, config?.liveTranscription]);
  async function askLive(asked = question) {
    const text = asked.trim();
    if (!liveId || text.length < 2 || asking) return;
    setAsking(true);
    const add = (reply: string, untilSeconds: number) => setThread(list => [...list, { question: text, text: reply, untilSeconds }]);
    try {
      const value = await json(await request(`/live/${liveId}/ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: text }) }));
      add(value.text, value.untilSeconds); setQuestion('');
    } catch (e) { add(errorText(e), liveUntil); } finally { if (alive.current) setAsking(false); }
  }

  async function microphone(test: boolean, continuation?: Continuation) {
    if (!owner.current || locked) return;
    if (!test && !continuation && config?.enabled && nativeRecorder()) {
      toNative({ type: 'campus:record:start', meta: { owner: owner.current, title: title.trim() || automaticClassTitle(course, new Date().toISOString()), course: course.trim(), ...courseRef } });
      setMessage(''); return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { setMessage('Este navegador no permite grabar. Puedes subir un audio grabado con tu celular.'); return; }
    const expectedOwner = owner.current;
    // El audio recuperado puede ser la única copia completa: primero se descarga o se descarta.
    if (rescue) { setMessage('Descarga o descarta primero el audio recuperado: puede ser la única copia completa de tu clase.'); return; }
    setMode('starting'); active.current = true; setMessage(''); setRescue(null); setSampleUrl(''); setElapsed(0);
    try {
      const input = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: { ideal: 1 }, echoCancellation: false, noiseSuppression: false, autoGainControl: true }, video: false });
      if (!alive.current || owner.current !== expectedOwner) { input.getTracks().forEach(t => t.stop()); return; }
      stream.current = input;
      const mimeType = recordingMime();
      const capture = new MediaRecorder(input, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 64000 });
      recorder.current = capture;
      const recordedAt = new Date().toISOString();
      const part = continuation?.part ?? 1, recordCourse = continuation?.course ?? course.trim(), recordCourseRef = continuation?.courseRef ?? courseRef;
      const baseTitle = continuation?.baseTitle ?? (title.trim() || automaticClassTitle(course, recordedAt));
      let record: ClassRecording = { id: crypto.randomUUID(), owner: expectedOwner, title: part > 1 ? `${baseTitle} · parte ${part}`.slice(0, 160) : baseTitle, course: recordCourse, ...recordCourseRef, ...(continuation ? { continuesId: continuation.firstId } : {}), recordedAt, mime: capture.mimeType.split(';')[0] || 'audio/webm', bytes: 0, durationSeconds: 0, parts: 0, state: 'recording' };
      if (!test) { firstPartId.current = continuation?.firstId ?? record.id; setDoneId(''); await saveClass(record); }
      if (continuation) setResume(null);
      // systemStop: el sistema cortó el micrófono. No es un error ni una decisión del estudiante: se guarda y se continúa.
      const chunks: Blob[] = []; let pending = Promise.resolve(), seconds = 0, lastTick = performance.now(), failed = false, systemStop = false;
      let context: AudioContext | undefined, animation = 0, quietSince = performance.now(), lastMeter = 0, stopLive = () => {};
      try {
        context = new AudioContext(); await context.resume();
        const analyser = context.createAnalyser(), source = context.createMediaStreamSource(input); analyser.fftSize = 2048; source.connect(analyser);
        if (!test && config?.liveTranscription) {
          // En una continuación se conserva el texto anterior en pantalla; las preguntas usan la parte actual.
          setLiveId(record.id); setLiveNote(''); setThread([]);
          if (!continuation) { setLiveLines([]); setLiveUntil(0); setQuestion(''); }
          stopLive = startLive(record.id, record.course, recordedAt, context, source, () => capture.state === 'recording', continuation?.firstId,
            continuation ? Math.max(0, (Date.parse(recordedAt) - Date.parse(continuation.firstRecordedAt)) / 1000) : 0);
        }
        const values = new Float32Array(analyser.fftSize);
        const meter = () => {
          if (!alive.current) return;
          animation = requestAnimationFrame(meter);
          const now = performance.now();
          if (now - lastMeter < 125) return;
          lastMeter = now;
          analyser.getFloatTimeDomainData(values);
          const rms = Math.sqrt(values.reduce((n, x) => n + x * x, 0) / values.length);
          setLevel(Math.round(Math.min(1, rms * 8) * 100) / 100);
          if (rms > .01) quietSince = performance.now();
          setLow(performance.now() - quietSince > 8000);
        }; meter();
        // Safari pasa el contexto a 'interrupted' en una llamada o al cambiar de app; al volver se reanuda.
        const audioContext = context;
        audioContext.onstatechange = () => { if (audioContext.state !== 'running' && audioContext.state !== 'closed' && document.visibilityState === 'visible') void audioContext.resume().catch(() => {}); };
      } catch { /* Recording still works if an audio meter is unavailable. */ }
      let wake: { release(): Promise<void> } | undefined;
      const keepAwake = () => { if (document.visibilityState === 'visible' && capture.state !== 'inactive') void (navigator as Navigator & { wakeLock?: { request(type: string): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen').then(lock => { wake = lock; }).catch(() => {}); };
      const visibility = () => {
        if (document.hidden) { if (alive.current) setMessage('Mantén Campus abierto: si bloqueas el celular o cambias de aplicación, el sistema puede pausar el micrófono. Si pasa, guardamos lo grabado y seguimos al volver.'); }
        else { keepAwake(); if (context && context.state !== 'running') void context.resume().catch(() => {}); }
      };
      const tick = () => { const now = performance.now(); if (capture.state === 'recording') seconds += (now - lastTick) / 1000; lastTick = now; if (alive.current) setElapsed(Math.floor(seconds)); if (seconds >= (test ? 10 : MAX_SECONDS) && capture.state !== 'inactive') capture.stop(); };
      const timer = setInterval(tick, 250);
      cleanupAudio.current = () => { stopLive(); clearInterval(timer); cancelAnimationFrame(animation); void context?.close().catch(() => {}); void wake?.release().catch(() => {}); document.removeEventListener('visibilitychange', visibility); input.getTracks().forEach(t => t.stop()); };
      capture.ondataavailable = event => {
        if (!event.data.size) return;
        chunks.push(event.data);
        if (test || failed) return;
        pending = pending.then(async () => {
          const next = { ...record, bytes: record.bytes + event.data.size, parts: record.parts + 1, durationSeconds: seconds, mime: event.data.type.split(';')[0] || record.mime };
          await appendClassAudio(next, event.data, record.parts); record = next;
          if (record.bytes >= MAX_BYTES && capture.state !== 'inactive') capture.stop();
        }).catch(() => { failed = true; if (capture.state !== 'inactive') capture.stop(); });
      };
      capture.onerror = () => { failed = true; if (capture.state !== 'inactive') capture.stop(); };
      capture.onstop = () => {
        // Una sola vez: si ya se retomó la clase en otra parte, no hay que volver a mostrar «inactivo».
        let idled = false;
        const idle = () => { if (!idled && alive.current) { idled = true; setMode('idle'); } };
        cleanupAudio.current(); active.current = false; if (!test) unsaved.current = true;
        if (alive.current) { setMode('saving'); setLevel(0); setLow(false); }
        void pending.then(async () => {
          const blob = new Blob(chunks, { type: record.mime });
          if (test) { if (alive.current && owner.current === expectedOwner) { setSampleUrl(URL.createObjectURL(blob)); setMessage('Escucha la prueba: comprueba que se entiendan las palabras del profesor desde tu asiento.'); } }
          else {
            record = { ...record, state: failed ? 'interrupted' : 'saved', durationSeconds: Math.min(MAX_SECONDS, Math.max(.1, seconds)) };
            await saveClass(record).catch(() => { failed = true; });
            if (!failed) unsaved.current = false;
            if (alive.current && owner.current === expectedOwner) {
              if (failed) { setRescue(blob); setMessage('Se interrumpió el guardado. Descarga el audio recuperado antes de cerrar esta página.'); }
              else if (systemStop) {
                setResume({ firstId: continuation?.firstId ?? record.id, firstRecordedAt: continuation?.firstRecordedAt ?? record.recordedAt, baseTitle, part: part + 1, course: recordCourse, courseRef: recordCourseRef, tried: false });
                setMessage(`El sistema pausó el micrófono a los ${clockLabel(seconds)}. Guardamos esa parte y seguimos grabando la misma clase en cuanto vuelvas a Campus.`);
                // Se puede retomar ya: la parte guardada se sube en segundo plano, sin hacer esperar a la parte siguiente.
                idle();
              }
              else setMessage('Clase guardada en este dispositivo. Puedes sincronizarla con tu cuenta para transcribirla.');
              await refresh();
              if (!failed && !systemStop) setDoneId(continuation?.firstId ?? record.id);
              if (!failed && config?.transcriptionLive) { if (systemStop) void sync(record); else await sync(record); }
            }
          }
        }).catch(e => { if (alive.current) setMessage(errorText(e)); }).finally(idle);
      };
      input.getAudioTracks().forEach(track => {
        track.onended = () => { systemStop = !test; if (capture.state !== 'inactive') capture.stop(); };
        // Silenciado por el sistema (por ejemplo, una llamada): la grabación sigue y registra silencio mientras dure.
        track.onmute = () => { if (alive.current && capture.state !== 'inactive') setMessage('El sistema silenció el micrófono por un momento. Seguimos grabando; esa parte quedará en silencio.'); };
        track.onunmute = () => { if (alive.current && capture.state !== 'inactive') setMessage(''); };
      });
      document.addEventListener('visibilitychange', visibility);
      capture.start(5000); keepAwake(); if (alive.current) setMode(test ? 'testing' : 'recording');
      if (continuation && alive.current) setMessage(`Seguimos grabando la misma clase en la parte ${part}. La parte anterior quedó guardada.`);
      // A persistent-storage grant reduces automatic eviction; the browser can decline it.
      void navigator.storage?.persist?.().catch(() => {});
    } catch (e) {
      cleanupAudio.current(); stream.current?.getTracks().forEach(t => t.stop()); active.current = false;
      if (alive.current) { setMode('idle'); setMessage(e instanceof DOMException && e.name === 'NotAllowedError' ? 'Permite el micrófono en este navegador o sube un audio que ya hayas grabado.' : errorText(e)); }
    }
  }

  microphoneRef.current = microphone;
  refreshRef.current = () => refresh();
  // Al volver a Campus tras una interrupción, la grabación continúa sola una vez; si el navegador lo impide, queda el botón.
  useEffect(() => {
    if (!resume || resume.tried || mode !== 'idle') return;
    const attempt = () => {
      if (document.visibilityState !== 'visible') return;
      setResume(current => current && { ...current, tried: true });
      void microphoneRef.current(false, resume);
    };
    attempt();
    document.addEventListener('visibilitychange', attempt);
    return () => document.removeEventListener('visibilitychange', attempt);
  }, [resume, mode]);

  // El título de la grabación es opcional y no identifica el curso.
  const hasAudioCourse = !!course.trim() && picked?.key === courseKey(course)
    && (courseId === 'manual' || !!chosenCourse);
  const audioDisabled = busy || !hasAudioCourse;
  const audioHint = 'Elige un curso para subir el audio.';

  async function importAudio(file?: File, manualSeconds?: number) {
    if (!file || !owner.current || busy) return;
    if (!hasAudioCourse) { setMessage(audioHint); return; }
    const audioOwner = owner.current;
    if (manualSeconds === undefined) setManualAudio(null);
    const mime = file.type.split(';')[0] || ({ m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', webm: 'audio/webm', ogg: 'audio/ogg', mp4: 'video/mp4' } as Record<string, string>)[file.name.split('.').pop()?.toLowerCase() ?? ''];
    if (!mime || !['audio/webm','audio/mp4','audio/ogg','audio/mpeg','audio/wav','audio/x-wav','audio/x-m4a','video/mp4'].includes(mime) || file.size > MAX_BYTES || !file.size) { setMessage('Elige un audio M4A, MP3, WAV, WebM, Ogg o MP4 de hasta 96 MB.'); return; }
    setBusy(true); setMessage('Comprobando el archivo…');
    try {
      const duration = manualSeconds ?? await new Promise<number>(resolve => {
        const player = document.createElement('audio'), url = URL.createObjectURL(file);
        const done = () => { clearTimeout(timeout); URL.revokeObjectURL(url); player.removeAttribute('src'); player.load(); };
        const timeout = setTimeout(() => { done(); resolve(NaN); }, 5000);
        player.onloadedmetadata = () => { const value = player.duration; done(); resolve(value); }; player.onerror = () => { done(); resolve(NaN); }; player.src = url;
      });
      if (owner.current !== audioOwner) return;
      if (device !== 'ios' && !Number.isFinite(duration)) {
        setManualAudio(file); setUploadMinutes(''); setMessage(''); return;
      }
      const seconds = Number.isFinite(duration) ? duration : Number(uploadMinutes) * 60;
      if (!seconds || seconds <= 0 || seconds > MAX_SECONDS) throw new Error('Indica la duración del audio en minutos (hasta 180) si el navegador no puede leerla.');
      const recordedAt = new Date(file.lastModified).toISOString();
      const record: ClassRecording = { id: crypto.randomUUID(), owner: owner.current, title: title.trim() || automaticClassTitle(course, recordedAt), course: course.trim(), ...courseRef, recordedAt, mime, bytes: file.size, durationSeconds: seconds, parts: 1, state: 'saved' };
      await appendClassAudio(record, file, 0); setManualAudio(null); setUploadMinutes(''); await refresh(); setDoneId(record.id); setMessage('Audio guardado en este dispositivo. Ya puedes sincronizarlo.');
    } catch (e) { setMessage(errorText(e)); } finally { setBusy(false); }
  }

  async function classBlob(item: ClassRecording, variant: 'original' | 'clean' = 'original') {
    if (variant === 'original' && item.parts) return localClassAudio(item);
    const source = variant === 'clean' ? item.enhancedAudio : item;
    if (!source) throw new Error('No está disponible la versión de voz limpia.');
    const parts: BlobPart[] = [];
    for (let index = 0; index < Math.ceil(source.bytes / (config?.partBytes ?? 1048576)); index++) {
      const response = await request(`/${item.id}/${variant === 'clean' ? 'clean-parts' : 'parts'}/${index}`);
      if (!response.ok) { await json(response); throw new Error('No se pudo descargar el audio.'); }
      parts.push(await response.arrayBuffer());
    }
    return new Blob(parts, { type: source.mime });
  }
  async function select(item: ClassRecording, announce = false) {
    setBusy(true); setMessage(''); setOpening(rowIdOf(item));
    try {
      let current = item, offline = false;
      // Sin conexión o con la cuenta caída, una clase con copia en este dispositivo se abre igual; el texto de la cuenta es un extra.
      if (item.cloud) {
        try { current = { ...item, ...(await json(await request('/' + item.id))).recording, owner: item.owner, parts: item.parts }; }
        catch (e) { if (!item.parts) throw e; offline = true; }
      }
      const version = 'original';
      playbackPosition.current = null;
      const blob = await classBlob(current, version);
      // Si la clase tiene varias partes en tu cuenta, se muestra su transcripción unida.
      const group = partsOf(item);
      const joined = !offline && group.length > 1 && group.every(p => p.cloud) ? await json(await request(`/${item.id}/full`)).catch(() => null) as FullClass | null : null;
      setFull(joined); setPlayingPart(item.id);
      openClass.current = { firstId: item.continuesId ?? item.id, statuses: Object.fromEntries(group.map(p => [p.id, p.id === item.id ? current.status : p.status])) };
      setAudioVersion(version); setAudioUrl(URL.createObjectURL(blob)); setSelected(current);
      if (announce) setMessage('Tu transcripción está lista. Revisa el texto junto al audio.');
      else if (offline) setMessage('No pudimos conectar con tu cuenta: abrimos la copia de este dispositivo. El texto aparecerá cuando vuelva la conexión.');
    } catch (e) { setMessage(errorText(e)); } finally { setBusy(false); setOpening(''); }
  }
  /** Borrador sin copia aquí (lo sube el celular u otro equipo): desde este dispositivo no hay audio que enviar. */
  const awaitingAudio = (p: ClassRecording) => p.status === 'draft' && p.parts === undefined && p.audioPending !== false;
  /** Partes que aún falta subir o transcribir: el botón de la clase depende de todas, no solo de la primera. */
  const pendingParts = (group: ClassRecording[]) => group.filter(p => !['ready','queued','processing'].includes(p.status ?? '') && !awaitingAudio(p));
  const canSync = (p: ClassRecording) => Boolean(p.bytes) && (p.attempts ?? 0) < 3;
  /** Partes de una clase interrumpida, en orden; una clase normal es su única parte. */
  function partsOf(item: ClassRecording) {
    const first = item.continuesId ?? item.id;
    return items.filter(i => i.id === first || i.continuesId === first).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  }
  /** Lleva el reproductor al minuto de un segmento, cambiando de parte si hace falta. */
  async function playSegment(segment: { startSeconds: number; partId?: string; partSeconds?: number }) {
    const target = segment.partSeconds ?? segment.startSeconds;
    if (segment.partId && segment.partId !== playingPart) {
      const part = items.find(i => i.id === segment.partId);
      if (!part) return;
      setBusy(true);
      try { const blob = await classBlob(part, 'original'); playbackPosition.current = target; autoplay.current = true; setAudioVersion('original'); setPlayingPart(part.id); setAudioUrl(URL.createObjectURL(blob)); }
      catch (e) { setMessage(errorText(e)); } finally { setBusy(false); }
      return;
    }
    if (audio.current) { audio.current.currentTime = target; void audio.current.play().catch(() => {}); }
  }
  async function changeAudio(version: 'original' | 'clean') {
    if (!selected) return;
    setBusy(true);
    // En una clase con partes, la versión cambia para la parte que se está escuchando, no para la primera.
    const part = items.find(i => i.id === playingPart) ?? selected;
    try { const position = audio.current?.currentTime ?? 0; const blob = await classBlob(part.id === selected.id ? selected : part, version); playbackPosition.current = position; setAudioVersion(version); setAudioUrl(URL.createObjectURL(blob)); }
    catch (e) { setMessage(errorText(e)); } finally { setBusy(false); }
  }
  async function improveTranscript(item: ClassRecording) {
    setBusy(true);
    try {
      await json(await request(`/${item.id}/retranscribe`, { method: 'POST' }));
      awaitingTranscript.current = item.id;
      setMessage('Estamos preparando otra transcripción. Conservamos el audio original y la versión anterior.');
      await refresh();
    } catch (e) { setMessage(errorText(e)); } finally { setBusy(false); }
  }
  async function sync(item: ClassRecording) {
    setBusy(true); setMessage('Sincronizando el audio…');
    try {
      if (!config?.enabled || item.owner !== owner.current) throw new Error('No está disponible el guardado en tu cuenta. Conserva la copia local.');
      let remote;
      if (!item.cloud || (item.cloud === 'draft' && item.audioPending !== false)) {
        setSyncing(ids => [...ids, item.id]);
        const blob = await localClassAudio(item);
        if (!blob.size || blob.size > config.maxBytes) throw new Error('El audio está vacío o supera los 96 MB. Descarga el original.');
        const metadata = { id: item.id, title: item.title, course: item.course, ...(item.courseId ? { courseId: item.courseId, courseSource: item.courseSource } : {}), ...(item.continuesId ? { continuesId: item.continuesId } : {}), recordedAt: item.recordedAt, mime: item.mime, bytes: blob.size, durationSeconds: item.durationSeconds, partCount: Math.ceil(blob.size / config.partBytes), consent: true };
        remote = (await json(await request('', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(metadata) }))).recording;
        setItems(rows => rows.map(r => r.id === item.id ? { ...r, cloud: 'draft', audioPending: true } : r));
        for (let index = 0; index < metadata.partCount; index++) {
          if (remote.uploadedParts.includes(index)) continue;
          await json(await request(`/${item.id}/parts/${index}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: blob.slice(index * config.partBytes, (index + 1) * config.partBytes) }));
          setMessage(`Sincronizando audio: ${Math.round((index + 1) / metadata.partCount * 100)} %`);
        }
        // El audio ya está completo aunque el servicio de transcripción tarde o falle.
        setSyncing(ids => ids.filter(id => id !== item.id));
        setItems(rows => rows.map(r => r.id === item.id ? { ...r, cloud: 'draft', audioPending: false } : r));
        if (item.parts) await saveClass({ ...item, cloud: 'draft', audioPending: false });
      }
      if (config.transcribing) { await json(await request(`/${item.id}/transcribe`, { method: 'POST' })); if (config.transcriptionLive) awaitingTranscript.current = item.id; setMessage('Audio recibido. Estamos generando la transcripción en español.'); }
      else setMessage('Audio guardado en tu cuenta. La transcripción aún no está habilitada.');
      await refresh();
    } catch (e) { setMessage(errorText(e) + ' Tu copia local se conserva; puedes volver a sincronizar.'); } finally { setBusy(false); setSyncing(ids => ids.filter(id => id !== item.id)); }
  }
  async function remove(item: ClassRecording) {
    setBusy(true);
    try {
      // Always check the server, including a partially uploaded recording after a failed connection.
      // Una clase interrumpida se elimina con todas sus partes.
      const parts = partsOf(item);
      if (!config?.readable && parts.some(p => p.cloud)) throw new Error('No pudimos comprobar el borrado en tu cuenta. Vuelve a intentarlo cuando el servicio esté disponible.');
      // Primero en la cuenta, todas las partes: si una falla, no se borra nada del dispositivo y se puede reintentar entera.
      // Una parte que nunca se subió responde 404: no hay nada que borrar allá.
      if (config?.readable) for (const part of parts) { const response = await request('/' + part.id, { method: 'DELETE' }); if (response.status !== 404) await json(response); }
      for (const part of parts) if (part.parts !== undefined) await deleteLocalClass(part);
      if (selected && partsOf(item).some(p => p.id === selected.id)) { setSelected(null); setFull(null); setAudioUrl(''); }
      setDeleteId(''); await refresh(); setMessage(config?.readable ? 'Clase eliminada de este dispositivo y de tu cuenta.' : 'Copia local eliminada. El servicio no está disponible para comprobar si hay una copia en tu cuenta.');
      if (config?.owner) await removeClassFiles(config.owner, parts.map(p => p.id)).catch(() => {});
    } catch (e) { setMessage(errorText(e)); } finally { setBusy(false); }
  }

  /** Fila de la lista que representa una clase: la primera parte, o la propia si la primera no está (igual que el filtro de la lista). */
  const rowIdOf = (item: ClassRecording) => item.continuesId && items.some(i => i.id === item.continuesId) ? item.continuesId : item.id;
  const isOpen = (item: ClassRecording) => Boolean(selected && rowIdOf(selected) === item.id);
  /** Detalle de la clase abierta: se muestra dentro de su tarjeta, como acordeón, justo debajo de lo que se tocó. */
  const detailPanel = () => selected && <section ref={detail} className="classes-detail" id={`class-detail-${rowIdOf(selected)}`} aria-labelledby="class-detail-title"><h4 id="class-detail-title" className="app-sr-only">{selected.title}</h4>{config?.owner && <ClassFiles owner={config.owner} classId={rowIdOf(selected)} />}{selected.enhancedAudio && <div className="classes-audio-versions" role="group" aria-label="Versión del audio"><button type="button" disabled={busy} aria-pressed={audioVersion === 'original'} onClick={() => void changeAudio('original')}>Original</button><button type="button" disabled={busy} aria-pressed={audioVersion === 'clean'} onClick={() => void changeAudio('clean')}>{selected.enhancedAudio.method === 'voice_leveling' ? 'Voz nivelada' : 'Limpieza intensa'}</button></div>}<audio ref={audio} controls src={audioUrl} preload="metadata" onLoadedMetadata={() => { if (audio.current && playbackPosition.current !== null) { audio.current.currentTime = Math.min(playbackPosition.current, Number.isFinite(audio.current.duration) ? audio.current.duration : playbackPosition.current); playbackPosition.current = null; } if (audio.current && autoplay.current) { autoplay.current = false; void audio.current.play().catch(() => {}); } }} />{selected.enhancedAudio && <p className="classes-note">{selected.enhancedAudio.method === 'voice_leveling' ? 'Texto reconocido a partir del original. La voz nivelada ajusta el volumen y conserva el ruido ambiente para proteger las voces lejanas.' : 'Texto reconocido a partir del original. La limpieza intensa puede eliminar voces lejanas. Escucha el original si falta algo.'}</p>}<div className="cq-downloads"><button className="cq-link" disabled={busy} onClick={() => {
          // En una clase con partes se descarga la parte que se está escuchando.
          const group = partsOf(selected), part = group.find(p => p.id === playingPart) ?? selected, n = group.findIndex(p => p.id === part.id) + 1;
          void classBlob(part).then(blob => download(blob, `clase${group.length > 1 ? `-parte-${n}` : ''}.${extension(part.mime)}`)).catch(e => setMessage(errorText(e)));
        }}>{partsOf(selected).length > 1 ? `Descargar parte ${partsOf(selected).findIndex(p => p.id === playingPart) + 1 || 1}` : 'Descargar audio'}</button>{selected.enhancedAudio && <button className="cq-link" disabled={busy} onClick={() => { void classBlob(selected, 'clean').then(blob => download(blob, selected.enhancedAudio?.method === 'voice_leveling' ? 'clase-voz-nivelada.mp3' : 'clase-limpieza-intensa.mp3')).catch(e => setMessage(errorText(e))); }}>{selected.enhancedAudio.method === 'voice_leveling' ? 'Descargar voz nivelada' : 'Descargar limpieza intensa'}</button>}{(full || selected.transcript) && <button className="cq-link" onClick={() => download(new Blob([selected.title + '\n' + (full?.segments ?? selected.transcript!.segments).map(s => `[${clockLabel(s.startSeconds)}] ${s.text || '[Sin palabras reconocidas: revisar audio]'}`).join('\n\n')], { type: 'text/plain;charset=utf-8' }), 'transcripcion.txt')}>Descargar texto</button>}</div>
        {!full && selected && partsOf(selected).length > 1 && <><p className="classes-review-note">Clase en {partsOf(selected).length} partes: la grabación se cortó y siguió. {config?.transcribing ? 'Transcríbelas para ver el texto unido.' : 'Cada parte está guardada en este dispositivo.'}</p><div className="classes-parts" role="group" aria-label="Audio de cada parte">{partsOf(selected).map((p, i) => <button key={p.id} type="button" disabled={busy || !p.bytes} aria-pressed={playingPart === p.id} onClick={() => void playSegment({ startSeconds: 0, partId: p.id, partSeconds: 0 })}>Parte {i + 1} · {clockLabel(p.durationSeconds)}</button>)}</div></>}
        {full && <><p className="classes-review-note">Clase en {full.parts.length} partes: la grabación se cortó y siguió. {full.parts.some(p => p.status !== 'ready') ? `Faltan transcribir ${full.parts.filter(p => p.status !== 'ready').length} parte(s); aparecerán aquí al terminar. ` : ''}Los minutos cuentan desde el inicio de la clase.</p><div className="classes-parts" role="group" aria-label="Audio de cada parte">{full.parts.map((p, i) => <button key={p.id} type="button" disabled={busy} aria-pressed={playingPart === p.id} onClick={() => void playSegment({ startSeconds: 0, partId: p.id, partSeconds: 0 })}>Parte {i + 1} · {clockLabel(p.offsetSeconds)}</button>)}</div></>}
        {full ? <div className="classes-transcript">{[...full.segments.map(s => ({ kind: 'segment' as const, at: s.startSeconds, s })), ...full.gaps.map(g => ({ kind: 'gap' as const, at: g.fromSeconds, g }))].sort((a, b) => a.at - b.at).map((entry, index) => entry.kind === 'gap'
          ? <p key={'gap' + index} className="classes-gap">Sin audio de {clockLabel(entry.g.fromSeconds)} a {clockLabel(entry.g.toSeconds)}: la grabación estuvo detenida.</p>
          : <div key={index} className={entry.s.review ? 'classes-segment needs-review' : 'classes-segment'}><button aria-label={`Escuchar desde ${clockLabel(entry.s.startSeconds)}`} onClick={() => void playSegment(entry.s)}>{clockLabel(entry.s.startSeconds)}</button><div>{entry.s.review && <span className="classes-review-label">Revisar audio</span>}<p>{entry.s.text || 'Sin palabras reconocidas. Puede ser silencio o voz que no se alcanzó a captar.'}</p></div></div>)}</div>
        : selected.transcript ? <><p className="classes-review-note">Transcripción automática en español. Revisa nombres, fórmulas y términos del curso escuchando el audio. Los tiempos corresponden a fragmentos, no a cada palabra.</p><div className="classes-transcript">{selected.transcript.segments.map((segment, index) => <div key={index} className={segment.review ? 'classes-segment needs-review' : 'classes-segment'}><button aria-label={`Escuchar desde ${clockLabel(segment.startSeconds)}`} onClick={() => void playSegment({ startSeconds: segment.startSeconds, partId: selected.id, partSeconds: segment.startSeconds })}>{clockLabel(segment.startSeconds)}</button><div>{segment.review && <span className="classes-review-label">Revisar audio</span>}<p>{segment.text || 'Sin palabras reconocidas. Puede ser silencio o voz que no se alcanzó a captar.'}</p></div></div>)}</div><p className="classes-note">Reconocimiento: {selected.transcript.model === 'groq/whisper-large-v3-turbo+openai/gpt-transcribe' ? <><a href="https://console.groq.com/docs/speech-to-text" target="_blank" rel="noopener noreferrer">Whisper Large v3 Turbo en Groq · Español</a>. Los tramos dudosos se volvieron a reconocer con <a href="https://platform.openai.com/docs/guides/speech-to-text" target="_blank" rel="noopener noreferrer">OpenAI gpt-transcribe</a>.</> : selected.transcript.model === 'elevenlabs/scribe_v2' ? <a href="https://elevenlabs.io/docs/overview/capabilities/speech-to-text" target="_blank" rel="noopener noreferrer">ElevenLabs Scribe v2 · Español</a> : <><a href="https://huggingface.co/nvidia/stt_es_conformer_transducer_large" target="_blank" rel="noopener noreferrer">NVIDIA Conformer-Transducer Large (es)</a>, licencia CC BY 4.0.</>}</p></> : selected.cloud ? <p className="classes-note">{statusLabel[selected.status ?? 'draft']}</p> : null}
      </section>;
  // Pregunta por clase: solo sobre la clase más reciente, cuando todas sus partes tienen el texto listo.
  const latestClass = items.find(item => !item.continuesId);
  const latestReady = latestClass && partsOf(latestClass).every(part => part.status === 'ready') ? latestClass : undefined;
  // Al refrescar, la lista se reemplaza un instante por los registros locales (sin estado del servidor): la pregunta
  // sigue montada sobre la misma clase para no perder un comentario a medio escribir. Cambia solo si la clase se
  // borró o el servidor ya conoce una clase más reciente.
  if (latestReady) feedbackClass.current = latestReady;
  else if (feedbackClass.current && (!items.some(item => item.id === feedbackClass.current!.id)
    || (latestClass && latestClass.id !== feedbackClass.current.id && latestClass.status))) feedbackClass.current = undefined;
  const askAbout = feedbackClass.current;
  // Una fila por clase: las partes de una clase interrumpida van dentro de la primera.
  const rows = items.filter(item => !item.continuesId || !items.some(i => i.id === item.continuesId));
  // Primero el curso, después el día. Un curso junta sus clases grabadas y las de Campito.
  const [folder, setFolder] = useState('');
  const entries = [
    ...rows.map(r => ({ id: r.id, name: r.course || 'Otra clase', at: r.recordedAt as string | undefined, campito: false })),
    ...(uclass.classes ?? []).map(c => ({ id: c.id, name: c.course, at: c.at, campito: true })),
  ].sort((x, y) => (y.at ?? '').localeCompare(x.at ?? ''));
  const courseFolders = [...new Set(entries.map(e => courseKey(e.name)))].map(key => { const mine = entries.filter(e => courseKey(e.name) === key); return { key, name: key === courseKey('') ? 'Sin curso' : courseName(mine[0].name ?? ''), count: mine.length, last: mine[0].at }; });
  const current = locked ? undefined : courseFolders.find(f => f.key === folder);
  const inFolder = current ? rows.filter(r => courseKey(r.course) === current.key) : rows;
  const campitoCount = current ? entries.filter(e => e.campito && courseKey(e.name) === current.key).length : uclass.count;
  const choosing = !locked && !current;
  const viewingUnassigned = current?.key === courseKey('');
  const closePast = () => { setFolder(''); setSelected(null); setFull(null); setAudioUrl(''); };
  const chooseCourse = (c: CourseChoice) => {
    closePast(); setDoneId(''); setPicked({ key: c.key, name: c.name }); setLiveId(''); setLiveLines([]); setThread([]);
    pick(c.id || 'manual', c.name);
    requestAnimationFrame(() => recordPanel.current?.querySelector('h1')?.focus({ preventScroll: true }));
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  };
  const showPast = (key: string) => {
    openFolder(key);
    requestAnimationFrame(() => library.current?.scrollIntoView({ block: 'start', behavior: scrollBehavior() }));
  };
  const showUnassigned = () => {
    closePast(); setPicked(null); pick('', ''); openFolder(courseKey(''));
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  };
  async function assignCourse(choice: CourseChoice) {
    if (!assigning || busy || !owner.current || assigning.owner !== owner.current) return;
    const expectedOwner = owner.current;
    const parts = partsOf(assigning);
    const moving = courseKey(assigning.course) !== courseKey('');
    if (!parts.length || parts.some(p => moving ? !sameClassCourse(p, assigning) : courseKey(p.course) !== courseKey(''))) {
      throw new Error('Esta clase cambió. Vuelve a Mis cursos para ver la lista actualizada.');
    }
    if (choice.key === courseKey(assigning.course)) throw new Error('Elige otro curso.');
    const remote = parts.find(part => part.cloud);
    const local = parts.filter(part => part.parts !== undefined);
    const official = choice.id ? courses.find(c => c.id === choice.id) : undefined;
    const destination = { course: choice.name.slice(0, 160).trim(), courseId: official?.id, courseSource: official?.source };
    const previous = moving ? { course: assigning.course, courseId: assigning.courseId, courseSource: assigning.courseSource } : undefined;
    const titles: Record<string, string> = {};
    for (const p of parts) titles[p.id] = moving ? movedClassTitle(p, parts[0].recordedAt, destination.course) : p.title;
    setBusy(true);
    try {
      if (remote) {
        const result = await json(await request(`/${remote.id}/course`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...destination, previous }),
        }));
        if (result?.assigned !== true) throw new Error('No pudimos confirmar la asignación. Vuelve a intentarlo.');
        for (const p of parts) if (result.titles?.[p.id]) titles[p.id] = result.titles[p.id];
      }
      if (owner.current !== expectedOwner || !alive.current) return;
      let localFailed = false;
      if (local.length) {
        try { await assignLocalClassCourse(expectedOwner, local, destination, titles); }
        catch (e) { if (!remote) throw e; localFailed = true; }
      }
      if (owner.current !== expectedOwner || !alive.current) return;
      // Evita que una actualización anterior a la asignación restaure el curso anterior.
      assignmentVersion.current++;
      setItems(list => list.map(r => Object.hasOwn(titles, r.id) ? { ...r, ...destination, title: titles[r.id] } : r));
      setAssigning(null); setMenuId(''); setDeleteId('');
      chooseCourse(choice);
      setFolder(choice.key); setSource('recorded');
      setMessage(localFailed ? 'Clase asignada en tu cuenta. No pudimos actualizar la copia del dispositivo.'
        : moving ? `Clase movida a ${choice.name}.` : `Clase asignada a ${choice.name}.`);
      requestAnimationFrame(() => library.current?.scrollIntoView({ block: 'start', behavior: scrollBehavior() }));
    } finally { setBusy(false); }
  }
  const pastCount = picked ? courseFolders.find(f => f.key === picked.key)?.count ?? 0 : 0;
  const saved = !locked && !resume && doneId ? items.find(i => i.id === doneId) : undefined;
  const localAudio = !nativeRecorder() && (Boolean(rescue) || syncing.length > 0 ||
    items.some(item => item.parts > 0 && item.bytes > 0 && (!item.cloud || item.audioPending)));
  const step = saved ? 'done' : locked || picked || viewingUnassigned || resume || rescue || sampleUrl ? 'course' : 'choose';
  const leaveSaved = () => { setDoneId(''); setLiveId(''); setLiveLines([]); setThread([]); window.scrollTo({ top: 0, behavior: scrollBehavior() }); };
  const openSaved = () => { if (!saved) return; setDoneId(''); setLiveId(''); setLiveLines([]); setThread([]); showPast(courseKey(saved.course)); void select(saved); };
  const bothSources = inFolder.length > 0 && campitoCount > 0;
  // Mientras se graba, a la vista la clase que se está grabando; si no, la pestaña con la que se entró al curso.
  const shownSource = locked || !campitoCount ? 'recorded' : !inFolder.length ? 'uclass' : source ?? 'recorded';
  const openFolder = (key: string) => {
    const mine = entries.filter(e => courseKey(e.name) === key);
    const attention = rows.some(r => courseKey(r.course) === key && (!r.status || r.status === 'draft' || r.status === 'failed' || r.state === 'interrupted'));
    setSource(firstSource({ recordedLatest: mine.find(e => !e.campito)?.at, uclassLatest: mine.find(e => e.campito)?.at, needsAttention: attention, opened: false }));
    setFolder(key);
  };
  const dayText = (at?: string) => at ? `${classDay(at).name} ${classDay(at).number}` : '';
  // Pasar a UClass desmonta el reproductor de la clase abierta: se guarda dónde iba para retomarlo, en pausa, al volver.
  const chooseSource = (next: 'recorded' | 'uclass') => {
    if (next !== shownSource && shownSource === 'recorded' && audio.current?.currentTime) playbackPosition.current = audio.current.currentTime;
    setSource(next);
  };
  // Sin ninguna clase todavía no se ofrece «Mis clases».
  const firstTime = !loading && uclass.loaded && !uclass.failed && !rows.length && !uclass.count;
  const recordLabel = device === 'ios' ? 'Subir una clase' : 'Grabar clase';
  // Al abrirse o terminar una clase grabada, la vista queda dentro de su curso.
  useEffect(() => {
    if (!selected) return;
    const key = courseKey(selected.course);
    setFolder(key); setSource('recorded');
    setPicked(key === courseKey('') ? null : { key, name: selected.course });
  }, [selected?.id]);
  useEffect(() => { if (locked) setSource('recorded'); }, [locked]);
  // Otra cuenta: su resumen de UClass y su pestaña se vuelven a calcular.
  useEffect(() => { setUclass({ loaded: false, count: 0 }); setSource(null); setFolder(''); setPicked(null); setDoneId(''); setAssigning(null); }, [config?.owner]);
  useEffect(() => { if (doneId) window.scrollTo({ top: 0, behavior: scrollBehavior() }); }, [doneId]);
  useEffect(() => { chatEnd.current?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() }); }, [thread.length]);
  const pick = (id: string, name: string) => { setManualAudio(null); setUploadMinutes(''); setCourseId(id); setCourse(name.slice(0, 160)); setSampleUrl(''); setMessage(''); recordPanel.current?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() }); };
  const chosen = courseId === 'manual' ? course.trim() || 'Otra clase' : course;
  const capturing = locked && mode !== 'testing';
  const retryUclass = () => { setUclass({ loaded: false, count: 0 }); setUclassTry(n => n + 1); };
  return <div className="classes" data-class-recorder data-recording={locked} data-signed-out={!loading && !config?.authenticated}>
    {config?.preview && <p className="classes-review-note" role="note"><strong>Prueba local.</strong> {config.transcriptionLive ? 'Transcripción real en español. Los cursos de la demo son de ejemplo.' : 'Grabación y guardado reales; transcripción simulada.'}</p>}
    {loading ? <div className="cq-loading">
      <CampitoWait scene="check" label="Buscando tus clases…" />
      <h1 aria-hidden="true">Mis clases</h1>
      <div className="cq-cols" data-step="choose" aria-hidden="true">
        <div className="cq-col"><div className="cq-placeholder cq-placeholder--hero">
          <span /><span />
        </div></div>
        <div className="cq-col">{[1, 2, 3].map(i => <div key={i} className="cq-placeholder"><span /><span /></div>)}</div>
      </div>
    </div> : !config?.authenticated ? <SignedOutClasses message={message} /> : <>
      {assigning && config.owner === assigning.owner && <AssignCourseDialog key={assigning.id} owner={assigning.owner}
        currentCourse={courseKey(assigning.course) === courseKey('') ? undefined : assigning.course}
        title={assigning.title} courses={courses} folders={courseFolders} loading={coursesLoading} busy={busy}
        onAssign={assignCourse} onCancel={() => setAssigning(null)} />}
      {localAudio && !locked && <div className="cq-audio-warning" role="status">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3 2 21h20L12 3Z M12 9v5 M12 17v.2" /></svg>
        <div><strong>{syncing.length ? 'Subiendo el audio a tu cuenta…' : 'Tienes audio pendiente de guardar'}</strong>
          <span>{config.enabled ? 'No borres los datos del navegador hasta que el audio termine de subir.' : 'El audio solo está en este dispositivo. Descárgalo antes de borrar los datos del navegador.'}</span>
        </div>
      </div>}
      <div className="cq-cols" data-step={step}>
        <div className="cq-col">
          {saved ? <>
          <button type="button" className="cq-back cq-change" disabled={busy} onClick={() => { leaveSaved(); setPicked(null); closePast(); pick('', ''); }}>‹ Mis cursos</button>
          <section className="cq-hero cq-done" aria-labelledby="saved-class-title">
            <div className="cq-account">
              <img src="/assets/campu/campito-clase-v1-256.webp" alt="" width="68" height="68" />
              <p className="cq-bubble" role="status">¡Listo! Ya la guardé.</p>
            </div>
            <h1 id="saved-class-title">Tu clase quedó guardada</h1>
            <div className="cq-done__where">
              <small>Mis clases › {saved.course || 'Sin curso'}</small>
              <b>{saved.title}</b>
              <span>{classDay(saved.recordedAt).name} {classDay(saved.recordedAt).number} {classDay(saved.recordedAt).month} · {limaTime(saved.recordedAt)} · {durationLabel(partsOf(saved).reduce((n, p) => n + p.durationSeconds, 0))}</span>
              <em>{partsOf(saved).some(p => syncing.includes(p.id)) ? 'Subiendo a tu cuenta…' : saved.status ? statusLabel[saved.status] : 'Guardada en este dispositivo'}</em>
            </div>
            <div className="cq-ask-course">
              <button type="button" className="cq-go" disabled={busy || !saved.bytes} onClick={openSaved}>Ver mi clase</button>
              <button type="button" onClick={leaveSaved}>Grabar otra clase</button>
            </div>
          </section>
          </> : viewingUnassigned ? null : <>
          <h2>{locked ? 'En clase' : 'Tu clase'}</h2>
          {picked && !locked && <button type="button" className="cq-back cq-change" disabled={busy} onClick={() => { setPicked(null); closePast(); pick('', ''); }}>‹ Cambiar curso</button>}
          <section ref={recordPanel} className="cq-hero" aria-labelledby="new-class-title">
            <div className="cq-account">
              <img src="/assets/campu/campito-clase-v1-256.webp" alt="" width="68" height="68" />
              <p className="cq-bubble">{mode === 'testing' ? 'Di algo, te estoy probando el micrófono.' : locked ? 'Estoy escuchando tu clase.' : !picked ? 'Toca un curso y te ayudo.' : pastCount ? '¿La grabo o vemos las pasadas?' : device === 'ios' ? 'Sube el audio de tu clase.' : '¿Grabamos la primera clase?'}</p>
            </div>
            <h1 id="new-class-title" tabIndex={-1}>{locked ? chosen || 'Clase presencial' : picked?.name ?? 'Elige tu curso'}</h1>
          {resume && !locked && <div className="classes-resume" role="status"><strong>La clase sigue en curso</strong><p>Guardamos lo grabado. Toca continuar para seguir en la parte {resume.part} de la misma clase.</p><div className="classes-actions"><button className="app-button" disabled={busy} onClick={() => void microphone(false, resume)}>● Continuar grabación</button><button className="app-button app-button--secondary" onClick={() => { setResume(null); setMessage('Grabación terminada. Las partes quedaron guardadas en Mis clases.'); }}>Terminar aquí</button></div></div>}
          {locked && <div className="classes-live" data-mode={mode} data-paused={mode === 'paused' || native?.status === 'interrupted'}><CampitoListening level={nativeActive ? 0 : level} native={nativeActive} paused={mode === 'paused' || native?.status === 'interrupted'} /><strong className="classes-timer">{clockLabel(elapsed)}</strong><span className="classes-live-state">{mode === 'testing' ? 'Prueba de 10 segundos' : mode === 'paused' ? 'En pausa' : mode === 'starting' ? 'Abriendo micrófono…' : mode === 'saving' ? 'Guardando audio…' : native?.status === 'interrupted' ? 'Clase en pausa por el sistema' : 'Grabando tu clase'}</span>{nativeActive && native ? <small>{native.status === 'paused' ? 'Grabación en pausa. También puedes reanudarla desde la notificación del celular.' : native.status === 'interrupted' ? 'Micrófono interrumpido. Seguimos grabando la misma clase en cuanto el teléfono lo devuelva.' : <><strong className="classes-native-reassurance">Puedes bloquear el celular: la grabación sigue.</strong>Parte {native.part}.</>} {native.uploads.pending ? `${native.uploads.pending} parte(s) por subir.` : ''}{native.uploads.error ? ` ${native.uploads.error}` : ''}</small> : <><LevelBars level={level} active={mode === 'recording' || mode === 'testing'} /><meter className="classes-sr-only" min={0} max={1} value={level} aria-label="Nivel del micrófono" /><small>{low ? 'Señal baja. Comprueba que se escuche al profesor.' : 'El nivel indica volumen, no precisión del reconocimiento.'}</small></>}</div>}
          <div className={`classes-actions classes-record-actions${locked ? " classes-record-actions--active" : ""}`} data-mode={mode} data-paused={mode === 'paused' || native?.status === 'interrupted'}>
            {locked && <span className="classes-controls-time">{mode === 'paused' || native?.status === 'interrupted' ? 'En pausa' : mode === 'testing' ? 'Prueba de micrófono' : mode === 'starting' ? 'Abriendo micrófono' : mode === 'saving' ? 'Guardando audio' : 'Grabación'} · {clockLabel(elapsed)}</span>}
            {!locked && device === 'native' && !config.enabled ? <div className="classes-ios" role="note"><strong>Grabar desde la app se activará pronto en tu cuenta.</strong><p>Cuando esté lista, la app seguirá grabando aunque bloquees el celular.</p></div>
            : !locked && device === 'ios' ? <div className="classes-ios" role="note">
              <strong>Grabar desde iPhone llega pronto.</strong>
              <p>Mientras tanto, graba con <b>Notas de voz</b>: sigue grabando aunque bloquees el iPhone o recibas una llamada. Al terminar, súbela aquí y Campus la transcribe.</p>
              <ol>
                <li>Al empezar la clase, abre Notas de voz y toca el botón rojo.</li>
                <li>Al terminar, abre la grabación, toca Compartir y elige <b>Guardar en Archivos</b>.</li>
                <li>Vuelve aquí y elige ese audio.</li>
              </ol>
              <label className="classes-ios-minutes">Duración en minutos <span>(solo si no la detectamos)</span><input type="number" min="1" max="180" inputMode="numeric" value={uploadMinutes} onChange={e => setUploadMinutes(e.target.value)} disabled={busy} /></label>
              <label className={`app-button classes-ios-upload${audioDisabled ? ' is-disabled' : ''}`}>Subir audio de Notas de voz<input type="file" accept="audio/*,.m4a" disabled={audioDisabled} onChange={e => { void importAudio(e.target.files?.[0]); e.target.value = ''; }} /></label>
              {!hasAudioCourse && <small>{audioHint}</small>}
              <small>Si el archivo pasa de 96 MB, en Ajustes › Notas de voz › Calidad del audio elige «Comprimida».</small>
            </div>
            : !locked ? picked && <><div className="cq-ask-course">
                <button type="button" className="cq-go" disabled={busy} onClick={() => void microphone(false)}>Grabar clase</button>
                {pastCount > 0 && picked && <button type="button" disabled={busy} onClick={() => showPast(picked.key)}>Ver clases pasadas ({pastCount})</button>}
              </div>
              <p className="cq-consent">Al tocar grabar confirmas que tienes permiso para grabar y guardar esta clase.</p>
              {device === 'android' && <small className="classes-device-note">Pronto: la app de Campus para grabar con la pantalla apagada. Por ahora, mantén Campus abierto mientras grabas.</small>}</> : <>
              {['recording','paused'].includes(mode) && nativeActive && nativeCanPause() && <button className="app-button app-button--secondary" onClick={() => toNative({ type: mode === 'paused' ? 'campus:record:resume' : 'campus:record:pause' })}>{mode === 'paused' ? 'Reanudar' : 'Pausar'}</button>}
              {['recording','paused'].includes(mode) && !nativeActive && <button className="app-button app-button--secondary" onClick={() => { const r = recorder.current; if (!r) return; if (r.state === 'recording') { r.pause(); setMode('paused'); } else if (r.state === 'paused') { r.resume(); setMode('recording'); } }}>{mode === 'paused' ? 'Continuar' : 'Pausar'}</button>}
              <button className="app-button" disabled={['starting','saving'].includes(mode)} onClick={() => { if (nativeActive) toNative({ type: 'campus:record:stop' }); else if (recorder.current?.state !== 'inactive') recorder.current?.stop(); }}>{mode === 'testing' ? 'Detener prueba' : 'Terminar'}</button>
            </>}
          </div>
          {/* En iPhone, o con la grabación nativa apagada, no hay botón de grabar al lado: las pasadas van aparte. */}
          {!locked && picked && pastCount > 0 && (device === 'ios' || (device === 'native' && !config.enabled)) && <div className="cq-ask-course"><button type="button" disabled={busy} onClick={() => showPast(picked.key)}>Ver clases pasadas ({pastCount})</button></div>}
          {sampleUrl && <div className="classes-sample"><strong>Escucha tu prueba</strong><audio controls src={sampleUrl} preload="metadata" /></div>}
          </section>
          {!locked && !current && <section className="cq-card cq-quick" aria-label="Preparar la clase">
            <label className="cq-field">Nombre de la clase
              <input value={title} onChange={e => setTitle(e.target.value)} maxLength={160} disabled={busy} placeholder="Opcional · Se genera automáticamente" />
            </label>
            {device !== 'ios' && <>
              <div className="cq-quick-actions">
                {!(device === 'native' && !config.enabled) && <button type="button" disabled={busy} onClick={() => void microphone(true)}>
                  <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6"/></svg>
                  Probar micrófono
                </button>}
                <button type="button" disabled={audioDisabled} aria-describedby={!hasAudioCourse ? "audio-course-hint" : undefined} onClick={() => audioPicker.current?.click()}>
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/></svg>
                  Subir audio
                </button>
                <input hidden ref={audioPicker} type="file" accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg,.mp4" disabled={audioDisabled} onChange={e => { void importAudio(e.target.files?.[0]); e.target.value = ''; }} />
              </div>
              {!hasAudioCourse && <small id="audio-course-hint">{audioHint}</small>}
              {hasAudioCourse && manualAudio && <form className="cq-duration" onSubmit={e => { e.preventDefault(); void importAudio(manualAudio, Number(uploadMinutes) * 60); }}>
                <label>¿Cuántos minutos dura {manualAudio.name}?<input required type="number" min="1" max="180" value={uploadMinutes} onChange={e => setUploadMinutes(e.target.value)} disabled={busy} /></label>
                <button className="app-button" disabled={busy}>Guardar audio</button>
              </form>}
              <small>Audio de hasta 3 horas y 96 MB. {nativeRecorder() ? 'Puedes bloquear el celular.' : 'Deja esta página abierta mientras grabas.'}</small>
            </>}
          </section>}
          </>}
        {(saved || locked || picked) && liveId && <><h2>{saved ? 'Pregunta sobre tu clase' : 'Pregúntale a Campito'}</h2><section className="cq-card cq-talk">
          {config.liveQuestions ? <>
            <div className="cq-chat" role="log" aria-label="Preguntas a Campito">
              <p className="cq-msg">{locked ? 'Estoy escuchando. ¿Te distrajiste? Pregúntame y te digo qué van diciendo.' : 'La clase terminó. Pregúntame sobre lo que se dijo.'}</p>
              {thread.map((item, index) => <div className="cq-turn" key={index}><p className="cq-me">{item.question}</p><p className="cq-msg">{item.text}<small>Con lo dicho hasta el minuto {clockLabel(item.untilSeconds)}. Confirma fechas e indicaciones con tu docente.</small></p></div>)}
              {asking && <p className="cq-msg" role="status">Buscando en la clase…</p>}
              <div ref={chatEnd} />
            </div>
            <div className="cq-chips">{['¿Qué me perdí?', '¿Qué entra en el examen?', '¿Dejó tarea?'].map(text => <button type="button" key={text} disabled={asking || !liveUntil} onClick={() => void askLive(text)}>{text}</button>)}</div>
            <form className="cq-ask" onSubmit={e => { e.preventDefault(); void askLive(); }}>
              <input value={question} onChange={e => setQuestion(e.target.value)} maxLength={1400} placeholder="Pregúntale a Campito" aria-label="Pregúntale a Campito" autoComplete="off" />
              <button aria-label="Preguntar" disabled={asking || !liveUntil || question.trim().length < 2}>↑</button>
            </form>
            {!liveUntil && <p className="cq-hint">Podrás preguntar en unos segundos, cuando haya texto.</p>}
          </> : null}
          {liveNote && <p className="cq-hint">{liveNote}</p>}
          {liveLines.length > 0 && <details className="cq-text"><summary>Ver texto{liveUntil ? ` · hasta ${clockLabel(liveUntil)}` : ''}</summary><ol className="classes-livetext-lines">{liveLines.slice(-6).map(line => <li key={line.startSeconds}><span>{clockLabel(line.startSeconds)}</span><p>{line.text}</p></li>)}</ol></details>}
        </section></>}
          {(saved || ((locked || picked) && liveId)) && !nativeActive && config.owner && <section className="cq-card cq-card--files"><ClassFiles owner={config.owner} classId={saved ? saved.id : firstPartId.current || liveId} /></section>}
      <section ref={library} className="classes-library" hidden={locked || choosing || Boolean(saved)} aria-labelledby="my-classes-title-inside">
        <div className="classes-library-heading">
          {current && <button type="button" className="cq-back" onClick={closePast}>{viewingUnassigned ? '‹ Mis cursos' : 'Ocultar clases pasadas'}</button>}
          <h2 id="my-classes-title-inside" className={current ? 'cq-course-title' : undefined}>{current?.name ?? (shownSource === 'uclass' ? 'Clases con Campito' : 'Clases grabadas')}</h2>
          {bothSources && <div className="classes-sources" role="group" aria-label="Qué clases ver">
            <button type="button" aria-pressed={shownSource === 'recorded'} disabled={locked} onClick={() => chooseSource('recorded')}>Grabadas <span>{inFolder.length}</span></button>
            <button type="button" aria-pressed={shownSource === 'uclass'} disabled={locked} onClick={() => chooseSource('uclass')}>Con Campito <span>{campitoCount}</span></button>
          </div>}
          {shownSource === 'recorded' && <button type="button" className="classes-refresh" disabled={busy || locked} onClick={() => void refresh().catch(e => setMessage(errorText(e)))}>Actualizar</button>}
        </div>
        {!choosing && shownSource === 'recorded' && (!rows.length ? <EmptyClasses /> : groupByDay(inFolder, item => item.recordedAt).map(day => <div key={day.label} className="classes-day"><h3 className="classes-day__label">{day.label}</h3><ul className="classes-list">{day.items.map(item => { const group = partsOf(item); const uploading = group.some(p => syncing.includes(p.id)); const transcribing = group.find(p => p.status === 'processing') ?? group.find(p => p.status === 'queued'); const inProgress = uploading || Boolean(transcribing); const status = item.status ?? item.state; return <li key={item.id} className="classes-row" data-status={status}>
          {/* Toda la fila abre la clase (patrón de Waking Up, Insight Timer y X en Mobbin); lo secundario va en «⋯». */}
          <button type="button" className="classes-row__open" disabled={busy || locked || !item.bytes} aria-expanded={isOpen(item)} aria-controls={`class-detail-${item.id}`}
            onClick={() => { if (isOpen(item)) { setSelected(null); setFull(null); setAudioUrl(''); } else void select(item); }}
            aria-label={`${isOpen(item) ? 'Cerrar' : 'Abrir'} ${item.title}, ${classDay(item.recordedAt).name} ${classDay(item.recordedAt).number}`}>
            <span className="classes-row__icon cq-day" aria-hidden="true"><small>{classDay(item.recordedAt).week}</small><b>{classDay(item.recordedAt).number}</b></span>
            <span className="classes-row__body">
              <span className="classes-row__title"><em className="cq-when">{classDay(item.recordedAt).name} {classDay(item.recordedAt).number} {classDay(item.recordedAt).month}</em>{current && item.course && item.title.startsWith(`${item.course} · `) ? null : item.course && item.title.startsWith(`${item.course} · `) ? item.course : item.title}</span>
              {item.course && !item.title.startsWith(item.course) && <span className="classes-row__course">{item.course}</span>}
              <span className="classes-row__meta">
                <span className="classes-row__fact"><svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M8 4.5V8l2.5 1.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>{limaTime(item.recordedAt)}</span>
                <span className="classes-row__fact">{durationLabel(group.reduce((n, p) => n + p.durationSeconds, 0))}</span>
                {group.length > 1 && <span className="classes-row__fact">{group.length} partes</span>}
                {!inProgress && <span className="classes-badge" data-status={status}>{item.status === 'ready' ? '✓ ' : ''}{awaitingAudio(item) ? 'Falta subir el audio' : item.status ? statusLabel[item.status] : item.state === 'interrupted' ? 'Grabación interrumpida · Revisa el audio' : 'Guardada en este dispositivo'}</span>}
              </span>
            </span>
          </button>
          <button type="button" className="classes-row__more" disabled={busy || locked} aria-label={`Más opciones de ${item.title}`} aria-expanded={menuId === item.id} onClick={() => { setMenuId(menuId === item.id ? '' : item.id); setDeleteId(''); }}>⋯</button>
          {inProgress && <div className="classes-row__steps"><TranscriptionSteps status={uploading ? 'uploading' : transcribing?.status} /></div>}
          {opening === item.id && <p className="classes-row__opening" role="status"><span className="classes-signedout__spinner" aria-hidden="true" />Abriendo la clase…</p>}
          {viewingUnassigned && <button type="button" className="classes-assign" aria-haspopup="dialog" disabled={busy || uploading}
            onClick={() => setAssigning(item)}>Asignar a un curso</button>}
          {((config.enabled && pendingParts(group).length > 0) || (config.model === 'elevenlabs/scribe_v2' && item.status === 'ready' && item.transcriptionModel !== config.model) || menuId === item.id) && <div className="classes-item-actions">
            {config.enabled && pendingParts(group).length > 0 && <button className="app-button app-button--secondary" disabled={busy || locked || uploading || !pendingParts(group).some(canSync)} onClick={() => void (async () => { for (const part of pendingParts(group)) if (canSync(part)) await sync(part); })()}>{pendingParts(group).some(p => p.status === 'failed') ? 'Reintentar transcripción' : config.transcribing ? 'Transcribir clase' : 'Sincronizar'}</button>}
            {config.model === 'elevenlabs/scribe_v2' && item.status === 'ready' && item.transcriptionModel !== config.model && <button className="app-button app-button--secondary" disabled={busy || locked || (item.attempts ?? 0) >= 3} onClick={() => void improveTranscript(item)}>Mejorar transcripción</button>}
            {menuId === item.id && deleteId !== item.id && <div className="classes-row-options">
              {!viewingUnassigned && <button type="button" className="classes-assign" aria-haspopup="dialog" disabled={busy || locked || uploading}
                onClick={() => setAssigning(item)}>Cambiar de curso</button>}
              <button type="button" className="classes-delete" disabled={busy || locked} onClick={() => setDeleteId(item.id)}>Eliminar clase</button>
            </div>}
            {deleteId === item.id && <div className="classes-confirm"><span>{group.length > 1 ? `Se eliminarán el audio y el texto de las ${group.length} partes de esta clase.` : 'Se eliminarán el audio y el texto de esta clase.'}</span><button className="app-button app-button--secondary" disabled={busy} onClick={() => { setDeleteId(''); setMenuId(''); }}>Cancelar</button><button className="app-button" disabled={busy} onClick={() => void remove(item)}>Sí, eliminar</button></div>}
          </div>}
          {isOpen(item) && detailPanel()}
        </li>; })}</ul></div>))}
        <NotesBoundary key={`${config.owner ?? ''}-${uclassTry}`} onError={() => setUclass({ loaded: true, count: 0, failed: true })}><UClassNotes owner={config.owner} hidden={choosing || shownSource !== 'uclass'} course={current?.key} onSummary={setUclass} /></NotesBoundary>
      </section>
        </div>
        <div className="cq-col">
          {!locked && <>
            <h2>¿Qué curso?</h2>
            <section className="cq-card">
              {uclass.failed && <p className="classes-note classes-uclass-failed" role="status">No pudimos cargar tus clases con Campito. <button type="button" onClick={retryUclass}>Reintentar</button></p>}
              {config.owner && <ClassCoursePicker key={config.owner} owner={config.owner} courses={courses} folders={courseFolders}
                selectedKey={picked?.key} busy={busy} loading={coursesLoading} status={courseStatus}
                onRefresh={() => void loadCourses(owner.current, true)} onChoose={chooseCourse}
                onHistory={showUnassigned} />}
          <div className="cq-more__foot">
            {!(config.enabled && config.transcribing) && <p>{config.enabled ? 'La transcripción aún no está habilitada; el audio se guarda en tu cuenta.' : 'Por ahora el audio se guarda solo en este dispositivo.'}</p>}
            {config.model === 'elevenlabs/scribe_v2' && <p>La transcripción se procesa con ElevenLabs en español.{config.audioEnhancement ? config.audioEnhancementMethod === 'voice_leveling' ? ' También preparamos una versión con volumen nivelado que conserva las voces y el ambiente.' : ' También preparamos una copia con limpieza intensa para escuchar.' : ''} El audio original se conserva.</p>}
          </div>
            </section>
          </>}
        </div>
      </div>
      <div className="classes-message" role="status" aria-live="polite">{message}</div>
      {rescue && <div className="classes-actions"><button className="app-button" onClick={() => { download(rescue, `clase-recuperada.${extension(rescue.type)}`); unsaved.current = false; setRescue(null); }}>Descargar audio recuperado</button><button className="app-button app-button--secondary" onClick={() => { if (confirm('¿Descartar el audio recuperado? No se podrá recuperar.')) { unsaved.current = false; setRescue(null); } }}>Descartar</button></div>}
      <div hidden={locked}><ClassesSurvey hasReadyClass={items.some(item => item.status === 'ready')} recording={locked} />
      {askAbout && <ClassFeedback key={askAbout.id} classId={askAbout.id} title={askAbout.title} active={!locked} />}
      </div>
      <div className="classes-layout" hidden={locked || firstTime}>
      {/* La lista es lo principal (patrón de Otter, Grain y Fireflies en Mobbin): por día, filas compactas y una pestaña por origen. */}
      <aside className="classes-side">
          {/* «También en tu IA»: qué se puede preguntar y cómo conectarlo (patrón de Superpower y Snapchat My AI en Mobbin). */}
          <section className="classes-ai" aria-labelledby="classes-ai-title">
            <div className="classes-ai__head"><span className="classes-tip__icon classes-ai__icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></svg></span>
              <div><h2 id="classes-ai-title">Pregúntale a tu IA por tus clases</h2><p>En ChatGPT, Claude o Gemini, incluso mientras grabas.</p></div></div>
            <ul className="classes-ai__examples" aria-label="Ejemplos de preguntas">
              <li>«¿Qué dijo el profe sobre el examen?»</li>
              <li>«Resume la clase de hoy en 5 puntos»</li>
              <li>«¿Qué tarea dejaron para la próxima?»</li>
            </ul>
            <a className="app-button classes-ai__cta" href="/app/copilot/">Conectar Campus a mi IA</a>
          </section>
        </aside>
      </div>
    </>}
  </div>;
}
