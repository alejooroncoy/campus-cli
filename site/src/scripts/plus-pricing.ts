export type PlusPricing = { monthlyPriceCents?: number; firstMonthCents?: number; promo?: { endsAt?: string } };

const money = (cents: number) => `S/${cents / 100}`;

/** El precio lo decide el servidor que cobra; sin respuesta o fuera de la oferta queda el texto de S/10. */
export function priceCopy(config: PlusPricing, now = Date.now()): string | null {
  const monthly = config.monthlyPriceCents, first = config.firstMonthCents, ends = Date.parse(config.promo?.endsAt ?? '');
  if (!Number.isSafeInteger(monthly) || !Number.isSafeInteger(first) || !(first! < monthly!) || !(ends > now)) return null;
  // endsAt es la medianoche de Lima: el último día de la oferta es el anterior.
  const lastDay = new Date(ends - 1).toLocaleDateString('es-PE', { day: 'numeric', month: 'long', timeZone: 'America/Lima' });
  return `${money(first!)} tu primer mes (oferta hasta el ${lastDay}), luego ${money(monthly!)} al mes`;
}
