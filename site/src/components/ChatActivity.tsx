import { useEffect, useRef } from "react";

export const activityLabels: Record<string, string> = {
  academic: "Revisando tus datos…",
  grades: "Revisando tus notas…",
  connecting: "Conectando con Campus…",
  search: "Buscando profesores…",
  course: "Buscando cursos y profes…",
  reviews: "Leyendo reseñas…",
  answer: "Preparando respuesta…",
};

const activityDescriptions: Record<string, string> = {
  connecting: "Preparando tu consulta en Campus.",
  academic: "Consultando tu información académica mediante el MCP de Campus.",
  grades: "Consultando notas y pesos de Mi UPC mediante el MCP de Campus.",
  search: "Buscando coincidencias en el catálogo de profesores.",
  course: "Consultando la información de cursos y profesores.",
  reviews: "Consultando las experiencias compartidas por estudiantes.",
  answer: "Organizando la información para responderte.",
};

export function appendActivity(steps: string[], activity: string): string[] {
  if (!Object.hasOwn(activityLabels, activity) || steps.at(-1) === activity) return steps;
  return [...steps, activity].slice(-30);
}

const LOADING = "/assets/campu/campito-espera-loop.v1";

/** Campito jugando con sus cuadernos mientras responde. Con menos movimiento se ve la foto. */
function ThinkingCampito() {
  const ref = useRef<HTMLVideoElement>(null);
  // El HTML del servidor no lleva `muted`, y sin él el navegador no lo reproduce solo.
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.muted = true;
    void video.play()?.catch(() => {});
  }, []);
  return (
    <span className="app-chat-activity__campito" aria-hidden="true">
      <video ref={ref} autoPlay muted loop playsInline poster={LOADING + ".webp"} width="88" height="88">
        <source src={LOADING + ".mov"} type='video/quicktime; codecs="hvc1"' />
        <source src={LOADING + ".webm"} type="video/webm" />
      </video>
      <img src={LOADING + ".webp"} alt="" width="88" height="88" />
    </span>
  );
}

export default function ChatActivity({ steps, busy, interrupted = false, expanded = false, onExpandedChange }: {
  steps: string[]; busy: boolean; interrupted?: boolean; expanded?: boolean; onExpandedChange?: (expanded: boolean) => void;
}) {
  const current = steps.at(-1) ?? "connecting";
  // Si respondió sin consultar nada (un «hola»), no hay actividad que contar.
  if (!busy && !interrupted && !steps.some(step => step !== "connecting" && step !== "answer")) return null;
  const label = busy ? activityLabels[current] : interrupted ? "Consulta interrumpida" : "Ver lo que revisé";
  return (
    <details className="app-chat-activity" data-busy={busy || undefined} aria-label="Actividad de Campus" open={expanded} onToggle={event => {
      onExpandedChange?.(event.currentTarget.open);
      if (event.currentTarget.open) event.currentTarget.scrollIntoView({
        block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
    }}>
      <summary>
        {busy ? <ThinkingCampito /> : null}
        <span className="app-chat-activity__label">
          <span role="status">{label}</span>
          {busy ? <span className="app-chat-activity__dots" aria-hidden="true"><i /><i /><i /></span> : null}
        </span>
        <svg className="app-chat-activity__chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </summary>
      <ol aria-label="Pasos de esta consulta">
        {steps.map((step, index) => (
          <li key={index} aria-current={busy && index === steps.length - 1 ? "step" : undefined}>
            <span>{activityDescriptions[step]}</span>
            {busy && index === steps.length - 1 ? <small>En curso</small> : null}
          </li>
        ))}
      </ol>
    </details>
  );
}
