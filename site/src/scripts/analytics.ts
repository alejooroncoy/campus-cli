import { beginAccountHandoff, completeAccountHandoff } from './account-onboarding.ts';
import { mcpHandoff, clearMcpHandoff } from './mcp-handoff.ts';
import { clearEntry, clearFirstEntry, firstEntry, rememberEntry } from './entry-attribution.ts';
import { clearCampaign, rememberCampaign, syncCampaign } from './campaign-attribution.ts';
import { syncMarketingPreference, clearMarketingPreference } from './marketing-consent.ts';
import { analyticsPage, clientShell, events, experiments, safeAnalyticsProperties } from './analytics-contract.ts';
import type { CampusSession } from './campus-session';
import type { AnalyticsClient } from './analytics-client';
import { webEvents, safeWebProperties, webPageProperties, ScrollDepth } from './web-analytics.ts';
import { startWebVitals } from './performance-analytics.ts';
import { safeSurveyProperties, surveyEvents, surveyPersonProperties, PLUS_QA_SURVEY_ID, plusSurveyIdForAudience, plusSurveyQaRequested, classesSurveyIdForAudience, classFeedbackSurveyIdForAudience, REVIEW_FEEDBACK_SURVEY_ID } from './plus-survey-contract.ts';
import { browserException, migrateQueuedExtensionErrors, safeExceptionProperties, startBrowserErrorTracking, type BrowserErrorDetails } from './error-tracking.ts';
import { webVisitorCookie } from './web-visitor-link.ts';

const allowedEvent = (event: string) => event === '$exception' || events.has(event) || webEvents.has(event) || surveyEvents.has(event);
const eventProperties = (event: string, properties: Record<string, unknown>) => {
  const safe = safeAnalyticsProperties(properties);
  return { ...safe, ...(webEvents.has(event) ? safeWebProperties(properties) : {}),
    ...safeSurveyProperties(event, properties),
    ...(event === '$exception' ? safeExceptionProperties({ ...properties, page: safe.page, step: safe.step, error_kind: safe.error_kind, error_code: safe.error_code }) : {}),
  };
};

// Conversion events carry the first observed entry channel (detalle en docs/posthog-web-analytics.md, documento local).
const entryEvents = new Set(['campus_tool_completed', 'campus_tool_copied', 'campus_review_form_started', 'campus_review_previewed', 'campus_review_received', 'campus_account_access_completed', 'campus_plus_checkout_viewed', 'campus_plus_checkout_started', 'campus_plus_flow_opened',
  'campus_plus_submit_started', 'campus_turnitin_submit_started', 'campus_turnitin_submitted']);
type Event = { event: string; properties: Record<string, unknown> };
const browser = typeof window !== 'undefined' && typeof location !== 'undefined'
  && typeof location.pathname === 'string' && typeof location.hostname === 'string';
const local = import.meta.env?.DEV || (browser && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname));
const key = import.meta.env?.PUBLIC_POSTHOG_KEY;
const host = browser ? `${location.origin}/c-events` : undefined;
let client: AnalyticsClient | undefined;
const replayPages = new Set(['/', '/campus-cli/', '/blackboard-cli/', '/blackboard-mcp/', '/blackboard-chatgpt/']);
let replayGeneration = 0;
let stopReplay: (() => void) | undefined;

function pauseReplay(): void {
  stopReplay?.();
  stopReplay = undefined;
  replayGeneration++;
}

