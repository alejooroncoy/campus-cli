import type { MoodleCookie, MoodleConnection } from '../providers/moodle/connection.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { auth, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { OAuthClientInformationSchema, OAuthTokensSchema, type OAuthClientInformationMixed, type OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { relayUrl, relayFetch } from './config.js';
import type { StoredBlackboardConnection } from '../providers/blackboard/universities.js';

/** Solo la forma: las reglas del catálogo se aplican al usar la conexión (sessionConnection). */
function storedConnectionShape(value: unknown): StoredBlackboardConnection | undefined {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : undefined;
  if (typeof raw?.origin !== 'string' || typeof raw.loginKind !== 'string') return undefined;
  if (raw.samlApId !== undefined && typeof raw.samlApId !== 'string') return undefined;
  return { origin: raw.origin, loginKind: raw.loginKind as StoredBlackboardConnection['loginKind'], ...(typeof raw.samlApId === 'string' ? { samlApId: raw.samlApId } : {}) };
}

export const LOGIN_REQUIRED = 'Inicia sesión en el relay de Campus: campus login. El acceso depende del plan y cupo de tu cuenta.';
/** Autorización dada en `campus login` para volver a subir solo cookies de la universidad. */
export type SessionUpload = {
  moodle?: { connection: MoodleConnection; userId?: string; cookie?: MoodleCookie };
  universityId: string; expiresAt: number; accountId?: string; localExecution?: true;
  /** Conexión con la que se inició sesión; permite renovar una universidad que no está en la lista incluida. */
  connection?: StoredBlackboardConnection;
  /** Cuándo dio el estudiante el consentimiento (el último `campus login`); la renovación caduca a los 30 días. */
  authorizedAt: number;
  /** No se vuelve a intentar renovar antes de esta hora, ni tras un éxito ni tras un fallo. */
  nextAttemptAt?: number;
};
export type RelayCredentials = {
  redirectUrl: string;
  client: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  sessionUpload?: SessionUpload;
};

/** Separate from legacy Campus identity and Blackboard cookies; bound to the full MCP URL. */
export class RelayCredentialStore {
  readonly file: string;
  constructor(url: URL, directory = path.join(os.homedir(), '.blackboard-cli', 'relay')) {
    this.file = path.join(directory, `${createHash('sha256').update(url.href).digest('hex')}.json`);
  }
  private checkParents(): void {
    for (let dir = path.dirname(this.file); ; dir = path.dirname(dir)) {
      if (fs.existsSync(dir) && fs.lstatSync(dir).isSymbolicLink()) throw new Error('No se guardan credenciales del relay a través de enlaces simbólicos');
      if (path.dirname(dir) === dir) break;
    }
  }
  load(): RelayCredentials | undefined {
    this.checkParents();
    if (!fs.existsSync(this.file)) return undefined;
    if (fs.lstatSync(this.file).isSymbolicLink()) throw new Error('Archivo de credenciales del relay inseguro');
    fs.chmodSync(this.file, 0o600);
    const value = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    if (typeof value.redirectUrl !== 'string') throw new Error(LOGIN_REQUIRED);
    const upload = value.sessionUpload;
    const validUpload = typeof upload?.universityId === 'string' && Number.isFinite(upload.expiresAt) && Number.isFinite(upload.authorizedAt);
    return { redirectUrl: value.redirectUrl, client: OAuthClientInformationSchema.parse(value.client),
      ...(value.tokens ? { tokens: OAuthTokensSchema.parse(value.tokens) } : {}),
      ...(validUpload ? { sessionUpload: { universityId: upload.universityId, expiresAt: upload.expiresAt, authorizedAt: upload.authorizedAt,
        ...(upload.moodle ? { moodle: upload.localExecution === true ? upload.moodle : { connection: upload.moodle.connection } } : {}),
        ...(typeof upload.accountId === 'string' && upload.accountId ? { accountId: upload.accountId } : {}),
        ...(storedConnectionShape(upload.connection) ? { connection: storedConnectionShape(upload.connection) } : {}),
        ...(upload.localExecution === true ? { localExecution: true as const } : {}),
        ...(Number.isFinite(upload.nextAttemptAt) ? { nextAttemptAt: upload.nextAttemptAt } : {}) } } : {}) };
  }
  save(value: RelayCredentials): void {
    this.checkParents();
    const directory = path.dirname(this.file);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    fs.chmodSync(directory, 0o700);
    if (fs.existsSync(this.file) && fs.lstatSync(this.file).isSymbolicLink()) throw new Error('Archivo de credenciales del relay inseguro');
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
      fs.renameSync(temporary, this.file);
    } finally { fs.rmSync(temporary, { force: true }); }
  }
  clear(): void {
    this.checkParents();
    fs.rmSync(this.file, { force: true });
  }
}

