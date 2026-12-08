import { isPublicCustomHost } from '../../../src/providers/blackboard/universities';

export const BLACKBOARD_LINK_COOKIE = 'campus_blackboard_link';
const tenant = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.blackboard\.com$/;

/** A suggestion only. The relay verifies Blackboard and the student's identity. */
export function blackboardEntryOrigin(value: string): string | null {
  const raw = value.trim();
  if (!raw || raw.length > 2048 || /[\s\p{Cc}]/u.test(raw)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port
      || !tenant.test(url.hostname) && !isPublicCustomHost(url.hostname)) return null;
    return `https://${url.hostname}`;
  } catch { return null; }
}

export function blackboardEntryCookie(origin: string, hostname: string, secure: boolean): string {
  if (blackboardEntryOrigin(origin) !== origin) throw new Error('Invalid Blackboard origin');
  // Public origin only: course paths, query strings and identity cookies never travel here.
  const domain = ['campuscli.com', 'www.campuscli.com'].includes(hostname) ? '; Domain=campuscli.com' : '';
  return `${BLACKBOARD_LINK_COOKIE}=${encodeURIComponent(origin)}; Path=/; Max-Age=1800; SameSite=Lax${domain}${secure ? '; Secure' : ''}`;
}
