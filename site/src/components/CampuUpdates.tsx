import { CampitoLoop } from './CampitoWait';
import AlertChannels, { AlertTopics } from "./AlertChannels";
import { track } from "../scripts/analytics";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cachedReportOwner, forgetReport, readReport, writeReport } from "../lib/campu-report-cache";
import {
  getCampusSession,
  type CampusSession,
} from "../scripts/campus-session";
import {
  enablePushDevice,
  removePushDevice,
} from "../scripts/proactive-device";
import CalendarSubscribe, { CalendarStrip } from "./CalendarSubscribe";
import OutlookImportant, { type OutlookLocal } from "./OutlookImportant";
import "./campu-updates.css";

/** Dónde va "Tus entregas en Google Calendar": justo debajo de WhatsApp, que vive fuera
 * de este componente (novedades/index.astro). En celular, su propia franja debajo de esa; en
 * escritorio, debajo de la tarjeta en la columna derecha. Sin WhatsApp a la vista,
 * null: se queda en su lugar, debajo de las entregas. */
function useCalendarSlot(active: boolean, attribute: string) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!active) return setSlot(null);
    const strip = document.querySelector<HTMLElement>("[data-wa-strip]");
    const card = document.querySelector<HTMLElement>("[data-whatsapp-reminders]");
    const aside = card?.closest<HTMLElement>(".novedades-extra");
    const shown = (el?: HTMLElement | null) => Boolean(el && el.getClientRects().length);
    const pick = () => {
      const name = strip && !strip.hidden && shown(strip.parentElement) ? "main" : card && !card.hidden && shown(aside) ? "side" : null;
      setSlot(name ? document.querySelector<HTMLElement>(`[data-${attribute}="${name}"]`) : null);
    };
    pick();
    // La franja y la columna aparecen o se ocultan por CSS (ancho, #avisos) y por atributo.
    const resized = new ResizeObserver(pick);
    const changed = new MutationObserver(pick);
    for (const el of [strip, card, aside]) {
      if (!el) continue;
      resized.observe(el);
      changed.observe(el, { attributes: true, attributeFilter: ["hidden"] });
    }
    return () => {
      resized.disconnect();
      changed.disconnect();
    };
  }, [active, attribute]);
  return slot;
}

type Preferences = {
  enabled: boolean;
  email: boolean;
  push: boolean;
  procedures: boolean;
  courses: string[];
  timezone: string;
  categories: string[];
};
type Fact = {
  id: string;
  kind: string;
  course: string;
  title: string;
  dueAt?: string;
  score?: number;
  maxScore?: number;
  weight?: number | null;
  term?: string;
  submitted?: boolean;
  status?: string;
  text?: string;
  /** Correo: fecha límite explícita (AAAA-MM-DD) y enlace al mensaje en Outlook. */
  deadline?: string;
  locator?: string;
  source: string;
};
type Source = {
  source: string;
  complete: boolean;
  checkedAt: string;
  errors?: string[];
};
const sourceNames: Record<string, string> = {
  "blackboard:assignments": "Tareas de Blackboard",
  "blackboard:feedback": "Notas y retroalimentación de Blackboard",
  "blackboard:announcements": "Anuncios de Blackboard",
  "blackboard:materials": "Materiales de Blackboard",
  "miupc:grades": "Notas oficiales de Mi UPC",
  "miupc:procedureRequests": "Trámites de Mi UPC",
  "miupc:legacyRequests": "Mis Trámites (Mi UPC)",
  "outlook:important": "Correos importantes de la UPC",
  courses: "Tu lista de cursos",
};
type Coverage = { complete: boolean; failedSources?: string[] } | null | undefined;
/** Lo que falló de verdad en la última revisión. Entre ciclos los materiales se dejan para
 * después a propósito (deferredSources): eso no es algo que falte revisar. */
const isIncomplete = (c: Coverage) =>
  Boolean(c && !c.complete && (!c.failedSources || c.failedSources.length));
/** Las claves traen el curso delante ("_12_1:assignments"): se dicen una vez, con su nombre. */
const missingNames = (c: Coverage) => [
  ...new Set(
    (c?.failedSources ?? [])
      .map((key) =>
        /^_\d+_\d+:/.test(key)
          ? "blackboard:" + key.split(":")[1]
          : key.startsWith("miupc:grades")
            ? "miupc:grades"
            : key,
      )
      // Una fuente sin nombre conocido también cuenta: la lista no se da por completa.
      .map((key) => sourceNames[key] ?? "otras fuentes"),
  ),
];
/** Dónde se renueva lo que venció: cada fuente tiene su propio lugar. */
const reconnectHref = (sources?: Source[]) => {
  const expired = (sources ?? [])
    .filter((s) => !s.complete && s.errors?.includes("reconnect_required"))
    .map((s) => s.source);
  return expired.some((s) => s.startsWith("blackboard:"))
    ? "/app/copilot/"
    : expired.some((s) => s.startsWith("miupc:"))
      ? "/app/perfil/"
      : expired.includes("outlook:important")
        ? "/app/novedades/?ver=avisos"
        : null;
};
const gradeStatus: Record<string, string> = {
  not_published: "Sin nota publicada",
  final_not_published: "Promedio final aún no publicado",
  published: "Publicada",
};
type UpcomingItem = {
  courseId: string;
  course: string;
  title: string;
  what: string;
  studentAction: boolean;
  when: { kind: string; text: string };
  from: string | null;
  to: string | null;
  bucket: "this_week" | "next_week" | "later" | "unscheduled";
  inBlackboard: boolean;
  done: boolean;
  next: boolean;
  after: string | null;
  /** Vencimiento exacto publicado por Blackboard, si lo hay. */
  dueAt?: string | null;
  /** De dónde sale: una tarea publicada o una fila del cronograma o sílabo. */
  source?: "blackboard" | "schedule";
  evidenceIds?: string[];
};
type Upcoming = {
  term: string;
  week: number;
  from: string;
  to: string;
  items: UpcomingItem[];
  counts: { thisWeek: number; nextWeek: number; notInBlackboard: number };
  /** Cursos de los que no se encontró un cronograma con fechas. */
  uncovered?: {
    courseId: string;
    course: string;
    reason: "no_syllabus" | "no_dates" | "no_resolved_dates";
  }[];
};
/** Por qué un curso no aparece en "lo que viene", dicho para el estudiante. */
const UNCOVERED_REASON = {
  no_syllabus: "no encontré su sílabo ni un cronograma",
  no_dates: "su sílabo no trae fechas que pueda leer",
  no_resolved_dates: "tiene evaluaciones, pero sin fecha clara",
} as const;
type Context = {
  id: string;
  summary: string;
  preparedAt: string;
  lastCheckedAt?: string;
  lastSuccessfulCheckAt?: string;
  freshness: string;
  preparation: string;
  coverage: {
    complete: boolean;
    documentsComplete: boolean;
    sources?: Source[];
  };
  facts: Fact[];
  claims: { text: string; status: string; evidenceIds: string[] }[];
  evidence: {
    id: string;
    title: string;
    course: string;
    locator: string;
    text: string;
  }[];
  upcoming?: Upcoming | null;
  pending: string[];
  prompt: string;
  nextCursor?: string;
  nextEvidenceCursor?: string;
};
type Notice = {
  id: string;
  title: string;
  createdAt: string;
  read: boolean;
  contextId?: string;
};
const initial: Preferences = {
  enabled: false,
  email: false,
  push: false,
  procedures: false,
  courses: [],
  timezone: "America/Lima",
  categories: ["assignments", "grades", "materials", "announcements"],
};
const labels: Record<string, string> = {
  disabled: "Desactivado",
  preparing: "Preparando tu primera revisión",
  active: "Seguimiento activo",
  partial: "Revisión parcial",
  paused: "En pausa",
  connection_required: "Renueva la conexión con tu universidad",
  access_required: "Revisa tu acceso a Campus Plus",
  deleting: "Eliminando tus preparaciones",
};
const categories = [
  ["assignments", "Entregas y fechas"],
  ["grades", "Notas y retroalimentación"],
  ["materials", "Materiales"],
  ["announcements", "Anuncios"],
];
const timestamp = (v?: string) =>
  v
    ? new Intl.DateTimeFormat("es-PE", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "America/Lima",
      }).format(new Date(v))
    : "Todavía sin revisión completa";
const genericError = "No se pudo completar la acción. Inténtalo de nuevo.";
const message = (code: string) =>
  ({
    LOGIN_REQUIRED: "Entra a Campus para ver tus novedades.",
    PROACTIVE_DISABLED:
      "Campito proactivo está en preparación. Lo habilitaremos primero para un grupo piloto.",
    PLAN_REQUIRED:
      "Esta función requiere el acceso MCP incluido en Campus Plus.",
    PILOT_NOT_ENABLED: "Tu cuenta todavía no está incluida en el piloto.",
    CONNECTION_REQUIRED:
      "Conecta o renueva tu Aula Virtual para activar el seguimiento.",
    CONTEXT_NOT_READY:
      "Campito todavía está preparando este resumen. Vuelve después de la próxima revisión.",
    OUTLOOK_POLICY_CHANGED:
      "El texto del permiso cambió. Recarga la página para leerlo antes de activarlo.",
    OUTLOOK_UNAVAILABLE: "Los correos importantes no están disponibles en este momento.",
    UNIVERSITY_UNSUPPORTED: "Todavía no puedo revisar el Aula Virtual de tu universidad.",
    DELETION_PENDING:
      "La eliminación de la memoria está en curso. Podrás activar de nuevo cuando termine.",
  })[code] ?? genericError;
/** El sitio exige la barra final: sin ella cada consulta rebotaba con una
 * redirección 308 y costaba una ida y vuelta más. */
export const proactiveUrl = (path: string) => {
  const [route, query] = path.split("?");
  return "/api/app/proactive" + route.replace(/\/?$/, "/") + (query ? "?" + query : "");
};
/** Respuesta adelantada por la página (ver novedades/index.astro): se usa una sola vez. */
function prefetched(path: string): Promise<{ ok: boolean; data: any } | null> | undefined {
  const store = typeof window === "undefined" ? undefined : (window as any).__campuPrefetch;
  // Solo sirve para la primera carga: más tarde se pide de nuevo.
  if (!store || Date.now() - store.at > 15000) return undefined;
  if (path.startsWith("/contexts/") && store.context) {
    const hit = store.context;
    delete store.context;
    // Si no es la semana que se pide, null: se consulta como siempre.
    return hit.then((x: any) => (x && x.path === path ? x : null));
  }
  const hit = store[path];
  if (hit) delete store[path];
  return hit;
}
async function requestApi(path: string, method = "GET", body?: unknown) {
  const early = method === "GET" ? await prefetched(path) : undefined;
  const { ok, data } = early
    ? early
    : await fetch(proactiveUrl(path), {
        method,
        credentials: "same-origin",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(25000),
      }).then(async (r) => ({ ok: r.ok, data: await r.json() }));
  if (!ok) throw Object.assign(Error(message(data.error)), { code: data.error });
  return data;
}
/** Lo que no se arregla esperando (conexión o plan) no se cuenta como un fallo pasajero. */
const weekFailure = (e: unknown): WeekState =>
  (
    ({
      CONTEXT_NOT_READY: "not_ready",
      CONTEXT_CONNECTION_CHANGED: "not_ready",
      CONNECTION_REQUIRED: "connection_required",
      PLAN_REQUIRED: "access_required",
    }) as Record<string, WeekState>
  )[(e as { code?: string })?.code ?? ""] ?? "failed";
const shortDay = (v: string) =>
  new Intl.DateTimeFormat("es-PE", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })
    .format(new Date(v + "T00:00:00Z"))
    .replace(".", "");
