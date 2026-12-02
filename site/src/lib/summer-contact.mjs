export const SUMMER_CONTACT_VERSION = '2026-12-02';
export const SUMMER_CONTACT_KEY = 'campus-verano-2027-contacto';
export function pendingSummerContact(raw, now = Date.now()) {
  try {
    const value = JSON.parse(raw ?? 'null');
    return value?.version === SUMMER_CONTACT_VERSION && typeof value.consent === 'boolean'
      && Number.isSafeInteger(value.at) && value.at <= now && value.at > now - 30 * 60000 ? value.consent : undefined;
  } catch { return undefined; }
}
