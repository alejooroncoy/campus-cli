/** Reserva de verano: pagar hoy el primer mes y que empiece con las clases. El servidor decide si está abierta;
 *  sin esa respuesta la página se comporta como siempre y no promete nada. */
export type ReservationProgram = 'pregrado' | 'epe';
export type ReservationConfig = { trialDays?: number; programs?: Record<string, { startsAt: string | null; open: boolean }> };
export type ReservationState = { reserved?: boolean; startsAt?: string; trialEndsAt?: string | null; trialActive?: boolean; refundable?: boolean };

export const RESERVE_KEY = 'campus-plus-reserve';
export const asProgram = (value: string | null | undefined): ReservationProgram | null => (value === 'epe' || value === 'pregrado' ? value : null);
export const plusReturnPath = (program: ReservationProgram | null): string => program ? `/app/plus/?reservar=${program}` : '/app/plus/';

/** El programa pedido por el enlace (`?reservar=`). Se recuerda en la pestaña para que sobreviva al inicio de sesión. */
export function requestedProgram(search: string, storage?: Pick<Storage, 'getItem' | 'setItem'>): ReservationProgram | null {
  const fromUrl = asProgram(new URLSearchParams(search).get('reservar'));
  try {
    if (fromUrl) { storage?.setItem(RESERVE_KEY, fromUrl); return fromUrl; }
    return asProgram(storage?.getItem(RESERVE_KEY));
  } catch { return fromUrl; }
}

/** Con la sesión ya iniciada el pedido deja de vivir en la pestaña y pasa a la dirección: recargar lo conserva, y volver
 *  luego a /app/plus/ ofrece Plus desde hoy. */
export function keepInUrl(program: ReservationProgram, href: string, storage?: Pick<Storage, 'removeItem'>): string {
  try { storage?.removeItem(RESERVE_KEY); } catch { /* La pestaña no permite guardar nada. */ }
  const url = new URL(href);
  url.searchParams.set('reservar', program);
  return url.pathname + url.search + url.hash;
}

/** El programa solo si el servidor tiene abierta su reserva. */
export function openProgram(program: ReservationProgram | null, config: { reservation?: ReservationConfig }): ReservationProgram | null {
  return program && config.reservation?.programs?.[program]?.open ? program : null;
}

const day = (value: string) => new Date(value).toLocaleDateString('es-PE', { day: 'numeric', month: 'long', timeZone: 'America/Lima' });

export function reservationStartCopy(program: ReservationProgram, startsAt: string): string {
  return `Inicio de tu mes de Plus para ${program === 'pregrado' ? 'Pregrado' : 'EPE'} el ${day(startsAt)}.`;
}

export function offerCopy(program: ReservationProgram, config: { reservation?: ReservationConfig }): string {
  const startsAt = config.reservation?.programs?.[program]?.startsAt;
  const trial = config.reservation?.trialDays ?? 0;
  const start = startsAt ? reservationStartCopy(program, startsAt) : 'Tu mes de Plus empieza con tus clases.';
  return `${start} ${trial ? `En tu primera reserva tienes además ${trial} días gratis desde que se confirme el pago. ` : ''}Puedes pedir la devolución hasta que empiece. Antes de ese día, fuera de los días gratis, tu cuenta sigue en Free y no se puede comprar otro mes.`;
}

export function reservedCopy(state: ReservationState): string {
  const trial = state.trialActive && state.trialEndsAt ? ` Mientras tanto tienes acceso gratis hasta el ${day(state.trialEndsAt)}.` : '';
  return `Tu mes de verano está reservado y empieza el ${day(state.startsAt!)}.${trial} Puedes pedir la devolución hasta ese día escribiendo a soporte.`;
}
