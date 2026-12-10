import { canAnswerReviewFeedback, reviewFeedbackIdentity, track } from './analytics';
import { REVIEW_FEEDBACK_SURVEY_ID as surveyId, safeSurveyProperties, surveyEvents } from './plus-survey-contract';
import type { PostHog, CaptureResult } from 'posthog-js/dist/module.full.no-external.js';
import type { CampusSession } from './campus-session';

// Only PostHog's native renderer draws this popup. Campus keeps its existing
// privacy boundary, consent, identity and reliable event transport.
let nativeClient: PostHog | undefined;
const seenOwners = new Set<string>();
const storageKey = (owner: string) => `campus-review-feedback-seen:${surveyId}:${owner}`;
const seen = (owner: string) => { if (seenOwners.has(owner)) return true; try { return localStorage.getItem(storageKey(owner)) === '1'; } catch { return false; } };

export function createReviewFeedbackPopup() {
  let disposed = false, generation = 0, owner = '', requested = false;
  let stopFlags = () => {}, stopSurveys = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stopWaiting = () => { stopFlags(); stopSurveys(); if (timer) clearTimeout(timer); timer = undefined; };
  function hide() {
    // The pinned native renderer exposes its own close control in an open
    // shadow root. Use that control so it performs its normal dismissal.
    document.querySelector(`.PostHogSurvey-${surveyId}`)?.shadowRoot
      ?.querySelector<HTMLButtonElement>('button[aria-label="Close survey"]')?.click();
    generation++; requested = false; stopWaiting();
    nativeClient?.cancelPendingSurvey(surveyId);
    nativeClient?.set_config({ disable_surveys: true, advanced_disable_feature_flags: true });
  }
  window.addEventListener('pagehide', hide);
  async function show(session?: CampusSession) {
    const candidate = session?.analyticsId;
    if (disposed || !session?.authenticated || !candidate || session.accessBlocked || session.accessUnavailable
      || session.analyticsAudience !== 'customer' || session.plusTest || seen(candidate)) return;
    const key = import.meta.env.PUBLIC_POSTHOG_KEY;
    if (!key || import.meta.env.DEV) return;
    hide();
    const current = ++generation;
    const identity = await reviewFeedbackIdentity(candidate);
    if (!identity || disposed || current !== generation || seen(candidate)) return;
    const { default: posthog } = await import('posthog-js/dist/module.full.no-external.js');
    if (disposed || current !== generation || !canAnswerReviewFeedback(candidate) || seen(candidate)) return;
    owner = candidate;
    const valid = () => !disposed && current === generation && canAnswerReviewFeedback(owner);
    const config = {
      api_host: `${location.origin}/c-events`, defaults: '2026-08-30' as const,
      persistence: 'memory' as const, bootstrap: { distinctID: owner, sessionID: identity.sessionId, isIdentifiedID: true },
      person_profiles: 'never' as const, api_transport: 'fetch' as const, disable_beacon: true,
      fetch_options: { credentials: 'omit' as const, cache: 'no-store' as const }, respect_dnt: true,
      autocapture: false, capture_pageview: false, capture_pageleave: false,
      capture_dead_clicks: false, capture_heatmaps: false, capture_performance: false,
      save_campaign_params: false, save_referrer: false, disable_session_recording: true,
      disable_product_tours: true, disable_conversations: true, disable_external_dependency_loading: true,
      disable_surveys: false, disable_surveys_automatic_display: true,
      advanced_disable_feature_flags: false, advanced_only_evaluate_survey_feature_flags: true, advanced_disable_toolbar_metrics: true,
      before_send: (event: CaptureResult | null) => {
        if (!valid() || !event || !surveyEvents.has(event.event) || event.properties.$survey_id !== surveyId) return null;
        const properties = safeSurveyProperties(event.event, { ...event.properties, $survey_iteration: event.properties.$survey_iteration ?? null });
        if (!properties.$survey_id) return null;
        if (event.event === 'survey shown') {
          seenOwners.add(owner);
          try { localStorage.setItem(storageKey(owner), '1'); } catch { /* PostHog also remembers this account remotely. */ }
          stopWaiting();
        }
        track(event.event, properties);
        // The existing official JS Lite client sends it once, with the
        // established account and survey-only property allowlist.
        return null;
      },
    };
    if (!nativeClient) nativeClient = posthog.init(key, config, 'campusReviewFeedback');
    else {
      nativeClient.set_config(config);
      if (nativeClient.get_distinct_id() !== owner) { nativeClient.reset(); nativeClient.identify(owner); }
    }
    const sdk = nativeClient;
    if (!sdk) return;
    sdk.setPersonPropertiesForFlags({ analytics_audience: 'customer', is_test: 'false', is_internal: 'false' });
    const tryShow = () => {
      if (!valid() || requested || seen(owner)) return;
      sdk.getActiveMatchingSurveys(surveys => {
        if (!valid() || requested || seen(owner) || !surveys.some(s => s.id === surveyId && s.type === 'popover')) return;
        requested = true;
        sdk.displaySurvey(surveyId, { displayType: 'popover', ignoreConditions: false, ignoreDelay: false });
      });
    };
    stopSurveys = sdk.onSurveysLoaded(tryShow);
    stopFlags = sdk.onFeatureFlags(tryShow);
    timer = setTimeout(stopWaiting, 10000);
    tryShow();
  }
  return { show: (session?: CampusSession) => show(session).catch(() => { /* Optional feedback must never block another review. */ }),
    hide, dispose: () => { hide(); disposed = true; window.removeEventListener('pagehide', hide); } };
}
