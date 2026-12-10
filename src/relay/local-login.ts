import { publicFetch } from '../security/public-network.js';
import { createClient } from '../providers/blackboard/api/client.js';
import { saveVerifiedLocalCapture, type VerifiedLocalCapture } from './local-session.js';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import type { Browser, BrowserContext, Page, Request } from 'playwright';
import { nativeCredentialStorageAvailable, saveNativeCredentials, sweepNativeCredentials, type NativeCredentials } from './native-credentials.js';
import { OAuthTokensSchema, type OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { loginToRelay, RelayCredentialStore, type SessionUpload } from './auth.js';
import { relayFetch, relayUrl } from './config.js';
import { launchPersistentContextSafe } from '../browser-install.js';
import {
  BLACKBOARD_UNIVERSITIES, acceptsCookieDomain, connectionLoginUrl, isBlackboardTenantHost, isBuiltInUniversity, isUniversityCode, parseCatalogUniversity,
  storedConnection, type BlackboardConnection, type BlackboardUniversityId,
} from '../providers/blackboard/universities.js';
import { clearLoginProfiles, loginProfileDir, UNSUPPORTED_UNIVERSITY as UNSUPPORTED } from '../providers/blackboard/auth/profile-dir.js';

export { clearLoginProfiles, loginProfileDir };

// Respaldo incluido: la misma lista de universities.ts. Una universidad que no está aquí
// llega del catálogo del relay y se valida antes de abrir su login.
export const LOGIN_UNIVERSITIES = BLACKBOARD_UNIVERSITIES;
export type LoginUniversity = BlackboardUniversityId;
/** Un código de la lista incluida o una conexión ya validada (por ejemplo, del catálogo). */
export type LoginTarget = LoginUniversity | BlackboardConnection;
export type LoginCapture = { cookies: Awaited<ReturnType<BrowserContext['cookies']>>; expiresAt: number; userId?: string; userAgent?: string };

export class UniversityLoginPolicyError extends Error {
  constructor() {
    super('La política de tu institución bloqueó este navegador. Puede requerir un dispositivo administrado o una aplicación permitida. Revisa el mensaje de la institución o consulta con su soporte; Campus no puede omitir esa política.');
    this.name = 'UniversityLoginPolicyError';
  }
}

/** Solo la lista incluida; una universidad del catálogo se resuelve con resolveLoginConnection. */
export function loginUniversity(value: string): LoginUniversity {
  if (!isBuiltInUniversity(value)) throw new Error(UNSUPPORTED);
  return value;
}

/** Comprueba la forma del código antes de preguntar al relay; no dice que la universidad exista. */
export function assertUniversityCode(value: string): string {
  if (!isBuiltInUniversity(value) && !isUniversityCode(value)) throw new Error(UNSUPPORTED);
  return value;
}

export function loginConnection(target: LoginTarget): BlackboardConnection {
  return typeof target === 'string' ? BLACKBOARD_UNIVERSITIES[loginUniversity(target)] : target;
}

/** Lo que reciben los hooks de captura: el código si es una incluida, la conexión si viene del catálogo. */
export function loginTarget(connection: BlackboardConnection): LoginTarget {
  return connection.builtIn && isBuiltInUniversity(connection.id) ? connection.id : connection;
}

/**
 * La conexión con la que se abrirá el login. Las incluidas no se toman del catálogo (el relay
 * también las fija); una nueva debe estar publicada, abierta al login local y pasar la validación.
 * Una que agregó un alumno no está en la lista pública: con `lookup` (el relay lo anuncia en
 * /v1/cli/login) se busca por su código en /v1/universities/<código>.
 */
export async function resolveLoginConnection(
  code: string, url: URL, request: (input: URL) => Promise<Response>, confirmLearn: (origin: string) => Promise<void> = confirmCustomDomain,
  lookup = false,
): Promise<BlackboardConnection> {
  if (isBuiltInUniversity(code)) return BLACKBOARD_UNIVERSITIES[code];
  assertUniversityCode(code);
  const response = await request(new URL('/v1/universities', url));
  if (!response.ok) throw new Error('No se pudo leer el catálogo de universidades del relay.');
  const body = await response.json().catch(() => undefined);
  let entry: unknown = Array.isArray(body?.universities) ? body.universities.find((item: unknown) => (item as { code?: unknown })?.code === code) : undefined;
  if (!entry && lookup) {
    const found = await request(new URL(`/v1/universities/${encodeURIComponent(code)}`, url));
    if (found.ok) entry = (await found.json().catch(() => undefined))?.university;
    else if (found.status !== 404) throw new Error('No se pudo consultar esta universidad en el relay.');
  }
  if (!entry || (entry as { code?: unknown }).code !== code) throw new Error('Esta universidad todavía no admite login local en el relay configurado.');
  let connection: ReturnType<typeof parseCatalogUniversity>;
  try { connection = parseCatalogUniversity(entry); } catch {
    throw new Error('El relay publicó una conexión no válida para esta universidad; no se abrirá su login.');
  }
  if (!connection.local) throw new Error('Esta universidad todavía no admite login local en el relay configurado.');
  if (!isBlackboardTenantHost(new URL(connection.origin).hostname)) {
    await confirmLearn(connection.origin);
  }
  return connection;
}

/**
 * Un dominio propio (`learn.universidad.edu`) se abre solo si responde como Blackboard Learn.
 * Sin redirecciones: la respuesta tiene que venir de ese mismo host.
 */
export async function assertBlackboardLearn(origin: string, fetcher: typeof fetch = publicFetch as typeof fetch): Promise<void> {
  const failure = new Error('Esa dirección no responde como un aula virtual Blackboard; no se abrirá su login.');
  let body: unknown;
  try {
    const response = await fetcher(new URL('/learn/api/public/v1/system/version', origin), {
      redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' },
    });
    if (!response.ok) throw failure;
    body = await response.json();
  } catch { throw failure; }
  const learn = (body as { learn?: { major?: unknown } } | undefined)?.learn;
  if (!learn || typeof learn.major !== 'number') throw failure;
}

/**
 * Un dominio propio no lo respalda Blackboard: que responda como Learn no prueba que sea el aula
 * del alumno. Primero el alumno confirma el host que conoce (hasta entonces no se le pide nada,
 * así ese host no se entera de su IP ni de que usa Campus) y luego se comprueba que sea Learn.
 */
export async function confirmCustomDomain(
  origin: string, check: (origin: string) => Promise<void> = assertBlackboardLearn, ask: (host: string) => Promise<boolean> = askCustomDomain,
): Promise<void> {
  if (!await ask(new URL(origin).hostname)) throw new Error('Login cancelado: no confirmaste la dirección de tu aula virtual.');
  await check(origin);
}

/** Solo un sí explícito confirma; vacío o cualquier otra respuesta es no. */
export function confirmsAnswer(answer: string): boolean {
  return /^(s|si|sí|y|yes)$/i.test(answer.trim());
}

export async function askCustomDomain(host: string, tty = { stdin: process.stdin, stderr: process.stderr }): Promise<boolean> {
  if (!tty.stdin.isTTY || !tty.stderr.isTTY) throw new Error(`Tu universidad usa su propio dominio (${host}): confirma esa dirección ejecutando campus login en una terminal interactiva.`);
  const prompt = createInterface({ input: tty.stdin, output: tty.stderr });
  try {
    return confirmsAnswer(await prompt.question(`Tu universidad usa su propio dominio: Campus abrirá el login de https://${host}. ¿Es la dirección del aula virtual donde entras siempre? Si no la reconoces, cancela. [s/N] `));
  } finally { prompt.close(); }
}

/** Nombre para la terminal; las del catálogo llevan su host. */
export function loginLabel(connection: BlackboardConnection): string {
  return connection.builtIn ? connection.name : `${connection.name} (${new URL(connection.origin).hostname})`;
}

/** Sin SSO: el estudiante escribe usuario y contraseña en el formulario propio de Blackboard. */
export function isNativeLogin(target: LoginTarget): boolean {
  return loginConnection(target).loginKind === 'native';
}

export function capturePayload(cookies: LoginCapture['cookies'], target: LoginTarget, now = Date.now()): LoginCapture {
  const connection = loginConnection(target);
  const filtered = cookies.filter(cookie => acceptsCookieDomain(connection, cookie.domain, 'upload') && (cookie.expires <= 0 || cookie.expires * 1000 > now))
    .map(({ name, value, domain, path, expires, httpOnly, secure, sameSite }) => ({ name, value, domain, path, expires, httpOnly, secure, sameSite }));
  const credentials = filtered.filter(cookie => ['BbRouter', 'JSESSIONID'].includes(cookie.name) && cookie.value.length > 0);
  if (!credentials.length) throw new Error('El navegador todavía no tiene una sesión universitaria válida.');
  const expires = credentials.flatMap(cookie => {
    const routerExpiry = cookie.name === 'BbRouter' ? cookie.value.match(/expires:(\d+)/)?.[1] : undefined;
    return [cookie.expires > 0 ? cookie.expires * 1000 : Infinity, routerExpiry ? Number(routerExpiry) * 1000 : Infinity];
  });
  const expiresAt = Math.min(now + 3 * 60 * 60_000, ...expires);
  if (expiresAt <= now) throw new Error('La sesión universitaria ya venció. Vuelve a iniciar sesión.');
  if (filtered.length > 200 || Buffer.byteLength(JSON.stringify(filtered)) > 200 * 1024) throw new Error('La sesión universitaria excede el límite de transferencia.');
  return { cookies: filtered, expiresAt };
}

export function universityLoginUrl(target: LoginTarget): string {
  return connectionLoginUrl(loginConnection(target));
}

/** A UI location is only a candidate: the university must confirm its student identity. */
export function isUniversitySessionPage(value: string | URL, university: BlackboardConnection): boolean {
  try { const url = new URL(value); return url.protocol === 'https:' && url.origin === university.origin; }
  catch { return false; }
}

/** Supports Classic and Ultra; anonymous login cookies never complete capture. */
async function awaitUniversityCookies(context: BrowserContext, page: Page, university: BlackboardConnection, signal: AbortSignal, timeout: number, gotoTimeout = 60_000): Promise<LoginCapture> {
  await page.goto(connectionLoginUrl(university), { waitUntil: 'commit', timeout: gotoTimeout });
  const deadline = Date.now() + timeout;
  let previous = '', nextProbe = 0, nextPolicyProbe = 0;
  do {
    signal.throwIfAborted();
    if (Date.now() >= nextPolicyProbe) {
      nextPolicyProbe = Date.now() + 4_000;
      const current = new URL(page.url());
      if (current.protocol === 'https:' && ['login.microsoftonline.com', 'login.microsoft.com', 'login.live.com'].includes(current.hostname)) {
        const text = await page.locator('body').innerText({ timeout: 1_000 }).catch(() => '');
        if (/\bAADSTS(?:53000|53001|53002|53003)\b/.test(text)) throw new UniversityLoginPolicyError();
      }
    }
    if (isUniversitySessionPage(page.url(), university)) {
      let capture: LoginCapture | undefined;
      try { capture = capturePayload(await context.cookies(), university); } catch { /* SSO is still issuing cookies. */ }
      if (capture) {
        const key = page.url() + JSON.stringify(capture.cookies.filter(cookie => ['BbRouter', 'JSESSIONID'].includes(cookie.name)));
        if (key !== previous || Date.now() >= nextProbe) {
          previous = key; nextProbe = Date.now() + 4_000;
          // Execute in Chrome itself: APIRequestContext can use another network
          // or User-Agent when controlling a remote browser.
          const user = await page.evaluate(async endpoint => {
            if (new URL(endpoint).origin !== location.origin) return null;
            const response = await fetch(endpoint, { credentials: 'same-origin', redirect: 'error',
              cache: 'no-store', signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } });
            if (!response.ok) return null;
            const body = await response.json();
            return { id: body?.id, userAgent: navigator.userAgent };
          }, new URL('/learn/api/public/v1/users/me', university.origin).href).catch(() => null);
          if (typeof user?.id === 'string' && /^_\d+_\d+$/.test(user.id)) {
            const userAgent = user.userAgent;
            return { ...capture, userId: user.id,
              ...(typeof userAgent === 'string' && /^[\x20-\x7e]{1,512}$/.test(userAgent) ? { userAgent } : {}) };
          }
        }
      }
    }
    await page.waitForTimeout(250);
  } while (Date.now() < deadline);
  throw new Error('Blackboard no confirmó una identidad válida en el navegador. La sesión puede haber vencido o requerir una verificación adicional.');
}