export class RelayAuthProvider implements OAuthClientProvider {
  private verifier?: string;
  private readonly expectedClientId?: string;
  private expectedAccessToken?: string;
  constructor(readonly store: RelayCredentialStore, expectedClientId?: string) {
    const current = store.load();
    this.expectedClientId = expectedClientId ?? current?.client.client_id;
    this.expectedAccessToken = current?.tokens?.access_token;
  }
  private stillCurrent(current: RelayCredentials | undefined): current is RelayCredentials {
    return !!current && current.client.client_id === this.expectedClientId
      && current.tokens?.access_token === this.expectedAccessToken;
  }
  get redirectUrl(): string { return this.store.load()?.redirectUrl ?? 'http://127.0.0.1/callback'; }
  get clientMetadata() {
    return { client_name: 'campus-cli', redirect_uris: [this.redirectUrl], grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'], token_endpoint_auth_method: 'none' as const, scope: 'campus.read' };
  }
  clientInformation() { return this.store.load()?.client; }
  tokens() {
    const current = this.store.load();
    if (current?.client.client_id !== this.expectedClientId) throw new Error(LOGIN_REQUIRED);
    this.expectedAccessToken = current?.tokens?.access_token;
    return current?.tokens;
  }
  saveTokens(tokens: OAuthTokens) {
    const current = this.store.load();
    if (!this.stillCurrent(current)) throw new Error(LOGIN_REQUIRED);
    this.store.save({ ...current, tokens });
    this.expectedAccessToken = tokens.access_token;
  }
  redirectToAuthorization(_url: URL): void { throw new Error(LOGIN_REQUIRED); }
  saveCodeVerifier(verifier: string) { this.verifier = verifier; }
  codeVerifier(): string {
    if (!this.verifier) throw new Error(LOGIN_REQUIRED);
    return this.verifier;
  }
  invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery') {
    if (scope === 'verifier' || scope === 'all') this.verifier = undefined;
    // A delayed OAuth error must not undo a concurrent refresh or login.
    const current = this.store.load();
    if (!this.stillCurrent(current)) return;
    if (scope === 'all' || scope === 'client') this.store.clear();
    if (scope === 'tokens') this.store.save({ ...current, tokens: undefined });
  }
}

function openBrowser(url: URL): Promise<void> {
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url.href] : [url.href];
  return new Promise((resolve, reject) => execFile(command, args, error => error ? reject(error) : resolve()));
}

/** Uses the relay's OAuth and university onboarding, never local university SSO. */
export async function loginToRelay(options: {
  url?: URL; store?: RelayCredentialStore; openBrowser?: (url: URL) => Promise<void>; timeoutMs?: number;
  scope?: 'campus.read' | 'campus.identity';
  finalize?: (tokens: OAuthTokens, signal: AbortSignal) => Promise<OAuthTokens>;
} = {}): Promise<void> {
  const url = options.url ?? relayUrl();
  const store = options.store ?? new RelayCredentialStore(url);
  const state = randomBytes(32).toString('base64url');
  const scope = options.scope ?? 'campus.read';
  const cancelled = new AbortController();
  let client: OAuthClientInformationMixed | undefined;
  let tokens: OAuthTokens | undefined;
  let verifier = '';
  let receiveCode!: (code: string) => void;
  let rejectCode!: (error: Error) => void;
  const code = new Promise<string>((resolve, reject) => { receiveCode = resolve; rejectCode = reject; });
  void code.catch(() => undefined);
  const server = createServer((req, res) => {
    const callback = new URL(req.url ?? '/', 'http://127.0.0.1');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    if (req.method !== 'GET' || callback.pathname !== '/callback') { res.writeHead(404).end(); return; }
    if (callback.searchParams.get('state') !== state) { res.writeHead(400).end('Estado OAuth incorrecto.'); return; }
    const received = callback.searchParams.get('code');
    if (callback.searchParams.has('error') || !received) {
      res.writeHead(400).end('Inicio de sesión cancelado.');
      rejectCode(new Error('No se autorizó el acceso al relay de Campus.'));
    } else {
      res.end('Autorización recibida. Vuelve a la terminal para comprobar el resultado.');
      receiveCode(received);
    }
  });
  const timeout = setTimeout(() => {
    const error = new Error('Tiempo de espera agotado durante campus login.');
    rejectCode(error);
    cancelled.abort(error);
  }, options.timeoutMs ?? 300_000);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No se pudo iniciar el retorno OAuth.');
    const redirectUrl = `http://127.0.0.1:${address.port}/callback`;
    const provider: OAuthClientProvider = {
      redirectUrl,
      clientMetadata: { client_name: 'campus-cli', redirect_uris: [redirectUrl], grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'], token_endpoint_auth_method: 'none', scope },
      state: () => state,
      clientInformation: () => client,
      saveClientInformation: value => { client = value; },
      tokens: () => tokens,
      saveTokens: value => { tokens = value; },
      saveCodeVerifier: value => { verifier = value; },
      codeVerifier: () => verifier,
      redirectToAuthorization: authorization => {
        if (authorization.origin !== url.origin) throw new Error('La autorización debe iniciarse en el relay configurado.');
        return (options.openBrowser ?? openBrowser)(authorization);
      },
    };
    const fetchFn = relayFetch(url, cancelled.signal, 20_000);
    await auth(provider, { serverUrl: url, scope, fetchFn });
    const authorizationCode = await code;
    const result = await auth(provider, { serverUrl: url, authorizationCode, scope, fetchFn });
    if (result !== 'AUTHORIZED' || !client || !tokens) throw new Error('El relay no completó la autorización.');
    if (options.finalize) tokens = OAuthTokensSchema.parse(await options.finalize(tokens, cancelled.signal));
    if (cancelled.signal.aborted) throw cancelled.signal.reason;
    store.save({ redirectUrl, client, tokens });
  } finally {
    clearTimeout(timeout);
    cancelled.abort();
    server.closeAllConnections();
    server.close();
  }
}