/** "22 nov", "9–15 nov" o "30 nov–6 dic": lo mínimo para ubicar la fecha. */
const rangeLabel = (from: string | null, to: string | null) => {
  if (!from || !to) return "Sin fecha";
  if (from === to) return shortDay(from);
  const [a, b] = [shortDay(from), shortDay(to)];
  const [dayA, monthA] = a.split(" "),
    [, monthB] = b.split(" ");
  return monthA === monthB ? `${dayA}–${b}` : `${a}–${b}`;
};
const WEEK = 7 * 86400_000;
const CELLS = 5; // esta semana, la próxima, dos más y "Sig. semanas"
const cellOf = (u: Upcoming, i: UpcomingItem) => {
  if (!i.from) return -1; // sin fecha: no entra en la tira
  // Piso, no redondeo: un domingo sigue siendo de su semana.
  const offset = Math.floor(
    (Date.parse(i.from + "T00:00:00Z") - Date.parse(u.from + "T00:00:00Z")) /
      WEEK,
  );
  return Math.min(Math.max(offset, 0), CELLS - 1);
};
/** Títulos y nombres que vienen de Blackboard, del sílabo o de un aviso se muestran
 * como texto limpio: sin etiquetas HTML ni entidades. React ya impide que se
 * ejecuten; esto evita que se vean "<b>" o "&amp;" en pantalla. */
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decodeEntities = (value: string) =>
  value.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));/gi, (whole, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()];
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });
/** Una etiqueta de verdad: "<" seguido de un nombre, un cierre o un comentario. Una
 * comparación escrita por el profesor ("0 < x < 10 y x > 2") no lo es y se conserva. */
const TAG = /<!--[\s\S]*?-->|<\/?[a-z][^<>]*>/gi;
/** Títulos y nombres en una línea: sin etiquetas y con las entidades convertidas. Las
 * etiquetas se quitan antes de convertir, así un "&lt;section&gt;" escrito como
 * ejemplo queda como texto. */
function plain(value: unknown): string {
  return decodeEntities(String(value ?? "").replace(TAG, " "))
    .replace(/\s+/g, " ")
    .trim();
}
/** El texto largo de un registro. El relay ya le quitó las etiquetas: aquí solo se
 * convierten las entidades que los avisos antiguos guardaron sin convertir (&nbsp;),
 * sin tocar comparaciones ni ejemplos, y se conservan los saltos de línea. */
