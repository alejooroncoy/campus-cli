import PostHog from 'posthog-js-lite';
import { isLikelyBot } from '@posthog/browser-common/utils/blocked-uas';
import { PostHogPersistedProperty } from '@posthog/core';
import type { CaptureEvent, PostHogQueueItem } from '@posthog/core';
import { CLASS_FEEDBACK_SURVEY_ID, PLUS_SURVEY_ID, supportedPlusSurvey } from './plus-survey-contract.ts';
import type { PlusSurvey } from './plus-survey-contract.ts';

export interface AnalyticsClient {
  capture(event: string, properties: Record<string, unknown>): void;
  identify(id: string): void;
  reset(): void;
  get_distinct_id(): string;
  /** El ID anónimo mientras nadie inició sesión en este navegador ni rechazó la analítica. */
  anonymous_id(): string | undefined;
  get_session_id(): string;
  get_window_id(): string;
  canRecordReplay(): boolean;
  getPlusSurvey(properties: Record<string, string>, surveyId?: string): Promise<PlusSurvey | undefined>;
  getFlagVariant(key: string): Promise<string | undefined>;
}

interface Options {
  host: string;
  migrateQueue?(queue: PostHogQueueItem[]): PostHogQueueItem[];
  before_send(event: CaptureEvent): CaptureEvent | null;
}

const uuid = (value: unknown): value is string => typeof value === 'string'
  && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const identifier = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 256;
const timestamp = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

