import { track } from './analytics';
import { getCampusSession, type CampusSession } from './campus-session';
import { PROMO_DISMISS_KEY, PROMO_DISMISS_MS, promoCopy, promoDismissed, promoPrice, type PromoConfig, type PromoState } from './plus-promo-rules.ts';

// La oferta del primer mes dentro de la app. Antes solo se llegaba a /app/plus/ desde un enlace en
// Perfil y Copilot, y casi nadie con sesión veía la pantalla de pago. Se muestra solo a quien el
// servidor le cobraría el precio de la oferta, mientras dure, y se puede ocultar unos días.

const CACHE_MS = 5 * 60 * 1000;
type Offer = { copy: string; price: string; endsAt: number };
let cached: { owner: string; at: number; offer: Promise<Offer | null> } | undefined;

async function api<T>(path: string): Promise<T> {
  const response = await fetch(`/api/app/plus/${path}`, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('plus');
  return response.json() as Promise<T>;
}

async function loadOffer(session: CampusSession): Promise<Offer | null> {
  // Sin cuenta Free no hace falta preguntar al servidor de pagos.
  if (!session.authenticated || session.plan !== 'free') return null;
  // El plan va en la clave: si activa Plus en otra pestaña, la oferta deja de verse sin esperar.
  const owner = `${session.analyticsId ?? session.email ?? 'account'}:${session.plan}`;
  if (cached && cached.owner === owner && Date.now() - cached.at < CACHE_MS) return cached.offer;
  const offer = (async () => {
    const config = await api<PromoConfig>('config');
    if (!config.ordersAvailable) return null;
    const state = await api<PromoState>('state');
    const copy = promoCopy(session, config, state);
    return copy ? { copy, price: promoPrice(config), endsAt: Date.parse(config.promo!.endsAt!) } : null;
  })().catch(() => null);
  cached = { owner, at: Date.now(), offer };
  return offer;
}

const timers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
let run = 0;
let viewTracked = false;

function hide(banner: HTMLElement | null, planBtn: HTMLAnchorElement | null): void {
  if (banner) { banner.hidden = true; clearTimeout(timers.get(banner)); }
  if (planBtn) {
    delete planBtn.dataset.promoLabel;
    const label = planBtn.querySelector('span');
    if (label) label.textContent = 'Ver mi plan';
  }
}

export async function initPlusPromo(known?: CampusSession): Promise<void> {
  const current = ++run;
  const banner = document.querySelector<HTMLElement>('[data-plus-promo]');
  const planBtn = document.querySelector<HTMLAnchorElement>('[data-app-plan-card-btn]');
  // En la propia página de Plus la oferta ya está en pantalla.
  if (location.pathname.startsWith('/app/plus/')) { hide(banner, planBtn); return; }
  let session: CampusSession;
  try { session = known ?? await getCampusSession(); } catch { return; }
  const offer = await loadOffer(session);
  if (current !== run) return;
  if (!offer) { hide(banner, planBtn); return; }

  if (planBtn) {
    planBtn.dataset.promoLabel = `Plus a ${offer.price} el primer mes`;
    const label = planBtn.querySelector('span');
    if (label) label.textContent = planBtn.dataset.promoLabel;
  }
  if (!banner) return;
  let storage: Storage | undefined;
  try { storage = localStorage; } catch { /* Storage is optional. */ }
  if (promoDismissed(storage)) { banner.hidden = true; return; }

  const text = banner.querySelector<HTMLElement>('[data-plus-promo-copy]');
  if (text) text.textContent = `${offer.copy}.`;
  const cta = banner.querySelector<HTMLElement>('[data-plus-promo-cta]');
  if (cta) cta.textContent = `Activar por ${offer.price}`;
  const close = banner.querySelector<HTMLButtonElement>('[data-plus-promo-dismiss]');
  if (close) close.onclick = () => {
    banner.hidden = true;
    try { storage?.setItem(PROMO_DISMISS_KEY, String(Date.now() + PROMO_DISMISS_MS)); } catch { /* Optional. */ }
    track('campus_plus_promo_dismissed', { location: 'plus_promo' });
  };
  banner.hidden = false;
  // Una vista por carga: al navegar entre páginas de la app el banner vuelve a pintarse, pero es la misma visita.
  if (!viewTracked) { viewTracked = true; track('campus_plus_promo_viewed', { location: 'plus_promo' }); }
  // Si la página sigue abierta cuando termina la oferta, se retira sola.
  clearTimeout(timers.get(banner));
  timers.set(banner, setTimeout(() => hide(banner, planBtn), Math.max(0, offer.endsAt - Date.now())));
}

// Un pago activado o un cierre de sesión cambian quién puede verla. La sesión en vivo también avisa
// cuando solo cambia el saldo: la caché por cuenta y plan evita volver a preguntar por eso.
window.addEventListener('campus:session-updated', event => void initPlusPromo((event as CustomEvent<CampusSession>).detail));
document.addEventListener('astro:page-load', () => void initPlusPromo());
if (!('astro' in window)) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => void initPlusPromo());
  else void initPlusPromo();
}