function plainText(value: unknown): string {
  return decodeEntities(String(value ?? ""))
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
/** Nombre interno de Blackboard Ultra para el texto de una página: no es un título. */
const factTitle = (value: unknown) => {
  const title = plain(value);
  return title === "ultraDocumentBody" ? "Página del curso" : title;
};
/** Que el profesor retire o reorganice una página no pide nada al estudiante: se
 * resume en una línea en vez de listar cada página. */
const tidied = (e: any) => e?.fact?.kind === "material" && e?.meaning === "removed";

/** Campito cuenta en una frase lo que viene; los títulos salen del cronograma y
 * se muestran como texto. */
function sentence(items: UpcomingItem[], u: Upcoming) {
  const now = items.filter((i) => cellOf(u, i) === 0);
  const next = items.filter((i) => cellOf(u, i) === 1);
  const first = [...items]
    .filter((i) => i.from)
    .sort((x, y) => x.from!.localeCompare(y.from!))[0];
  const one = (list: UpcomingItem[]) =>
    list.length === 1 ? <b>{plain(list[0].title)}</b> : <b>{list.length} entregas</b>;
  return (
    <>
      {now.length === 1 ? (
        <>Esta semana te toca {one(now)}.</>
      ) : now.length ? (
        <>Esta semana tienes {one(now)}.</>
      ) : u.uncovered?.length ? (
        <>Esta semana no veo nada en los cursos con cronograma.</>
      ) : (
        <>Esta semana va tranquila.</>
      )}{" "}
      {next.length ? (
        <>La próxima, {one(next)}.</>
      ) : now.length || !first ? null : (
        <>
          Lo siguiente es <b>{plain(first.title)}</b>.
        </>
      )}
    </>
  );
}

/** Cursos sin cronograma con fechas: un curso vacío no es una semana libre, y el
 * estudiante tiene que saber de cuáles solo verá lo ya publicado. */
function UncoveredNote({ list }: { list: NonNullable<Upcoming["uncovered"]> }) {
  if (!list.length) return null;
  return (
    <div className="campu-uncovered">
      <p>
        De {list.length === 1 ? "este curso" : "estos cursos"} solo te aviso lo
        que publiquen en Blackboard:
      </p>
      <ul>
        {list.map((c) => (
          <li key={c.courseId}>
            <strong>{plain(c.course).replace(/\s+-\s+Virtual$/, "")}</strong>{" "}
            <small>{UNCOVERED_REASON[c.reason] ?? "sin cronograma"}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Solo enlaces de Outlook: el relay ya los filtró, pero la página no confía a ciegas. */
const outlookLink = (v?: string) => {
  try {
    const u = new URL(v ?? "");
    return u.protocol === "https:" && ["outlook.office.com", "outlook.office365.com", "outlook.cloud.microsoft"].includes(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
};
/** "viernes 27 de noviembre": la fecha explícita del correo, sin hora inventada. */
const mailDay = (day: string) =>
  new Intl.DateTimeFormat("es-PE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(day + "T12:00:00Z"),
  );
function FactView({ fact: f, removed }: { fact: Fact; removed?: boolean }) {
  const miupc = f.source === "miupc:grades";
  return (
    <article className="campu-fact">
      <p className="campu-eyebrow">
        {plain(f.course)} ·{" "}
        {removed
          ? "Ya no aparece en la fuente"
          : f.kind === "assignment"
            ? "Publicado en Blackboard"
            : f.kind === "mail"
              ? f.status === "action"
                ? "Te pide hacer algo"
                : "Invitación opcional"
            : f.kind === "procedure"
              ? "Estado publicado en Mi UPC"
              : f.kind === "grade"
                ? miupc
                  ? `Nota oficial en Mi UPC${f.term ? ` · ${f.term}` : ""}`
                  : "Nota en Blackboard"
                : f.kind === "feedback"
                  ? "Retroalimentación"
                  : f.kind === "announcement"
                    ? "Anuncio"
                    : "Material"}
      </p>
      <h3>{factTitle(f.title) || "Sin título publicado"}</h3>
      {f.dueAt && (
        <p>
          Vence: {timestamp(f.dueAt)}{" "}
          {f.submitted ? "· Con intento enviado" : ""}
        </p>
      )}
      {typeof f.score === "number" && (
        <p>
          Nota:{" "}
          <strong>
            {f.score} / {f.maxScore ?? "máximo no especificado"}
          </strong>
        </p>
      )}
      {typeof f.weight === "number" && <p>Peso: {f.weight}%</p>}
      {/* En un material no hay estado: los avisos antiguos guardaban ahí una fecha técnica. */}
      {f.kind === "mail" && f.deadline && <p>Hasta el {mailDay(f.deadline)}</p>}
      {f.kind === "mail" && (
        <p>
          <a href={outlookLink(f.locator) ?? "https://outlook.cloud.microsoft/mail/"} target="_blank" rel="noopener noreferrer">
            {outlookLink(f.locator) ? "Abrir el correo en Outlook" : "Abrir Outlook"}
          </a>
        </p>
      )}
      {f.status && f.kind !== "material" && f.kind !== "mail" && (
        <p>
          Estado: {miupc ? (gradeStatus[f.status] ?? f.status) : f.status}
        </p>
      )}
      {f.text && f.kind !== "mail" && <p className="campu-preserve">{plainText(f.text)}</p>}
      {removed && (
        <small>
          Lo vi en dos revisiones completas seguidas sin este registro. Se
          muestra su último valor conocido; confírmalo en la fuente.
        </small>
      )}
      {f.kind === "procedure" && (
        <small>
          «PROCEDE» no confirma entrega. Se revisan las dos bandejas de
          solicitudes.
        </small>
      )}
    </article>
  );
}
const limaDay = (v: string | number | Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(
    new Date(v),
  );
const daysBetween = (a: string, b: string) =>
  Math.round(
    (Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400_000,
  );
const clock = (v: string) =>
  new Intl.DateTimeFormat("es-PE", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "America/Lima",
  }).format(new Date(v));
/** La hora que escribe el cronograma ("11:30 p.m.") en 24 horas; sin hora legible, vacío. */
const timeInText = (value?: string) => {
  const m = /\b(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\b/i.exec(value ?? "");
  if (!m || Number(m[1]) > 12 || Number(m[2]) > 59) return "";
  return `${String((Number(m[1]) % 12) + (m[3].toLowerCase() === "p" ? 12 : 0)).padStart(2, "0")}:${m[2]}`;
};
const dayDate = (v: string) => new Date(v + "T00:00:00Z");
const addDays = (v: string, n: number) => new Date(dayDate(v).getTime() + n * 86400_000).toISOString().slice(0, 10);
const mondayOf = (v: string) => addDays(v, -((dayDate(v).getUTCDay() + 6) % 7));
const dayName = (v: string, options: Intl.DateTimeFormatOptions) => {
  const text = new Intl.DateTimeFormat("es-PE", { ...options, timeZone: "UTC" }).format(dayDate(v));
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const COURSE_COLORS = ["#f0a500", "#1d8fc9", "#1d9e75", "#8b6fd6", "#e2674a", "#d4537e"];

/** Una entrega en una fila: curso con su color, nombre y hora. Se abre para ver de dónde
 * sale: cuándo es con todas sus letras, qué dice la fuente y si Blackboard ya la tiene. */
function DeliveryCard({
  i,
  color,
  evidence,
}: {
  i: UpcomingItem;
  color: string;
  evidence: Context["evidence"];
}) {
  const [open, setOpen] = useState(false);
  const panel = "campu-more-" + (i.courseId + i.title + i.from).replace(/\W+/g, "");
  const hour = i.dueAt ? clock(i.dueAt) : i.from === i.to ? timeInText(i.when.text) : "";
  const day = i.from ? dayDate(i.from) : null;
  const proof = (i.evidenceIds ?? []).map((id) => evidence.find((e) => e.id === id)).find(Boolean);
  const origin =
    i.source === "blackboard"
      ? "Publicado en Blackboard"
      : proof
        ? `${plain(proof.title)} · ${plain(proof.locator)}`
        : "El cronograma o el sílabo de tu curso";
  return (
    <li className={"campu-item" + (open ? " open" : "")} style={{ "--course": color } as React.CSSProperties}>
      <button
        type="button"
        className="campu-item-head"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="campu-bar" aria-hidden="true" />
        <span className="campu-item-main">
          <strong>{plain(i.title)}</strong>
          <small>{plain(i.course)}</small>
          {!i.inBlackboard && <span className="campu-tag">Aún sin publicar</span>}
        </span>
        {/* Una semana no es un día: se dice el rango y no se inventa una hora. */}
        <em className="campu-time">{i.from !== i.to ? rangeLabel(i.from, i.to) : hour}</em>
      </button>
      {open && (
        <div id={panel} className="campu-item-more">
          <dl>
            <dt>Cuándo</dt>
            <dd>
              {day && i.from === i.to
                ? new Intl.DateTimeFormat("es-PE", {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                    timeZone: "UTC",
                  }).format(day)
                : rangeLabel(i.from, i.to)}
              {hour ? `, ${hour}` : ""}
            </dd>
            <dt>Qué es</dt>
            <dd>
              {i.what ? i.what.charAt(0).toUpperCase() + i.what.slice(1) : "Entrega"}
              {i.when.text ? <> · la fuente dice «{i.when.text}»</> : null}
            </dd>
            <dt>De dónde lo sé</dt>
            <dd>{origin}</dd>
          </dl>
          {proof && (
            <blockquote>{proof.text.replace(/\s+/g, " ").slice(0, 240)}</blockquote>
          )}
          {!i.inBlackboard && (
            <p className="campu-muted">
              Todavía no está como tarea en Blackboard. Lo sé por el cronograma,
              confírmalo con tu profe antes de depender de esta fecha. Si en este
              curso ya hay una tarea publicada esta semana con otro nombre, puede
              ser la misma entrega.
            </p>
          )}
        </div>
      )}
    </li>
  );
}

/** Cambia solo cuando cambian las entregas: la vista vuelve entonces a esta semana. */
const weekKey = (u: Upcoming) => u.items.map((i) => i.courseId + i.title + i.from).join("|");

/** La semana en una tira y, debajo, una sola lista por día. Lo que la fuente solo ubica en
 * una semana va primero, sin inventarle un día. */
function WeekView({
  upcoming: u,
  today,
  evidence,
  calendar,
}: {
  upcoming: Upcoming;
  today: string;
  evidence: Context["evidence"];
  calendar?: ReactNode;
}) {
  const [week, setWeek] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const items = u.items.filter((i) => i.studentAction && !i.done);
  const uncovered = u.uncovered ?? [];
  if (!items.length && !uncovered.length) return <>{calendar}</>;
  const end = (i: UpcomingItem) => i.to ?? i.from!;
  const dated = items.filter((i) => i.from).sort((a, b) => a.from!.localeCompare(b.from!));
  const undated = items.filter((i) => !i.from);
  const courses = [...new Set(items.map((i) => i.courseId))].sort();
  const row = (i: UpcomingItem) => (
    <DeliveryCard
      key={i.courseId + i.title + i.from}
      i={i}
      color={COURSE_COLORS[courses.indexOf(i.courseId) % COURSE_COLORS.length]}
      evidence={evidence}
    />
  );
  const monday = mondayOf(today);
  const weekOf = (day: string) => Math.round(daysBetween(monday, mondayOf(day)) / 7);
  const min = Math.min(0, ...dated.map((i) => weekOf(end(i))));
  const max = Math.max(1, ...dated.map((i) => weekOf(i.from!)));
  const shown = Math.min(Math.max(week, min), max);
  const days = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(monday, shown * 7 + n));
  const exact = (day: string) => dated.filter((i) => i.from === day && end(i) === day);
  const selected = picked && days.includes(picked) ? picked : shown === 0 ? today : days[0];
  // Lo que ya pasó sin entregarse no se pierde al cambiar de semana: queda arriba.
  const late = shown === 0 ? dated.filter((i) => end(i) < today && end(i) >= addDays(today, -7)) : [];
  const ranged = dated.filter((i) => i.from !== end(i) && i.from! <= days[6] && end(i) >= (shown === 0 ? today : days[0]));
  const busy = days.filter((d) => exact(d).length && (shown !== 0 || d >= today));
  const move = (to: number) => {
    setWeek(to);
    setPicked(null);
  };
  const block = (key: string, name: string, list: UpcomingItem[], extra = "") => (
    <section key={key} className={"campu-moment" + extra} data-moment={key} aria-label={name}>
      <h2>{name}</h2>
      <ul className="campu-week-list">{list.map(row)}</ul>
    </section>
  );
  return (
    <div className="campu-upcoming">
      <section className="campu-week" aria-label="Semana">
        <header>
          <button type="button" aria-label="Semana anterior" disabled={shown <= min} onClick={() => move(shown - 1)}>
            ‹
          </button>
          <h2 aria-live="polite">
            {shown === -1
              ? "Semana pasada"
              : shown === 0
                ? "Esta semana"
                : shown === 1
                  ? "Próxima semana"
                  : rangeLabel(days[0], days[6])}
          </h2>
          <button type="button" aria-label="Semana siguiente" disabled={shown >= max} onClick={() => move(shown + 1)}>
            ›
          </button>
        </header>
        <div className="campu-strip">
          {days.map((day, n) => {
            const count = exact(day).length;
            return (
              <button
                key={day}
                type="button"
                data-day={day}
                className={(count ? "due" : "") + (day === today ? " today" : "")}
                aria-pressed={day === selected}
                aria-label={
                  dayName(day, { weekday: "long", day: "numeric", month: "long" }) +
                  (count ? `, ${count} ${count === 1 ? "entrega" : "entregas"}` : "")
                }
                onClick={(event) => {
                  setPicked(day);
                  const next = busy.find((d) => d >= day);
                  if (next)
                    event.currentTarget
                      .closest(".campu-upcoming")
                      ?.querySelector(`[data-moment="${next}"]`)
                      ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
              >
                <span aria-hidden="true">{"LMMJVSD"[n]}</span>
                <b>{dayDate(day).getUTCDate()}</b>
                <i aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </section>
      {calendar}
      {!!late.length && block("late", "Ya pasó", late, " campu-late")}
      {!!ranged.length && block("week", "Durante la semana", ranged)}
      {busy.map((d) =>
        block(
          d,
          d === today || d === addDays(today, 1)
            ? (d === today ? "Hoy · " : "Mañana · ") + dayName(d, { weekday: "long", day: "numeric" }).toLowerCase()
            : dayName(d, { weekday: "long", day: "numeric" }),
          exact(d),
        ),
      )}
      {!late.length && !ranged.length && !busy.length && (
        <p className="campu-free">{shown === 0 ? "Nada más por entregar esta semana." : "Semana libre."}</p>
      )}
      {shown !== 0 && (
        <button type="button" className="campu-cal-mode" onClick={() => move(0)}>
          Volver a esta semana
        </button>
      )}
      {!!undated.length && (
        <p className="campu-undated">Sin fecha confirmada: {undated.map((i) => plain(i.title)).join(", ")}</p>
      )}
      <UncoveredNote list={uncovered} />
    </div>
  );
}

/** Lo que cambió en este aviso, con su valor anterior cuando lo hay. Va primero: es lo que
 * la persona vino a ver al tocar el correo. */
function ChangesCard({ events: all }: { events: any[] }) {
  const events = all.filter((e) => !tidied(e));
  const reorganized = all.length - events.length;
  if (!all.length) return null;
  return (
    <section className="campu-card campu-changes">
      <h2>Cambios de este aviso</h2>
      {!!reorganized && (
        <p className="campu-muted campu-tidied">
          {reorganized === 1
            ? "Tu profe retiró o reorganizó una página de material."
            : `Tu profe retiró o reorganizó ${reorganized} páginas de material.`}{" "}
          No necesitas hacer nada.
        </p>
      )}
      {events.map((e) => (
        <div key={e.id}>
          <FactView fact={e.fact} removed={e.meaning === "removed"} />
          {e.meaning === "grade_published" && (
            <p>Antes no tenía nota registrada.</p>
          )}
          {typeof e.before?.weight === "number" &&
            e.before.weight !== e.fact.weight && (
              <p>Peso anterior registrado: {e.before.weight}%</p>
            )}
          {typeof e.before?.score === "number" && (
            <p>
              Nota anterior registrada: {e.before.score} /{" "}
              {e.before.maxScore ?? "máximo no especificado"}
            </p>
          )}
          {e.before?.dueAt && e.before.dueAt !== e.fact.dueAt && (
            <p>Vencimiento anterior registrado: {timestamp(e.before.dueAt)}</p>
          )}
        </div>
      ))}
    </section>
  );
}
/** Correos de la UPC: su propio hueco debajo del calendario (franja en celular,
 * tarjeta en la columna). No depende de que la semana esté preparada ni del modo de
 * la página: activar o desactivar siempre está a mano. */
function OutlookSlot({ available, render }: { available: boolean; render: (mode: "card" | "strip") => ReactNode }) {
  const slot = useCalendarSlot(available, "mail-slot");
  if (!available) return null;
  return slot
    ? createPortal(
        <div className="campu-updates campu-cal-slot">{render(slot.dataset.mailSlot === "main" ? "strip" : "card")}</div>,
        slot,
      )
    : <>{render("card")}</>;
}
/** El cambio en una frase, sin jerga: qué cambió y dónde. */
function changeSentence(events: any[]) {
  if (events.length !== 1) return `Encontré ${events.length} cambios en tus cursos.`;
  const f = events[0].fact;
  if (f.kind === "mail" && events[0].meaning !== "removed") {
    const what = factTitle(f.title) || "Revisa tu correo.";
    return `${f.course === "Correo de un profesor" ? "Un profesor te escribió" : "La UPC te escribió"}: ${what.charAt(0).toLowerCase()}${what.slice(1)}`;
  }
  const what =
    events[0].meaning === "removed"
      ? "Ya no aparece"
      : events[0].meaning === "grade_published"
        ? "Publicaron una nota de"
        : f.kind === "feedback"
          ? "Cambió la retroalimentación de"
          : f.kind === "grade"
            ? "Cambió la nota de"
            : f.kind === "assignment"
              ? "Cambió la tarea"
              : f.kind === "announcement"
                ? "Hay un anuncio nuevo:"
                : f.kind === "procedure"
                  ? "Cambió el trámite"
                  : "Cambió";
  return `${what} ${factTitle(f.title) || "algo"} en ${plain(f.course)}.`;
}

/** Qué se sabe de la semana mientras no hay una que mostrar. */
type WeekState = "loading" | "not_ready" | "failed" | "connection_required" | "access_required";
/** Qué quedó sin revisar. Revisar es trabajo de Campito: nunca se manda a la persona a
 * mirar su aula. Solo se le pide algo cuando depende de ella, como renovar la conexión. */
function MissingNote({ missing, reconnect }: { missing: string[]; reconnect: string | null }) {
  return (
    <p className="campu-partial">
      <b>{missing.length ? "Todavía me falta revisar:" : "Todavía me falta revisar una parte."}</b>
      {missing.length ? ` ${missing.join(", ")}.` : ""}{" "}
      {reconnect ? (
        <>
          Para terminar necesito que <a href={reconnect}>renueves tu conexión</a>.
        </>
      ) : (
        "Lo intento de nuevo en mi próxima revisión y lo que encuentre aparecerá aquí."
      )}
    </p>
  );
}
/** Sin semana que mostrar: se dice por qué y qué se puede hacer, en vez de dejar la página vacía. */
function NoWeek({
  state,
  facts,
  checkedAt,
  nextAt,
  incomplete,
  missing,
  reconnect,
  busy,
  retryAt,
  onRetry,
}: {
  /** "empty": hay revisión, pero sin semana que armar. Pasa antes de que empiece el ciclo y
   * también si nadie publicó fechas: el servidor no dice cuál, así que no se afirma. */
  state: "loading" | "not_ready" | "failed" | "empty";
  facts: Fact[];
  checkedAt?: string;
  nextAt?: number | null;
  incomplete: boolean;
  missing: string[];
  reconnect: string | null;
  busy: boolean;
  retryAt: string;
  onRetry: () => void;
}) {
  // Aunque no haya semana de ciclo, una tarea abierta con fecha no se calla.
  const open = facts.filter(
    (f) => f.kind === "assignment" && !f.submitted && f.dueAt && Date.parse(f.dueAt) > Date.now(),
  );
  const later = nextAt && nextAt > Date.now() ? timestamp(new Date(nextAt).toISOString()) : null;
  const [title, text] = {
    loading: ["Revisando tus cursos…", "Dame un momento."],
    empty: open.length
      ? ["Esto es lo que ya tiene fecha", "Lo nuevo que publiquen aparecerá aquí."]
      : [
          "No encontré entregas próximas con fecha",
          "Si no tienes clases en curso, es normal. Lo nuevo aparecerá aquí.",
        ],
    not_ready: [
      "Todavía no tengo lista tu semana",
      later
        ? `Mi próxima revisión: ${later}`
        : "La verás aquí después de mi próxima revisión.",
    ],
    failed: ["No pude cargar tu semana", "Sigo intentándolo. Aparecerá aquí apenas responda."],
  }[state];
  const wide = { width: "100%", justifyContent: "center" } as const;
  return (
    <>
      <h1 className="campu-notice-title">Tus entregas</h1>
      <div className="campu-card campu-signed-out" aria-live="polite" data-kind={state}>
        {state === "loading" || busy ? <Jumping /> : <Detective />}
        <h2>{title}</h2>
        <p>{busy ? "Consultando si hay novedades…" : retryAt && state === "not_ready"
          ? `Consulté a las ${retryAt}. Aún no hay una semana nueva. ${later ? "Próxima revisión prevista para " + later + "." : "La semana aparecerá aquí cuando esté lista."}`
          : retryAt && state === "failed" ? `La consulta de las ${retryAt} falló. Puedes volver a intentarlo.` : text}</p>
        {state === "empty" && !!open.length && (
          <div className="campu-open-facts">
            {open.map((f) => (
              <FactView key={f.id} fact={f} />
            ))}
          </div>
        )}
        {state !== "loading" && (
          <>
            {incomplete && <MissingNote missing={missing} reconnect={reconnect} />}
            {(state === "not_ready" || state === "failed") && (
              <button type="button" className="app-button" style={wide} aria-disabled={busy} onClick={() => !busy && onRetry()}>
                {busy ? "Buscando tu semana…" : "Volver a intentar"}
              </button>
            )}
            <a className="campu-second" href="/app/novedades/?ver=avisos">Ver mis avisos</a>
            {checkedAt && <p className="campu-muted">Última revisión completa: {timestamp(checkedAt)}</p>}
          </>
        )}
      </div>
    </>
  );
}

/** Lo primero que se ve: una frase, lo próximo y lo nuevo. Todo lo demás está en
 * "Ajustes y detalle". Pocas palabras, una cosa por línea. */
function Home({
  noticeError,
  onReload,
  context,
  events,
  notices,
  onEmail,
  push,
  onPush,
  topics,
  emailOn,
  checkedAt,
  incomplete,
  missing,
  weekState,
  nextAt,
  onRetryWeek,
  retrying,
  retryAt,
  more,
  onMore,
  onNext,
  busy,
  calendarSync,
  calendarConnected = false,
  view,
}: {
  noticeError: "load" | "more" | null;
  onReload: () => void;
  /** "entregas": solo lo que hay que entregar. "avisos": la lista tras la campana.
   * "aviso": uno abierto desde su enlace, con su semana y los demás debajo. */
  view: "entregas" | "avisos" | "aviso";
  calendarSync?: ReactNode;
  calendarConnected?: boolean;
  context: Context | null;
  events: any[];
  notices: Notice[];
  emailOn: boolean;
  onEmail: () => void;
  push: boolean;
  onPush?: () => void;
  topics: ReactNode;
  checkedAt?: string;
  incomplete: boolean;
  missing: string[];
  weekState: WeekState;
  nextAt?: number | null;
  onRetryWeek: () => void;
  retrying: boolean;
  retryAt: string;
  more: boolean;
  onMore: () => void;
  onNext?: () => void;
  busy: boolean;
}) {
  const today = limaDay(Date.now());
  const changed = events.filter((e) => !tidied(e));
  const u = context?.upcoming ?? null;
  const pending = u ? u.items.filter((i) => i.studentAction && !i.done) : [];
  // Tras la campana se empieza por los últimos cinco; el resto se va pidiendo.
  const [all, setAll] = useState(false);
  const retryNotice = view === "avisos" && noticeError && (
    <div className="campu-inbox-retry" role="alert">
      <span>{noticeError === "more" ? "No se cargaron más avisos." : notices.length ? "Tus avisos no se actualizaron." : "No se cargaron tus avisos."}</span>
      <button type="button" className="campu-link" disabled={busy}
        onClick={noticeError === "more" ? onNext : onReload}>{busy ? "Cargando…" : "Reintentar"}</button>
    </div>
  );
  const shown = view === "avisos" && all ? notices : notices.slice(0, 5);
  const reconnect = reconnectHref(context?.coverage?.sources);
  // Sin nada por entregar (fin de ciclo, vacaciones) se dice claro, en vez de dejar la pantalla vacía.
  const rest = view === "entregas" && !!u && !pending.length && !changed.length;
  if (view === "entregas" && !u && !events.length)
    return (
      <section className="campu-home" data-view={view}>
        <NoWeek
          state={context ? "empty" : weekState === "not_ready" || weekState === "loading" ? weekState : "failed"}
          facts={context?.facts ?? []}
          checkedAt={checkedAt}
          nextAt={nextAt}
          // Si no se llegó a leer todo lo publicado, no se da por revisado.
          incomplete={incomplete || Boolean(context?.nextCursor)}
          missing={missing}
          reconnect={reconnect}
          retryAt={retryAt}
          busy={retrying}
          onRetry={onRetryWeek}
        />
      </section>
    );
  return (
    <section className="campu-home" data-view={view}>
      {view === "avisos" ? (
        <div className="campu-inbox-bar">
          <h1 className="campu-notice-title">Tus avisos</h1>
          <a href="#canales" className="campu-inbox-settings">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M3 7h4m6 0h8M3 17h8m6 0h4"/><circle cx="10" cy="7" r="3"/><circle cx="14" cy="17" r="3"/>
            </svg>
            Ajustes
          </a>
        </div>
      ) : (
      <div className={changed.length || rest ? "campu-home-top campu-hero" : "app-sr-only"}>
        <img
          src="/assets/campu/campu-wave-v2-192.webp"
          width="64"
          height="64"
          alt=""
          aria-hidden="true"
        />
        <div>
          <h1 tabIndex={-1}>{rest ? "No encontré entregas pendientes" : changed.length ? changeSentence(changed) : u ? sentence(pending, u) : "Reviso tus cursos por ti."}</h1>
          {rest && <p className="campu-next-line">Si ya terminaste exámenes y clases, es normal. Lo nuevo aparecerá aquí.</p>}
          {u && !!changed.length && <p className="campu-next-line">{sentence(pending, u)}</p>}
          <p>Última revisión: {timestamp(checkedAt)}</p>
        </div>
      </div>
      )}
      <ChangesCard events={events} />
      {/* Con cambios, el titular habla de ellos: la frase de lo que viene va en el calendario. */}
      {view !== "avisos" && u && (
        <WeekView
          key={weekKey(u)}
          upcoming={u}
          today={today}
          evidence={context?.evidence ?? []}
          calendar={
            calendarSync && (
              <div className="campu-cal-slot campu-cal-inline">
                <CalendarStrip connected={calendarConnected}>{calendarSync}</CalendarStrip>
              </div>
            )
          }
        />
      )}
      {view !== "entregas" && (
        <>
          {view === "aviso" && <h2 className="campu-home-label">Avisos que te mandé</h2>}
          {noticeError === "load" && retryNotice}
          {shown.length ? (
            <ul className="campu-notice-list">
              {shown.map((n) => (
                <li key={n.id}>
                  <a href={"/app/novedades/" + n.id + "/"}>
                    <i className={n.read ? "campu-dot off" : "campu-dot"} />
                    <span>{plain(n.title)}</span>
                    <small>{limaDay(n.createdAt) === today ? clock(n.createdAt) : shortDay(limaDay(n.createdAt))}</small>
                  </a>
                </li>
              ))}
            </ul>
          ) : view === "avisos" && noticeError ? null : (
            <p className="campu-free">Todavía no hay avisos.</p>
          )}
          {noticeError === "more" && retryNotice}
          {view === "avisos" && !noticeError && ((!all && notices.length > 5) || onNext) && (
            <button
              type="button"
              className="campu-show-more"
              disabled={busy}
              onClick={() => {
                if (!all && notices.length > 5) return setAll(true);
                setAll(true);
                onNext?.();
              }}
            >
              Ver más avisos
            </button>
          )}
        </>
      )}
      {incomplete && (view === "avisos" && !reconnect ? (
        <div className="campu-inbox-pending">
          <strong>Campito volverá a revisar{missing.length ? "" : " lo que quedó pendiente"}</strong>
          {missing.length > 0 && <ul>{missing.map(name => <li key={name}>{name}</li>)}</ul>}
        </div>
      ) : <MissingNote missing={missing} reconnect={reconnect} />)}
      {view !== "entregas" && (<>
      <AlertChannels email={emailOn} onEmail={onEmail} push={push} onPush={onPush} />
      {topics}
      {view === "aviso" && <button
        type="button"
        className="campu-link campu-channels-more"
        aria-expanded={more}
        onClick={onMore}
      >
        {more ? "Ocultar ajustes" : "Más ajustes ›"}
      </button>}
      </>)}
    </section>
  );
}
function Jumping() {
  return <div className="campu-buddy"><CampitoLoop /></div>;
}
function Detective() {
  return <div className="campu-buddy"><CampitoLoop scene="check" /></div>;
}
/** Lo que se ve cuando no se puede revisar. No es lo mismo no haber conectado (se
 * invita a hacerlo) que un aula que hoy no responde (no hay nada que pedirle). */
function Paused({
  view,
  state,
  university,
  notices,
  hasPlus,
}: {
  /** Con Plus nunca se le pide activarlo: si no se puede revisar, es otra cosa. */
  hasPlus: boolean;
  view: "entregas" | "avisos" | "aviso";
  /** null: el servidor no puede revisar y no dice por qué. */
  state: string | null;
  university?: string;
  notices: Notice[];
}) {
  const uni = university ?? "tu universidad";
  const [connection, setConnection] = useState("");
  useEffect(() => {
    let mounted = true;
    fetch("/api/app/blackboard/connection/", {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    })
      .then(async (r) => (r.ok ? (await r.json()).status : "unavailable"))
      .catch(() => "unavailable")
      .then((value) => mounted && setConnection(value));
    return () => {
      mounted = false;
    };
  }, []);
  const kind =
    state === "connection_required"
      ? "renew"
      : connection === "connection_required"
        ? "connect"
        : connection === "connected"
          ? state === "access_required" || (!state && !hasPlus)
            ? "plus"
            : "later"
          : connection
            ? "later"
            : "";
  // "later" es el video del detective. El 3D solo se descarga cuando ya se sabe que no.
  const calm = kind !== "later";
  const live = kind !== "" && calm;
  const [still] = useState(
    () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  // La foto queda hasta que carga el 3D, y para quien pide menos movimiento.
  const buddy = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const slot = buddy.current;
    if (!slot || !live || still) return;
    let stop: (() => void) | undefined;
    let gone = false;
    void import("../scripts/campito-watching")
      .then(({ watch }) => watch(slot))
      .then((cleanup) => (gone ? cleanup() : (stop = cleanup)))
      .catch(() => {});
    return () => {
      gone = true;
      stop?.();
    };
  }, [live, still]);
  const copy = {
    "": ["Revisando tus cursos…", "Dame un momento."],
    connect: [
      "Conéctame tu Aula Virtual",
      "Así reviso tus cursos por ti y te aviso de entregas, notas y materiales nuevos.",
    ],
    renew: [
      "Vuelve a conectar tu Aula Virtual",
      `Tu sesión de ${uni} venció. Renuévala y sigo revisando tus cursos.`,
    ],
    plus: ["Tu aula ya está conectada", "Para que revise tus cursos por ti necesitas Campus Plus."],
    later: [
      "Ahora no puedo revisar tus cursos",
      `Puede ser algo temporal de ${uni}. No tienes que hacer nada: inténtalo más tarde.`,
    ],
  }[kind] as string[];
  const wide = { width: "100%", justifyContent: "center" } as const;
  return (
    <section className="campu-home" data-view={view}>
      <h1 className="campu-notice-title">{view === "avisos" ? "Tus avisos" : "Tus entregas"}</h1>
      <div className="campu-card campu-signed-out" aria-live="polite" data-kind={kind || "checking"}>
        {!kind ? (
          <Jumping key="loading" />
        ) : calm ? (
          <div key="3d" className="campu-buddy" ref={buddy} data-mood={kind} aria-hidden="true">
            <img src="/assets/campu/campu-wave-v2-192.webp" alt="" width="96" height="96" />
          </div>
        ) : (
          <Detective key="video" />
        )}
        <h2>{copy[0]}</h2>
        <p>{copy[1]}</p>
        {(kind === "connect" || kind === "renew") && (
          <>
            <a className="app-button" style={wide} href="/app/copilot/">
              {kind === "connect" ? "Conectar mi Aula Virtual" : "Renovar la conexión"}
            </a>
            <p className="campu-muted">
              Si la página de {uni} no abre, es algo temporal: vuelve a intentarlo más tarde.
            </p>
          </>
        )}
        {kind === "plus" && (
          <a className="app-button" style={wide} href="/app/plus/">Ver Campus Plus</a>
        )}
        {kind === "later" && (
          <a className="campu-second" href="/app/copilot/">Ver mi conexión</a>
        )}
      </div>
      {!!notices.length && (
        <ul className="campu-notice-list">
          {notices.slice(0, 5).map((n) => (
            <li key={n.id}>
              <a href={"/app/novedades/" + n.id + "/"}>
                <i className={n.read ? "campu-dot off" : "campu-dot"} />
                <span>{plain(n.title)}</span>
                <small>{shortDay(limaDay(n.createdAt))}</small>
              </a>
            </li>
          ))}
        </ul>
      )}
      {view === "avisos" && (
        <AlertChannels
          emailLocked={
            kind === "connect" || kind === "renew"
              ? { note: "Se activa al conectar tu aula", href: "/app/copilot/" }
              : kind === "plus"
                ? { note: "Se activa con Campus Plus", href: "/app/plus/" }
                : { note: "Vuelve cuando pueda revisar tus cursos" }
          }
        />
      )}
    </section>
  );
}
function NoticeSettings({ inline, open, onToggle, children }: {
  inline: boolean; open: boolean; onToggle: (value: boolean) => void; children: ReactNode;
}) {
  if (inline) return (
    <section id="avisos" className="campu-card campu-settings" aria-labelledby="campu-sources-title">
      <h2 id="campu-sources-title">¿Qué revisa Campito?</h2>
      {children}
    </section>
  );
  return (
    <details className="campu-card campu-fold" id="avisos" open={open} onToggle={e => onToggle(e.currentTarget.open)}>
      <summary><h2>Ajustes de avisos</h2><span>Ajustes</span></summary>
      {children}
    </details>
  );
}

export default function CampuUpdates() {
  const [session, setSession] = useState<CampusSession | null>(null),
    [status, setStatus] = useState<any>(null),
    // Enlace de Microsoft y plazo de "va sola": aparte del estado del servidor.
    [outlookLocal, setOutlookLocal] = useState<OutlookLocal>({}),
    [prefs, setPrefs] = useState<Preferences>(initial),
    [notices, setNotices] = useState<Notice[]>([]),
    [next, setNext] = useState<string | null>(null),
    [context, setContext] = useState<Context | null>(null),
    [weekState, setWeekState] = useState<WeekState>("loading"),
    [retryAt, setRetryAt] = useState(""),
    [retrying, setRetrying] = useState(false),
    [events, setEvents] = useState<any[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [noticeError, setNoticeError] = useState<"load" | "more" | null>(null),
    [info, setInfo] = useState(""),
    [unsubscribe, setUnsubscribe] = useState<string | null>(null),
    [deleteOpen, setDeleteOpen] = useState(false),
    [more, setMore] = useState(false),
    [opened, setOpened] = useState(false),
    // Se está mostrando el último reporte guardado mientras llega el actual.
    [fromCache, setFromCache] = useState(false),
    [nick, setNick] = useState("");
  const retryInbox = useRef<() => Promise<void>>(async () => {});
  const inboxFailure = useRef("");
  const saving = useRef<Promise<unknown>>(Promise.resolve()),
    latest = useRef<Preferences | null>(null);
  const generation = useRef(0),
    // Tras pausar o borrar, ninguna carga en vuelo vuelve a guardar el reporte.
    noCache = useRef(false),
    owner = useRef<string | null>(null),
    // `status` dentro del efecto es el de la primera vista (siempre null): la
    // guarda necesita un ref para saber que ya se cargó.
    loaded = useRef(false),
    // Cuenta cuya carga está en curso. La sesión se revalida cada 15 s: si una carga
    // lenta se reiniciaba en cada revalidación, nunca terminaba y cada vuelta sumaba
    // consultas al servidor.
    loading = useRef<string | null>(null),
    // El resumen semanal puede tardar en prepararse: si falla, se reintenta solo
    // /week en el siguiente evento, sin reiniciar la pantalla.
    weekPending = useRef(false),
    reviewsPaused = useRef(false),
    // Generación que tiene un /week en vuelo: una lectura de una generación
    // anterior se descarta, así que no debe impedir la de la actual.
    weekLoading = useRef<{ version: number; work: Promise<Context | undefined> } | null>(null);
  const api = async (path: string, method = "GET", body?: unknown) => {
    const version = generation.current;
    const value = await requestApi(path, method, body);
    if (version !== generation.current)
      throw Error("La cuenta cambió. Recarga para consultar sus novedades.");
    return value;
  };
  // Única carga de la semana: el botón y el reintento de cada 15 s comparten la que esté en
  // curso, así una respuesta vieja no pisa a la nueva. Al salir de la página o cambiar de
  // cuenta sube la generación y lo que llegue tarde se descarta.
  function loadWeek(version: number): Promise<Context | undefined> {
    if (weekLoading.current?.version === version) return weekLoading.current.work;
    const work = (async () => {
      try {
        const c: Context = await withAllFacts(await api("/week"));
        if (version !== generation.current) return;
        if (weekPending.current) void refreshWeekStatus(version);
        setContext(c);
        weekPending.current = false;
        return c;
      } catch (e) {
        // Aún sin contexto preparado o fallo pasajero: se reintenta después.
        if (version !== generation.current) return;
        weekPending.current = !reviewsPaused.current;
        const failure = weekFailure(e);
        setWeekState(failure);
        // El servidor dice que la de esta semana no está: la guardada es de una anterior.
        if (failure === "not_ready") {
          setContext(null);
          forgetReport();
        }
      } finally {
        if (weekLoading.current?.version === version) weekLoading.current = null;
      }
    })();
    weekLoading.current = { version, work };
    return work;
  }
  /** Sin semana armada, la página muestra lo publicado con fecha: se lee entero, porque
   * llega de 20 en 20 y una entrega puede venir después. */
  async function withAllFacts(c: Context): Promise<Context> {
    let full = c;
    for (let i = 0; !full.upcoming && full.nextCursor && i < 10; i++) {
      const more = await api("/contexts/" + c.id + "?cursor=" + full.nextCursor).catch(() => null);
      if (!more) break;
      full = { ...full, facts: [...full.facts, ...more.facts], nextCursor: more.nextCursor };
    }
    return full;
  }
  async function refreshWeekStatus(version: number) {
    try {
      const { coverage, lastSuccessAt, review, reviewsPaused: paused } = await api("/status");
      if (version === generation.current) {
        reviewsPaused.current = Boolean(paused);
        if (paused) weekPending.current = false;
        setStatus((s: any) => s && { ...s, coverage, lastSuccessAt, review, reviewsPaused: paused });
      }
    } catch { /* Conserva los últimos datos si falla la consulta de estado. */ }
  }
  async function retryWeek() {
    const version = generation.current;
    setRetrying(true);
    const c = await loadWeek(version);
    if (version !== generation.current) return;
    if (!c) {
      void refreshWeekStatus(version);
      setRetryAt(new Date().toLocaleTimeString("es-PE", { hour12: false }));
    }
    setRetrying(false);
    // La tarjeta con el botón desaparece: el foco pasa al título de la semana.
    if (c) requestAnimationFrame(() => document.querySelector<HTMLElement>(".campu-home h1")?.focus());
  }
  useEffect(() => {
    latest.current = status?.preferences ?? null;
  }, [status?.preferences]);
  const guarded = async (work: () => Promise<void>, fallback = "No pudimos completar esta acción.") => {
    const version = generation.current;
    setBusy(true);
    setError("");
    setInfo("");
    try {
      await work();
    } catch (e) {
      if (version === generation.current)
        setError(
          e instanceof Error && e.message !== genericError && !(e instanceof TypeError) ? e.message : fallback,
        );
    } finally {
      if (version === generation.current) setBusy(false);
    }
  };
  useEffect(() => {
    const token = new URL(location.href).searchParams.get("baja");
    if (token) {
      setUnsubscribe(token);
      return;
    }
    let mounted = true;
    // La página del reporte: un aviso concreto o la portada de novedades.
    const page =
      location.pathname.match(/^\/app\/novedades\/([0-9a-f-]{36})\/?$/i)?.[1] ?? "home";
    // Lo último que se vio aquí se muestra al instante y se actualiza en silencio.
    const saved = readReport(page);
    const savedOwner = saved ? cachedReportOwner() : null;
    if (saved && savedOwner) {
      setStatus(saved.status);
      setPrefs(saved.status.preferences);
      setNotices(saved.notices);
      setNext(saved.next);
      setEvents(saved.events);
      setContext(saved.context);
      setOpened(saved.opened);
      setFromCache(true);
    }
    async function refresh(value: CampusSession) {
      if (!mounted) return;
      const identity = value.authenticated
        ? (value.analyticsId ?? value.email ?? "authenticated")
        : null;
      setSession(value);
      // La sesión se revalida cada 15 s: si es la misma cuenta y ya cargó, no se
      // vacía la pantalla ni se pierde lo que la persona esté escribiendo.
      if (owner.current === identity && loaded.current) {
        if (weekPending.current) void loadWeek(generation.current);
        return;
      }
      if (identity !== null && owner.current === identity && loading.current === identity) return;
      // La primera respuesta de la sesión confirma o descarta el reporte guardado.
      // Con la misma cuenta (un reintento tras un error) tampoco se vacía: lo nuevo
      // reemplaza a lo mostrado sin volver al esqueleto.
      const keepSaved =
        (identity !== null && owner.current === identity) ||
        Boolean(saved && savedOwner && savedOwner === identity && owner.current === null);
      // Otra cuenta: el enlace de Microsoft y el plazo eran de la anterior.
      if (owner.current !== identity) setOutlookLocal({});
      owner.current = identity;
      loaded.current = false;
      reviewsPaused.current = false;
      weekPending.current = false;
      const version = ++generation.current;
      setRetrying(false);
      setRetryAt("");
      if (!keepSaved) {
        if (saved) forgetReport(identity);
        setFromCache(false);
        setStatus(null);
        setContext(null);
        setWeekState("loading");
        setEvents([]);
        setOpened(false);
        setNotices([]);
        setNoticeError(null);
        setNext(null);
      }
      // Al reintentar con la misma cuenta se deja lo que se ve hasta tener respuesta.
      if (!keepSaved) setError("");
      if (!identity) return;
      loading.current = identity;
      try {
        const id = location.pathname.match(
          /^\/app\/novedades\/([0-9a-f-]{36})\/?$/i,
        )?.[1];
        // Todo en una consulta: el relay arma la página con el último escaneo, sin
        // volver a preguntar a Blackboard. Si no puede (escaneo viejo, seguimiento
        // pausado, relay anterior), se usan las consultas de siempre.
        const answer = await api(id ? "/page/" + id : "/page").catch(() => null);
        const whole =
          answer?.status && Array.isArray(answer.notices) && (!id || answer.notice?.notice)
            ? answer
            : null;
        if (!mounted || version !== generation.current) return;
        // Estado, lista y aviso salen a la vez: quien llega desde el correo ve su
        // reporte sin esperar tres idas y vueltas seguidas. Un fallo de la lista o
        // del aviso se guarda y solo cuenta si el estado dice que hay servicio.
        const failed = (error: unknown) => ({ failed: error });
        const [s, n, result] = whole
          ? [whole.status, { notices: whole.notices, nextCursor: whole.nextCursor }, whole.notice]
          : await Promise.all([
              api("/status"),
              api("/notices").catch(failed),
              id ? api("/notices/" + id).catch(failed) : null,
            ]);
        if (!mounted || version !== generation.current) return;
        setError("");
        reviewsPaused.current = Boolean(s.reviewsPaused);
        setStatus(s);
        setNoticeError(null);
        setPrefs(s.preferences);
        if (!s.available) {
          loaded.current = true;
          setFromCache(false);
          forgetReport();
          return;
        }
        if (n.failed) throw n.failed;
        setNotices(n.notices);
        setNext(n.nextCursor);
        const keep = (events: any[], context: any, opened: boolean) =>
          !noCache.current &&
          writeReport(identity, page, { status: { ...s, calendarUrl: null }, notices: n.notices, next: n.nextCursor, events, context, opened });
        if (id) {
          if (result.failed) throw result.failed;
          setEvents(result.events ?? []);
          // El reporte se muestra ya con su semana: abrirlo antes lo enseñaba a medias.
          let contextError: unknown,
            c: any = null;
          if (whole) {
            c = whole.context;
            setContext(c);
          } else if (result.notice.contextId)
            try {
              c = await api("/contexts/" + result.notice.contextId);
              if (!mounted || version !== generation.current) return;
              setContext(c);
            } catch (e) {
              contextError = e;
            }
          if (!mounted || version !== generation.current) return;
          setOpened(true);
          setFromCache(false);
          track("campus_proactive_notice_opened");
          if (contextError) throw contextError;
          keep(result.events ?? [], c, true);
          await api("/notices/" + id, "POST", {});
        } else if (s.preferences.enabled) {
          const ready = whole?.context ? await withAllFacts(whole.context) : null;
          if (!mounted || version !== generation.current) return;
          if (ready) {
            setContext(ready);
            weekPending.current = false;
          }
          // Cuando está en pausa, conservar solo una semana que el servidor todavía puede mostrar.
          const unavailable = s.reviewsPaused && (whole || s.weekAvailable === false);
          if (!ready && unavailable) {
            setContext(null);
            weekPending.current = false;
            forgetReport();
          }
          const c = ready ?? (unavailable ? null : await loadWeek(version));
          if (mounted && version === generation.current) {
            setFromCache(false);
            if (c) keep([], c, false);
          }
        } else {
          setFromCache(false);
          forgetReport();
        }
        // Solo al terminar toda la cadena: si algo falló, el siguiente evento de
        // sesión vuelve a intentarlo.
        if (mounted && version === generation.current) loaded.current = true;
      } catch (e) {
        if (mounted && version === generation.current) {
          const reason = e instanceof Error ? e.message : "No pudimos consultar tus novedades.";
          if (view === "avisos") {
            setNoticeError("load");
            inboxFailure.current = reason;
            retryInbox.current = () => refresh(value);
          }
          setError(reason);
        }
      } finally {
        // Termine bien o mal, la siguiente revalidación puede volver a intentarlo.
        if (version === generation.current) loading.current = null;
      }
    }
    void getCampusSession()
      .then(refresh)
      .catch(() =>
        setError(
          "No pudimos comprobar tu sesión. Recarga para intentarlo de nuevo.",
        ),
      );
    const updated = (e: Event) =>
      void refresh((e as CustomEvent<CampusSession>).detail);
    window.addEventListener("campus:session-updated", updated);
    return () => {
      mounted = false;
      generation.current++;
      window.removeEventListener("campus:session-updated", updated);
    };
  }, []);
  useEffect(() => {
    setNick(status?.nickname ?? "");
  }, [status?.nickname]);
  // Desde el panel de WhatsApp se llega a /app/novedades/#avisos: la sección
  // aparece al cargar el estado, así que se baja a ella cuando existe.
  // Si los ajustes están plegados se abren primero, y se baja cuando ya existen.
  // Solo la llegada inicial: después la persona puede volver a plegarlos.
  // Los ajustes plegados recuerdan si la persona los abrió: guardar no los cierra.
  const [settingsOpen, setSettingsOpen] = useState(
    () => typeof location !== "undefined" && location.hash === "#avisos",
  );
  const anchored = useRef(false);
  useEffect(() => {
    if (anchored.current || !status) return;
    if (location.hash === "#canales") {
      const channels = document.getElementById("canales");
      if (channels) {
        anchored.current = true;
        channels.focus();
        channels.scrollIntoView({ block: "start" });
      }
      return;
    }
    if (location.hash !== "#avisos") return;
    const target = document.getElementById("avisos");
    if (target) {
      anchored.current = true;
      target.scrollIntoView({ block: "start" });
    } else if (view === "aviso") setMore(true);
  }, [Boolean(status), more]);
  // El enlace del calendario es una credencial: no se guarda en el reporte local.
  const calendarSync = status?.available ? (
    <CalendarSubscribe
      url={status.calendarUrl ?? null}
      connect={async (reset) => {
        const result = await api("/calendar", "POST", reset ? { reset: true } : {});
        setStatus((s: any) => ({ ...s, calendarUrl: result.calendarUrl }));
        return result.calendarUrl as string;
      }}
      remove={async () => {
        await api("/calendar", "DELETE");
        setStatus((s: any) => ({ ...s, calendarUrl: null }));
      }}
    />
  ) : null;
  async function saveNickname(value: string) {
    const clean = value.trim();
    if (clean && !/^[\p{L}][\p{L}'’ -]{0,29}$/u.test(clean))
      throw Error("Usa solo letras, hasta 30.");
    const result = await api("/nickname", "POST", { nickname: clean });
    setStatus((s: any) => ({ ...s, ...result }));
    setInfo(
      result.nickname
        ? `Listo, te voy a decir ${result.nickname}.`
        : "Listo, vuelvo a usar tu nombre.",
    );
  }
  // El estado leído incluye revisión y consentimiento. El servidor controla esos
  // campos y rechaza cualquier clave ajena a las siete preferencias editables.
  function postPreferences({ enabled, email, push, procedures, courses, timezone, categories }: Preferences) {
    return api("/preferences", "POST", { enabled, email, push, procedures, courses, timezone, categories });
  }
  async function save(value: Preferences) {
    const result = await postPreferences(value);
    if (!value.enabled) {
      noCache.current = true;
      forgetReport();
    }
    track("campus_proactive_preferences_saved", {
      proactive_enabled: value.enabled,
      email_enabled: value.email,
      push_enabled: value.push,
    });
    setPrefs(result.preferences);
    setStatus((s: any) => ({ ...s, ...result }));
    setInfo(
      value.enabled
        ? status?.reviewsPaused ? "Guardé tus preferencias. Las revisiones automáticas siguen en pausa." : "Listo. Reviso tus cursos y te armo tu resumen."
        : "Seguimiento pausado. Puedes conservar o eliminar lo que ya preparó Campito.",
    );
  }
  // Desde los interruptores solo cambia lo que se tocó: el estado del seguimiento que
  // responde el guardado ("preparando") no se toma, o la vista saltaría a la de ajustes.
  // Cada guardado manda todas las preferencias, así que van de uno en uno sobre lo último guardado:
  // dos interruptores seguidos no se pisan.
  function savePart(patch: Partial<Preferences>) {
    const run = saving.current.then(() => saveOne(patch));
    saving.current = run.catch(() => {});
    return run;
  }
  async function saveOne(patch: Partial<Preferences>) {
    const result = await postPreferences({ ...(latest.current ?? status.preferences), ...patch });
    latest.current = result.preferences;
    track("campus_proactive_preferences_saved", {
      proactive_enabled: result.preferences.enabled,
      email_enabled: result.preferences.email,
      push_enabled: result.preferences.push,
    });
    const saved = Object.fromEntries(Object.keys(patch).map((k) => [k, result.preferences[k]]));
    setPrefs((p) => ({ ...p, ...saved }));
    setStatus((s: any) => ({ ...s, preferences: result.preferences }));
  }
  // Encender en este equipo pide el permiso del navegador antes de guardar.
  async function togglePush() {
    const on = !status.preferences.push;
    if (on) await enablePushDevice(status.pushPublicKey, session?.analyticsId ?? session?.email ?? "");
    else await removePushDevice();
    await savePart({ push: on });
  }
  function setCourses(courses: string[]) {
    update("courses", courses);
    if (quiet) void guarded(() => savePart({ courses }));
  }
  const update = <K extends keyof Preferences>(key: K, value: Preferences[K]) =>
    setPrefs((p) => ({ ...p, [key]: value }));
  // Vista simple solo con el seguimiento activo. Un aviso sin cambios concretos
  // (el resumen semanal del correo) abre la misma vista; uno con cambios, o que
  // aún no cargó, muestra el detalle completo.
  const onNotice =
    typeof location !== "undefined" &&
    /^\/app\/novedades\/[0-9a-f-]{36}\/?$/i.test(location.pathname);
  const simple = Boolean(
    status?.available &&
      prefs.enabled &&
      ["active", "partial"].includes(status.status) &&
      (!onNotice || opened),
  );
  const view = onNotice
    ? "aviso"
    : typeof location !== "undefined" && new URLSearchParams(location.search).get("ver") === "avisos"
      ? "avisos"
      : "entregas";
  // Sin Plus, sin conexión o en pausa: la misma vista limpia, diciendo qué falta.
  const locked = Boolean(
    status &&
      view !== "aviso" &&
      (!status.available ||
        (prefs.enabled && ["paused", "connection_required", "access_required"].includes(status.status))),
  );
  const paused = Boolean(status?.reviewsPaused && prefs.enabled);
  const pausedWithoutWeek = paused && view === "entregas" && !context;
  // La semana no carga por la conexión o el plan: se pide eso, no que siga esperando.
  const weekBlocked =
    simple &&
    view === "entregas" &&
    !context && !paused &&
    (weekState === "connection_required" || weekState === "access_required");
  // El estado no llegó (el aula no responde): la misma vista limpia, no el aviso genérico.
  const down = Boolean(
    session?.authenticated &&
      !status &&
      view !== "aviso" &&
      error &&
      ![
        "PROACTIVE_DISABLED",
        "PILOT_NOT_ENABLED",
        "UNIVERSITY_UNSUPPORTED",
        "DELETION_PENDING",
        "LOGIN_REQUIRED",
      ].some((code) => error === message(code)),
  );
  // El título sale de la dirección, que el servidor no conoce al dibujar la carga.
  const [heading, setHeading] = useState("\u00a0");
  useEffect(() => {
    if (view !== "aviso") setHeading(view === "avisos" ? "Tus avisos" : "Tus entregas");
  }, [view]);
  const showDetail = !simple || view === "avisos" || more;
  // Tras la campana solo queda lo que un alumno usa; el resto sigue al abrir un aviso.
  const quiet = locked || (simple && view === "avisos");
  const outlook = (mode: "card" | "strip" | "channel") => (
    <OutlookImportant api={api} mode={mode} status={status?.outlook}
      onStatus={(next) => setStatus((st: any) => ({ ...st, outlook: next }))}
      local={outlookLocal} onLocal={setOutlookLocal}
      university={session?.university?.shortName ?? undefined} />
  );
  const mailSource = quiet && view === "avisos" && status?.outlook?.available
    ? outlook("channel") : null;
  const nicknameForm = status?.suggestedNickname !== undefined && (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void guarded(() => saveNickname(nick));
      }}
    >
      <fieldset className="campu-alias" disabled={busy}>
        <legend>¿Cómo te llamo?</legend>
        <div>
          <input aria-label="Mi apodo"
            type="text"
            maxLength={30}
            autoComplete="nickname"
            value={nick}
            placeholder={status.suggestedNickname ?? "Tu nombre"}
            onChange={(e) => setNick(e.target.value)}
          />
          <button type="submit">Guardar apodo</button>
        </div>
        <p className="campu-muted">Si lo dejas vacío, usaré {status.suggestedNickname || "tu nombre"} en los correos.</p>
      </fieldset>
    </form>
  );
  // Mientras no se sabe qué toca mostrar, se ve el hueco del reporte: ni el
  // encabezado de bienvenida ni los ajustes, que aparecían un momento antes del
  // reporte. Con el aviso abierto por su enlace, se espera hasta tenerlo entero.
  const loadingReport =
    !error &&
    !unsubscribe &&
    !fromCache &&
    (!session ||
      (session.authenticated &&
        (!status ||
          (onNotice &&
            !opened &&
            status.available &&
            prefs.enabled &&
            ["active", "partial"].includes(status.status)))));
  return (
    <div className="campu-updates">
      {!simple && !locked && !down && !loadingReport && (
      <header className="campu-heading">
        <img
          src="/assets/campu/campu-wave-v2-192.webp"
          alt=""
          width="84"
          height="84"
        />
        <div>
          <p className="campu-eyebrow">{session?.university?.shortName ? `Tu calendario · ${session.university.shortName}` : "Tu calendario"}</p>
          <h1>Tus entregas, siempre a tiempo.</h1>
          <p>
            Reviso tu aula virtual para que sepas qué cambió esta semana sin
            revisar carpeta por carpeta.
          </p>
        </div>
      </header>
      )}
      {error && !down && !(simple && view === "avisos" && noticeError === "load" && error === inboxFailure.current) && (
        <p role="alert" className={view === "avisos" ? "campu-inbox-error" : "campu-alert"}>
          {error}
        </p>
      )}
      {info && (
        <p role="status" className="campu-message">
          {info}
        </p>
      )}
      {unsubscribe ? (
        <section className="campu-card">
          <h2>Desactivar correos de Campito</h2>
          <p>Confirma para dejar de recibir estos avisos por correo.</p>
          <button
            disabled={busy}
            onClick={() =>
              void guarded(async () => {
                await api("/unsubscribe", "POST", { token: unsubscribe });
                setUnsubscribe(null);
                history.replaceState({}, "", "/app/novedades/");
                setInfo("Los avisos por correo están desactivados.");
              })
            }
          >
            Desactivar correos
          </button>
        </section>
      ) : (
        <>
          {loadingReport && (
            <section className="campu-loading campu-home" role="status" aria-busy="true">
              <h1 className="campu-notice-title">{heading}</h1>
              <div className="campu-card campu-loading-card">
                <Jumping />
                <h2>
                  Revisando tus cursos
                  <span className="campu-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>
                </h2>
                <p>Dame un momento.</p>
              </div>
            </section>
          )}
          {session && !session.authenticated && (
            <section className="campu-card campu-signed-out">
              <h2>Mira tu semana sin abrir el aula virtual.</h2>
              <p>Entra con Google para ver tus tareas, avisos y novedades en un solo lugar.</p>
              <a
                className="app-button"
                style={{ width: "100%", justifyContent: "center" }}
                href={
                  "/login/?return=" +
                  encodeURIComponent(
                    typeof location === "undefined"
                      ? "/app/novedades/"
                      : location.pathname,
                  )
                }
              >
                Continuar con Google
              </a>
            </section>
          )}
          {down && !loadingReport && (
            <Paused
              view={view}
              hasPlus={session?.plan === "plus"}
              state={null}
              university={session?.university?.shortName ?? undefined}
              notices={notices}
            />
          )}
          {status && !loadingReport && (
            <>
              {paused && (
                <section className="campu-card" role="status" data-reviews-paused>
                  <h2>Revisiones automáticas en pausa</h2>
                  <p>Los datos guardados pueden estar desactualizados. Confirma tus entregas en el aula virtual.</p>
                  {status.lastSuccessAt && <p className="campu-muted">Última revisión completa el {timestamp(status.lastSuccessAt)}.</p>}
                  {pausedWithoutWeek && <a className="campu-second" href="/app/novedades/?ver=avisos">Ver avisos guardados</a>}
                </section>
              )}
              <OutlookSlot
                available={Boolean(status.outlook?.available) && !mailSource && !(simple && view === "entregas")}
                render={outlook}
              />
              {weekBlocked && (
                <Paused
                  view={view}
                  hasPlus={session?.plan === "plus"}
                  state={weekState}
                  university={session?.university?.shortName ?? undefined}
                  notices={notices}
                />
              )}
              {simple && !weekBlocked && !pausedWithoutWeek && (
                <Home
                  noticeError={noticeError}
                  onReload={() => void guarded(retryInbox.current)}
                  view={view}
                  busy={busy}
                  onNext={
                    next
                      ? () =>
                          void guarded(async () => {
                            const version = generation.current;
                            const n = await api("/notices?cursor=" + encodeURIComponent(next)).catch(() => null);
                            if (version !== generation.current) return;
                            if (!n) {
                              setNoticeError("more");
                              return;
                            }
                            setNoticeError(null);
                            setNotices((v) => [...v, ...n.notices]);
                            setNext(n.nextCursor);
                          })
                      : undefined
                  }
                  context={context}
                  events={events}
                  notices={notices}
                  emailOn={status.preferences.email}
                  push={status.preferences.push}
                  onPush={status.pushPublicKey ? () => void guarded(togglePush, "No se guardó el cambio de notificaciones. Inténtalo otra vez.") : undefined}
                  topics={
                    <AlertTopics
                      categories={status.preferences.categories}
                      procedures={status.preferences.procedures}
                      busy={busy}
                      onChange={(patch) => void guarded(() => savePart(patch), "No se guardaron los temas. Inténtalo otra vez.")}
                    />
                  }
                  onEmail={() =>
                    void guarded(() => savePart({ email: !status.preferences.email }), "No se guardó el cambio de correo. Inténtalo otra vez.")
                  }
                  checkedAt={status.lastSuccessAt}
                  incomplete={isIncomplete(status.coverage)}
                  missing={missingNames(status.coverage)}
                  // Si la carga se cortó antes de pedir la semana, no se queda "revisando".
                  weekState={error && weekState === "loading" ? "failed" : weekState}
                  nextAt={status.review?.nextAt}
                  onRetryWeek={() => void retryWeek()}
                  retryAt={retryAt}
                  retrying={retrying}
                  more={more}
                  onMore={() => setMore((v) => !v)}
                  calendarSync={calendarSync}
                  calendarConnected={Boolean(status.calendarUrl)}
                />
              )}
              {locked && (
                <Paused
                  view={view}
                  hasPlus={session?.plan === "plus"}
                  state={status.available ? status.status : null}
                  university={session?.university?.shortName ?? undefined}
                  notices={notices}
                />
              )}
              {showDetail && (
              <>
              {!simple && context?.upcoming && (!locked || view === "entregas") && (
                <WeekView key={weekKey(context.upcoming)} upcoming={context.upcoming} today={limaDay(Date.now())} evidence={context.evidence ?? []} />
              )}
              {!simple && !locked && context?.upcoming && calendarSync}
              {!simple && !locked && <ChangesCard events={events} />}
                {!(quiet) && (
                <section className="campu-card">
                  {/* Arriba ya están los últimos: aquí va el historial completo. */}
                  <h2>{simple ? "Todos tus avisos" : "Avisos que te mandé"}</h2>
                  {!notices.length && (
                    <p>
                      {prefs.enabled
                        ? "Tu primer resumen aparece apenas termine de revisar tus cursos."
                        : "Activa \u201cRevisar mis cursos por mí\u201d en los ajustes y te armo tu primera semana."}
                    </p>
                  )}
                  <ul className="campu-notices">
                    {notices.map((n) => (
                      <li key={n.id}>
                        <a href={"/app/novedades/" + n.id + "/"}>
                          {!n.read && (
                            <span className="campu-dot" aria-label="Sin leer" />
                          )}
                          {plain(n.title)}
                          <small>{timestamp(n.createdAt)}</small>
                        </a>
                      </li>
                    ))}
                  </ul>
                  {next && (
                    <button
                      className="campu-show-more"
                      disabled={busy}
                      onClick={() =>
                        void guarded(async () => {
                          const n = await api("/notices?cursor=" + encodeURIComponent(next));
                          setNotices((v) => [...v, ...n.notices]);
                          setNext(n.nextCursor);
                        })
                      }
                    >
                      Ver más avisos
                    </button>
                  )}
                  <p className="campu-muted">
                    La fecha es cuando me di cuenta del cambio, no cuando lo
                    publicó el profesor.
                  </p>
                  <button
                    className="campu-link"
                    disabled={busy}
                    onClick={() =>
                      void guarded(async () => {
                        setContext(await api("/week"));
                        setEvents([]);
                      })
                    }
                  >
                    Ver mi resumen de esta semana
                  </button>
                </section>
                )}
                <NoticeSettings inline={quiet} open={!prefs.enabled || simple || settingsOpen} onToggle={setSettingsOpen}>
                  {!quiet && (
                  <p>
                    Reviso tus cursos a las 8, 12, 16 y 20 h y cada lunes te armo el resumen de la
                    semana. Si cambia algo importante te aviso, máximo dos veces al día.
                  </p>
                  )}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void guarded(() => save(prefs));
                    }}
                  >
                    <fieldset disabled={busy}>
                      {!quiet && <legend>Dónde te aviso</legend>}
                      <label className={quiet ? "campu-follow" : undefined}>
                        <input
                          type="checkbox"
                          disabled={!status.available && !prefs.enabled}
                          checked={prefs.enabled}
                          onChange={(e) => {
                          update("enabled", e.target.checked);
                          if (quiet) void guarded(() => save({ ...status.preferences, enabled: e.target.checked }));
                        }}
                        />
                        {quiet ? <>
                          <span className="campu-channel-text">
                            <strong>Tus cursos</strong>
                            <small>Entregas, notas y más</small>
                          </span>
                          <span className="campu-channel-icon" aria-hidden="true">
                            <svg viewBox="0 0 48 48">
                              <path d="M3 9q11-4 21 2 10-6 21-2v31q-11-4-21 1-10-5-21-1z" fill="#0b2e4f"/>
                              <path d="M7 7q8-2 15 2v26q-7-4-15-2z" fill="#fff"/>
                              <path d="M26 9q7-4 15-2v26q-8-2-15 2z" fill="#1ab8ec"/>
                              <path d="M32 6h6v16l-3-3-3 3z" fill="#fc3"/>
                            </svg>
                          </span>
                        </> : "Revisar mis cursos por mí"}
                      </label>
                      {!(quiet) && (<>
                      <label>
                        <input
                          type="checkbox"
                          checked={prefs.email}
                          onChange={(e) => update("email", e.target.checked)}
                        />
                        Por correo
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={prefs.push}
                          onChange={(e) => update("push", e.target.checked)}
                        />
                        Notificaciones en mis dispositivos
                      </label>
                      </>)}
                    </fieldset>
                    {!(quiet) && (<>
                    <p className="campu-muted">
                      Elige de qué quieres enterarte. Tus trámites de Mi UPC solo
                      los reviso si los marcas.
                    </p>
                    <fieldset disabled={busy}>
                      <legend>De qué te aviso</legend>
                      {categories.map(([key, label]) => (
                        <label key={key}>
                          <input
                            type="checkbox"
                            checked={prefs.categories.includes(key)}
                            onChange={(e) =>
                              update(
                                "categories",
                                e.target.checked
                                  ? [...prefs.categories, key]
                                  : prefs.categories.filter((x) => x !== key),
                              )
                            }
                          />
                          {label}
                        </label>
                      ))}
                      <label>
                        <input
                          type="checkbox"
                          checked={prefs.procedures}
                          onChange={(e) =>
                            update("procedures", e.target.checked)
                          }
                        />
                        Mis trámites de Mi UPC
                      </label>
                    </fieldset>
                    </>)}
                    {mailSource}
                    {!!status.courses?.length && (
                      <fieldset className="campu-courses" disabled={busy}>
                        <legend>{quiet ? "Elige tus cursos" : "Cursos"}</legend>
                        <div className="campu-course-head">
                          <span>{prefs.courses.length ? status.courses.filter((c: any) => prefs.courses.includes(c.id)).length : status.courses.length} de {status.courses.length}</span>
                          {prefs.courses.length > 0 && <button type="button" onClick={() => setCourses([])}>Elegir todos</button>}
                        </div>
                        <div className="campu-course-list">
                        {status.courses.map((c: any) => (
                          <label key={c.id}>
                            <input
                              type="checkbox"
                              checked={
                                !prefs.courses.length ||
                                prefs.courses.includes(c.id)
                              }
                              onChange={(e) => {
                                const all = prefs.courses.length
                                  ? prefs.courses
                                  : status.courses.map((c: any) => c.id);
                                const selected = e.target.checked
                                  ? [...all, c.id]
                                  : all.filter((id: string) => id !== c.id);
                                if (!selected.length) {
                                  setInfo(
                                    "Conserva al menos un curso o pausa el seguimiento.",
                                  );
                                  return;
                                }
                                setCourses([...new Set(selected)] as string[]);
                              }}
                            />
                            <span>{plain(c.name)}</span>
                          </label>
                        ))}
                        </div>
                      </fieldset>
                    )}
                    {!quiet && (<>
                    <label>
                      Zona horaria
                      <select
                        value={prefs.timezone}
                        onChange={(e) => update("timezone", e.target.value)}
                      >
                        <option>America/Lima</option>
                        <option>America/Bogota</option>
                        <option>America/Mexico_City</option>
                        <option>Europe/Madrid</option>
                      </select>
                    </label>
                    {!(quiet) && (
                    <p className="campu-muted">
                      No te escribo entre las 22 y las 8 h. Puedes pausarlo o
                      borrar lo que preparé cuando quieras.
                    </p>
                    )}
                    <button
                      disabled={busy || (!status.available && prefs.enabled)}
                      type="submit"
                    >
                      {busy ? "Guardando…" : "Guardar ajustes"}
                    </button>
                    </>)}
                  </form>
                  {!quiet && nicknameForm}
                  {!quiet && (
                  <div className="campu-device">
                    <h3>Este dispositivo</h3>
                    <p>
                      Para recibir notificaciones aquí, pulsa el botón. En
                      iPhone o iPad, primero agrega Campus a tu pantalla de
                      inicio.
                    </p>
                    <button
                      className="campu-secondary"
                      disabled={
                        busy || !status.available || !status.pushPublicKey
                      }
                      onClick={() =>
                        void guarded(async () => {
                          await enablePushDevice(
                            status.pushPublicKey,
                            session?.analyticsId ?? session?.email ?? "",
                          );
                          setInfo(
                            "Dispositivo registrado. Activa el canal push y guarda tus preferencias para recibir avisos.",
                          );
                        })
                      }
                    >
                      Activar notificaciones aquí
                    </button>
                    <button
                      className="campu-link"
                      disabled={busy}
                      onClick={() =>
                        void guarded(async () => {
                          await removePushDevice();
                          setInfo(
                            "Los avisos push se desactivaron en este dispositivo.",
                          );
                        })
                      }
                    >
                      Desactivar en este dispositivo
                    </button>
                  </div>
                  )}
                </NoticeSettings>
                {quiet && nicknameForm && <section className="campu-card campu-nickname">{nicknameForm}</section>}
              {(!quiet || status.lastError) && (
              <section className="campu-card campu-status">
                <div>
                  <h2>{paused ? "Revisiones en pausa" : labels[status.status] ?? "Revisando tu conexión"}</h2>
                  <p>
                    Última revisión completa: {timestamp(status.lastSuccessAt)}
                  </p>
                  {status.lastError && <p>{status.lastError}</p>}
                  {isIncomplete(status.coverage) && (
                    <p>
                      Hay fuentes pendientes. Esto no confirma que no tengas
                      novedades o entregas.
                    </p>
                  )}
                </div>
                <a href="/app/copilot/">Revisar conexión con mi IA →</a>
              </section>
              )}
              {context && !quiet && (
                // Plegado: a la vista queda la frase de lo revisado; las fuentes, el
                // pedido para la IA y la evidencia se abren cuando se quieren.
                <details className="campu-card campu-fold campu-context">
                  <summary>
                    {/* En <summary> solo caben un título y texto en línea. */}
                    <span className="campu-fold-text">
                      <span className="campu-eyebrow">
                        Contexto preparado · {timestamp(context.preparedAt)}
                      </span>
                      <h2>Esto es lo que pude revisar.</h2>
                      <span>{context.summary}</span>
                    </span>
                    <span>Ver detalle</span>
                  </summary>
                  <p
                    className={
                      context.freshness === "stale"
                        ? "campu-alert"
                        : "campu-muted"
                    }
                  >
                    Revisión de fuentes:{" "}
                    {timestamp(
                      context.lastCheckedAt ?? context.lastSuccessfulCheckAt,
                    )}
                    .{" "}
                    {context.freshness === "stale"
                      ? "Este contexto requiere una nueva verificación."
                      : "Comprueba las fechas y estados vigentes antes de tomar decisiones."}
                  </p>
                  {(!context.coverage.complete ||
                    !context.coverage.documentsComplete) && (
                    <p>
                      La cobertura es parcial. Los materiales pendientes pueden
                      contener otros requisitos.
                    </p>
                  )}
                  {!!context.coverage.sources?.length && (
                    <ul className="campu-muted">
                      {context.coverage.sources.map((s) => (
                        <li key={s.source}>
                          {sourceNames[s.source] ?? s.source}:{" "}
                          {s.complete
                            ? `revisado ${timestamp(s.checkedAt)}`
                            : s.errors?.includes("reconnect_required")
                              ? "necesita que renueves la conexión"
                              : "no se pudo comprobar en la última revisión; se conserva el último dato válido, si existía"}
                        </li>
                      ))}
                    </ul>
                  )}
                  {context.prompt && (
                  <div className="campu-handoff">
                    <h3>Continúa con tu IA</h3>
                    <p>
                      Conecta el MCP de Campus y pega este pedido. Tu IA
                      recuperará las fuentes de tu cuenta.
                    </p>
                    <textarea
                      readOnly
                      aria-label="Pedido preparado para mi IA"
                      value={context.prompt}
                    />
                    <button
                      disabled={busy}
                      onClick={() =>
                        void guarded(async () => {
                          await navigator.clipboard.writeText(context.prompt);
                          track("campus_proactive_context_copied");
                          setInfo(
                            "Pedido copiado. Pégalo en tu IA con Campus conectado.",
                          );
                        })
                      }
                    >
                      Copiar pedido preparado
                    </button>
                    <a href="/app/copilot/">Conectar Campus a mi IA →</a>
                  </div>
                  )}
                  {!!context.claims.length && (
                    <div>
                      <h3>Lo programado en las fuentes</h3>
                      {context.claims.map((claim, i) => (
                        <article key={i} className="campu-fact">
                          <strong>
                            {claim.status === "scheduled"
                              ? "Programado oficialmente"
                              : "Alcance o fecha por confirmar"}
                          </strong>
                          <p>{claim.text}</p>
                          <small>
                            Fuentes:{" "}
                            {claim.evidenceIds
                              .map(
                                (id) =>
                                  context.evidence.find((e) => e.id === id)
                                    ?.title ?? "Evidencia pendiente de cargar",
                              )
                              .join(" · ")}
                          </small>
                        </article>
                      ))}
                    </div>
                  )}
                  <h3>Publicaciones y estados revisados</h3>
                  {context.facts.map((f) => (
                    <FactView key={f.id} fact={f} />
                  ))}
                  {context.nextCursor && (
                    <button
                      className="campu-secondary"
                      disabled={busy}
                      onClick={() =>
                        void guarded(async () => {
                          const c = await api(
                            "/contexts/" +
                              context.id +
                              "?cursor=" +
                              context.nextCursor,
                          );
                          setContext((old) =>
                            old
                              ? {
                                  ...old,
                                  facts: [...old.facts, ...c.facts],
                                  nextCursor: c.nextCursor,
                                }
                              : old,
                          );
                        })
                      }
                    >
                      Ver más publicaciones
                    </button>
                  )}
                  <h3>Detalles que faltan por confirmar</h3>
                  {context.pending.length ? (
                    <ul>
                      {context.pending.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  ) : (
                    <p>
                      Sin observaciones adicionales en las fuentes leídas. Esto
                      no certifica que el profesor haya publicado todas las
                      indicaciones.
                    </p>
                  )}
                  <details>
                    <summary>Ver evidencia y localizadores</summary>
                    {context.evidence.map((e) => (
                      <article key={e.id} className="campu-fact">
                        <h4>
                          {plain(e.course)} · {plain(e.title)}
                        </h4>
                        <small>{e.locator}</small>
                        <p className="campu-preserve">{e.text}</p>
                      </article>
                    ))}
                    {context.nextEvidenceCursor && (
                      <button
                        className="campu-secondary"
                        disabled={busy}
                        onClick={() =>
                          void guarded(async () => {
                            const c = await api(
                              "/contexts/" +
                                context.id +
                                "?evidenceCursor=" +
                                context.nextEvidenceCursor,
                            );
                            setContext((old) =>
                              old
                                ? {
                                    ...old,
                                    evidence: [...old.evidence, ...c.evidence],
                                    nextEvidenceCursor: c.nextEvidenceCursor,
                                  }
                                : old,
                            );
                          })
                        }
                      >
                        Cargar más evidencia
                      </button>
                    )}
                  </details>
                </details>
              )}
              <section className="campu-card campu-privacy">
                {quiet ? (
                  <details>
                    <summary>Cómo uso tus datos</summary>
                <ul className="campu-data-list">
                  <li>Miro tus cursos para avisarte lo nuevo.</li>
                  <li>Lo que preparo lo guardo 90 días como máximo.</li>
                  <li>Tu IA solo lo ve cuando tú le preguntas.</li>
                  <li>Nada se entrega ni se tramita sin que tú lo decidas.</li>
                </ul>
                <p className="campu-muted">
                  Para prepararlo y comprobarlo uso los servicios Luna, TypeSafe y AtomicMemory.
                </p>
                  </details>
                ) : (
                  <>
                <h2>Tú controlas lo que preparo.</h2>
                <ul className="campu-data-list">
                  <li>Miro tus cursos para avisarte lo nuevo.</li>
                  <li>Lo que preparo lo guardo 90 días como máximo.</li>
                  <li>Tu IA solo lo ve cuando tú le preguntas.</li>
                  <li>Nada se entrega ni se tramita sin que tú lo decidas.</li>
                </ul>
                <p className="campu-muted">
                  Para prepararlo y comprobarlo uso los servicios Luna, TypeSafe y AtomicMemory.
                </p>
                  </>
                )}
                {!deleteOpen ? (
                  <button
                    className="campu-link"
                    onClick={() => setDeleteOpen(true)}
                  >
                    {quiet ? "Borrar mis datos" : "Eliminar mis preparaciones y pausar"}
                  </button>
                ) : (
                  <div className="campu-confirm">
                    <h3>¿Borrar tus datos?</h3>
                    <p>
                      Se borran tus avisos, lo que preparé y tus equipos registrados, y dejo de revisar
                      tus cursos. No se puede deshacer.
                    </p>
                    <small>En los servicios externos puede tardar un poco más.</small>
                    <button
                      className="campu-danger"
                      disabled={busy}
                      onClick={() =>
                        void guarded(async () => {
                          await removePushDevice();
                          noCache.current = true;
                          forgetReport();
                          const result = await api("/data", "DELETE", {});
                          forgetReport();
                          track("campus_proactive_deleted");
                          setPrefs(initial);
                          setContext(null);
                          setNotices([]);
                          setEvents([]);
                          setStatus((s: any) => ({
                            ...s,
                            status: result.status,
                          }));
                          setDeleteOpen(false);
                          setInfo(
                            result.status === "deleting"
                              ? "Preparaciones eliminadas en Campus. La eliminación de memoria externa está en curso."
                              : "Tus preparaciones se eliminaron y el seguimiento quedó desactivado.",
                          );
                        })
                      }
                    >
                      Sí, borrar
                    </button>
                    <button
                      className="campu-link"
                      onClick={() => setDeleteOpen(false)}
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </section>
              </>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