async function launchLoginBrowser(): Promise<Browser> {
  const { chromium } = await import('playwright');
  for (const channel of ['chrome', 'msedge']) {
    try { return await chromium.launch({ channel, headless: false }); } catch { /* try bundled Chromium next */ }
  }
  try { return await chromium.launch({ headless: false }); } catch (error) {
    if (!(error instanceof Error) || !/Executable doesn't exist/.test(error.message)) throw new Error('No se pudo abrir el navegador local de login.');
    console.error('Instalando Chromium para el login local de Campus…');
    const cli = path.join(path.dirname(require.resolve('playwright/package.json')), 'cli.js');
    await new Promise<void>((resolve, reject) => {
      const child = execFile(process.execPath, [cli, 'install', 'chromium'], { timeout: 180_000 }, err => err ? reject(new Error('No se pudo instalar Chromium. Ejecuta npx playwright install chromium.')) : resolve());
      child.stdout?.pipe(process.stderr); child.stderr?.pipe(process.stderr);
    });
    return chromium.launch({ headless: false });
  }
}

/** El formulario propio de Blackboard publica en /webapps/login/; se aceptan también las variantes observadas. */
const NATIVE_LOGIN_PATHS = new Set(['/webapps/login/', '/webapps/login', '/']);

/**
 * Captura en memoria el envío del propio alumno en el formulario de Blackboard de su universidad,
 * solo si dio su consentimiento antes de abrir el navegador. Solo mira POST al origen exacto de la
 * universidad y conserva el ÚLTIMO envío con contraseña: tras un error de tipeo, el que entró es el
 * último. Nunca ve nada de otra página. Lo capturado se verifica con /users/me antes de guardarlo.
 */
export class NativeCredentialObserver {
  private value: NativeCredentials | null = null;
  /** Si el login pidió un segundo factor, la renovación sin el alumno no podría completarlo. */
  private secondFactor = false;
  constructor(private readonly origin: string) {}
  attach(context: Pick<BrowserContext, 'on' | 'off'>): () => void {
    context.on('request', this.observe);
    return () => context.off('request', this.observe);
  }
  readonly observe = (request: Pick<Request, 'url' | 'method' | 'headers' | 'postData'>) => {
    let url: URL;
    try { url = new URL(request.url()); } catch { return; }
    if (url.origin !== this.origin || !NATIVE_LOGIN_PATHS.has(url.pathname) || request.method() !== 'POST') return;
    if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers()['content-type'] ?? '')) return;
    const body = request.postData();
    if (!body || Buffer.byteLength(body) > 32768) return;
    const fields = new URLSearchParams(body);
    if ([...fields.keys()].some(name => /^(?:secondaryAuthToken|mfa|otp|verificationCode)/i.test(name))) { this.secondFactor = true; this.erase(); return; }
    // Un paso de verificación (MFA) puede reenviar el formulario sin contraseña: no es un intento nuevo.
    if (!fields.getAll('password').some(value => value.length > 0)) return;
    this.erase();
    if (fields.getAll('user_id').length !== 1 || fields.getAll('password').length !== 1) return;
    const username = fields.get('user_id')!, password = fields.get('password')!;
    if (username.length > 0 && username.length <= 256 && password.length > 0 && password.length <= 4096) this.value = { username, password };
  };
  /** Entrega lo capturado una sola vez y lo olvida; nada si el login pasó por un segundo factor. */
  take(): NativeCredentials | null {
    const value = this.secondFactor ? null : this.value;
    this.value = null;
    return value;
  }
  get sawSecondFactor(): boolean { return this.secondFactor; }
  erase(): void {
    if (this.value) { this.value.username = ''; this.value.password = ''; }
    this.value = null;
  }
}

