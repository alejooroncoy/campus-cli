/**
 * Universidades Blackboard. La lista de este archivo es el respaldo incluido en el paquete;
 * una universidad nueva llega desde el catálogo del relay (`GET /v1/universities`) y queda
 * guardada en la sesión. Con el origen se decide qué página de login se abre y a qué host van
 * las cookies del alumno, así que todo lo que no venga de esta lista pasa por las mismas reglas
 * que el relay aplica a su tabla (`university-catalog.ts` en campus-cli-internal).
 */

export type BlackboardLoginKind = 'saml' | 'native' | 'browser' | 'palermo_sso';
const LOGIN_KINDS: ReadonlySet<string> = new Set<BlackboardLoginKind>(['saml', 'native', 'browser', 'palermo_sso']);

export type BlackboardConnection = {
  readonly id: string;
  readonly name: string;
  /** Origen https desnudo del tenant de Blackboard. */
  readonly origin: string;
  readonly loginKind: BlackboardLoginKind;
  /** Proveedor SAML de Blackboard; obligatorio salvo con login nativo. */
  readonly samlApId?: string;
  /** Dominios exactos de cookie que admite la conexión. */
  readonly sessionCookieDomains: readonly string[];
  /**
   * Solo las universidades incluidas en el paquete. Conservan su regla histórica de cookies
   * (aceptan dominios padre del host); las del catálogo solo aceptan `sessionCookieDomains`.
   */
  readonly builtIn: boolean;
};

/** Lo que una sesión guarda de su conexión para no depender de la lista incluida. */
export type StoredBlackboardConnection = {
  origin: string;
  loginKind: BlackboardLoginKind;
  samlApId?: string;
};

/**
 * Dominios propios verificados a mano, con los otros dominios exactos cuyas cookies acepta.
 * Solo hace falta estar aquí para aceptar cookies de dominios padre; un dominio propio que llega
 * por el catálogo acepta solo las cookies de su host exacto. Los tenants *.blackboard.com no necesitan estar aquí.
 */
const VERIFIED_CUSTOM_ORIGINS: Readonly<Record<string, readonly string[]>> = {
  'aulavirtual.upc.edu.pe': ['upc.edu.pe', 'upc.blackboard.com'],
};

const BLACKBOARD_TENANT = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.blackboard\.com$/;
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
// Dominios de primer nivel que nunca son un aula virtual pública: red local, pruebas o reservados.
// Solo mira el nombre: un nombre público que resuelve a una IP privada no se detecta aquí.
const RESERVED_SUFFIXES = new Set(['localhost', 'local', 'localdomain', 'internal', 'test', 'example', 'invalid', 'onion', 'home', 'lan', 'corp', 'arpa', 'alt']);

/** Tenant alojado por Blackboard (`*.blackboard.com`). */
export function isBlackboardTenantHost(host: string): boolean {
  return BLACKBOARD_TENANT.test(host);
}

/**
 * Dominio propio de una universidad (`learn.universidad.edu`): nombre DNS con al menos un punto y
 * un dominio de primer nivel alfabético y no reservado. Nunca una IP. Tampoco un nombre que imite
 * a un tenant (`upn.blackboard.com.pe`) o a una universidad incluida (`aulavirtual.upc.edu.pe.co`):
 * el alumno confirma el host antes de abrirlo, y uno parecido pasaría por el verdadero.
 * Sus cookies se aceptan solo del host exacto, igual que un tenant de *.blackboard.com.
 */