function startReplay(): void {
  if (import.meta.env?.PUBLIC_POSTHOG_SESSION_REPLAY !== 'true' || !key || !client || !replayPages.has(location.pathname)) return;
  const generation = replayGeneration;
  const analytics = client;
  void import('./session-replay').then(({ recordSession }) => {
    if (generation !== replayGeneration || stopReplay || !replayPages.has(location.pathname) || !analytics.canRecordReplay()) return;
    const distinctId = analytics.get_distinct_id();
    const sessionId = analytics.get_session_id();
    const windowId = analytics.get_window_id();
    stopReplay = recordSession(key, { distinctId, sessionId, windowId }, () =>
      generation === replayGeneration && replayPages.has(location.pathname) && analytics.canRecordReplay());
  }).catch(() => { /* A replay failure must not interrupt the app or analytics. */ });
}
let clientReady: Promise<AnalyticsClient | undefined> = Promise.resolve(undefined);
const pendingKey = 'campus-analytics-pending-v1';
let queue: Event[] = [];
if (browser && !local && key && host) {
  try {
    const pending = JSON.parse(sessionStorage.getItem(pendingKey) ?? '[]');
    if (Array.isArray(pending)) queue = migrateQueuedExtensionErrors(pending.slice(-100), item => item)
      .filter(item => allowedEvent(item?.event))
      .map(item => ({ event: item.event, properties: eventProperties(item.event, item.properties ?? {}) }));
  } catch { /* Storage may be disabled. */ }
}
function persistQueue(): void {
  try { sessionStorage.setItem(pendingKey, JSON.stringify(queue)); } catch { /* Optional. */ }
}
let identity: string | undefined;
let sessionResolved = false;
let readyContext = '';
let lastSessionState = '';
let currentPlan = 'unavailable';
let isTest: boolean | undefined;
let audience='unknown';
const activeSurveyId = () => plusSurveyIdForAudience(audience, isTest, browser && plusSurveyQaRequested(location.pathname, location.search));
// Mis clases no depende del plan: basta una cuenta de cliente con sesión.
const activeClassesSurveyId = () => currentPlan === 'free' || currentPlan === 'plus' ? classesSurveyIdForAudience(audience, isTest) : undefined;
const activeClassFeedbackSurveyId = () => currentPlan === 'free' || currentPlan === 'plus' ? classFeedbackSurveyIdForAudience(audience, isTest) : undefined;
const activeReviewFeedback = () => audience === 'customer' && isTest === false && (currentPlan === 'free' || currentPlan === 'plus');
const surveyActive = (id: unknown) => Boolean(id) && (id === activeSurveyId() || id === activeClassesSurveyId() || id === activeClassFeedbackSurveyId() || id === REVIEW_FEEDBACK_SURVEY_ID && activeReviewFeedback());
let mounted = false;
let observer: IntersectionObserver | undefined;
const sectionTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
const visibleHeadings = new Set<HTMLElement>();
function clearSectionTimers(): void {
  sectionTimers.forEach(timer => clearTimeout(timer)); sectionTimers.clear();
}
function trackVeranoCtaView(programa: string, target: string): void {
  const key = 'section:verano_banner';
  if (seen.has(key)) return;
  seen.add(key);
  track('campus_cta_viewed', { location: 'verano_banner', target, verano_program: programa });
}
function scheduleSectionView(element: HTMLElement): void {
  const section = element.dataset.analyticsSection;
  if (!section || document.visibilityState === 'hidden' || seen.has(`section:${section}`) || sectionTimers.has(element)) return;
  sectionTimers.set(element, setTimeout(() => {
    sectionTimers.delete(element);
    if (!visibleHeadings.has(element) || document.visibilityState === 'hidden' || seen.has(`section:${section}`)) return;
    if (element.dataset.veranoPrograma) {
      const href = (element as HTMLAnchorElement).href;
      trackVeranoCtaView(element.dataset.veranoPrograma, analyticsPage(new URL(href).pathname));
      return;
    }
    seen.add(`section:${section}`);
    if(section==='plus_offer')track('campus_plus_offer_viewed',{location:'plus'});else track('campus_section_viewed', { section });
  }, 800));
}
let seen = new Set<string>();
let viewPath = '';
const identifier = (key: string) => {
  if (!browser) return '';
  try { const saved = sessionStorage.getItem(key); if (saved) return saved;
    const id = crypto.randomUUID(); sessionStorage.setItem(key, id); return id;
  } catch { return crypto.randomUUID(); }
};
const localId = local ? identifier('campus-analytics-preview-id') : '';
const localSession = local ? identifier('campus-analytics-preview-session') : '';

