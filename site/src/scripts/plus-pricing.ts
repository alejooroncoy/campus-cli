export type PlusCurrency = 'PEN' | 'USD';
export type PlusPricing = {
  currency?: PlusCurrency;
  monthlyPriceCents?: number; firstMonthCents?: number; founderPriceCents?: number;
  founders?: { limit: number; taken: number; available: boolean };
  manualActivation?: boolean; trialDays?: number; promo?: { endsAt?: string };
};
export const formatMoney = (cents: number, currency: PlusCurrency = 'PEN') =>
  `${currency === 'USD' ? 'US$' : 'S/'}${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
export const formatSoles = (cents: number) => formatMoney(cents, 'PEN');
export function priceCopy(config: PlusPricing): string | null {
  const amount = config.firstMonthCents;
  const currency = config.currency ?? 'PEN';
  if (!Number.isSafeInteger(amount) || amount! <= 0) return null;
  if (config.manualActivation === false && amount! < (config.monthlyPriceCents ?? amount!)) {
    return `${formatMoney(amount!, currency)} por tu orden pendiente; luego ${formatMoney(config.monthlyPriceCents!, currency)} por mes`;
  }
  const founder = currency !== 'USD' && amount! < (config.monthlyPriceCents ?? amount!);
  return `${formatMoney(amount!, currency)} por mes${founder ? ' · Precio fundador' : ''}`;
}
/** El monto de la cuenta viene del servidor y se vuelve a comprobar antes de abrir el pago. */
export function showPlusPrice(root: HTMLElement, config: PlusPricing, _firstMonth = true): void {
  const copy = priceCopy(config);
  root.querySelectorAll<HTMLElement>('[data-plus-price]').forEach(node => {
    node.textContent = copy ?? 'Comprueba tu precio antes de pagar.';
    node.hidden = false;
  });
}
