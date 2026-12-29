import { sessionCookie, reconnect, type MoodleSession } from './providers/moodle/connection.js';
import { auth } from '@modelcontextprotocol/sdk/client/auth.js';
import { RelayAuthProvider, RelayCredentialStore } from './relay/auth.js';
import { relayFetch, relayUrl } from './relay/config.js';
import { loginLocally, clearLoginProfiles } from './relay/local-login.js';
import { renewRelaySession } from './relay/session-renewal.js';
import { deleteAllNativeCredentials } from './relay/native-credentials.js';
import { clearSession, loadSession, isSessionValid } from './providers/blackboard/auth/session.js';

const LOGIN_REQUIRED = 'Inicia sesión con tu cuenta Campus y conecta tu universidad: campus login. El uso local es gratuito y no requiere Plus.';

/** Identity only: never initializes MCP or reserves a hosted consultation. */
export async function localCampusAccount(): Promise<{ id: string; name?: string; email?: string; universityId?: string }> {
  const url = relayUrl();
  const store = new RelayCredentialStore(url);
  if (!store.load()?.tokens) throw new Error(LOGIN_REQUIRED);
  const provider = new RelayAuthProvider(store);
  const request = relayFetch(url, undefined, 20_000);
  const read = () => request(new URL('/v1/account', url), {
    headers: { authorization: `Bearer ${provider.tokens()?.access_token ?? ''}` },
  });
  let response = await read();
  if (response.status === 401) {
    if (await auth(provider, { serverUrl: url, scope: 'campus.read', fetchFn: request }) !== 'AUTHORIZED') throw new Error(LOGIN_REQUIRED);
    response = await read();
  }
  if (response.status === 401 || response.status === 403) throw new Error(LOGIN_REQUIRED);
  if (!response.ok) throw new Error('Campus no pudo verificar tu cuenta. Intenta nuevamente en unos momentos.');
  const { account } = await response.json();
  if (typeof account?.id !== 'string' || !account.id) throw new Error('Campus devolvió una respuesta de cuenta inválida.');
  return account;
}

// Used for command discovery only. Every read rechecks the live account.
export function usesMoodle(): boolean {
  try { return Boolean(new RelayCredentialStore(relayUrl()).load()?.sessionUpload?.moodle); }
  catch { return false; } // Keep login/logout available to repair a broken credentials file.
}

export async function requireLocalMoodle(): Promise<MoodleSession> {
  const account = await localCampusAccount();
  const upload = new RelayCredentialStore(relayUrl()).load()?.sessionUpload;
  if (!upload?.localExecution || upload.accountId !== account.id || account.universityId !== upload.universityId || !upload.moodle?.cookie || typeof upload.moodle.userId !== 'string'
    || !/^[1-9]\d*$/.test(upload.moodle.userId)) throw new Error(reconnect(upload?.universityId));
  const session = { universityId: upload.universityId, connection: upload.moodle.connection, cookies: [upload.moodle.cookie], expiresAt: upload.expiresAt, userId: upload.moodle.userId };
  sessionCookie(session);
  return session;
}

/** Account + verified vault connection are mandatory; billing is not checked. */
export async function requireLocalCampusConnection(): Promise<void> {
  const account = await localCampusAccount();
  const url = relayUrl();
  const store = new RelayCredentialStore(url);
  const saved = store.load();
  if (saved?.sessionUpload?.moodle) throw new Error('Esta cuenta usa Moodle. Usa las herramientas moodle_*.');
  const session = loadSession();
  if (!saved?.sessionUpload?.localExecution || saved.sessionUpload.accountId !== account.id
    || (account.universityId && account.universityId !== saved.sessionUpload.universityId)) throw new Error(LOGIN_REQUIRED);
  if (session && (session.campusAccountId !== account.id || session.campusRelayUrl !== url.href
    || session.universityId !== saved.sessionUpload.universityId)) throw new Error(LOGIN_REQUIRED);
  if (!isSessionValid(session)) {
    const result = await renewRelaySession({ force: true });
    if (result !== 'renewed' && result !== 'fresh') throw new Error(LOGIN_REQUIRED);
    const renewed = loadSession();
    if (result === 'fresh' && !isSessionValid(renewed)) throw new Error('La sesión universitaria se está renovando. Intenta nuevamente en unos momentos.');
    if (!isSessionValid(renewed) || renewed?.campusAccountId !== account.id || renewed.campusRelayUrl !== url.href
      || renewed.universityId !== saved.sessionUpload.universityId) throw new Error(LOGIN_REQUIRED);
  }
}

export async function connectCampus(opts: { university?: string; universityUrl?: string; country?: string; consentSessionUpload?: boolean; saveCredentials?: boolean }): Promise<void> {
  await loginLocally({ universityId: opts.university, universityUrl: opts.universityUrl, country: opts.country,
    consent: opts.consentSessionUpload, localExecution: true, saveCredentials: opts.saveCredentials });
  console.error('Cuenta Campus y sesión universitaria conectadas al vault. Las consultas en este equipo son gratuitas; el servicio hospedado conserva el cupo y plan de tu cuenta.');
}

export async function disconnectCampus(): Promise<void> {
  // También lo que Campus guardó en el llavero de esta PC para universidades sin SSO.
  if (!await deleteAllNativeCredentials()) console.error('No se pudo borrar lo guardado en el llavero de esta PC. Revisa las entradas «campus-cli-native-login».');
  new RelayCredentialStore(relayUrl()).clear();
  clearSession();
  clearLoginProfiles();
}
