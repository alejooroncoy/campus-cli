import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BLACKBOARD_UNIVERSITIES, isUniversityCode, type BlackboardConnection } from '../universities.js';

export const UNSUPPORTED_UNIVERSITY = 'Universidad no admitida: usa el código de tu universidad, por ejemplo upc-pe, upn-pe, palermo-ar, ulima-pe o ucv-pe.';

/**
 * Perfil del navegador de cada universidad. UPC conserva `browser-profile` para aprovechar el SSO
 * que ya existe; el resto usa un perfil propio. Lo comparten el login local del relay y el login
 * legado, así que la renovación silenciosa encuentra el perfil donde quedó el SSO de esa universidad.
 */
export function loginProfileDir(target: string | BlackboardConnection, root = path.join(os.homedir(), '.blackboard-cli')): string {
  const id = typeof target === 'string' ? target : target.id;
  // El código entra en una ruta: solo la forma validada del catálogo.
  if (!isUniversityCode(id)) throw new Error(UNSUPPORTED_UNIVERSITY);
  return path.join(root, id === 'upc-pe' ? 'browser-profile' : `browser-profile-${id}`);
}

/** Borra los perfiles locales (cookies de Microsoft incluidas). Lo usa `campus logout`. */
export function clearLoginProfiles(root = path.join(os.homedir(), '.blackboard-cli')): void {
  for (const id of Object.keys(BLACKBOARD_UNIVERSITIES)) fs.rmSync(loginProfileDir(id, root), { recursive: true, force: true });
  // También los perfiles de universidades que llegaron por el catálogo del relay.
  let entries: string[] = [];
  try { entries = fs.readdirSync(root); } catch { return; }
  for (const entry of entries) {
    const code = entry.startsWith('browser-profile-') ? entry.slice('browser-profile-'.length) : undefined;
    if (code && isUniversityCode(code)) fs.rmSync(path.join(root, entry), { recursive: true, force: true });
  }
}
