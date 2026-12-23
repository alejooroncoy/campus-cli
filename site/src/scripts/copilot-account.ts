import type { CampusSession } from "./campus-session";
import {connectorLoginHref} from './assistant-handoff';

type AccountState = "loading" | "guest" | "free" | "plus" | "unavailable" | "blocked";
type AccountView = {
  state: AccountState;
  label: string;
  description: string;
  usage?: string;
  action?: { label: string; href: string };
  upgrade?: boolean;
  invite?: boolean;
  /** Aviso corto bajo el título: la tarjeta de la cuenta queda al final de la página. */
  note?: string;
  retry?: boolean;
};

const unavailable = (): AccountView => ({
  state: "unavailable",
  label: "Sin verificar",
  description: "No pudimos comprobar tu cuenta. Inténtalo de nuevo para ver tu plan.",
  retry: true,
});

// Display only. Permissions and limits remain enforced by the server.
// The free MCP trial (15 queries) is campus-profes `mcpFree`; production uses that default.
export function copilotAccountView(session: CampusSession | "loading" | "error"): AccountView {
  if (session === "loading") return {
    state: "loading", label: "Comprobando…", description: "Estamos comprobando tu cuenta y tu plan de Campus.",
  };
  if (session === "error" || session.accessUnavailable) return unavailable();
  if (session.authenticated === false) return {
    state: "guest", label: "Sin iniciar sesión",
    description: "Crea tu cuenta gratis o inicia sesión. Con la cuenta gratis ya puedes probar el conector: 10 consultas en tu IA, aparte de las de la web. Con Plus no tienen límite.",
    action: { label: "Crear cuenta o entrar", href: "/api/app/auth/start?return=%2Fapp%2Fcopilot%2F" },
  };
  if (session.authenticated !== true) return unavailable();
  if (session.accessBlocked) return {
    state: "blocked", label: "Acceso restringido",
    description: "Tu sesión está iniciada, pero el acceso de tu cuenta está restringido. Revisa tu cuenta para conocer su estado.",
    action: { label: "Ver mi cuenta", href: "/app/perfil/" },
  };
  if (session.plan !== "free" && session.plan !== "plus") return {
    ...unavailable(), description: "Tu sesión está iniciada, pero no pudimos comprobar tu plan de Campus. Vuelve a intentarlo.",
  };
  const plan = session.plan;
  const usage = session.usage;
  const validUsage = usage && Number.isFinite(usage.remaining) && usage.remaining >= 0
    && Number.isFinite(usage.limit) && usage.limit >= 0;
  const usageText = validUsage ? `En la web: ${usage.remaining} de ${usage.limit} consultas disponibles${usage.period === "day" ? " hoy" : ""}.` : undefined;
  if (plan === "free" && session.freePending) return {
    state: "free", label: "Mes gratis por activar",
    description: "Tienes un mes gratis. Empieza solo, con tu primera consulta desde tu IA ya conectada a tu universidad. Es uno por alumno.",
    action: { label: "Ver mi cuenta", href: "/app/perfil/" }, invite: true,
    note: "Tienes un mes gratis: empieza con tu primera consulta desde tu IA.",
  };
  if (plan === "plus" && session.freeUntil && !session.planByRole) return {
    state: "plus", label: "Campus Plus · gratis",
    description: `Tienes días gratis hasta el ${new Date(session.freeUntil).toLocaleDateString("es-PE", { timeZone: "America/Lima", day: "numeric", month: "long" })}. Elige tu IA, añade Campus y autoriza esta misma cuenta.`,
    usage: usageText, action: { label: "Ver mi cuenta", href: "/app/perfil/" }, invite: true,
  };
  return {
    state: plan,
    label: plan === "plus" ? session.plusTest ? "Campus Plus · prueba" : "Campus Plus" : "Campus Free",
    description: plan === "plus"
      ? "Tu plan incluye el conector. Elige tu IA, añade Campus y autoriza esta misma cuenta."
      : "Puedes probar el conector gratis: tienes 10 consultas en tu IA, aparte de las de la web. Con Plus no tienen límite.",
    usage: usageText,
    action: { label: "Ver mi cuenta", href: "/app/perfil/" },
    upgrade: plan === "free",
  };
}

export function renderCopilotAccount(root: HTMLElement | null, session: CampusSession | "loading" | "error"): void {
  if (!root) return;
  const view = copilotAccountView(session);
  root.dataset.state = view.state;
  const label = root.querySelector<HTMLElement>("[data-copilot-account-label]");
  const description = root.querySelector<HTMLElement>("[data-copilot-account-description]");
  const usage = root.querySelector<HTMLElement>("[data-copilot-account-usage]");
  const action = root.querySelector<HTMLAnchorElement>("[data-copilot-account-action]");
  const upgrade = root.querySelector<HTMLElement>("[data-copilot-account-upgrade]");
  const retry = root.querySelector<HTMLElement>("[data-copilot-account-retry]");
  const invite = root.querySelector<HTMLElement>("[data-copilot-account-invite]");
  root.setAttribute("aria-busy", String(view.state === "loading"));
  const setText = (node: HTMLElement | null, value: string, skeletonClass: string) => {
    if (!node) return;
    if (view.state !== "loading") { node.textContent = value; return; }
    const skeleton = document.createElement("span"); skeleton.className = `app-skeleton ${skeletonClass}`; skeleton.setAttribute("aria-hidden", "true");
    const accessible = document.createElement("span"); accessible.className = "app-sr-only"; accessible.textContent = value;
    node.replaceChildren(skeleton, accessible);
  };
  setText(label, view.label, "app-skeleton--short");
  setText(description, view.description, "app-skeleton--line");
  if (usage) { usage.textContent = view.usage ?? ""; usage.hidden = !view.usage; }
  if (action) {
    action.hidden = !view.action || view.state === 'free' || view.state === 'plus';
    if (view.action) { action.textContent = view.action.label; action.href = view.action.href; }
    else { action.textContent = ""; action.removeAttribute("href"); }
  }
  if (action && view.state === 'guest') {
    action.href=connectorLoginHref(typeof window==='undefined'?'':window.location.search);
  }
  if (upgrade) upgrade.hidden = !view.upgrade;
  if (retry) retry.hidden = !view.retry;
  if (invite) invite.hidden = !view.invite;
  const note = root.ownerDocument?.querySelector<HTMLElement>("[data-copilot-free-note]");
  if (note) { note.textContent = view.note ?? ""; note.hidden = !view.note; }
}
