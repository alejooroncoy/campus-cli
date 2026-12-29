import { isBuiltInUniversity, isPublicCustomHost, isUniversityCode } from '../blackboard/universities.js';

export const MOODLE_SESSION_MS = 2 * 3600_000;
export type MoodleConnection = Readonly<{ id: string; origin: string; sitePath: string; loginKind: 'moodle' }>;
export type MoodleCookie = {
  name: string; value: string; domain: string; path: string;
  expires?: number; secure?: boolean; httpOnly?: boolean;
};
export type MoodleSession = {
  universityId: string; connection: MoodleConnection; cookies: MoodleCookie[]; expiresAt: number; userId?: string;
};

export function reconnect(id?: string) {
  return 'Vuelve a conectar Moodle con campus login' + (isUniversityCode(id) ? ' --university ' + id : '') + '.';
}

export function validSitePath(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 256 && /^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(value);
}

/** Both the catalog and a previously stored connection must pass this check before any network use. */
export function moodleSite(connection: MoodleConnection): string {
  const { id, origin, sitePath, loginKind } = connection;
  const url = new URL(origin);
  if (loginKind !== 'moodle' || !isUniversityCode(id) || isBuiltInUniversity(id)
    || url.origin !== origin || url.protocol !== 'https:' || url.port || !isPublicCustomHost(url.hostname)
    || !validSitePath(sitePath)) throw new Error('Conexión de Moodle no válida.');
  return origin + sitePath;
}

export function parseMoodleUniversity(value: unknown): MoodleConnection {
  const raw = value as Record<string, unknown>;
  const login = raw?.login as Record<string, unknown> | undefined;
  const connection = { id: raw?.code, origin: raw?.origin, sitePath: raw?.sitePath, loginKind: 'moodle' } as MoodleConnection;
  const host = new URL(moodleSite(connection)).hostname;
  if (raw.provider !== 'moodle' || login?.kind !== 'browser' || login.samlApId !== undefined || login.idpOrigins !== undefined
    || !Array.isArray(raw.sessionCookieDomains) || raw.sessionCookieDomains.length !== 1 || raw.sessionCookieDomains[0] !== host
    || typeof raw.local !== 'boolean' || raw.hosted !== false) throw new Error('Entrada de Moodle no válida.');
  return Object.freeze(connection);
}

export function isMoodleCookie(cookie: MoodleCookie, connection: MoodleConnection, now = Date.now()) {
  return typeof cookie?.name === 'string' && /^MoodleSession[A-Za-z0-9_-]{0,64}$/.test(cookie.name) && /^[a-zA-Z0-9,-]{1,256}$/.test(cookie.value)
    && cookie.domain === new URL(moodleSite(connection)).hostname && cookie.path === connection.sitePath
    && cookie.secure === true && cookie.httpOnly === true && typeof cookie.expires === 'number'
    && (cookie.expires === -1 || cookie.expires * 1000 > now);
}

export function sessionCookie(session: MoodleSession, now = Date.now()) {
  if (!session?.connection || session.universityId !== session.connection.id || !Number.isFinite(session.expiresAt)
    || session.expiresAt <= now || !Array.isArray(session.cookies) || session.cookies.length !== 1
    || !isMoodleCookie(session.cookies[0], session.connection, now)) throw new Error(reconnect(session?.universityId));
  return session.cookies[0];
}
