import { useEffect, useState, type ReactNode } from "react";
import { WHATSAPP_LOGO } from "../lib/whatsapp-logo.mjs";

/** Lo que dice la tarjeta de WhatsApp (data-state): "free" sin Plus, "link" sin número. */
const WHATSAPP = ["free", "link", "off", "on"];

/** La fila de WhatsApp refleja la tarjeta que ya existe y la abre en su hoja: el número,
 * el permiso y el pago siguen en un solo lugar. */
function useWhatsApp() {
  const [state, setState] = useState("");
  useEffect(() => {
    // La tarjeta se mueve a la hoja al abrirla: se guarda la referencia una vez.
    const card = document.querySelector<HTMLElement>("[data-whatsapp-reminders]");
    if (!card) return;
    const read = () => setState(!card.hidden && WHATSAPP.includes(card.dataset.state ?? "") ? card.dataset.state! : "");
    read();
    const watcher = new MutationObserver(read);
    watcher.observe(card, { attributes: true, attributeFilter: ["data-state", "hidden"] });
    return () => watcher.disconnect();
  }, []);
  return state;
}

const ICON = { fill: "none", stroke: "currentColor", strokeWidth: 3.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const TOPICS = [
  ["assignments", "Entregas", "M10 12h28v28H10zM16 7v9M32 7v9M10 20h28M17 30l5 5 9-9"],
  ["grades", "Notas", "M24 7l5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z"],
  ["materials", "Materiales", "M8 11c6-2 12-1 16 3 4-4 10-5 16-3v26c-6-2-12-1-16 3-4-4-10-5-16-3zM24 14v26"],
  ["announcements", "Anuncios", "M9 20v9h7l16 9V11l-16 9zM38 20c2 3 2 6 0 9"],
  ["procedures", "Trámites", "M13 7h17l7 7v27H13zM30 7v8h7M19 24h12M19 32h12"],
] as const;

/** De qué te aviso: un botón grande por tema, que se guarda al tocarlo. */
export function AlertTopics({
  categories,
  procedures,
  busy,
  onChange,
}: {
  categories: string[];
  procedures: boolean;
  busy: boolean;
  onChange: (patch: { categories?: string[]; procedures?: boolean }) => void;
}) {
  return (
    <section className="campu-channels campu-topics" aria-label="De qué te aviso">
      <h2>¿De qué te aviso?</h2>
      <div>
        {TOPICS.map(([key, label, path]) => {
          const on = key === "procedures" ? procedures : categories.includes(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              disabled={busy}
              onClick={() =>
                onChange(
                  key === "procedures"
                    ? { procedures: !on }
                    : { categories: on ? categories.filter((c) => c !== key) : [...categories, key] },
                )
              }
            >
              <svg viewBox="0 0 48 48" aria-hidden="true">
                <path d={path} {...ICON} />
              </svg>
              {label}
              <span aria-hidden="true">{on ? "✓" : ""}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Una sola pregunta para todos los canales: dónde te aviso. */
export default function AlertChannels({
  email,
  onEmail,
  push,
  onPush,
  children,
  emailLocked,
}: {
  /** Correo que aún no se puede activar: la fila se ve, dice qué falta y lleva a resolverlo. */
  emailLocked?: { note: string; href?: string };
  email?: boolean;
  /** Sin acceso no se ofrecen correo ni notificaciones: el servidor no los guardaría. */
  onEmail?: () => void;
  push?: boolean;
  /** Sin avisos en el equipo disponibles, la fila no se muestra. */
  onPush?: () => void;
  children?: ReactNode;
}) {
  const whatsapp = useWhatsApp();

  if (!onEmail && !emailLocked && !onPush && !whatsapp && !children) return null;
  return (
    <section className="campu-channels" id="canales" tabIndex={-1} aria-label="Dónde te aviso">
      <h2>¿Dónde te aviso?</h2>
      {onEmail && (
      <button type="button" className="campu-channel" role="switch" aria-checked={email} onClick={onEmail}>
        <span className="campu-channel-icon" aria-hidden="true">
          <svg viewBox="0 0 48 48">
            <rect x="4" y="9" width="40" height="30" rx="8" fill="#0b2e4f" />
            <path d="M10 17l14 11 14-11" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="39" cy="12" r="7" fill="#ffcc33" />
          </svg>
        </span>
        <span className="campu-channel-text">
          <strong>Correo</strong>
          <small>Cuando cambia algo</small>
        </span>
        <span className="campu-switch" aria-hidden="true" />
      </button>
      )}
      {emailLocked &&
        (() => {
          const Row = emailLocked.href ? "a" : "div";
          return (
            <Row className="campu-channel" href={emailLocked.href}>
              <span className="campu-channel-icon" aria-hidden="true">
                <svg viewBox="0 0 48 48">
                  <rect x="4" y="9" width="40" height="30" rx="8" fill="#0b2e4f" />
                  <path d="M10 17l14 11 14-11" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
                  <circle cx="39" cy="12" r="7" fill="#ffcc33" />
                </svg>
              </span>
              <span className="campu-channel-text">
                <strong>Correo</strong>
                <small>{emailLocked.note}</small>
              </span>
              {emailLocked.href && <span className="campu-channel-go" aria-hidden="true">›</span>}
            </Row>
          );
        })()}
      {onPush && (
        <button type="button" className="campu-channel" role="switch" aria-checked={push} onClick={onPush}>
          <span className="campu-channel-icon" aria-hidden="true">
            <svg viewBox="0 0 48 48">
              <rect x="13" y="5" width="22" height="38" rx="6" fill="#0b2e4f" />
              <rect x="17" y="11" width="14" height="23" rx="2" fill="#22b8ec" />
              <circle cx="36" cy="12" r="7" fill="#ffcc33" />
            </svg>
          </span>
          <span className="campu-channel-text">
            <strong>Notificaciones</strong>
            <small>En tu celular o computadora</small>
          </span>
          <span className="campu-switch" aria-hidden="true" />
        </button>
      )}
      {whatsapp && (
        <button
          type="button"
          className="campu-channel"
          data-channel="whatsapp"
          aria-haspopup="dialog"
          onClick={() => document.querySelector<HTMLButtonElement>("[data-wa-strip]")?.click()}
        >
          <span className="campu-channel-icon wa" aria-hidden="true">
            <svg viewBox="0 0 360 362">
              <path fill="#25D366" fillRule="evenodd" clipRule="evenodd" d={WHATSAPP_LOGO} />
            </svg>
          </span>
          <span className="campu-channel-text">
            <strong>
              WhatsApp{whatsapp === "free" && <em>Plus</em>}
            </strong>
            <small>{whatsapp === "free" ? "Resumen semanal" : whatsapp === "link" ? "Añadir número" : "Número y avisos"}</small>
          </span>
          <span className="campu-wa-setting">{whatsapp === "on" ? "Activo" : whatsapp === "off" ? "Inactivo" : ""}<span aria-hidden="true"> ›</span></span>
        </button>
      )}
      {children}
    </section>
  );
}
