import type { BlackboardConnection } from '../universities.js';

/**
 * Inicio de sesión por HTTP en el formulario propio de Blackboard (universidades sin SSO), con
 * credenciales que el alumno autorizó guardar en el llavero de su PC. Solo lo usa la renovación
 * local cuando la sesión venció.
 *
 * Protección contra bloqueos de cuenta: la contraseña se envía UNA sola vez por intento. Una
 * contraseña rechazada, un paso de verificación (MFA), un CAPTCHA o cualquier respuesta dudosa
 * después del envío se reporta como interacción requerida y el alumno vuelve a iniciar sesión.
 * Antes del envío, un fallo es técnico y se puede reintentar.
 */
const NONCE_FIELD = 'blackboard.platform.security.NonceUtil.nonce.ajax';
const MAX_HTML_BYTES = 2 * 1024 * 1024;
/** Si BbRouter no trae su vencimiento, se asume una sesión de 2 h (la más corta observada, UCV). */
const SESSION_FALLBACK_MS = 2 * 3600_000;

type NativeResponse = { status(): number; ok(): boolean; headers(): Record<string, string>; text(): Promise<string>; json(): Promise<unknown> };
type RequestOptions = { maxRedirects?: number; timeout?: number };
export type NativeHttp = {
  userAgent?: string;
  get(url: string, options?: RequestOptions): Promise<NativeResponse>;
  post(url: string, options: RequestOptions & { form: Record<string, string> }): Promise<NativeResponse>;
  storageState(): Promise<{ cookies: NativeLoginCookie[] }>;
  dispose(): Promise<void>;
};
export type NativeHttpFactory = () => Promise<NativeHttp>;
export type NativeLoginCookie = { name: string; value: string; domain: string; path: string; expires: number; httpOnly: boolean; secure: boolean; sameSite: 'Strict' | 'Lax' | 'None' };
export type NativeLoginResult = { userAgent?: string; userId: string; cookies: NativeLoginCookie[]; expiresAt: number };

export class NativeLoginError extends Error {
  constructor(readonly code: 'REJECTED' | 'MFA_REQUIRED' | 'INTERACTIVE_REQUIRED' | 'UNAVAILABLE' | 'CANCELLED', public passwordSubmitted = false) {
    super('No se pudo volver a iniciar sesión en Blackboard con las credenciales guardadas.');
    this.name = 'NativeLoginError';
  }
}

const USER_AGENT = {
  darwin: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  win32: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
}[process.platform as string] ?? 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

