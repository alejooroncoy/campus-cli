/**
 * Usuario y contraseña de una universidad sin SSO (login propio de Blackboard), guardados en el
 * llavero del sistema de esta PC (Llavero de macOS, Administrador de credenciales de Windows,
 * Secret Service en Linux) solo con el consentimiento explícito del alumno. Nunca salen del
 * equipo ni se escriben en un archivo: sirven para que el CLI vuelva a iniciar sesión por él
 * cuando la sesión de Blackboard vence. Si el llavero no está disponible, no se guarda nada.
 */

/** Nombre del servicio en el llavero; cada cuenta lleva relay, cuenta Campus y universidad. */
export const NATIVE_CREDENTIAL_SERVICE = 'campus-cli-native-login';
/** Lo guardado vence a los 30 días: después hay que volver a dar el consentimiento. */
export const NATIVE_CREDENTIAL_RETENTION_MS = 30 * 24 * 3600_000;

export type NativeCredentialKey = { relay: string; accountId: string; universityId: string };
export type NativeCredentials = { username: string; password: string };
export type StoredNativeCredentials = NativeCredentials & { userId: string; origin: string };

/** Lo mínimo del llavero que se usa; en pruebas se reemplaza por uno en memoria. */
export type CredentialBackend = {
  set(account: string, secret: string): Promise<void>;
  get(account: string): Promise<string | null>;
  delete(account: string): Promise<boolean>;
  accounts(): Promise<string[]>;
};

let override: CredentialBackend | null | undefined;

/** Solo para pruebas: `null` simula un equipo sin llavero. */
export function setCredentialBackendForTests(backend: CredentialBackend | null | undefined): void {
  override = backend;
}

async function backend(): Promise<CredentialBackend | null> {
  if (override !== undefined) return override;
  try {
    // Dependencia opcional: si no se instaló en esta plataforma, el CLI sigue sin guardar credenciales.
    const keyring = await import('@napi-rs/keyring');
    return {
      set: (account, secret) => new keyring.AsyncEntry(NATIVE_CREDENTIAL_SERVICE, account).setPassword(secret),
      get: account => new keyring.AsyncEntry(NATIVE_CREDENTIAL_SERVICE, account).getPassword(),
      delete: account => new keyring.AsyncEntry(NATIVE_CREDENTIAL_SERVICE, account).deleteCredential(),
      accounts: async () => (await keyring.findCredentialsAsync(NATIVE_CREDENTIAL_SERVICE)).map(item => item.account),
    };
  } catch {
    return null;
  }
}

function account(key: NativeCredentialKey): string {
  if (!key.relay || !key.accountId || !/^[a-z0-9]{2,32}-[a-z]{2}$/.test(key.universityId)) throw new Error('Clave de credenciales inválida');
  return JSON.stringify([new URL(key.relay).origin, key.accountId, key.universityId]);
}

function valid(value: Partial<NativeCredentials>): value is NativeCredentials {
  return typeof value.username === 'string' && value.username.length > 0 && value.username.length <= 256
    && typeof value.password === 'string' && value.password.length > 0 && value.password.length <= 4096;
}

/** Si este equipo puede guardar credenciales: sin llavero no se ofrece la opción. */
export async function nativeCredentialStorageAvailable(): Promise<boolean> {
  const store = await backend();
  if (!store) return false;
  // Una entrada que no existe: confirma que el llavero responde sin leer ningún secreto guardado.
  try { await store.get('["campus-cli-probe"]'); return true; } catch { return false; }
}

/** Guarda en el llavero; devuelve false si no se pudo, sin dejar nada a medias. */
export async function saveNativeCredentials(key: NativeCredentialKey, value: StoredNativeCredentials, now = Date.now()): Promise<boolean> {
  const store = await backend();
  if (!store || !valid(value) || !value.userId || !/^https:\/\//.test(value.origin)) return false;
  try {
    await store.set(account(key), JSON.stringify({ v: 1, username: value.username, password: value.password,
      userId: value.userId, origin: value.origin, storedAt: now }));
    return true;
  } catch {
    return false;
  }
}

/** Lo guardado para esa cuenta y universidad, o nada si no hay, venció o no coincide el origen. */
export async function loadNativeCredentials(key: NativeCredentialKey, origin: string, now = Date.now()): Promise<StoredNativeCredentials | undefined> {
  const store = await backend();
  if (!store) return undefined;
  try {
    const raw = await store.get(account(key));
    if (!raw) return undefined;
    const value = JSON.parse(raw) as Partial<StoredNativeCredentials> & { v?: unknown; storedAt?: unknown };
    const fresh = typeof value.storedAt === 'number' && value.storedAt <= now && now - value.storedAt < NATIVE_CREDENTIAL_RETENTION_MS;
    // Una universidad cuyo origen cambió no recibe la contraseña guardada para el anterior.
    const userId = typeof value.userId === 'string' && value.userId ? value.userId : undefined;
    if (value.v !== 1 || !userId || value.origin !== origin || !fresh || !valid(value)) {
      await store.delete(account(key)).catch(() => false);
      return undefined;
    }
    return { username: value.username, password: value.password, userId, origin };
  } catch {
    return undefined;
  }
}

export async function deleteNativeCredentials(key: NativeCredentialKey): Promise<void> {
  const store = await backend();
  if (!store) return;
  await store.delete(account(key)).catch(() => false);
}

/**
 * Borra todo lo que Campus guardó en el llavero de esta PC, salvo la entrada `keep` (la del login
 * actual). Devuelve false si el llavero no dejó enumerar o borrar: quien llama lo avisa.
 */
export async function sweepNativeCredentials(keep?: NativeCredentialKey): Promise<boolean> {
  const store = await backend();
  if (!store) return true;
  const kept = keep ? account(keep) : undefined;
  try {
    const accounts = await store.accounts();
    const results = await Promise.all(accounts.filter(item => item !== kept).map(item => store.delete(item).then(() => true, () => false)));
    return results.every(Boolean);
  } catch {
    return false;
  }
}

/** `campus logout` borra todo lo que Campus guardó en el llavero de esta PC. */
export async function deleteAllNativeCredentials(): Promise<boolean> {
  return sweepNativeCredentials();
}
