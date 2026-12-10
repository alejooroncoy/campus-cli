import { saveSession } from '../providers/blackboard/auth/session.js';
import { sessionConnection, storedConnection, type StoredBlackboardConnection } from '../providers/blackboard/universities.js';
import type { LoginCapture } from './local-login.js';

export type VerifiedLocalCapture = LoginCapture & {
  universityId: string;
  /** Sin ella, la conexión se resuelve por el código en la lista incluida. */
  connection?: StoredBlackboardConnection;
  accountId: string;
  relay: string;
};

/** Called only after the vault accepts the account-bound capture. */
export function saveVerifiedLocalCapture(capture: VerifiedLocalCapture): void {
  const router = capture.cookies.find(cookie => cookie.name === 'BbRouter')?.value ?? '';
  const connection = sessionConnection({ universityId: capture.universityId, ...capture.connection });
  saveSession({
    universityId: connection.id,
    // La sesión guarda su origen y tipo de login: el cliente no depende de la lista incluida.
    ...storedConnection(connection),
    cookies: capture.cookies,
    ...(capture.userAgent ? { userAgent: capture.userAgent } : {}),
    ...(capture.userId ? { userId: capture.userId } : {}),
    xsrfToken: router.match(/xsrf:([a-f0-9-]+)/i)?.[1]
      ?? capture.cookies.find(cookie => cookie.name === 'XSRF-TOKEN')?.value ?? '',
    expiresAt: capture.expiresAt,
    campusAccountId: capture.accountId,
    campusRelayUrl: capture.relay,
  });
}