/** Las cookies de una respuesta, solo las que el servidor puede fijar para ese host exacto. */
export function cookiesFromSetCookie(host: string, headers: readonly string[], now = Date.now()): NativeLoginCookie[] {
  const cookies: NativeLoginCookie[] = [];
  for (const header of headers) {
    const [pair, ...attributes] = header.split(';');
    const index = pair.indexOf('=');
    if (index <= 0) continue;
    const cookie: NativeLoginCookie = { name: pair.slice(0, index).trim(), value: pair.slice(index + 1).trim(), domain: host,
      path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' };
    let foreign = false;
    for (const attribute of attributes) {
      const [rawName, ...rest] = attribute.split('=');
      const name = rawName.trim().toLowerCase(), value = rest.join('=').trim();
      // Un Domain distinto del host (el dominio padre compartido de *.blackboard.com) no se guarda.
      if (name === 'domain' && value.replace(/^\./, '').toLowerCase() !== host) foreign = true;
      if (name === 'path' && value.startsWith('/')) cookie.path = value;
      if (name === 'max-age' && /^-?\d+$/.test(value)) cookie.expires = Number(value) <= 0 ? 0 : Math.floor(now / 1000) + Number(value);
      if (name === 'expires' && cookie.expires === -1) { const at = Date.parse(value); if (Number.isFinite(at)) cookie.expires = Math.floor(at / 1000); }
      if (name === 'httponly') cookie.httpOnly = true;
      if (name === 'secure') cookie.secure = true;
      if (name === 'samesite') cookie.sameSite = /^strict$/i.test(value) ? 'Strict' : /^none$/i.test(value) ? 'None' : 'Lax';
    }
    if (!foreign && cookie.name) cookies.push(cookie);
  }
  return cookies;
}

/**
 * Cliente HTTP con fetch y un tarro de cookies propio, sin Playwright: así la contraseña nunca
 * pasa por los registros de depuración de Playwright (DEBUG=pw:*), que un cliente MCP puede volcar.
 */
export const defaultNativeHttpFactory: NativeHttpFactory = async () => {
  const jar = new Map<string, NativeLoginCookie>();
  const controller = new AbortController();
  const send = async (url: string, init: { method: 'GET' | 'POST'; body?: URLSearchParams; timeout?: number }): Promise<NativeResponse> => {
    const host = new URL(url).hostname;
    const now = Math.floor(Date.now() / 1000);
    const cookie = [...jar.values()].filter(item => item.domain === host && (item.expires < 0 || item.expires > now))
      .map(item => `${item.name}=${item.value}`).join('; ');
    const response = await fetch(url, { method: init.method, redirect: 'manual', body: init.body,
      headers: { 'user-agent': USER_AGENT, ...(cookie ? { cookie } : {}), ...(init.body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(init.timeout ?? 20_000)]) });
    for (const item of cookiesFromSetCookie(host, response.headers.getSetCookie())) {
      if (item.expires === 0) jar.delete(item.name); else jar.set(item.name, item);
    }
    const headers = Object.fromEntries(response.headers.entries());
    const body = response.status >= 300 && response.status < 400 ? '' : await response.text();
    return { status: () => response.status, ok: () => response.ok, headers: () => headers, text: async () => body, json: async () => JSON.parse(body) };
  };
  return {
    userAgent: USER_AGENT,
    get: (url, options) => send(url, { method: 'GET', timeout: options?.timeout }),
    post: (url, options) => send(url, { method: 'POST', body: new URLSearchParams(options.form), timeout: options.timeout }),
    storageState: async () => ({ cookies: [...jar.values()] }),
    dispose: async () => { controller.abort(); jar.clear(); },
  };
};

type LoginPage = { loginForm: boolean; nonce?: string; login?: string; mfa: boolean; secondaryVisible: boolean; captcha: boolean };

/** Lee el formulario sin ejecutar nada de la página. */
async function inspect(html: string): Promise<LoginPage> {
  if (Buffer.byteLength(html) > MAX_HTML_BYTES) throw new NativeLoginError('UNAVAILABLE');
  const { parse } = await import('parse5');
  const page: LoginPage = { loginForm: false, mfa: false, secondaryVisible: false, captcha: false };
  let user = false, password = false;
  function walk(node: any, hidden: boolean) {
    const attrs: Record<string, string> = Object.fromEntries((node.attrs ?? []).map((item: any) => [item.name, item.value]));
    const concealed = hidden || 'hidden' in attrs || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attrs.style ?? '');
    // Un CAPTCHA es un widget en la página (su contenedor o su iframe), no un script que lo menciona.
    if (/(?:^|\s)(?:g-recaptcha|h-captcha|cf-turnstile)(?:\s|$)/.test(attrs.class ?? '')
      || (node.tagName === 'iframe' && /(?:recaptcha|hcaptcha|challenges\.cloudflare)/i.test(attrs.src ?? ''))) page.captcha = true;
    if (node.tagName === 'input' || node.tagName === 'button') {
      const name = attrs.name ?? '', type = (attrs.type ?? '').toLowerCase();
      if (name === 'user_id' && type !== 'hidden') user = true;
      if (name === 'password' && type === 'password') password = true;
      if (name === NONCE_FIELD) page.nonce = attrs.value ?? '';
      if (name === 'login' && node.tagName === 'input') page.login = attrs.value ?? '';
      if ((name === 'showMFAVerification' || name === 'showMFARegistration') && (attrs.value ?? '').trim().toLowerCase() === 'true') page.mfa = true;
      if (name === 'secondaryAuthToken' && type !== 'hidden' && !concealed) page.secondaryVisible = true;
    }
    for (const child of node.childNodes ?? []) walk(child, concealed);
    if (node.content) walk(node.content, concealed);
  }
  walk(parse(html), false);
  page.loginForm = user && password;
  return page;
}

function sessionCookies(connection: BlackboardConnection, cookies: NativeLoginCookie[]): NativeLoginCookie[] {
  // Solo cookies del host exacto: un tenant de *.blackboard.com no comparte el dominio padre.
  const host = new URL(connection.origin).hostname;
  return cookies.filter(cookie => cookie.domain.replace(/^\./, '').toLowerCase() === host)
    .map(({ name, value, domain, path, expires, httpOnly, secure, sameSite }) => ({ name, value, domain, path, expires, httpOnly, secure, sameSite }));
}

function expiryOf(cookies: NativeLoginCookie[], now: number): number {
  const router = cookies.find(cookie => cookie.name === 'BbRouter')?.value ?? '';
  const deadline = Number(router.match(/expires:(\d+)/)?.[1] ?? 0) * 1000;
  return Number.isFinite(deadline) && deadline > now && deadline <= now + 86400_000 ? deadline : now + SESSION_FALLBACK_MS;
}

/**
 * Un único envío de usuario y contraseña con un tarro de cookies nuevo, verificado con /users/me.
 * Al terminar suelta sus referencias a las credenciales (los strings de JS son inmutables: lo que
 * queda en memoria lo recoge el recolector de basura; no se escribe en disco ni en registros).
 */
