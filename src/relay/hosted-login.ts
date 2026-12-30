import { loginToRelay, RelayCredentialStore, type SessionUpload } from './auth.js';
import { relayFetch, relayUrl } from './config.js';
import { assertUniversityCode } from './local-login.js';

/** Hosted onboarding uses the official remote browser; renewal remains on the worker. */
export async function loginHosted(options: {
  universityId?: string; url?: URL; store?: RelayCredentialStore;
  openBrowser?: (url: URL) => Promise<void>;
} = {}): Promise<void> {
  const url = options.url ?? relayUrl();
  const store = options.store ?? new RelayCredentialStore(url);
  const previous = store.load()?.sessionUpload;
  let retained: SessionUpload | undefined;
  let completedToken: string | undefined;
  // El relay decide si la universidad está abierta; aquí solo se descarta un código mal formado.
  if (options.universityId) assertUniversityCode(options.universityId);
  await loginToRelay({ ...options, url, store, scope: 'campus.read', finalize: async (tokens, signal) => {
    if (!tokens.scope?.split(/\s+/).includes('campus.read')) throw new Error('El relay no habilitó el acceso de esta cuenta.');
    if (options.universityId || (previous?.localExecution && previous.accountId)) {
      const response = await relayFetch(url, signal, 20_000)(new URL('/v1/account', url), {
        headers: { authorization: `Bearer ${tokens.access_token}` },
      });
      if (!response.ok) throw new Error('El relay no pudo verificar la universidad de la cuenta Campus.');
      const { account } = await response.json();
      if (options.universityId && account?.universityId !== options.universityId) throw new Error('La universidad de la cuenta Campus no coincide con --university.');
      // A hosted reauthorization does not revoke a local enrollment for the
      // same account. Verify identity before carrying over its consent.
      const current = store.load()?.sessionUpload;
      if (previous?.localExecution && previous.accountId === account?.id
        && previous.universityId === account?.universityId
        && current?.localExecution && current.accountId === previous.accountId
        && current.universityId === previous.universityId
        && current.authorizedAt === previous.authorizedAt) retained = current;
    }
    completedToken = tokens.access_token;
    return tokens;
  } });
  // Preserve the original expiry and consent, including a concurrent renewal.
  // A logout or a newer login must not acquire this enrollment.
  const completed = store.load();
  if (retained && completed && completed.tokens?.access_token === completedToken) {
    store.save({ ...completed, sessionUpload: retained });
  }
}