/** Browser state exists only in this temporary context. Never reads courses,
 * grades or materials and never saves a legacy university session to disk. */
export async function captureLocalLogin(target: LoginTarget, signal: AbortSignal, launch = launchLoginBrowser, observer?: NativeCredentialObserver): Promise<LoginCapture> {
  signal.throwIfAborted();
  const university = loginConnection(target);
  const browser = await launch();
  const onAbort = () => { void browser.close(); };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    signal.throwIfAborted();
    const context = await browser.newContext();
    observer?.attach(context);
    return await awaitUniversityCookies(context, await context.newPage(), university, signal, 180_000);
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    if (error instanceof UniversityLoginPolicyError) throw error;
    throw new Error(`No se completó el login local de ${loginLabel(university)}. Vuelve a ejecutar campus login.`);
  } finally {
    signal.removeEventListener('abort', onAbort);
    await browser.close();
  }
}

// Coherente con la plataforma real: un UA de macOS en Windows/Linux delata automatización a Entra.
const USER_AGENT = {
  darwin: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  win32: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
}[process.platform as string] ?? 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function prepareProfileDir(dir: string): void {
  if (fs.existsSync(dir) && fs.lstatSync(dir).isSymbolicLink()) throw new Error('El perfil del navegador es un enlace simbólico; ejecuta campus logout y vuelve a iniciar sesión.');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
}

