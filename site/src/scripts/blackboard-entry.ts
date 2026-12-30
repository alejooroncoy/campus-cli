import { isPublicCustomHost } from '../../../src/providers/blackboard/universities';

export const BLACKBOARD_LINK_COOKIE = 'campus_blackboard_link';
export const BLACKBOARD_ENTRY_KEY = 'campus_blackboard_entry';
const tenant = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.blackboard\.com$/;

/** A public sign-in hint only. Never carry query parameters, private course paths or grants. */
export function blackboardEntryOrigin(value: string): string | null {
  const raw = value.trim();
  if (!raw || raw.length > 2048 || /[\s\p{Cc}]/u.test(raw)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port
      || !tenant.test(url.hostname) && !isPublicCustomHost(url.hostname)) return null;
    const loginPath = !tenant.test(url.hostname) && url.pathname.length <= 271
      && /^\/(?:[a-zA-Z0-9_-]+\/)*login\/index\.php$/.test(url.pathname) ? url.pathname : '';
    return 'https://' + url.hostname + loginPath;
  } catch { return null; }
}

export function blackboardEntryCookie(origin: string, hostname: string, secure: boolean): string {
  if (blackboardEntryOrigin(origin) !== origin) throw new Error('Invalid Blackboard origin');
  // Public sign-in address only: course paths, query strings and identity cookies never travel here.
  const domain = ['campuscli.com', 'www.campuscli.com'].includes(hostname) ? '; Domain=campuscli.com' : '';
  return `${BLACKBOARD_LINK_COOKIE}=${encodeURIComponent(origin)}; Path=/; Max-Age=1800; SameSite=Lax${domain}${secure ? '; Secure' : ''}`;
}

export function rememberBlackboardEntry(origin: string): void {
  if (blackboardEntryOrigin(origin) !== origin) return;
  try { sessionStorage.setItem(BLACKBOARD_ENTRY_KEY, JSON.stringify({origin, until: Date.now() + 30 * 60_000})); } catch { /* The hint cookie is the fallback. */ }
}

export function readBlackboardEntry(): string | null {
  const values = document.cookie.split(';').map(value => value.trim()).filter(value => value.startsWith(`${BLACKBOARD_LINK_COOKIE}=`));
  if (values.length === 1) {
    try {
      const origin = blackboardEntryOrigin(decodeURIComponent(values[0].slice(BLACKBOARD_LINK_COOKIE.length + 1)));
      if (origin) { rememberBlackboardEntry(origin); return origin; }
    } catch { /* Ignore malformed cookies. */ }
  }
  try {
    const saved = JSON.parse(sessionStorage.getItem(BLACKBOARD_ENTRY_KEY) ?? 'null');
    return saved && saved.until > Date.now() && typeof saved.origin === 'string' ? blackboardEntryOrigin(saved.origin) : null;
  } catch { return null; }
}

export function forgetBlackboardEntry(): void {
  try { sessionStorage.removeItem(BLACKBOARD_ENTRY_KEY); } catch { /* Optional. */ }
  const domain = ['campuscli.com', 'www.campuscli.com'].includes(location.hostname) ? '; Domain=campuscli.com' : '';
  document.cookie = `${BLACKBOARD_LINK_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${domain}${location.protocol === 'https:' ? '; Secure' : ''}`;
}
