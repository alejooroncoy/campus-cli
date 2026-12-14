import { track } from './analytics';
import { getCampusSession } from './campus-session';
import { promoOffer, type PromoConfig, type PromoState } from './plus-promo-rules.ts';
import { universitySetupHref, welcomeReturnPath, WELCOME_PATH } from './university-onboarding';

// Bienvenida tras crear la cuenta: muestra la oferta de Plus una vez y deja seguir a donde iba el alumno.
// Quien se registra desde una página pública (fichas de profes, verano) vuelve ahí, donde la oferta no aparece.
// Sin oferta para esta cuenta (ya es Plus, pagos pausados, un pago en revisión) no se detiene: sigue de largo.

const back = welcomeReturnPath(new URLSearchParams(location.search).get('return')) ?? '/app/asistente/';
const leave = () => location.replace(back);

async function api<T>(path: string): Promise<T> {
  const response = await fetch(`/api/app/plus/${path}`, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('plus');
  return response.json() as Promise<T>;
}

async function init(): Promise<void> {
  const panel = document.querySelector<HTMLElement>('[data-welcome]');
  if (!panel) return;
  panel.querySelectorAll<HTMLAnchorElement>('[data-welcome-skip]').forEach(link => { link.href = back; });
  let session;
  try { session = await getCampusSession(); } catch { leave(); return; }
  if (!session.authenticated) { leave(); return; }
  // Primero el paso de universidad, que vuelve aquí con el mismo destino.
  if (!session.universityConfirmed) { location.replace(universitySetupHref(WELCOME_PATH, location.search)); return; }
  let offer = null;
  try {
    const [config, state] = await Promise.all([api<PromoConfig>('config'), api<PromoState>('state')]);
    offer = promoOffer(session, config, state);
  } catch { /* Sin el servidor de pagos no se anuncia nada: se sigue. */ }
  if (!offer) { leave(); return; }
  // El precio es el que cobraría el checkout, no el general de la oferta.
  panel.querySelectorAll<HTMLElement>('[data-welcome-price]').forEach(node => { node.textContent = offer.price; });
  document.querySelector<HTMLElement>('[data-welcome-loading]')?.remove();
  panel.hidden = false;
  track('campus_plus_offer_viewed', { location: 'welcome', amount_cents: offer.amountCents });
}

void init();