// In development the same contracts run into a bounded local buffer. No SDK,
// ingestion, flags, replay or remote configuration requests are made.
if (browser && !local && key && host) {
  // The reduced official SDK supplies the capture/identity APIs Campus uses.
  clientReady = import('./analytics-client').then(({ createAnalyticsClient }) => {
    client = createAnalyticsClient(key, {
      host,
      migrateQueue: saved => migrateQueuedExtensionErrors(saved, item => item?.message),
      before_send: event => {
        if (!event || (!allowedEvent(event.event) && event.event !== '$identify')) return null;
        const original = event.properties ?? {};
        if (surveyEvents.has(event.event) && (!safeSurveyProperties(event.event, original).$survey_id || !surveyActive(original.$survey_id))) return null;
        const surveyPerson = surveyPersonProperties(event.event, original);
        // Discard SDK's implicit referrer, title, search, URL, device and person
        // properties; retain only correlation fields and our closed contract.
        event.properties = { ...eventProperties(event.event, original),
          // APK o web: se calcula aquí para que ningún llamador pueda fijarlo.
          client_shell: clientShell(),
          // The browser SDK authenticates ingestion with this public project
          // token. Keep our configured token, never a caller-supplied value.
          token: key,
          // Detect the actual same-origin proxy; never trust an event-supplied host.
          $lib_custom_api_host: host,
          distinct_id: original.distinct_id,
          $session_id: original.$session_id,
          $window_id: original.$window_id,
          // PostHog classifies an absent user agent as automation. Read it
          // from the browser rather than accepting a caller-provided property.
          ...(webEvents.has(event.event) && typeof navigator !== 'undefined' && navigator.userAgent
            ? { $raw_user_agent: navigator.userAgent.slice(0, 1024) } : {}),
          ...(event.event === '$identify' ? { $anon_distinct_id: original.$anon_distinct_id } : {}),
          // A campaign landing needs a person profile so PostHog can join it
          // with the account if this visitor subsequently signs in.
          $process_person_profile: event.event === '$identify' || Boolean(identity)
            || (event.event === '$pageview' && typeof eventProperties(event.event, original).utm_campaign === 'string'),
          $geoip_disable: true,
        };
        // The real SDK also puts initial URLs/referrers in these top-level
        // person updates. They are outside properties and must be removed too.
        delete event.$set;
        delete event.$set_once;
        // The SDK moves approved top-level updates into properties.$set after
        // before_send. Writing only properties.$set here is silently discarded.
        if (identity && audience !== 'unknown') event.$set = {
          analytics_audience: audience, is_test: isTest === true, is_internal: audience === 'internal', ...surveyPerson,
        };
        return event;
      },
    });
    if (identity) client?.identify(identity);
    else if (sessionResolved && client?.get_distinct_id().startsWith("campus:")) client.reset();
    for (const item of queue) client?.capture(item.event, item.properties);
    queue = []; persistQueue();
    if (mounted) startReplay();
    return client;
  }).catch(() => { queue = []; return undefined; });
} else if (browser && !local && (!key || !host)) {
  console.warn('[Campus analytics] Configura PUBLIC_POSTHOG_KEY para activar métricas.');
}

export function selectedPlan(): 'free' | 'plus' | 'trial' | undefined {
  try { const selected = sessionStorage.getItem('campus-selected-plan');
    return selected === 'trial' || selected === 'free' || selected === 'plus' ? selected : undefined;
  } catch { return undefined; }
}
/** Universidad elegida en el selector de la home (se guarda solo si es una con Campus). Viaja en cada evento para partir los embudos por universidad. */
function homeUniversity(): Record<string, string> {
  try { const value = localStorage.getItem('campus-home-university'); return value ? { home_university: value } : {}; } catch { return {}; }
}
export function track(event: string, properties: Record<string, unknown> = {}): void {
  if (!browser || !allowedEvent(event)) return;
  if (surveyEvents.has(event) && (!safeSurveyProperties(event, properties).$survey_id || !surveyActive(properties.$survey_id))) return;
  const item = { event, properties: eventProperties(event, {
    ...(() => { try { return mcpHandoff(location.href, sessionStorage); } catch { return {}; } })(),
    page: analyticsPage(location.pathname), current_plan: currentPlan,
    ...(isTest!==undefined?{is_test:isTest}:{}),
    selected_plan: selectedPlan(),
    ...homeUniversity(),
    viewport: innerWidth < 761 ? 'mobile' : innerWidth < 1200 ? 'tablet' : 'desktop',
    environment: local ? 'development' : 'production',
    ...(entryEvents.has(event) && !local && key ? firstEntry(key) : {}), ...experimentProperties, ...properties,
    analytics_audience:audience,is_internal:audience==='internal',
    ...(isTest!==undefined||properties.is_test===true?{is_test:isTest===true||properties.is_test===true}:{}),
  }) };
  if (local) {
    try { const recent = JSON.parse(sessionStorage.getItem('campus-analytics-debug') ?? '[]');
      sessionStorage.setItem('campus-analytics-debug', JSON.stringify([...recent.slice(-99), item]));
    } catch { /* Analytics storage never blocks the app. */ }
    console.debug('[Campus analytics · local]', JSON.stringify(item));
  } else if (client) client.capture(item.event, item.properties);
  else if (key && host) { queue = [...queue.slice(-99), item]; persistQueue(); }
  if (event === 'campus_flow_failed') track('$exception', { ...item.properties, exception_source: 'handled_flow' });
}
export function captureException(error: unknown, source = 'handled_flow', properties: Record<string, unknown> = {}, details?: BrowserErrorDetails): void {
  if (!browser) return;
  try { track('$exception', { ...properties, ...browserException(error, source, location.origin, details) }); }
  catch { /* Error reporting must never create another unhandled error. */ }
}
// Variantes de experimentos ya vistas en esta página: viajan en cada evento que sigue
// (por ejemplo, el clic de instalación) para que PostHog compare las versiones.
const experimentProperties: Record<string, string> = {};
/**
 * La variante de un experimento para este visitante. Registra la exposición una vez.
 * Sin PostHog (vista local, sin clave o sin respuesta a tiempo) devuelve «control» y no
 * cuenta como exposición. En local se puede forzar con ?variante=test para revisar.
 */
