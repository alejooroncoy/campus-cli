import { useEffect, useRef, useState } from "react";
import { LOGOS, SheetStrip } from "./CalendarSubscribe";

/** Correos importantes de la universidad en Campito. El alumno acepta el permiso (con el texto
 * vigente que manda el relay) y conecta Outlook en la página de Microsoft. Campus solo
 * guarda el aviso estructurado: nunca asuntos, cuerpos ni adjuntos. */

type Connection = "connected" | "pending_login" | "saving" | "not_connected" | "consent_required" | "unavailable" | "expired" | "failed";
export type OutlookStatus = {
  available: boolean;
  enabled: boolean;
  policy: string;
  permission: string;
  connection: Connection;
};
/** Solo en el navegador: enlace de Microsoft y plazo de "va sola" del último intento.
 * Viven en la página, aparte del estado del servidor: ni un refresco ni volver a montar
 * la tarjeta los pierden. Nunca se guardan en el reporte local. */
export type OutlookLocal = { loginUrl?: string; silentUntil?: number };
type Api = (path: string, method?: string, body?: unknown) => Promise<any>;

const POLL_MS = 4000;
const POLL_LIMIT_MS = 5 * 60_000;
/** Con la sesión de Microsoft de Campus el worker entra solo en ~10 s: se pregunta más
 * seguido y, si no termina en este tiempo, se ofrece entrar a mano. */
const SILENT_POLL_MS = 2000;
const SILENT_LIMIT_MS = 45_000;
const waiting = (c?: Connection) => c === "pending_login" || c === "saving";
/** Plazos con reloj monótono: no dependen de la hora del sistema. */
const clock = () => performance.now();

/** El estado llega con el de la página (una sola consulta); aquí solo se actualiza
 * después de una acción o mientras se espera a Microsoft. */
function useOutlook(
  api: Api,
  status: OutlookStatus | null,
  onStatus: (next: OutlookStatus) => void,
  local: OutlookLocal,
  onLocal: (next: OutlookLocal) => void,
) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const polling = useRef<number | null>(null);
  const latest = useRef(status);
  latest.current = status;
  const setStatus = (next: OutlookStatus | ((s: OutlookStatus) => OutlookStatus)) => {
    const value = typeof next === "function" ? (latest.current ? next(latest.current) : null) : next;
    // El último estado queda a mano enseguida: otra actualización en el mismo turno
    // parte de él y no de una copia vieja.
    if (value) {
      latest.current = value;
      onStatus(value);
    }
  };
  // Cada acción (conectar, desactivar) y el desmontaje cambian la generación: una
  // consulta de espera que vuelve después ya no pisa el estado ni sigue preguntando.
  const generation = useRef(0);
  const stop = () => {
    generation.current++;
    if (polling.current !== null) window.clearTimeout(polling.current);
    polling.current = null;
  };
  // Mientras se conecta (solo o con el alumno en Microsoft), se vuelve a preguntar.
  // Si iba solo y no terminó a tiempo, se ofrece entrar a mano con el enlace.
  const loginUrl = local.loginUrl ?? null;
  const silent = Boolean(local.silentUntil && clock() < local.silentUntil);
  const localNow = useRef(local);
  localNow.current = local;
  const setLocal = (next: OutlookLocal) => {
    localNow.current = next;
    onLocal(next);
  };
  const poll = (
    until = clock() + POLL_LIMIT_MS,
    mine = (stop(), generation.current),
    every = POLL_MS,
    giveUp?: number,
  ) => {
    polling.current = window.setTimeout(async () => {
      polling.current = null;
      // Pasado el plazo de "va sola" (también si las consultas fallan), se muestran
      // otra vez los botones: entrar con Microsoft o desactivar.
      const fresh: OutlookStatus | null = await api("/outlook").catch(() => null);
      if (mine !== generation.current) return;
      const done = Boolean(fresh && !waiting(fresh.connection));
      const expired = Boolean(giveUp && clock() >= giveUp) || clock() >= until;
      if (fresh) setStatus(fresh);
      if (done) setLocal({});
      else if (expired && localNow.current.silentUntil) setLocal({ ...localNow.current, silentUntil: undefined });
      if (done || clock() >= until) return;
      if (giveUp && clock() >= giveUp) {
        giveUp = undefined;
        every = POLL_MS;
      }
      poll(until, mine, every, giveUp);
    }, every);
  };
  useEffect(() => stop, []);
  // Al montar (o volver a montar) con una conexión en curso, se sigue preguntando; si
  // iba sola, con el plazo que le queda.
  useEffect(() => {
    if (!waiting(status?.connection) || polling.current !== null) return;
    const until = localNow.current.silentUntil;
    if (until && clock() < until) poll(clock() + POLL_LIMIT_MS, undefined, SILENT_POLL_MS, until);
    else poll();
  }, [status?.connection]);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos completar esta acción.");
    } finally {
      setBusy(false);
    }
  };
  // Un solo toque: se acepta el permiso y se conecta. Con la sesión de Microsoft que
  // Campus ya tiene, no se abre nada; solo si hace falta entrar se muestra el botón.
  const connect = (accept: boolean) =>
    run(async () => {
      stop();
      if (accept && status) setStatus(await api("/outlook", "POST", { consent: true, policy: status.policy }));
      const result = await api("/outlook/connect", "POST", {});
      const silentUntil = result.silent === true && waiting(result.status) ? clock() + SILENT_LIMIT_MS : undefined;
      setLocal({ loginUrl: typeof result.loginUrl === "string" ? result.loginUrl : undefined, silentUntil });
      setStatus((s) => ({ ...s, enabled: true, connection: result.status }));
      if (!waiting(result.status)) return;
      if (silentUntil) poll(clock() + POLL_LIMIT_MS, undefined, SILENT_POLL_MS, silentUntil);
      else poll();
    });
  const remove = () =>
    run(async () => {
      stop();
      setLocal({});
      setStatus(await api("/outlook", "DELETE"));
    });
  return { status, busy, error, connect, remove, loginUrl, silent };
}

