export type PlusPricing = {
  monthlyPriceCents?: number; firstMonthCents?: number; founderPriceCents?: number;
  founders?: { limit: number; taken: number; available: boolean };
  manualActivation?: boolean; trialDays?: number; promo?: { endsAt?: string };
};
export const formatSoles = (cents: number) => `S/${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
export function priceCopy(config: PlusPricing): string | null {
  const amount = config.firstMonthCents;
  if (!Number.isSafeInteger(amount) || amount! <= 0) return null;
  if (config.manualActivation === false && amount! < (config.monthlyPriceCents ?? amount!)) return `${formatSoles(amount!)} por tu orden pendiente; luego ${formatSoles(config.monthlyPriceCents!)} por mes`;
  return `${formatSoles(amount!)} por mes${amount! < (config.monthlyPriceCents ?? amount!) ? ' · Precio fundador' : ''}`;
}
/** El monto de la cuenta viene del servidor y se vuelve a comprobar antes de abrir el pago. */
export function showPlusPrice(root: HTMLElement, config: PlusPricing, _firstMonth = true): void {
  const copy = priceCopy(config);
  root.querySelectorAll<HTMLElement>('[data-plus-price]').forEach(node => {
    node.textContent = copy ?? 'Comprueba tu precio antes de pagar.';
    node.hidden = false;
  });
}