export async function loginNativeByHttp(connection: BlackboardConnection, credentials: { username: string; password: string }, options: {
  factory?: NativeHttpFactory; signal?: AbortSignal; now?: () => number;
} = {}): Promise<NativeLoginResult> {
  if (connection.loginKind !== 'native') throw new NativeLoginError('UNAVAILABLE');
  const origin = new URL(connection.origin).origin;
  const loginPage = `${origin}/webapps/login/`;
  let http: NativeHttp | undefined;
  let fields: Record<string, string> | undefined;
  let passwordSubmitted = false;
  const close = () => { void http?.dispose().catch(() => {}); };
  const deadline = setTimeout(close, 60_000);
  options.signal?.addEventListener('abort', close, { once: true });
  // Después del envío, todo lo inesperado detiene el uso de la contraseña.
  const failure = () => new NativeLoginError(passwordSubmitted ? 'INTERACTIVE_REQUIRED' : 'UNAVAILABLE', passwordSubmitted);
  const trusted = (raw: string) => {
    const url = new URL(raw);
    if (url.origin !== origin || url.username || url.password || url.hash) throw failure();
    return url;
  };
  try {
    if (!credentials.username || !credentials.password) throw new NativeLoginError('REJECTED');
    if (options.signal?.aborted) throw new NativeLoginError('CANCELLED');
    http = await (options.factory ?? defaultNativeHttpFactory)();
    const client = http;
    async function send(start: string, form?: Record<string, string>) {
      let url = start;
      for (let hop = 0; hop < 8; hop++) {
        trusted(url);
        if (options.signal?.aborted) throw new NativeLoginError('CANCELLED', passwordSubmitted);
        // Se marca antes de esperar: un corte de red a mitad del POST no prueba que no llegó.
        if (form) passwordSubmitted = true;
        const response = form ? await client.post(url, { form, maxRedirects: 0, timeout: 20_000 })
          : await client.get(url, { maxRedirects: 0, timeout: 20_000 });
        if (form) { form.password = ''; form.user_id = ''; }
        const status = response.status(), location = response.headers().location;
        if ([301, 302, 303, 307, 308].includes(status) && location) {
          // Un 307/308 reenviaría la contraseña: nunca se sigue.
          if (form && [307, 308].includes(status)) throw failure();
          url = trusted(new URL(location, url).toString()).toString();
          form = undefined;
          continue;
        }
        if (!response.ok()) throw failure();
        return response;
      }
      throw failure();
    }
    const read = async (response: Awaited<ReturnType<typeof send>>) => {
      if (Number(response.headers()['content-length'] ?? 0) > MAX_HTML_BYTES) throw failure();
      return inspect(await response.text());
    };

    const page = await read(await send(loginPage));
    if (page.mfa || page.captcha) throw new NativeLoginError(page.mfa ? 'MFA_REQUIRED' : 'INTERACTIVE_REQUIRED');
    if (!page.loginForm || !page.nonce) throw new NativeLoginError('UNAVAILABLE');
    fields = { user_id: credentials.username, password: credentials.password, login: page.login ?? 'Login',
      action: 'login', new_loc: '', [NONCE_FIELD]: page.nonce };
    credentials.username = ''; credentials.password = '';
    const answer = await read(await send(loginPage, fields));
    if (answer.mfa || (answer.secondaryVisible && !page.secondaryVisible)) throw new NativeLoginError('MFA_REQUIRED', true);
    if (answer.loginForm || answer.captcha) throw new NativeLoginError(answer.loginForm ? 'REJECTED' : 'INTERACTIVE_REQUIRED', true);
    const me = await send(`${origin}/learn/api/public/v1/users/me`);
    const user = await me.json().catch(() => null) as { id?: unknown } | null;
    if (typeof user?.id !== 'string' || !user.id) throw failure();
    const cookies = sessionCookies(connection, (await client.storageState()).cookies);
    if (!cookies.some(cookie => (cookie.name === 'BbRouter' || cookie.name === 'JSESSIONID') && cookie.value)) throw failure();
    if (options.signal?.aborted) throw new NativeLoginError('CANCELLED', true);
    return { userId: user.id, cookies, expiresAt: expiryOf(cookies, (options.now ?? Date.now)()), ...(client.userAgent ? { userAgent: client.userAgent } : {}) };
  } catch (error) {
    if (error instanceof NativeLoginError) { error.passwordSubmitted ||= passwordSubmitted; throw error; }
    throw new NativeLoginError(options.signal?.aborted ? 'CANCELLED' : passwordSubmitted ? 'INTERACTIVE_REQUIRED' : 'UNAVAILABLE', passwordSubmitted);
  } finally {
    credentials.username = ''; credentials.password = '';
    if (fields) { fields.user_id = ''; fields.password = ''; }
    clearTimeout(deadline); options.signal?.removeEventListener('abort', close);
    await http?.dispose().catch(() => {});
  }
}