// A separate store prevents older, still-open tabs from overwriting the new
// SDK's queue. Copy only identity/session/consent, never URL or person metadata.
function migrateBrowserState(key: string, storageKey: string): void {
  try {
    const current = localStorage.getItem(storageKey);
    if (current) {
      try {
        const parsed = JSON.parse(current);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return;
      } catch { /* Recover an invalid store before the SDK parses it. */ }
    }
    let legacy: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(localStorage.getItem(`ph_${key}_posthog`) ?? '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) legacy = parsed;
    } catch { /* A fresh session is safe when the old store is unreadable. */ }
    const state: Record<string, unknown> = {};
    if (identifier(legacy.distinct_id)) {
      state.distinct_id = legacy.distinct_id;
      state.person_mode = legacy.$user_state === 'identified' || legacy.distinct_id.startsWith('campus:') ? 'identified' : 'anonymous';
      state.anonymous_id = identifier(legacy.$device_id) ? legacy.$device_id : legacy.distinct_id;
    }
    const session = legacy.$sesid;
    if (Array.isArray(session) && uuid(session[1]) && timestamp(session[0]) && timestamp(session[2])) {
      state.session_id = session[1];
      state.session_timestamp = session[0];
      state.session_start_timestamp = session[2];
    }
    if (localStorage.getItem(`__ph_opt_in_out_${key}`) === '0') state.opted_out = true;
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch { /* The official SDK falls back to memory when storage is denied. */ }
}

class NavigationSafePostHog extends PostHog {
  private exitRequests = new Set<string>();
  private pageExiting = false;

  override setPersistedProperty<T>(key: PostHogPersistedProperty, value: T | null): void {
    // El SDK actualiza su caché antes de escribir. Si se agota la cuota o se
    // revoca el acceso durante la sesión, el envío puede continuar en memoria.
    try { super.setPersistedProperty(key, value); }
    catch (error) {
      if (!(error instanceof DOMException && (error.name === 'QuotaExceededError' || error.name === 'SecurityError'))) throw error;
    }
  }

  setPageExiting(value: boolean): void {
    this.pageExiting = value;
    if (value) this.flushOnExit();
  }

  protected flushAutomatic(): Promise<void> {
    // Lifecycle listener order varies with when the SDK chunk loads. Events
    // captured by later pagehide/visibility listeners must also start sending
    // synchronously, even after our own exit listener has already run.
    if (this.pageExiting || document.visibilityState === 'hidden') {
      this.flushOnExit();
      return Promise.resolve();
    }
    return super.flushAutomatic().catch(() => { /* Network/ad-blocker failures retain queued events for retry. */ });
  }

  flushOnExit(): void {
    if (!this._isInitialized || this.disabled || this.optedOut) return;
    const queue = (this.getPersistedProperty(PostHogPersistedProperty.Queue) ?? []) as PostHogQueueItem[];
    const batch = queue.flatMap(item => item.message && typeof item.message.uuid === 'string'
      && !this.exitRequests.has(item.message.uuid) ? [item.message] : []).slice(0, 20);
    if (!batch.length) return;
    const ids = new Set(batch.map(message => message.uuid as string));
    ids.forEach(id => this.exitRequests.add(id));
    // Start the SDK's keepalive request in this lifecycle callback, before
    // asynchronous queue coordination or CompressionStream can defer it.
    const compression = this.disableCompression;
    this.disableCompression = true;
    const sent = this.sendBatch(batch, { retryCount: 0 });
    this.disableCompression = compression;
    void sent.then(() => {
      const current = (this.getPersistedProperty(PostHogPersistedProperty.Queue) ?? []) as PostHogQueueItem[];
      this.setPersistedProperty(PostHogPersistedProperty.Queue,
        current.filter(item => !ids.has(item.message?.uuid as string)));
    }).catch(() => { /* Network/storage failures retain persisted UUIDs for retry. */ }).finally(() => {
      ids.forEach(id => this.exitRequests.delete(id));
    });
  }

  async getPlusSurvey(properties: Record<string, string>, surveyId = PLUS_SURVEY_ID): Promise<PlusSurvey | undefined> {
    if (this.optedOut) return;
    const owner = this.getDistinctId();
    const survey = (await this.getSurveysStateless()).find(s => s.id === surveyId);
    if (!survey || !supportedPlusSurvey(survey, surveyId) || this.optedOut || owner !== this.getDistinctId()) return;
    const key = (name: string) => survey[name as keyof typeof survey] as string | undefined
      || survey.feature_flag_keys?.find(f => f.key === name)?.value;
    // La pregunta por clase se repite: el flag interno de PostHog la escondería tras la primera respuesta.
    const keys = ['linked_flag_key', 'targeting_flag_key', ...(surveyId === CLASS_FEEDBACK_SURVEY_ID ? [] : ['internal_targeting_flag_key'])].map(key).filter((v): v is string => Boolean(v));
    // Evaluate only this survey's flags, on demand. General automatic flags stay disabled.
    if (!key('internal_targeting_flag_key')) return;
    const result = await this.getFeatureFlagsStateless(owner, {}, properties, {}, true, keys);
    if (this.optedOut || owner !== this.getDistinctId() || !keys.every(k => result.flags?.[k] === true || typeof result.flags?.[k] === 'string' && Boolean(result.flags[k]))) return;
    return survey;
  }
  // Variante de un experimento, evaluada solo cuando la página la pide (los flags automáticos siguen apagados).
  async getFlagVariant(key: string): Promise<string | undefined> {
    if (this.optedOut) return;
    const owner = this.getDistinctId();
    const result = await this.getFeatureFlagsStateless(owner, {}, {}, {}, true, [key]);
    const value = result.flags?.[key];
    if (this.optedOut || owner !== this.getDistinctId()) return;
    return typeof value === 'string' ? value : undefined;
  }
  fetch(url: string, options: Parameters<PostHog['fetch']>[1]) {
    // Flush promptly and let in-flight conversions finish during navigation.
    const request = { ...options, keepalive: true, credentials: 'omit' as const };
    return super.fetch(url, request);
  }
}

export function createAnalyticsClient(key: string, options: Options): AnalyticsClient {
  const persistenceName = `campus_analytics_v2_${key}`;
  migrateBrowserState(key, `ph_${persistenceName}`);
  const windowKey = `${persistenceName}_window`;
  const bot = isLikelyBot(typeof navigator === 'undefined' ? undefined : navigator, []);
  // WebKit can report access-control errors while reading native gzip Blobs,
  // even when the SDK falls back to JSON. This also covers other iOS browsers.
  const webkit = typeof navigator !== 'undefined' && /AppleWebKit/i.test(navigator.userAgent)
    && !/(?:Chrome|Chromium|Edg|OPR)\//i.test(navigator.userAgent);
  let windowSession = '', windowId = '';
  let sdk: NavigationSafePostHog;
  const getWindowId = () => {
    const session = sdk.getSessionId();
    if (session !== windowSession) {
      let saved;
      try { saved = JSON.parse(sessionStorage.getItem(windowKey) ?? 'null'); } catch { /* Optional. */ }
      windowSession = session;
      windowId = saved?.session === session && uuid(saved?.id) ? saved.id : '';
      if (!windowId) {
        // Retain the browser SDK's current tab id during the one-time migration.
        try {
          const legacyId = JSON.parse(sessionStorage.getItem(`ph_${key}_window_id`) ?? 'null');
          const legacy = JSON.parse(localStorage.getItem(`ph_${key}_posthog`) ?? '{}');
          if (legacy.$sesid?.[1] === session && uuid(legacyId)) windowId = legacyId;
        } catch { /* Optional. */ }
      }
      windowId ||= crypto.randomUUID();
      try { sessionStorage.setItem(windowKey, JSON.stringify({ session, id: windowId })); } catch { /* Optional. */ }
    }
    return windowId;
  };
  sdk = new NavigationSafePostHog(key, {
    host: options.host, persistence: 'localStorage', persistence_name: persistenceName,
    preloadFeatureFlags: false, disableRemoteFeatureFlags: true, disableSurveys: false,
    captureHistoryEvents: false, disableGeoip: true, personProfiles: 'identified_only',
    disableCompression: webkit,
    flushAt: 1, flushInterval: 1000, maxBatchSize: 20, maxQueueSize: 100,
    // The browser SDK also preserves identity for bots while dropping events.
    before_send: event => bot ? null : options.before_send({ ...event, properties: {
      ...event.properties, distinct_id: sdk.getDistinctId(), $window_id: getWindowId(),
    } }),
  });
  const saved = sdk.getPersistedProperty<PostHogQueueItem[]>(PostHogPersistedProperty.Queue);
  if (options.migrateQueue && Array.isArray(saved) && saved.length) {
    const migrated = options.migrateQueue(saved);
    if (migrated !== saved) sdk.setPersistedProperty(PostHogPersistedProperty.Queue, migrated);
  }
  window.addEventListener('pagehide', () => sdk.setPageExiting(true));
  window.addEventListener('pageshow', () => sdk.setPageExiting(false));
  document.addEventListener('visibilitychange', () => {
    sdk.setPageExiting(document.visibilityState === 'hidden');
  });
  const reset = () => {
    sdk.reset([PostHogPersistedProperty.OptedOut]); windowSession = ''; windowId = '';
    try { sessionStorage.removeItem(windowKey); } catch { /* Optional. */ }
  };
  return {
    capture: (event, properties) => sdk.capture(event, properties as Parameters<PostHog['capture']>[1]),
    identify: id => {
      // A switch between known accounts must never merge their person profiles.
      if (sdk.getDistinctId() !== id && sdk.getPersistedProperty(PostHogPersistedProperty.PersonMode) === 'identified') reset();
      sdk.identify(id);
    },
    reset,
    get_distinct_id: () => sdk.getDistinctId(),
    anonymous_id: () => bot || sdk.optedOut || sdk.getPersistedProperty(PostHogPersistedProperty.PersonMode) === 'identified'
      ? undefined : sdk.getDistinctId(),
    get_session_id: () => sdk.getSessionId(),
    get_window_id: getWindowId,
    canRecordReplay: () => !bot && !sdk.optedOut && !(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl,
    getPlusSurvey: (properties, surveyId) => (sdk as NavigationSafePostHog).getPlusSurvey(properties, surveyId),
    // Un bot no entra al experimento: no pide el flag ni cuenta como exposición.
    getFlagVariant: flag => bot ? Promise.resolve(undefined) : sdk.getFlagVariant(flag),
  };
}