export class SilentLoginUnavailable extends Error {
  constructor() { super('El SSO ya no recuerda esta sesión; ejecuta campus login.'); this.name = 'SilentLoginUnavailable'; }
}

/**
 * En headless Microsoft pide elegir cuenta aunque el SSO siga vivo. Se elige solo si hay una única
 * cuenta recordada (con varias no se adivina) y se acepta "Mantener sesión" para que el SSO persista.
 */
function rememberedAccountPicker(page: Page): () => void {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      if (new URL(page.url()).hostname !== 'login.microsoftonline.com') return;
      const accounts = page.locator('#tilesHolder div.table[data-test-id]');
      if (await accounts.count() === 1) await accounts.first().click({ timeout: 3_000 });
      else if (await page.locator('#idBtn_Back').isVisible()) await page.locator('#idSIButton9').click({ timeout: 3_000 });
    } catch { /* la página cambió mientras se miraba; el siguiente intento la revisa */ } finally { busy = false; }
  }, 400);
  return () => clearInterval(timer);
}

/**
 * Login con perfil persistente: las cookies de Microsoft/Google se quedan en este equipo
 * (nunca se envían) y permiten renovar la sesión sin MFA. `headless` solo reutiliza el SSO.
 */
export async function captureWithProfile(target: LoginTarget, signal: AbortSignal, options: {
  headless?: boolean; profileDir?: string; launch?: typeof launchPersistentContextSafe;
} = {}): Promise<LoginCapture> {
  signal.throwIfAborted();
  const headless = options.headless ?? false;
  const university = loginConnection(target);
  const dir = options.profileDir ?? loginProfileDir(university);
  prepareProfileDir(dir);
  const context = await (options.launch ?? launchPersistentContextSafe)(dir, { headless, userAgent: USER_AGENT }, { install: !headless });
  const onAbort = () => { void context.close(); };
  signal.addEventListener('abort', onAbort, { once: true });
  let stopPicker = () => {};
  try {
    // Un abort ocurrido mientras el navegador se lanzaba no dispara onAbort (los eventos no se reproducen).
    signal.throwIfAborted();
    const page = await context.newPage();
    if (headless) stopPicker = rememberedAccountPicker(page);
    return await awaitUniversityCookies(context, page, university, signal, headless ? 25_000 : 180_000, headless ? 25_000 : 60_000);
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    if (error instanceof UniversityLoginPolicyError) throw error;
    if (headless) throw new SilentLoginUnavailable();
    throw new Error(`No se completó el login local de ${university.name}. Vuelve a ejecutar campus login.`);
  } finally {
    stopPicker();
    signal.removeEventListener('abort', onAbort);
    await context.close();
  }
}