export function isPublicCustomHost(host: string): boolean {
  if (host.length > 253 || host === 'blackboard.com' || `.${host}.`.includes('.blackboard.com.')) return false;
  const known = [...Object.keys(VERIFIED_CUSTOM_ORIGINS), ...Object.values(BLACKBOARD_UNIVERSITIES).map(university => new URL(university.origin).hostname)];
  if (known.some(knownHost => host.startsWith(`${knownHost}.`))) return false;
  const labels = host.split('.');
  if (labels.length < 2 || !labels.every(label => DNS_LABEL.test(label))) return false;
  // Punycode (`xn--`) permite homógrafos, y un nombre que lleve «blackboard» o la sigla de una universidad
  // incluida (`aulavirtual-upc.edu.pe`) está hecho para parecerse a ella. Sin esa lista negra de prefijos no basta.
  if (!known.includes(host)) {
    const brands = new Set([
      ...Object.values(BLACKBOARD_UNIVERSITIES).map(university => new URL(university.origin).hostname).filter(isBlackboardTenantHost).map(tenant => tenant.split('.')[0]),
      ...Object.keys(VERIFIED_CUSTOM_ORIGINS).map(customHost => customHost.split('.')[1]),
    ]);
    // `blackboard.<institution>` is a normal university service name. The
    // embedded vendor-domain and pinned-host checks above still reject lookalikes.
    if (labels.some(label => label.startsWith('xn--') || (label.includes('blackboard') && label !== 'blackboard') || label.split('-').some(token => brands.has(token)))) return false;
  }
  const tld = labels[labels.length - 1];
  return /^[a-z]{2,63}$/.test(tld) && !RESERVED_SUFFIXES.has(tld);
}
const CODE = /^[a-z0-9]{2,32}-[a-z]{2}$/;
const SAML_AP_ID = /^_[0-9]+_[0-9]+$/;

function builtIn(id: string, name: string, origin: string, loginKind: BlackboardLoginKind, samlApId?: string): BlackboardConnection {
  const host = new URL(origin).hostname;
  return Object.freeze({
    id, name, origin, loginKind, ...(samlApId ? { samlApId } : {}),
    sessionCookieDomains: Object.freeze([host, ...(VERIFIED_CUSTOM_ORIGINS[host] ?? [])]),
    builtIn: true,
  });
}

export const BLACKBOARD_UNIVERSITIES = Object.freeze({
  'upc-pe': builtIn('upc-pe', 'UPC', 'https://aulavirtual.upc.edu.pe', 'saml', '_4893_1'),
  'upn-pe': builtIn('upn-pe', 'UPN', 'https://upn.blackboard.com', 'saml', '_111_1'),
  'palermo-ar': builtIn('palermo-ar', 'Universidad de Palermo', 'https://palermo.blackboard.com', 'palermo_sso', '_2352_1'),
  // Login propio de Blackboard (usuario y contraseña en el formulario de Learn), sin SSO.
  'ulima-pe': builtIn('ulima-pe', 'Universidad de Lima', 'https://ulima.blackboard.com', 'native'),
  'ucv-pe': builtIn('ucv-pe', 'Universidad César Vallejo', 'https://ucv.blackboard.com', 'native'),
});

export type BlackboardUniversityId = keyof typeof BLACKBOARD_UNIVERSITIES;

export function isBuiltInUniversity(id: string): id is BlackboardUniversityId {
  return Object.hasOwn(BLACKBOARD_UNIVERSITIES, id);
}

/** Legacy sessions belong to UPC. Unknown universities must never fall back. */
export function blackboardUniversity(id: string = 'upc-pe'): BlackboardConnection {
  if (!isBuiltInUniversity(id)) throw new Error(`Unsupported Blackboard university: ${id}`);
  return BLACKBOARD_UNIVERSITIES[id];
}

/** Código con la forma del catálogo (`nueva-pe`); no dice que la universidad exista. */
export function isUniversityCode(value: unknown): value is string {
  return typeof value === 'string' && CODE.test(value);
}

export class UniversityRejected extends Error {
  constructor(readonly code: string, readonly reason: string) {
    super(`Blackboard university ${code} rejected: ${reason}`);
    this.name = 'UniversityRejected';
  }
}

/**
 * Valida una conexión que no viene de la lista incluida. Mismas reglas que el relay:
 * origen https desnudo en *.blackboard.com, en un dominio propio verificado o en un dominio
 * público de la universidad; cookies solo del host del tenant (más los dominios exactos de un
 * dominio propio verificado), login conocido y apId si no es nativo.
 */
