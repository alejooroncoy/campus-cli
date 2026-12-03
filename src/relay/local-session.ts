import { saveSession } from '../providers/blackboard/auth/session.js';
import type { LoginCapture, LoginUniversity } from './local-login.js';

export type VerifiedLocalCapture = LoginCapture & { universityId: LoginUniversity; accountId: string; relay: string };

/** Called only after the vault accepts the account-bound capture. */
export function saveVerifiedLocalCapture(capture: VerifiedLocalCapture): void {
  const router = capture.cookies.find(cookie => cookie.name === 'BbRouter')?.value ?? '';
  saveSession({
    universityId: capture.universityId,
    cookies: capture.cookies,
    xsrfToken: router.match(/xsrf:([a-f0-9-]+)/i)?.[1]
      ?? capture.cookies.find(cookie => cookie.name === 'XSRF-TOKEN')?.value ?? '',
    expiresAt: capture.expiresAt,
    campusAccountId: capture.accountId,
    campusRelayUrl: capture.relay,
  });
}