async function confirmSessionUpload(native = false): Promise<boolean> {
  if (!process.stdin.isTTY || !process.stderr.isTTY) throw new Error('El login requiere una terminal interactiva o --consent-session-upload.');
  const prompt = createInterface({ input: process.stdin, output: process.stderr });
  const renewal = native
    ? 'Tu universidad no usa SSO: este equipo no guarda la sesión del navegador. Mientras uses Campus al menos una vez cada 30 días, el relay consultará tu Blackboard cada hora para intentar mantener la sesión activa; si aun así vence, vuelve a ejecutar campus login. campus logout no detiene esa renovación: para cortarla usa campus tools call campus_revoke_persistent_access.'
    : 'Mientras uses el MCP se renovará sola, reenviando solo cookies de tu universidad con el acceso que queda guardado en este equipo, hasta 30 días o hasta campus logout.';
  try { return /^(s|si|sí|y|yes)$/i.test((await prompt.question(`¿Autorizas enviar tu sesión universitaria al relay para consultar tu campus? ${renewal} [s/N] `)).trim()); }
  finally { prompt.close(); }
}

async function confirmCredentialStorage(label: string): Promise<boolean> {
  if (!process.stdin.isTTY || !process.stderr.isTTY) return false;
  const prompt = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return /^(s|si|sí|y|yes)$/i.test((await prompt.question(`${label} no usa SSO y su sesión vence en pocas horas. ¿Guardar tu usuario y contraseña de Blackboard en el llavero de esta PC para que Campus vuelva a iniciar sesión por ti cuando venza? No salen de este equipo, se borran con campus logout y vencen a los 30 días. [s/N] `)).trim());
  } finally { prompt.close(); }
}

