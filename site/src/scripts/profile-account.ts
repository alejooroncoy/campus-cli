import {CHARACTER_NAME} from '../lib/character.mjs';
import type { CampusSession } from './campus-session';
import { copilotAccountView } from './copilot-account';

// Display only: the live session is authoritative for plans and web quotas.
export function profileAccountView(session: CampusSession | 'loading' | 'error') {
  const account = copilotAccountView(session);
  const verified = account.state === 'free' || account.state === 'plus';
  const usage = typeof session === 'object' ? session.usage : undefined;
  const validUsage = verified && usage && Number.isInteger(usage.remaining) && usage.remaining >= 0
    && Number.isInteger(usage.limit) && usage.limit >= 0 && usage.remaining <= usage.limit;
  return {
    state: account.state,
    label: account.label,
    usage: validUsage ? `${usage.remaining} de ${usage.limit} consultas disponibles${usage.period === 'day' ? ' hoy' : ''}` : undefined,
    balance: validUsage && usage.limit > 0 ? usage : undefined,
    note: account.state === 'guest'
      ? `Crea tu cuenta Campus o inicia sesión para hablar con ${CHARACTER_NAME}. Campus Free incluye 25 consultas de bienvenida.`
      : !verified ? account.description : !validUsage
      ? 'No pudimos comprobar tus consultas disponibles. Actualiza el saldo para volver a intentarlo.'
      : usage.period === 'day'
        ? usage.remaining === 0 ? 'Has usado tus consultas web de hoy. Tu cuota se renueva cada día.' : 'Tu cuota web se renueva cada día.'
        : account.state === 'free' ? usage.remaining === 0
          ? 'Has usado tus consultas de bienvenida. No se renuevan cada mes. Puedes activar Campus Plus para continuar.'
          : 'Son consultas de bienvenida: no se renuevan cada mes.'
        : 'Este saldo corresponde al uso en la web.',
    mcp: account.state === 'plus' ? 'Las consultas desde tu IA (MCP) son ilimitadas e independientes de tu cuota web.'
      : account.state === 'free' ? 'Tu plan incluye 10 consultas de prueba desde tu IA (MCP).'
      : undefined,
    upgrade: account.upgrade === true,
  };
}

export function renderProfileAccount(root: HTMLElement | null, session: CampusSession | 'loading' | 'error') {
  if (!root) return;
  const view = profileAccountView(session);
  root.dataset.state = view.state;
  root.setAttribute('aria-busy', String(view.state === 'loading'));
  for (const key of ['label', 'usage', 'note', 'mcp'] as const) {
    const node = root.querySelector<HTMLElement>(`[data-profile-${key}]`);
    if (!node) continue;
    if (view.state === 'loading' && key !== 'mcp') {
      const skeleton = document.createElement('span');
      skeleton.className = `app-skeleton ${key === 'label' ? 'app-skeleton--title' : 'app-skeleton--line'}`;
      skeleton.setAttribute('aria-hidden', 'true');
      const accessible = document.createElement('span');
      accessible.className = 'app-sr-only';
      accessible.textContent = key === 'label' ? 'Comprobando…' : 'Estamos comprobando tu plan y tu saldo.';
      node.replaceChildren(skeleton, accessible);
      node.hidden = false;
    } else {
      node.textContent = view[key] ?? '';
      node.hidden = !view[key];
    }
  }
  const meter = root.querySelector<HTMLMeterElement>('[data-profile-meter]');
  if (meter) {
    meter.hidden = !view.balance;
    if (view.balance) {
      meter.max = view.balance.limit;
      meter.value = view.balance.remaining;
    }
  }
  // Con saldo a la vista no hace falta explicarlo; el aviso queda para cuando importa.
  const note = root.querySelector<HTMLElement>('[data-profile-note]');
  if (note && view.balance?.period === 'day' && view.balance.remaining > 0) note.hidden = true;
  const upgrade = root.querySelector<HTMLElement>('[data-profile-upgrade]');
  if (upgrade) upgrade.hidden = !view.upgrade;
  const manage = root.querySelector<HTMLElement>('[data-profile-manage]');
  if (manage) manage.hidden = view.state !== 'plus';
  const refresh = root.querySelector<HTMLButtonElement>('[data-profile-refresh]');
  if (refresh) {
    refresh.disabled = view.state === 'loading';
    if (view.state === 'loading') {
      const skeleton = document.createElement('span'); skeleton.className = 'app-skeleton app-skeleton--short'; skeleton.setAttribute('aria-hidden', 'true');
      const accessible = document.createElement('span'); accessible.className = 'app-sr-only'; accessible.textContent = 'Comprobando…';
      refresh.replaceChildren(skeleton, accessible);
    } else refresh.textContent = 'Actualizar saldo';
    refresh.setAttribute('aria-busy', String(view.state === 'loading'));
    refresh.hidden = Boolean(view.balance);
  }
}