function validatedConnection(input: {
  code: unknown; name: string; origin: unknown; loginKind: unknown; samlApId: unknown; cookieDomains?: unknown;
}): BlackboardConnection {
  const code = isUniversityCode(input.code) ? input.code : undefined;
  const reject = (reason: string): never => { throw new UniversityRejected(code ?? String(input.code ?? '?'), reason); };
  if (!code) reject('invalid code');

  let url: URL | undefined;
  try { url = new URL(String(input.origin)); } catch { reject('origin is not a URL'); }
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port
    || url.pathname !== '/' || url.search || url.hash || url.origin !== input.origin) {
    reject('origin must be a bare https origin');
  }
  const host = url!.hostname;
  const customParents = Object.hasOwn(VERIFIED_CUSTOM_ORIGINS, host) ? VERIFIED_CUSTOM_ORIGINS[host] : undefined;
  // Un dominio propio que no está en la lista verificada entra solo con cookies de su host exacto.
  // Antes de abrir su login local, el alumno confirma el host y se comprueba que responda como Learn.
  if (!customParents && !BLACKBOARD_TENANT.test(host) && !isPublicCustomHost(host)) {
    reject('origin is not a *.blackboard.com tenant or a public university domain');
  }

  const loginKind = typeof input.loginKind === 'string' && LOGIN_KINDS.has(input.loginKind)
    ? input.loginKind as BlackboardLoginKind : reject('unknown login kind');
  const samlApId = input.samlApId === null || input.samlApId === undefined ? undefined
    : typeof input.samlApId === 'string' && SAML_AP_ID.test(input.samlApId) ? input.samlApId : reject('invalid samlApId');
  if ((loginKind === 'saml' || loginKind === 'palermo_sso') && !samlApId) reject(`${loginKind} requires samlApId`);

  if (loginKind === 'browser' && samlApId) reject(`${loginKind} cannot carry samlApId`);

  // Sin lista explícita (una sesión guardada) solo se acepta el host: nunca más de lo que el catálogo pudo publicar.
  const domains = input.cookieDomains === undefined ? [host]
    : Array.isArray(input.cookieDomains) ? input.cookieDomains : reject('sessionCookieDomains must be a list');
  if (!domains.length || domains.length > 8) reject('sessionCookieDomains must hold 1 to 8 domains');
  if (!domains.includes(host)) reject('sessionCookieDomains must include the origin host');
  for (const domain of domains) {
    // Un tenant de *.blackboard.com comparte el dominio padre con otras universidades:
    // solo un dominio propio verificado suma dominios, y solo los listados para él.
    const allowed = domain === host || (customParents !== undefined && typeof domain === 'string' && customParents.includes(domain));
    if (!allowed) reject(`cookie domain ${String(domain)} is not allowed for ${host}`);
  }
  if (new Set(domains).size !== domains.length) reject('duplicate cookie domain');

  const origin = url!.origin;
  // Una incluida queda fijada a su conexión (el relay hace lo mismo): con su código no puede
  // llegar otro tenant, que heredaría su perfil de SSO y su nombre.
  if (isBuiltInUniversity(code!)) {
    if (sameStoredConnection(BLACKBOARD_UNIVERSITIES[code], { origin, loginKind, samlApId })
      && sameDomains(BLACKBOARD_UNIVERSITIES[code].sessionCookieDomains, domains as string[])) {
      return BLACKBOARD_UNIVERSITIES[code];
    }
    reject('connection differs from the built-in university');
  }
  return Object.freeze({
    id: code!, name: input.name, origin, loginKind, ...(samlApId ? { samlApId } : {}),
    sessionCookieDomains: Object.freeze([...domains as string[]]), builtIn: false,
  });
}

function sameStoredConnection(a: StoredBlackboardConnection, b: StoredBlackboardConnection): boolean {
  return a.origin === b.origin && a.loginKind === b.loginKind && a.samlApId === b.samlApId;
}

function sameDomains(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every(domain => b.includes(domain));
}

function displayText(value: unknown, max: number): string | undefined {
  // Sin caracteres de control ni de formato (bidi): estos nombres llegan a la terminal.
  return typeof value === 'string' && value.trim() === value && value.length >= 1 && [...value].length <= max
    && !/[\p{Cc}\p{Cf}]/u.test(value) ? value : undefined;
}

/** Una universidad tal como la publica `GET /v1/universities` del relay. */
export type CatalogUniversity = {
  code: string;
  shortName: string;
  displayName: string;
  country: string;
  provider: string;
  origin: string;
  login: { kind: string; samlApId?: string };
  sessionCookieDomains: string[];
  local: boolean;
  hosted: boolean;
};

/**
 * Convierte una universidad del catálogo del relay en una conexión usable, o lanza
 * UniversityRejected con el motivo. Nada de lo que falle se usa.
 */