/** El alumno de esas cookies según su propio Blackboard; sin respuesta válida no se guarda nada. */
async function blackboardUserId(connection: BlackboardConnection, cookies: LoginCapture['cookies'], userAgent?: string): Promise<string | undefined> {
  const client = createClient({ universityId: connection.id, ...storedConnection(connection), cookies, xsrfToken: '',
    expiresAt: Date.now() + 60_000, ...(userAgent ? { userAgent } : {}) });
  const response = await client.get('/learn/api/public/v1/users/me', { maxRedirects: 0, timeout: 15_000 }).catch(() => undefined);
  const user = response?.status === 200 ? response.data : undefined;
  return typeof user?.id === 'string' && user.id ? user.id : undefined;
}

/**
 * Lo que el alumno ve cuando el relay rechaza la sesión. Los rechazos que se resuelven con un paso
 * suyo se explican en español; el resto lleva el motivo del relay, limpio de caracteres de control.
 */
export async function relayRejection(response: Pick<Response, 'status' | 'json'>): Promise<string> {
  const body = await response.json().catch(() => null) as { error?: unknown } | null;
  const reason = typeof body?.error === 'string' ? body.error.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, 200) : '';
  if (/different university student/i.test(reason)) {
    return 'Tu cuenta de Campus ya está conectada con otro alumno de la universidad. Desconéctalo en campuscli.com o reconecta desde la web antes de entrar con otro alumno. No se guardó una autorización nueva.';
  }
  if (/previous university/i.test(reason)) {
    return 'Tu cuenta de Campus está conectada a otra universidad. Desconéctala en campuscli.com antes de cambiarla. No se guardó una autorización nueva.';
  }
  if (/could not verify the university session|session_not_reusable/i.test(reason)) {
    return 'Blackboard no permitió verificar la sesión desde Campus. Puede haber vencido o requerir la misma red, navegador o dispositivo. Vuelve a iniciar sesión una vez; si continúa, comparte este diagnóstico con soporte. Tu conexión anterior sigue protegida.';
  }
  return `El relay no aceptó la sesión universitaria (${response.status}${reason ? `: ${reason}` : ''}). No se guardó una autorización nueva.`;
}

