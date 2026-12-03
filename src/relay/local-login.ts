import { saveVerifiedLocalCapture, type VerifiedLocalCapture } from './local-session.js';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import type { Browser, BrowserContext, Page } from 'playwright';
import { OAuthTokensSchema, type OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { loginToRelay, RelayCredentialStore, type SessionUpload } from './auth.js';
import { relayFetch, relayUrl } from './config.js';
import { launchPersistentContextSafe } from '../browser-install.js';
import {
  BLACKBOARD_UNIVERSITIES, acceptsCookieDomain, connectionLoginUrl, isBuiltInUniversity, isUniversityCode, parseCatalogUniversity,
  storedConnection, type BlackboardConnection, type BlackboardUniversityId,
} from '../providers/blackboard/universities.js';

// Respaldo incluido: la misma lista de universities.ts. Una universidad que no está aquí
// llega del catálogo del relay y se valida antes de abrir su login.
export const LOGIN_UNIVERSITIES = BLACKBOARD_UNIVERSITIES;
export type LoginUniversity = BlackboardUniversityId;
/** Un código de la lista incluida o una conexión ya validada (por ejemplo, del catálogo). */
export type LoginTarget = LoginUniversity | BlackboardConnection;
export type LoginCapture = { cookies: Awaited<ReturnType<BrowserContext['cookies']>>; expiresAt: number };

const UNSUPPORTED = 'Universidad no admitida: usa el código de tu universidad, por ejemplo upc-pe, upn-pe, palermo-ar, ulima-pe o ucv-pe.';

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
 */
export async function resolveLoginConnection(code: string, url: URL, request: (input: URL) => Promise<Response>): Promise<BlackboardConnection> {
  if (isBuiltInUniversity(code)) return BLACKBOARD_UNIVERSITIES[code];
  assertUniversityCode(code);
  const response = await request(new URL('/v1/universities', url));
  if (!response.ok) throw new Error('No se pudo leer el catálogo de universidades del relay.');
  const body = await response.json().catch(() => undefined);
  const entry = Array.isArray(body?.universities) ? body.universities.find((item: unknown) => (item as { code?: unknown })?.code === code) : undefined;
  if (!entry) throw new Error('Esta universidad todavía no admite login local en el relay configurado.');
  let connection: ReturnType<typeof parseCatalogUniversity>;
  try { connection = parseCatalogUniversity(entry); } catch {
    throw new Error('El relay publicó una conexión no válida para esta universidad; no se abrirá su login.');
  }
  if (!connection.local) throw new Error('Esta universidad todavía no admite login local en el relay configurado.');
  return connection;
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

/** Espera a Ultra y devuelve solo las cookies de la universidad; reintenta 5 s por si tardan. */
async function awaitUniversityCookies(context: BrowserContext, page: Page, university: BlackboardConnection, signal: AbortSignal, timeout: number, gotoTimeout = 60_000): Promise<LoginCapture> {
  await page.goto(connectionLoginUrl(university), { waitUntil: 'commit', timeout: gotoTimeout });
  await page.waitForURL(url => url.origin === university.origin && /^\/ultra(?:\/|$)/.test(url.pathname), { timeout, waitUntil: 'commit' });
  const deadline = Date.now() + 5_000;
  do {
    signal.throwIfAborted();
    try { return capturePayload(await context.cookies(), university); } catch (error) {
      if (Date.now() >= deadline) throw error;
    }
    await page.waitForTimeout(100);
  } while (true);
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

/** Browser state exists only in this temporary context. Never reads courses,
 * grades or materials and never saves a legacy university session to disk. */
export async function captureLocalLogin(target: LoginTarget, signal: AbortSignal, launch = launchLoginBrowser): Promise<LoginCapture> {
  signal.throwIfAborted();
  const university = loginConnection(target);
  const browser = await launch();
  const onAbort = () => { void browser.close(); };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    signal.throwIfAborted();
    const context = await browser.newContext();
    return await awaitUniversityCookies(context, await context.newPage(), university, signal, 180_000);
  } catch {
    if (signal.aborted) throw signal.reason;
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

/** UPC conserva `browser-profile` para aprovechar el SSO que ya existe; el resto usa un perfil propio. */
export function loginProfileDir(target: string | BlackboardConnection, root = path.join(os.homedir(), '.blackboard-cli')): string {
  const id = typeof target === 'string' ? target : target.id;
  // El código entra en una ruta: solo la forma validada del catálogo.
  if (!isUniversityCode(id)) throw new Error(UNSUPPORTED);
  return path.join(root, id === 'upc-pe' ? 'browser-profile' : `browser-profile-${id}`);
}

function prepareProfileDir(dir: string): void {
  if (fs.existsSync(dir) && fs.lstatSync(dir).isSymbolicLink()) throw new Error('El perfil del navegador es un enlace simbólico; ejecuta campus logout y vuelve a iniciar sesión.');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
}

/** Borra los perfiles locales (cookies de Microsoft incluidas). Lo usa `campus logout`. */
export function clearLoginProfiles(root = path.join(os.homedir(), '.blackboard-cli')): void {
  for (const id of Object.keys(LOGIN_UNIVERSITIES)) fs.rmSync(loginProfileDir(id, root), { recursive: true, force: true });
  // También los perfiles de universidades que llegaron por el catálogo del relay.
  let entries: string[] = [];
  try { entries = fs.readdirSync(root); } catch { return; }
  for (const entry of entries) {
    const code = entry.startsWith('browser-profile-') ? entry.slice('browser-profile-'.length) : undefined;
    if (code && isUniversityCode(code)) fs.rmSync(path.join(root, entry), { recursive: true, force: true });
  }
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
  } catch {
    if (signal.aborted) throw signal.reason;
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

export async function loginLocally(options: {
  universityId?: string; consent?: boolean; url?: URL; store?: RelayCredentialStore;
  openBrowser?: (url: URL) => Promise<void>; capture?: (target: LoginTarget, signal: AbortSignal) => Promise<LoginCapture>; confirm?: () => Promise<boolean>;
  localExecution?: boolean; saveLocal?: (capture: VerifiedLocalCapture) => void;
} = {}): Promise<void> {
  const url = options.url ?? relayUrl();
  if (options.universityId) assertUniversityCode(options.universityId);
  const request = relayFetch(url, undefined, 20_000);
  let uploaded: SessionUpload | undefined;
  let uploadedConnection: BlackboardConnection | undefined;
  let localCapture: VerifiedLocalCapture | undefined;
  // Fail before asking the student to log in if their relay lacks this contract.
  const capabilities = await request(new URL('/v1/cli/login', url));
  if (!capabilities.ok) throw new Error('Este relay todavía no admite el login local de Campus 3.0.0.');
  const supported = await capabilities.json();
  if (supported.localLogin !== true || !Array.isArray(supported.universities)) throw new Error('El relay no anunció un contrato válido de login local.');
  if (options.universityId && !supported.universities.includes(options.universityId)) throw new Error('Esta universidad todavía no admite login local en el relay configurado.');
  // Una universidad del catálogo se valida antes de pedir consentimiento o abrir un navegador.
  const requested = options.universityId ? await resolveLoginConnection(options.universityId, url, request) : undefined;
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
      if (!supported.universities.includes(code)) throw new Error('Esta universidad todavía no admite login local en el relay configurado.');
      const university = requested ?? await resolveLoginConnection(code, url, fetcher);
      const universityId = university.id;
      // Una universidad del catálogo muestra el host: el nombre lo publica el relay, el host es lo que se abre.
      console.error(`Completa el login de ${loginLabel(university)} y su MFA en el navegador local.`);
      // Sin SSO el perfil persistente no renovaría nada y solo dejaría en disco una sesión viva de Blackboard.
      const captured = await (options.capture ?? (isNativeLogin(university) ? captureLocalLogin : captureWithProfile))(loginTarget(university), signal);
      signal.throwIfAborted();
      const payload = capturePayload(captured.cookies, university);
      const response = await fetcher(new URL('/v1/cli/login', url), { method: 'POST', headers,
        body: JSON.stringify({ universityId, consent: true, cookies: payload.cookies, expiresAt: Math.min(payload.expiresAt, captured.expiresAt) }),
      });
      if (!response.ok) throw new Error(`El relay no aceptó la sesión universitaria (${response.status}). No se guardó una autorización nueva.`);
      const result = await response.json();
      uploaded = { universityId, connection: storedConnection(university), expiresAt: Math.min(payload.expiresAt, captured.expiresAt), authorizedAt: Date.now(), ...(options.localExecution ? { localExecution: true, accountId: account.id } : {}) };
      uploadedConnection = university;
      if (options.localExecution) localCapture = { ...payload, expiresAt: uploaded.expiresAt, universityId, connection: storedConnection(university), accountId: account.id, relay: url.href };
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
}