export function parseCatalogUniversity(value: unknown): BlackboardConnection & { local: boolean; hosted: boolean } {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof CatalogUniversity, unknown>>;
  const code = isUniversityCode(raw.code) ? raw.code : String(raw.code ?? '?');
  const reject = (reason: string): never => { throw new UniversityRejected(code, reason); };
  displayText(raw.shortName, 40) ?? reject('invalid shortName');
  const displayName = displayText(raw.displayName, 120) ?? reject('invalid displayName');
  if (typeof raw.country !== 'string' || !/^[A-Z]{2}$/.test(raw.country)) reject('invalid country');
  if (raw.provider !== 'blackboard') reject('unsupported provider');
  const login = (raw.login && typeof raw.login === 'object' ? raw.login : reject('invalid login')) as Record<string, unknown>;
  if (typeof raw.local !== 'boolean' || typeof raw.hosted !== 'boolean') reject('enabled flags must be booleans');
  const connection = validatedConnection({
    code: raw.code, name: displayName, origin: raw.origin, loginKind: login.kind, samlApId: login.samlApId,
    cookieDomains: raw.sessionCookieDomains,
  });
  return { ...connection, local: raw.local as boolean, hosted: raw.hosted as boolean };
}

/** Lo que se guarda en la sesión (y en el consentimiento de renovación) de una conexión. */
export function storedConnection(connection: BlackboardConnection): StoredBlackboardConnection {
  return { origin: connection.origin, loginKind: connection.loginKind, ...(connection.samlApId ? { samlApId: connection.samlApId } : {}) };
}

/**
 * La conexión de una sesión guardada. Una sesión con origen se valida con las reglas del
 * catálogo; una vieja sin origen se resuelve por su código, y una sin código es de UPC.
 */
export function sessionConnection(session: {
  universityId?: string; origin?: unknown; loginKind?: unknown; samlApId?: unknown;
}): BlackboardConnection {
  // Una incluida (o una sesión sin código, que es de UPC) usa siempre la conexión del paquete:
  // lo guardado no puede cambiarla ni congelar una versión vieja si el paquete la corrige.
  if (session.universityId === undefined || isBuiltInUniversity(session.universityId)
    || (session.origin === undefined && session.loginKind === undefined && session.samlApId === undefined)) {
    if (session.universityId === undefined && session.origin !== undefined) {
      throw new UniversityRejected('?', 'a stored connection needs its university code');
    }
    return blackboardUniversity(session.universityId);
  }
  return validatedConnection({
    code: session.universityId, name: String(session.origin), origin: session.origin,
    loginKind: session.loginKind, samlApId: session.samlApId,
  });
}

/** Una conexión ya resuelta, o un código de la lista incluida (sin código: UPC). */
export type BlackboardTarget = string | BlackboardConnection | undefined;

export function resolveBlackboardTarget(target: BlackboardTarget): BlackboardConnection {
  return typeof target === 'object' && target !== null ? target : blackboardUniversity(target);
}

/**
 * ¿Pertenece a esta conexión una cookie de este dominio?
 * - Catálogo: solo los dominios exactos de `sessionCookieDomains`.
 * - Incluidas, regla `stored` (sesión guardada y cliente): el host y cualquier dominio padre.
 * - Incluidas, regla `upload` (lo que se envía al relay): el host y, salvo login nativo, dominios padre con punto.
 */
export function acceptsCookieDomain(connection: BlackboardConnection, cookieDomain: string, rule: 'stored' | 'upload' = 'stored'): boolean {
  const domain = cookieDomain.replace(/^\./, '').toLowerCase();
  if (!connection.builtIn) return connection.sessionCookieDomains.includes(domain);
  const host = new URL(connection.origin).hostname;
  if (domain === host) return true;
  if (rule === 'upload') {
    // Un tenant de *.blackboard.com sin SSO no envía cookies del dominio padre compartido.
    return connection.loginKind !== 'native' && domain.includes('.') && host.endsWith(`.${domain}`);
  }
  return host.endsWith(`.${domain}`);
}

export function connectionLoginUrl(connection: BlackboardConnection): string {
  if (connection.loginKind === 'native' || connection.loginKind === 'browser') return new URL('/webapps/login/', connection.origin).href;
  const { origin, samlApId } = connection;
  return `${origin}/auth-saml/saml/login?apId=${samlApId}&redirectUrl=${encodeURIComponent(`${origin}/ultra`)}`;
}

export function blackboardLoginUrl(target?: BlackboardTarget): string {
  return connectionLoginUrl(resolveBlackboardTarget(target));
}