export async function loginLocally(options: {
  universityId?: string; consent?: boolean; url?: URL; store?: RelayCredentialStore;
  openBrowser?: (url: URL) => Promise<void>; capture?: (target: LoginTarget, signal: AbortSignal) => Promise<LoginCapture>; confirm?: () => Promise<boolean>;
  localExecution?: boolean; saveLocal?: (capture: VerifiedLocalCapture) => void;
  /** Guardar credenciales de una universidad sin SSO: true/false de los flags; sin definir, se pregunta. */
  saveCredentials?: boolean; confirmCredentials?: (label: string) => Promise<boolean>;
  verifyUser?: (connection: BlackboardConnection, cookies: LoginCapture['cookies'], userAgent?: string) => Promise<string | undefined>;
} = {}): Promise<void> {
  const url = options.url ?? relayUrl();
  if (options.universityId) assertUniversityCode(options.universityId);
  const request = relayFetch(url, undefined, 20_000);
  let uploaded: SessionUpload | undefined;
  let uploadedConnection: BlackboardConnection | undefined;
  let localCapture: VerifiedLocalCapture | undefined;
  let pendingCredentials: { connection: BlackboardConnection; accountId: string; cookies: LoginCapture['cookies']; userAgent?: string; observer?: NativeCredentialObserver } | undefined;
  // Fail before asking the student to log in if their relay lacks this contract.
  const capabilities = await request(new URL('/v1/cli/login', url));
  if (!capabilities.ok) throw new Error('Este relay todavía no admite el login local de Campus 3.0.0.');
  const supported = await capabilities.json();
  if (supported.localLogin !== true || !Array.isArray(supported.universities)) throw new Error('El relay no anunció un contrato válido de login local.');
  // Una que agregó un alumno no está en la lista: si el relay permite buscar por código, se busca.
  const lookup = supported.universityLookup === true;
  const offered = (code: string) => supported.universities.includes(code) || (lookup && !isBuiltInUniversity(code));
  if (options.universityId && !offered(options.universityId)) throw new Error('Esta universidad todavía no admite login local en el relay configurado.');
  // Una universidad del catálogo se valida antes de pedir consentimiento o abrir un navegador.
  const requested = options.universityId ? await resolveLoginConnection(options.universityId, url, request, undefined, lookup) : undefined;
  console.error('Campus enviará al relay solo las cookies de tu campus universitario para comprobar la sesión y guardarla cifrada. La contraseña y las cookies de Microsoft/Google no se transfieren.');
  const nativeRequested = requested?.loginKind === 'native';
  if (options.consent !== true && !await (options.confirm ?? (() => confirmSessionUpload(nativeRequested)))()) throw new Error('Login cancelado: no se autorizó transferir la sesión.');
  await loginToRelay({ url, store: options.store, openBrowser: options.openBrowser, scope: 'campus.identity',
    finalize: async (tokens: OAuthTokens, signal) => {
      const fetcher = relayFetch(url, signal, 30_000);
      const headers = { authorization: `Bearer ${tokens.access_token}`, 'content-type': 'application/json' };
      const profile = await fetcher(new URL('/v1/account', url), { headers });
      if (!profile.ok) throw new Error('El relay no pudo verificar la cuenta Campus.');
      const { account } = await profile.json();
      if (typeof account?.id !== 'string' || !account.id) throw new Error('Campus no devolvió una cuenta válida.');
      const accountUniversity: unknown = options.universityId ?? account?.universityId ?? 'upc-pe';
      if (typeof accountUniversity !== 'string') throw new Error(UNSUPPORTED);
      const code = assertUniversityCode(accountUniversity);
      if (!offered(code)) throw new Error('Esta universidad todavía no admite login local en el relay configurado.');
      const university = requested ?? await resolveLoginConnection(code, url, fetcher, undefined, lookup);
      const universityId = university.id;
      // Una universidad del catálogo muestra el host: el nombre lo publica el relay, el host es lo que se abre.
      console.error(`Completa el login de ${loginLabel(university)} y su MFA en el navegador local.`);
      // Sin SSO, el modo local puede volver a iniciar sesión por el alumno con credenciales que él
      // autorizó guardar en el llavero de su PC. Se pregunta antes de abrir el navegador.
      const native = isNativeLogin(university);
      const storeCredentials = options.localExecution === true && native && options.saveCredentials !== false
        && await nativeCredentialStorageAvailable()
        && (options.saveCredentials === true || await (options.confirmCredentials ?? confirmCredentialStorage)(loginLabel(university)));
      const observer = storeCredentials ? new NativeCredentialObserver(new URL(university.origin).origin) : undefined;
      // Sin SSO el perfil persistente no renovaría nada y solo dejaría en disco una sesión viva de Blackboard.
      const captured = await (options.capture ?? (native ? (target: LoginTarget, abort: AbortSignal) => captureLocalLogin(target, abort, launchLoginBrowser, observer) : captureWithProfile))(loginTarget(university), signal);
      signal.throwIfAborted();
      const payload = { ...capturePayload(captured.cookies, university),
        ...(captured.userId ? { userId: captured.userId } : {}), ...(captured.userAgent ? { userAgent: captured.userAgent } : {}) };
      const response = await fetcher(new URL('/v1/cli/login', url), { method: 'POST', headers,
        body: JSON.stringify({ universityId, consent: true, cookies: payload.cookies, expiresAt: Math.min(payload.expiresAt, captured.expiresAt),
          ...(payload.userAgent ? { userAgent: payload.userAgent } : {}) }),
      });
      if (!response.ok) throw new Error(await relayRejection(response));
      const result = await response.json();
      uploaded = { universityId, connection: storedConnection(university), expiresAt: Math.min(payload.expiresAt, captured.expiresAt), authorizedAt: Date.now(), ...(options.localExecution ? { localExecution: true, accountId: account.id } : {}) };
      uploadedConnection = university;
      if (options.localExecution) localCapture = { ...payload, expiresAt: uploaded.expiresAt, universityId, connection: storedConnection(university), accountId: account.id, relay: url.href };
      if (options.localExecution) pendingCredentials = { connection: university, accountId: account.id, cookies: payload.cookies, userAgent: payload.userAgent, observer };
      const upgraded = OAuthTokensSchema.parse(result.tokens);
      if (upgraded.scope?.split(/\s+/).includes('campus.read') !== true) throw new Error('El relay no habilitó el acceso MCP de esta cuenta.');
      return { ...upgraded, issuer: tokens.issuer };
    },
  });
  // El consentimiento dado aquí es lo que permite renovar después solo cookies de la universidad.
  const store = options.store ?? new RelayCredentialStore(url);
  const saved = store.load();
  // Sin SSO este equipo no tiene nada que reproducir: la sesión nativa la renueva el relay, así que no se inscribe aquí.
  if (saved && uploaded && uploadedConnection && (options.localExecution || !isNativeLogin(uploadedConnection))) store.save({ ...saved, sessionUpload: uploaded });
  if (localCapture) (options.saveLocal ?? saveVerifiedLocalCapture)(localCapture);
  if (pendingCredentials) await settleNativeCredentials(pendingCredentials, url, options.verifyUser ?? blackboardUserId);
}

