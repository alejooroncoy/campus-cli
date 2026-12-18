import type { CampusSession } from './campus-session';
import { formatMoney, type PlusCurrency, type PlusPricing } from './plus-pricing.ts';

// Reglas de la oferta del primer mes dentro de la app, sin DOM: se prueban en Node.

export type PromoConfig = PlusPricing & { ordersAvailable?: boolean };
export type PromoState = {
  currency?: PlusCurrency;
  firstMonthCents?: number; blocked?: boolean; unavailable?: boolean; enabled?: boolean; eligible?: boolean; currentPlan?: string;
  orders?: { status?: string; paymentMethod?: string; manualActivation?: boolean; amountCents?: number; currency?: PlusCurrency; expiresAt?: string }[]; savedMonths?: { id: string }[];
};
export type PromoOffer = { copy: string; price: string; amountCents: number; ctaLabel?: string; kind?: 'offer' | 'pending_checkout' };

export const PROMO_DISMISS_KEY = 'campus-plus-promo-dismissed';
export const PROMO_DISMISS_MS = 3 * 24 * 60 * 60 * 1000;

/** La oferta para esta cuenta, o null si no debe verla. El monto es el que cobraría el checkout
 *  (`state.firstMonthCents`), no el general de la oferta: nunca se anuncia menos de lo que se cobra. */
export function promoOffer(session: Pick<CampusSession, 'authenticated' | 'plan' | 'accessBlocked' | 'accessUnavailable'>,
  config: PromoConfig, state: PromoState, _now = Date.now()): PromoOffer | null {
  if (!session.authenticated || session.plan !== 'free' || session.accessBlocked || session.accessUnavailable) return null;
  if (!config.ordersAvailable || state.blocked || state.unavailable || state.enabled === false) return null;
  // Sin universidad confirmada /app/plus/ pide confirmarla antes de cobrar: la oferta llevaría a otra pantalla.
  if (state.eligible === false || state.currentPlan === 'plus') return null;
  // Con un pago en revisión o un QR abierto, la oferta confundiría: /app/plus/ ya le muestra ese pago.
  if ((state.orders ?? []).some(order => order.status === 'payment_review' || (order.status === 'quoted' && order.paymentMethod === 'flow'))) return null;
  // Una cotización anterior (transferencia sin mes guardado) conserva sus condiciones: la oferta no puede prometerle la semana gratis.
  if ((state.orders ?? []).some(order => order.status === 'quoted' && !order.manualActivation)) return null;
  if (!config.manualActivation || state.savedMonths?.length || !Number.isSafeInteger(state.firstMonthCents) || state.firstMonthCents! <= 0) return null;
  const price = formatMoney(state.firstMonthCents!, state.currency ?? config.currency ?? 'PEN');
  return { copy: `Paga ${price}, recibe una semana gratis y activa tu mes cuando quieras`, price, amountCents: state.firstMonthCents! };
}

/** Recordatorio para quien ya abrió un pago en Flow y no lo terminó, sin bajar el precio ni ofrecer otro método. */
export function pendingCheckoutReminder(session: Pick<CampusSession, 'authenticated' | 'plan' | 'accessBlocked' | 'accessUnavailable'>,
  config: PromoConfig, state: PromoState, now = Date.now()): PromoOffer | null {
  if (!session.authenticated || session.plan !== 'free' || session.accessBlocked || session.accessUnavailable) return null;
  if (state.blocked || state.unavailable || state.currentPlan === 'plus') return null;
  const open = (state.orders ?? []).find(order =>
    order.status === 'quoted' && order.paymentMethod === 'flow'
    && (!order.expiresAt || Date.parse(order.expiresAt) > now));
  if (!open) return null;
  const amount = Number.isSafeInteger(open.amountCents) && open.amountCents! > 0 ? open.amountCents! : state.firstMonthCents ?? 0;
  const price = amount > 0 ? formatMoney(amount, open.currency ?? state.currency ?? config.currency ?? 'PEN') : '';
  return {
    copy: price ? `Tienes un pago pendiente de ${price}. Termínalo aquí cuando quieras` : 'Tienes un pago pendiente de Campus Plus. Termínalo aquí cuando quieras',
    price,
    amountCents: amount,
    ctaLabel: 'Terminar mi pago',
    kind: 'pending_checkout',
  };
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