export async function experimentVariant(flag: string, timeoutMs = 1200): Promise<string> {
  const variants = experiments[flag];
  if (!browser || !variants) return 'control';
  if (local) {
    const forced = new URLSearchParams(location.search).get('variante');
    return forced && variants.includes(forced) ? forced : 'control';
  }
  if (!key) return 'control';
  const variant = await Promise.race([
    clientReady.then(sdk => sdk?.getFlagVariant(flag)).catch(() => undefined),
    new Promise<undefined>(resolve => setTimeout(resolve, timeoutMs)),
  ]);
  if (!variant || !variants.includes(variant)) return 'control';
  if (experimentProperties[`$feature/${flag}`] !== variant) {
    experimentProperties[`$feature/${flag}`] = variant;
    track('$feature_flag_called', { $feature_flag: flag, $feature_flag_response: variant });
  }
  return variant;
}
export function analyticsHeaders(): Record<string, string> {
  const distinctId = local ? identity ?? localId : client?.get_distinct_id();
  const sessionId = local ? localSession : client?.get_session_id();
  return { ...(distinctId ? { 'X-POSTHOG-DISTINCT-ID': distinctId } : {}),
    ...(sessionId ? { 'X-POSTHOG-SESSION-ID': sessionId } : {}) };
}
export async function getPlusSurvey() {
  // Ordinary preview/test sessions still cannot request or answer a survey.
  const surveyId = activeSurveyId();
  if (local || !identity || !surveyId || currentPlan !== 'free') return;
  const owner = identity;
  const sdk = await clientReady;
  if (!sdk || identity !== owner) return;
  const survey = await sdk.getPlusSurvey({ analytics_audience: audience, is_test: String(isTest), is_internal: 'false',
    ...(surveyId === PLUS_QA_SURVEY_ID ? { qa_account: owner } : {}) }, surveyId);
  if (identity === owner && activeSurveyId() === surveyId && currentPlan === 'free') return survey;
}
export const canAnswerPlusSurvey = (owner: string) => identity === owner && Boolean(activeSurveyId()) && currentPlan === 'free';
export async function getClassesSurvey() {
  const surveyId = activeClassesSurveyId();
  if (local || !identity || !surveyId) return;
  const owner = identity;
  const sdk = await clientReady;
  if (!sdk || identity !== owner) return;
  const survey = await sdk.getPlusSurvey({ analytics_audience: audience, is_test: String(isTest), is_internal: 'false' }, surveyId);
  if (identity === owner && activeClassesSurveyId() === surveyId) return survey;
}
export const canAnswerClassesSurvey = (owner: string) => identity === owner && Boolean(activeClassesSurveyId());
export async function getClassFeedbackSurvey() {
  const surveyId = activeClassFeedbackSurveyId();
  if (local || !identity || !surveyId) return;
  const owner = identity;
  const sdk = await clientReady;
  if (!sdk || identity !== owner) return;
  const survey = await sdk.getPlusSurvey({ analytics_audience: audience, is_test: String(isTest), is_internal: 'false' }, surveyId);
  if (identity === owner && activeClassFeedbackSurveyId() === surveyId) return survey;
}
export const canAnswerClassFeedbackSurvey = (owner: string) => identity === owner && Boolean(activeClassFeedbackSurveyId());
export const canAnswerReviewFeedback = (owner: string) => identity === owner && activeReviewFeedback() && Boolean(client?.canRecordReplay());
export async function reviewFeedbackIdentity(owner: string) {
  if (local || !identity || identity !== owner || !activeReviewFeedback()) return;
  const sdk = await clientReady;
  if (!sdk || !canAnswerReviewFeedback(owner)) return;
  return { distinctId: owner, sessionId: sdk.get_session_id(), windowId: sdk.get_window_id() };
}
export function analyticsSession(session: CampusSession): void {
  if (!browser || session.accessUnavailable) return;
  sessionResolved = true;
  currentPlan = session.authenticated ? (session.plan === 'plus' ? 'plus' : 'free') : 'guest';
  audience=session.analyticsAudience??(session.authenticated?'unknown':'customer');
  isTest=session.authenticated&&session.plusTest===true?true:audience==='unknown'?undefined:audience==='test';
  // The server normalizes non-numeric/long Google subjects to an opaque
  // google_<sha256> ID. Raw provider subjects are not a browser contract.
  if (session.authenticated && /^campus:(?:google:[0-9]{8,32}|[a-zA-Z0-9_-]{8,100})$/.test(session.analyticsId ?? '')) {
    identity = session.analyticsId;
    if (!local && key) clearEntry();
    if (key) void syncCampaign(key);
    void syncMarketingPreference();
    if (!local && client && client.get_distinct_id() !== identity) client.identify(identity!);
  } else if (!session.authenticated && (identity || client?.get_distinct_id().startsWith('campus:'))) resetAnalytics();
  if (session.authenticated && identity && identity === session.analyticsId && completeAccountHandoff()) {
    track('campus_account_access_completed', { authenticated: true, university_confirmed: session.universityConfirmed === true,
      remaining: session.usage?.remaining, limit: session.usage?.limit });
  }
  const state = `${currentPlan}:${session.usage?.remaining}:${session.usage?.limit}`;
  const context = `${analyticsPage(location.pathname)}:${session.authenticated ? identity ?? 'account' : 'guest'}`;
  const firstReady = readyContext !== context;
  if (!firstReady && lastSessionState === state) return;
  readyContext = context; lastSessionState = state;
  track(firstReady ? 'campus_session_ready' : 'campus_usage_updated', { authenticated: session.authenticated, remaining: session.usage?.remaining, limit: session.usage?.limit });
}
export function resetAnalytics(forgetCampaign = false): void {
  pauseReplay();
  // The next person on a shared browser must not inherit this account's entry channel.
  if (browser) clearFirstEntry();
  if (browser && forgetCampaign) clearCampaign();
  if (browser && forgetCampaign) clearMarketingPreference();
  if (browser) { try { clearMcpHandoff(sessionStorage); } catch { /* Optional. */ } }
  identity = undefined; currentPlan = 'guest'; isTest = false;audience='customer';
  readyContext = ''; lastSessionState = '';
  queue = [];
  if (browser && !local) persistQueue();
  if (!local) client?.reset();
  seen = new Set();
}
function locationFor(element: Element): string {
  if (element.closest('[data-connector-provider-action]')) return 'connector_guide';
  if (element.closest('[data-tool-result-cta]')) return 'tool_result';
  if (element.closest('.tools-bottom')) return 'tool_footer';
  if (element.closest('[data-review-invite]')) return 'review_invite';
  if (element.closest('[data-review-gate]')) return 'review_gate';
  if (element.closest('[data-reserva]')) return 'verano_banner';
  if (element.closest('.site-header')) return 'header';
  if (element.closest('.footer')) return 'footer';
  if (element.closest('.cp-plan--plus, .home-v2 .plan--plus')) return 'plus';
  // En la home nueva la clase gratis de Campito vive dentro de la tarjeta Gratis.
  if (element.closest('.cp-plan-trial, .home-v2 .plan--free a[href="/campito/"]')) return 'trial';
  if (element.closest('.cp-plan--free, .home-v2 .plan--free')) return 'free';
  // El botón fijo de la portada es el mismo llamado de arriba, siempre a la vista.
  if (element.closest('.cp-hero, .hv-hero, [data-cta="hero"], [data-cta="fijo"]')) return 'hero';
  if (element.closest('#investigacion')) return 'research';
  if (element.closest('.cp-final, [data-cta="final"]')) return 'closing';
  if (element.closest('[data-pass-cta]')) return 'professor_profile_cta';
  if (element.closest('.prof-public__ask')) return 'professor_profile';
  if (element.closest('[data-plus-promo]')) return 'plus_promo';
  if (element.closest('[data-welcome]')) return 'welcome';
  if (element.closest('[data-app-plan-card]')) return 'sidebar_plan';
  return location.pathname.startsWith('/app/') ? 'app' : 'other';
}
let webView: { properties: Record<string, unknown>; started: number; scroll: ScrollDepth } | undefined;
let vitals: ReturnType<typeof startWebVitals> | undefined;
function measureScroll(): void {
  webView?.scroll.measure(document.scrollingElement ?? document.documentElement);
}
function leavePage(): void {
  if (!webView) return;
  const { utm_source: _source, utm_medium: _medium, utm_campaign: _campaign, utm_content: _content, ...pageProperties } = webView.properties;
  track('$pageleave', { ...pageProperties,
    ...webView.scroll.properties(),
    $prev_pageview_id: webView.properties.$pageview_id,
    $prev_pageview_pathname: webView.properties.$pathname,
    $prev_pageview_duration: Math.max(0, (performance.now() - webView.started) / 1000) });
  webView = undefined;
}
function trackPage(): void {
  // Astro emits page-load initially too. Route identity excludes conversation
  // IDs, hashes and queries, and avoids a duplicate for the same loaded page.
  const page = analyticsPage(location.pathname);
  if (viewPath === location.pathname) return;
  leavePage();
  viewPath = location.pathname; seen = new Set();
  if (!local && key && !identity) rememberEntry(key);
  if (key) { rememberCampaign(key); void syncCampaign(key); }
  webView = { started: performance.now(), scroll: new ScrollDepth(), properties: {
    ...webPageProperties(location.pathname, location.origin, document.referrer, innerWidth, location.search), page, $pageview_id: crypto.randomUUID(),
  } };
  measureScroll();
  track('$pageview', webView.properties);
  const connectorGuide = document.querySelector<HTMLElement>('[data-connector-guide]')?.dataset.connectorGuide;
  track('campus_page_viewed', { page, connector_guide: connectorGuide }); observer?.disconnect(); clearSectionTimers(); visibleHeadings.clear();
  if (typeof IntersectionObserver === 'undefined') return;
  observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const element = entry.target as HTMLElement;
      if (entry.isIntersecting && (!element.dataset.veranoPrograma || entry.intersectionRatio >= 0.5)) {
        visibleHeadings.add(element); scheduleSectionView(element);
      }
      else { visibleHeadings.delete(element); clearTimeout(sectionTimers.get(element)); sectionTimers.delete(element); }
    }
  }, { threshold: 0.5 });
  const veranoCta = document.querySelector<HTMLElement>('a[data-verano-programa]');
  if (veranoCta) observer.observe(veranoCta);
  const sections: Record<string, string> = { '#planes': 'plans', '#incluye': 'features', '#trabajos': 'assignments', '#en-clase': 'in_class', '#examen': 'exam_review', '#investigacion': 'research', '#como-empezar': 'onboarding', '.cp-faq': 'faq', '.cp-final': 'closing' };
  const plusOffer=document.querySelector<HTMLElement>('.cp-plan--plus, .home-v2 .plan--plus');
  if(plusOffer){plusOffer.dataset.analyticsSection='plus_offer';observer.observe(plusOffer);}
  for (const [selector, section] of Object.entries(sections)) {
    const container = document.querySelector(selector);
    const heading = container?.querySelector<HTMLElement>('h2');
    if (heading) { heading.dataset.analyticsSection = section; observer.observe(heading); }
  }
}
export function setupAnalytics(): void {
  if (mounted) return; mounted = true;
  trackPage();
  startReplay();
  if (webView && (local || key)) {
    vitals = startWebVitals(properties => track('$web_vitals', properties), webView.properties);
  }
  document.addEventListener('astro:before-swap', () => { pauseReplay(); measureScroll(); leavePage(); viewPath = ''; });
  document.addEventListener('astro:page-load', trackPage);
  document.addEventListener('astro:page-load', startReplay);
  window.addEventListener('scroll', measureScroll, { passive: true });
  window.addEventListener('scrollend', measureScroll, { passive: true });
  window.addEventListener('resize', measureScroll, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') clearSectionTimers();
    else visibleHeadings.forEach(scheduleSectionView);
  });
  window.addEventListener('pagehide', () => { measureScroll(); leavePage(); clearSectionTimers(); visibleHeadings.clear(); });
  window.addEventListener('pageshow', event => {
    if (event.persisted) { viewPath = ''; trackPage(); if (webView) vitals?.restore(webView.properties); }
  });
  document.addEventListener('click', event => {
    const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
    if (!anchor) return;
    const url = new URL(anchor.href, location.origin);
    const loc = locationFor(anchor);
    // /login/?return=... es el mismo paso de cuenta que ir a Google: la página de origen conserva el registro.
    const startsAuth = (to: URL) => { const path = to.pathname.replace(/\/$/, ''); return path === '/api/app/auth/start' || (path === '/login' && to.searchParams.has('return')); };
    const support = url.origin === 'https://wa.me' && url.pathname === '/51946189585';
    const provider = ({ 'chatgpt.com': 'chatgpt', 'claude.ai': 'claude', 'gemini.google.com': 'gemini' } as Record<string, string>)[url.hostname];
    // La ficha de Campito en la Chrome Web Store: es la instalación, aunque salga del sitio.
    const store = url.hostname === 'chromewebstore.google.com';
    if (!support && !provider && !store && url.origin !== location.origin) return;
    // Saltos dentro de la misma página (índice de momentos, «Pedir Campus»): no son clics a un destino.
    if (url.origin === location.origin && url.pathname === location.pathname && url.hash && !['#planes', '#incluye'].includes(url.hash)) return;
    const plan = ['free', 'plus', 'trial'].includes(loc) ? loc : undefined;
    const target = support ? 'whatsapp' : store ? 'campito_install' : provider ? 'connect' : startsAuth(url) ? 'auth'
      : url.hash === '#planes' ? 'plans' : url.hash === '#incluye' ? 'features' : analyticsPage(url.pathname);
    const managingPlus = anchor.hasAttribute('data-profile-manage') || currentPlan === 'plus';
    const intent = support ? 'support' : store ? 'install' : loc === 'professor_profile' && target === 'assistant' ? 'ask' : target === 'plus' ? managingPlus ? 'navigate' : 'plus' : plan ?? (target === 'auth' ? 'signup' : target === 'connect' ? 'connect' : ['turnitin_app', 'turnitin'].includes(target) ? 'turnitin' : (target === 'app' && loc !== 'app') || (target === 'start' && loc === 'verano_banner') ? 'trial' : 'navigate');
    if (['trial', 'free', 'plus'].includes(intent)) {
      try { sessionStorage.setItem('campus-selected-plan', intent); } catch { /* Optional. */ }
    }
    // Va a conectar su IA: un enlace a ChatGPT/Claude/Gemini o la página /app/copilot/ (target
    // 'connect'), desde donde copia la URL del conector. Si inicia sesión desde su IA y no en la
    // app, el relay une esta visita con su cuenta.
    if (target === 'connect' && !local) {
      const cookie = webVisitorCookie(client?.anonymous_id(), location.hostname);
      if (cookie) { try { document.cookie = cookie; } catch { /* Optional. */ } }
    }
    if (target === 'auth') {
      if (!local && key && !identity) rememberEntry(key, true);
      if (currentPlan === 'guest') beginAccountHandoff(url.searchParams.get('return') ?? location.pathname);
    }
    const veranoPrograma = loc === 'verano_banner' ? anchor.dataset.veranoPrograma : undefined;
    // Un toque también confirma la vista si ocurre antes de los 800 ms.
    if (veranoPrograma && event.isTrusted) trackVeranoCtaView(veranoPrograma, target);
    track('campus_cta_clicked', { location: loc, target, intent, provider, verano_program: veranoPrograma });
  });
  document.addEventListener('toggle', event => {
    if (!(event.target instanceof HTMLDetailsElement) || !event.target.open) return;
    const details = event.target;
    const group = details.closest('#investigacion') ? 'research' : details.closest('#faq, .cp-faq') ? 'faq' : null;
    if (group) track('campus_details_opened', { section: group,
      position: Array.from(details.parentElement?.querySelectorAll('details') ?? []).indexOf(details) + 1 });
  }, true);
}

// Install before the lazy analytics SDK finishes, so startup errors queue too.
if (browser && typeof window.addEventListener === 'function') startBrowserErrorTracking(window, track);
