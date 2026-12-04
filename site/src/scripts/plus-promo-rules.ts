import type { CampusSession } from './campus-session';
import { firstMonthOffer, formatSoles, priceCopy, type PlusPricing } from './plus-pricing.ts';

// Reglas de la oferta del primer mes dentro de la app, sin DOM: se prueban en Node.

export type PromoConfig = PlusPricing & { ordersAvailable?: boolean };
export type PromoState = {
  firstMonthCents?: number; blocked?: boolean; unavailable?: boolean; enabled?: boolean; eligible?: boolean; currentPlan?: string;
  orders?: { status?: string; paymentMethod?: string }[];
};
export type PromoOffer = { copy: string; price: string; amountCents: number; endsAt: string };

export const PROMO_DISMISS_KEY = 'campus-plus-promo-dismissed';
export const PROMO_DISMISS_MS = 3 * 24 * 60 * 60 * 1000;

/** La oferta para esta cuenta, o null si no debe verla. El monto es el que cobraría el checkout
 *  (`state.firstMonthCents`), no el general de la oferta: nunca se anuncia menos de lo que se cobra. */
export function promoOffer(session: Pick<CampusSession, 'authenticated' | 'plan' | 'accessBlocked' | 'accessUnavailable'>,
  config: PromoConfig, state: PromoState, now = Date.now()): PromoOffer | null {
  if (!session.authenticated || session.plan !== 'free' || session.accessBlocked || session.accessUnavailable) return null;
  if (!config.ordersAvailable || state.blocked || state.unavailable || state.enabled === false) return null;
  // Sin universidad confirmada /app/plus/ pide confirmarla antes de cobrar: la oferta llevaría a otra pantalla.
  if (state.eligible === false || state.currentPlan === 'plus') return null;
  // Con un pago en revisión o un QR abierto, la oferta confundiría: /app/plus/ ya le muestra ese pago.
  if ((state.orders ?? []).some(order => order.status === 'payment_review' || (order.status === 'quoted' && order.paymentMethod === 'flow'))) return null;
  if (!firstMonthOffer(config, state)) return null;
  const charged = { ...config, firstMonthCents: state.firstMonthCents };
  const copy = priceCopy(charged, now);
  return copy ? { copy, price: formatSoles(state.firstMonthCents!), amountCents: state.firstMonthCents!, endsAt: config.promo!.endsAt! } : null;
}

/** La pausa es por cuenta: en una compu compartida, ocultarla no se la oculta a la siguiente persona. */
export function promoDismissed(storage: Pick<Storage, 'getItem'> | undefined, owner: string, now = Date.now()): boolean {
  try {
    const saved = JSON.parse(storage?.getItem(PROMO_DISMISS_KEY) ?? 'null') as { owner?: unknown; until?: unknown } | null;
    return saved?.owner === owner && typeof saved.until === 'number' && saved.until > now;
  } catch { return false; }
}

export function dismissValue(owner: string, now = Date.now()): string {
  return JSON.stringify({ owner, until: now + PROMO_DISMISS_MS });
}
