import type { CampusSession } from './campus-session';
import { firstMonthOffer, priceCopy, type PlusPricing } from './plus-pricing.ts';

// Reglas de la oferta del primer mes dentro de la app, sin DOM: se prueban en Node.

export type PromoConfig = PlusPricing & { ordersAvailable?: boolean };
export type PromoState = {
  firstMonthCents?: number; blocked?: boolean; unavailable?: boolean; enabled?: boolean;
  orders?: { status?: string; paymentMethod?: string }[];
};

export const PROMO_DISMISS_KEY = 'campus-plus-promo-dismissed';
export const PROMO_DISMISS_MS = 3 * 24 * 60 * 60 * 1000;

/** El texto de la oferta, o null si esta cuenta no debe verla (lo decide la misma regla que el cobro). */
export function promoCopy(session: Pick<CampusSession, 'authenticated' | 'plan' | 'accessBlocked' | 'accessUnavailable'>,
  config: PromoConfig, state: PromoState, now = Date.now()): string | null {
  if (!session.authenticated || session.plan !== 'free' || session.accessBlocked || session.accessUnavailable) return null;
  if (!config.ordersAvailable || state.blocked || state.unavailable || state.enabled === false) return null;
  // Con un pago en revisión o un QR abierto, la oferta confundiría: /app/plus/ ya le muestra ese pago.
  if ((state.orders ?? []).some(order => order.status === 'payment_review' || (order.status === 'quoted' && order.paymentMethod === 'flow'))) return null;
  if (!firstMonthOffer(config, state)) return null;
  return priceCopy(config, now);
}

/** Precio corto para el botón: «S/5». */
export function promoPrice(config: PromoConfig): string {
  const cents = config.firstMonthCents!;
  return `S/${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
}

export function promoDismissed(storage: Pick<Storage, 'getItem'> | undefined, now = Date.now()): boolean {
  try {
    const until = Number(storage?.getItem(PROMO_DISMISS_KEY));
    return Number.isFinite(until) && until > now;
  } catch { return false; }
}
