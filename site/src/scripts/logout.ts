import { removePushDevice } from './proactive-device';
import { analyticsHeaders, track } from './analytics';
import { clearCampusSession } from './campus-session';

/** Cierra la sesión y deja en la portada pública. Si el servidor no responde, lanza y no borra nada. */
export async function logout(): Promise<void> {
  await removePushDevice();
  const response = await fetch('/api/app/logout', { method: 'POST', headers: analyticsHeaders() });
  if (!response.ok) throw new Error('LOGOUT_FAILED');
  track('campus_logout_completed');
  clearCampusSession();
  location.assign('/');
}
