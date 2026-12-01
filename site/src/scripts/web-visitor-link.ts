/**
 * Quien hace clic en «Conectar con ChatGPT/Claude/Gemini» (o va a /app/copilot/ a copiar
 * la URL del conector) conecta su IA, y su IA
 * le pide iniciar sesión en mcp.campuscli.com, no en la app: el navegador nunca
 * llama a `identify`. Esta cookie le lleva al relay el ID anónimo de PostHog
 * (un UUID aleatorio, sin datos personales) para que, al saber qué cuenta
 * inició sesión, una la visita a la landing con las respuestas desde su IA.
 *
 * Solo viaja al callback de Google del relay y vence en 30 minutos; el relay
 * la borra apenas la usa (campus-cli-internal, src/cloud/web-visitor-link.ts).
 */
export const WEB_VISITOR_COOKIE = 'campus_web_aid';
const DOMAIN = 'campuscli.com';
const PATH = '/v1/auth/google/callback';
const MAX_AGE_SECONDS = 30 * 60;
const anonymousId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** La cookie para `document.cookie`, o nada si no es un visitante anónimo de campuscli.com. */
export function webVisitorCookie(distinctId: string | undefined, hostname: string): string | undefined {
  if (!distinctId || !anonymousId.test(distinctId)) return undefined;
  if (hostname !== DOMAIN && !hostname.endsWith(`.${DOMAIN}`)) return undefined;
  return `${WEB_VISITOR_COOKIE}=${distinctId}; Domain=${DOMAIN}; Path=${PATH}; Max-Age=${MAX_AGE_SECONDS}; Secure; SameSite=Lax`;
}