function Card({ state, uni }: { state: ReturnType<typeof useOutlook>; uni: string }) {
  const { status, busy, error, connect, remove, loginUrl, silent } = state;
  if (!status?.available) return null;
  const on = status.enabled && status.connection === "connected";
  const pending = status.enabled && waiting(status.connection);
  return (
    <section className="campu-cal-sync campu-mail" aria-labelledby="campu-mail-title" aria-busy={busy}>
      <h2 id="campu-mail-title">Correos importantes de {uni}</h2>
      {on ? (
        <>
          <p className="campu-cal-sync-lead">
            Activo. Reviso tu Outlook de {uni} y te aviso cuando la universidad te pida algo: trámites,
            documentos, matrícula, becas, respuestas de tus profesores y biblioteca.
          </p>
          <p className="campu-cal-sync-fine">Lo que ya está en Blackboard no te lo repito.</p>
          <div className="campu-cal-sync-actions">
            <button type="button" className="campu-secondary" disabled={busy} onClick={remove}>
              Desactivar y borrar avisos
            </button>
          </div>
        </>
      ) : status.enabled ? (
        <>
          <p className="campu-cal-sync-lead" role="status">
            {pending && silent
              ? `Conectando tu Outlook de ${uni} con tu cuenta de Campus. Tarda unos segundos.`
              : pending && loginUrl
                ? `Falta un paso: entra con tu cuenta de ${uni} en Microsoft. Esta tarjeta se actualiza sola.`
                : pending
                  ? `Conectando tu Outlook de ${uni}. Esta tarjeta se actualiza sola.`
                  : `Falta conectar tu Outlook de ${uni} para revisar tus correos.`}
          </p>
          {!(pending && silent) && (
            <div className="campu-cal-sync-actions">
              {pending && loginUrl ? (
                <a className="campu-mail-login" href={loginUrl} target="_blank" rel="noopener noreferrer">
                  Entrar con Microsoft
                </a>
              ) : (
                <button type="button" disabled={busy} onClick={() => connect(false)}>
                  {pending ? "Volver a intentar" : "Conectar Outlook"}
                </button>
              )}
              <button type="button" className="campu-secondary" disabled={busy} onClick={remove}>
                Desactivar
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="campu-cal-sync-lead">
            Te aviso cuando la universidad te escriba algo que tengas que hacer, sin que tengas que abrir
            Outlook: trámites, documentos, matrícula, becas, respuestas de tus profesores y biblioteca.
          </p>
          <details className="campu-cal-sync-more">
            <summary>Qué reviso y qué no</summary>
            <p>{status.permission}</p>
          </details>
          <div className="campu-cal-sync-actions">
            <button type="button" disabled={busy} onClick={() => connect(true)}>
              Aceptar y activar
            </button>
          </div>
          <p className="campu-cal-sync-fine">
            Al aceptar autorizas lo que explica «Qué reviso y qué no». Uso la cuenta de {uni} con la que entras a
            Campus y puedes desactivarlo cuando quieras.
          </p>
        </>
      )}
      {error && (
        <p className="campu-alert" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** En escritorio, la tarjeta; en celular, una franja que la abre en una hoja inferior. */
export default function OutlookImportant({
  api,
  status,
  onStatus,
  mode,
  local,
  onLocal,
  university,
}: {
  api: Api;
  status: OutlookStatus | null | undefined;
  onStatus: (next: OutlookStatus) => void;
  mode: "card" | "strip" | "channel";
  local: OutlookLocal;
  onLocal: (next: OutlookLocal) => void;
  /** Nombre corto de la universidad del alumno, si se conoce. */
  university?: string | null;
}) {
  const uni = university ? `la ${university}` : "tu universidad";
  const state = useOutlook(api, status ?? null, onStatus, local, onLocal);
  if (!state.status?.available) return null;
  if (mode === "card") return <Card state={state} uni={uni} />;
  const on = state.status.enabled && state.status.connection === "connected";
  return (
    <SheetStrip
      kind="mail"
      channel={mode === "channel"}
      logo={mode === "channel" ? (
        <svg viewBox="0 0 48 48">
          <path d="M4 21 20 7q4-4 8 0l16 14v16H4z" fill="#0b2e4f" />
          <rect x="11" y="9" width="26" height="24" rx="3" fill="white" />
          <path d="M17 15h14m-14 6h9" stroke="#0b2e4f" strokeWidth="3" strokeLinecap="round" />
          <path d="M4 21l20 12 20-12v15q0 6-6 6H10q-6 0-6-6z" fill="#1ab8ec" />
          <path d="M5 40l16-11q3-2 6 0l16 11q-2 2-5 2H10q-3 0-5-2" fill="#0b2e4f" />
          <circle cx="39" cy="11" r="7" fill="#fc3" stroke="#0b2e4f" strokeWidth="2" />
        </svg>
      ) : LOGOS.outlook}
      text={`Correos de ${uni}`}
      hint={mode === "channel" ? "Reviso si te piden algo" : on ? "Activo · Te aviso si te piden algo" : "Te aviso si te piden algo"}
      action={on ? "Ajustes" : state.status.enabled && waiting(state.status.connection) ? "Conectando" : state.status.enabled ? "Conectar" : "Activar"}
      quiet={on}
      label={`Correos importantes de ${uni}`}
    >
      <Card state={state} uni={uni} />
    </SheetStrip>
  );
}