/**
 * Guarda lo capturado solo si el propio Blackboard confirma al alumno con esas cookies, y borra del
 * llavero todo lo demás (otra cuenta, otra universidad, un login anterior sin consentimiento).
 * Nunca hace fallar el login.
 */
async function settleNativeCredentials(pending: { connection: BlackboardConnection; accountId: string; cookies: LoginCapture['cookies']; userAgent?: string; observer?: NativeCredentialObserver },
  url: URL, verifyUser: (connection: BlackboardConnection, cookies: LoginCapture['cookies'], userAgent?: string) => Promise<string | undefined>): Promise<void> {
  const key = { relay: url.href, accountId: pending.accountId, universityId: pending.connection.id };
  const credentials = pending.observer?.take() ?? null;
  let saved = false;
  try {
    const userId = credentials ? await verifyUser(pending.connection, pending.cookies, pending.userAgent).catch(() => undefined) : undefined;
    saved = Boolean(credentials && userId
      && await saveNativeCredentials(key, { ...credentials, userId, origin: new URL(pending.connection.origin).origin }));
  } finally {
    if (credentials) { credentials.username = ''; credentials.password = ''; }
  }
  const swept = await sweepNativeCredentials(saved ? key : undefined);
  if (pending.observer) {
    console.error(saved
      ? 'Usuario y contraseña guardados en el llavero de esta PC: Campus volverá a iniciar sesión por ti cuando venza.'
      : pending.observer.sawSecondFactor
        ? 'Tu universidad pidió un segundo factor: no se guardaron credenciales. Cuando venza la sesión, vuelve a ejecutar campus login.'
        : 'No se guardaron credenciales: cuando venza la sesión, vuelve a ejecutar campus login.');
  }
  if (!swept) console.error('No se pudo revisar el llavero de esta PC: puede quedar una contraseña de Campus guardada. Revisa las entradas «campus-cli-native-login».');
}
