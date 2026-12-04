export type PlusPricing = { monthlyPriceCents?: number; firstMonthCents?: number; promo?: { endsAt?: string } };

export const formatSoles = (cents: number) => `S/${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
const money = formatSoles;

/** Milisegundos hasta el fin de la oferta para setTimeout, o null si pasan de 2^31-1 ms (unos 24 días):
 *  más allá, setTimeout se dispararía al instante. */
export function msUntilPromoEnd(endsAt: string | undefined, now = Date.now()): number | null {
  const left = Date.parse(endsAt ?? '') - now;
  return Number.isFinite(left) && left <= 2 ** 31 - 1 ? Math.max(0, left) : null;
}

/** El precio lo decide el servidor que cobra; sin respuesta o fuera de la oferta queda el texto de S/10. */
export function priceCopy(config: PlusPricing, now = Date.now()): string | null {
  const monthly = config.monthlyPriceCents, first = config.firstMonthCents, ends = Date.parse(config.promo?.endsAt ?? '');
  if (!Number.isSafeInteger(monthly) || !Number.isSafeInteger(first) || !(first! > 0 && first! < monthly!) || !(ends > now)) return null;
  // endsAt es la medianoche de Lima: el último día de la oferta es el anterior.
  const lastDay = new Date(ends - 1).toLocaleDateString('es-PE', { day: 'numeric', month: 'long', timeZone: 'America/Lima' });
  return `${money(first!)} tu primer mes (oferta hasta el ${lastDay}), luego ${money(monthly!)} al mes`;
}

const timers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
/** Pone el precio en cada [data-plus-price]. La oferta es solo para la primera activación; si la página
 *  sigue abierta al terminar, vuelve sola al texto normal para no anunciar S/5 mientras el cobro es S/10. */
export function showPlusPrice(root: HTMLElement, config: PlusPricing, firstMonth: boolean, now = Date.now()): void {
  const offer = firstMonth ? priceCopy(config, now) : null;
  clearTimeout(timers.get(root)); timers.delete(root);
  root.querySelectorAll<HTMLElement>('[data-plus-price]').forEach(node => {
    node.dataset.regular ??= node.textContent ?? '';
    node.textContent = offer ?? node.dataset.regular;
  });
  // Sin tope, una oferta a más de 24 días reprogramaba el temporizador al instante y en bucle.
  const left = msUntilPromoEnd(config.promo?.endsAt, now);
  if (offer && left !== null) timers.set(root, setTimeout(() => { if (root.isConnected) showPlusPrice(root, config, firstMonth); }, left));
}

/** La oferta de esta cuenta la decide el servidor (`state.firstMonthCents`, misma regla que el checkout). */
export function firstMonthOffer(config: PlusPricing, state: { firstMonthCents?: number }): boolean {
  return Number.isSafeInteger(state.firstMonthCents) && Number.isSafeInteger(config.monthlyPriceCents) && state.firstMonthCents! < config.monthlyPriceCents!;
}
