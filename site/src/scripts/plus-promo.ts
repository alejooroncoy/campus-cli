import { track } from './analytics';
import { getCampusSession, type CampusSession } from './campus-session';
import { msUntilPromoEnd } from './plus-pricing.ts';
import { PROMO_DISMISS_KEY, PROMO_DISMISS_MS, dismissValue, promoDismissed, promoOffer, type PromoConfig, type PromoOffer, type PromoState } from './plus-promo-rules.ts';

// La oferta del primer mes dentro de la app. Antes solo se llegaba a /app/plus/ desde un enlace en
// Perfil y Copilot, y casi nadie con sesión veía la pantalla de pago. Se muestra solo a quien el
// servidor le cobraría el precio de la oferta, mientras dure, y se puede ocultar unos días.

const CACHE_MS = 5 * 60 * 1000;
let cached: { owner: string; at: number; offer: Promise<PromoOffer | null> } | undefined;

async function api<T>(path: string): Promise<T> {
  const response = await fetch(`/api/app/plus/${path}`, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('plus');
  return response.json() as Promise<T>;
}

const ownerOf = (session: CampusSession) => session.analyticsId ?? session.email ?? 'account';

async function loadOffer(session: CampusSession): Promise<PromoOffer | null> {
  // Sin cuenta Free no hace falta preguntar al servidor de pagos.
  if (!session.authenticated || session.plan !== 'free') return null;
  // El plan va en la clave: si activa Plus en otra pestaña, la oferta deja de verse sin esperar.
  const owner = `${ownerOf(session)}:${session.plan}`;
  if (cached && cached.owner === owner && Date.now() - cached.at < CACHE_MS) return cached.offer;
  const entry = { owner, at: Date.now(), offer: Promise.resolve<PromoOffer | null>(null) };
  entry.offer = Promise.all([api<PromoConfig>('config'), api<PromoState>('state')])
    .then(([config, state]) => promoOffer(session, config, state))
    // Una falla del servidor de pagos no se guarda: la próxima actualización de la sesión vuelve a preguntar.
    .catch(() => { if (cached === entry) cached = undefined; return null; });
  cached = entry;
  return entry.offer;
}

let endTimer: ReturnType<typeof setTimeout> | undefined;
let run = 0;
let viewTracked = false;
// Por si el navegador no deja guardar: la pausa vale al menos mientras la página siga abierta.
const dismissedInMemory = new Map<string, number>();

// data-state dice qué decidió el script (offer, dismissed o none): el banner empieza oculto y sin él no se
// distingue «no corresponde» de «todavía no respondió».
function hide(banner: HTMLElement | null, planBtn: HTMLAnchorElement | null): void {
  clearTimeout(endTimer); endTimer = undefined;
  if (banner) { banner.hidden = true; banner.dataset.state = 'none'; }
  if (planBtn) {
    delete planBtn.dataset.promoLabel;
    const label = planBtn.querySelector('span');
    if (label) label.textContent = planBtn.dataset.defaultLabel ?? label.textContent;
  }
}

export async function initPlusPromo(known?: CampusSession): Promise<void> {
  const current = ++run;
  const banner = document.querySelector<HTMLElement>('[data-plus-promo]');
  const planBtn = document.querySelector<HTMLAnchorElement>('[data-app-plan-card-btn]');
  // En la propia página de Plus la oferta ya está en pantalla.
  if (location.pathname.startsWith('/app/plus/')) { hide(banner, planBtn); return; }
  let session: CampusSession;
  try { session = known ?? await getCampusSession(); } catch { if (current === run) hide(banner, planBtn); return; }
  const offer = await loadOffer(session);
  if (current !== run) return;
  // Una oferta guardada en caché puede haber vencido mientras tanto: el reloj manda.
  const left = offer ? msUntilPromoEnd(offer.endsAt) : 0;
  if (!offer || left === 0) { hide(banner, planBtn); return; }
  // Si la página sigue abierta cuando termina la oferta, se retira sola (banner y tarjeta de plan).
  clearTimeout(endTimer);
  endTimer = left === null ? undefined : setTimeout(() => hide(document.querySelector('[data-plus-promo]'), document.querySelector('[data-app-plan-card-btn]')), left);

  if (planBtn) {
    planBtn.dataset.promoLabel = `Plus a ${offer.price} el primer mes`;
    const label = planBtn.querySelector('span');
    if (label) label.textContent = planBtn.dataset.promoLabel;
  }
  if (!banner) return;
  const owner = ownerOf(session);
  let storage: Storage | undefined;
  try { storage = localStorage; } catch { /* Storage is optional. */ }
  if (promoDismissed(storage, owner) || (dismissedInMemory.get(owner) ?? 0) > Date.now()) {
    banner.hidden = true; banner.dataset.state = 'dismissed'; return;
  }

  const text = banner.querySelector<HTMLElement>('[data-plus-promo-copy]');
  if (text) text.textContent = `${offer.copy}.`;
  const cta = banner.querySelector<HTMLElement>('[data-plus-promo-cta]');
  if (cta) cta.textContent = `Quiero Plus por ${offer.price}`;
  const close = banner.querySelector<HTMLButtonElement>('[data-plus-promo-dismiss]');
  if (close) close.onclick = () => {
    banner.hidden = true; banner.dataset.state = 'dismissed';
    dismissedInMemory.set(owner, Date.now() + PROMO_DISMISS_MS);
    try { storage?.setItem(PROMO_DISMISS_KEY, dismissValue(owner)); } catch { /* Optional. */ }
    // El botón enfocado desaparece: el foco vuelve al contenido y no al inicio de la página.
    document.getElementById('app-content')?.focus();
    track('campus_plus_promo_dismissed', { location: 'plus_promo', amount_cents: offer.amountCents });
  };
  banner.hidden = false; banner.dataset.state = 'offer';
  // Una vista por documento: al navegar con el router el banner vuelve a pintarse, pero es la misma visita.
  // El chat carga la página completa, así que ahí cuenta una por carga.
  if (!viewTracked) { viewTracked = true; track('campus_plus_promo_viewed', { location: 'plus_promo', amount_cents: offer.amountCents }); }
}

// Un pago activado o un cierre de sesión cambian quién puede verla. La sesión en vivo también avisa
// cuando solo cambia el saldo: la caché por cuenta y plan evita volver a preguntar por eso.
window.addEventListener('campus:session-updated', event => void initPlusPromo((event as CustomEvent<CampusSession>).detail));
document.addEventListener('astro:page-load', () => void initPlusPromo());
if (!('astro' in window)) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => void initPlusPromo());
  else void initPlusPromo();
}
