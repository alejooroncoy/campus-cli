import { forgetReport } from "../lib/campu-report-cache";
import {reconcilePushOwner} from './proactive-device';
import { ACCOUNT_HANDOFF_KEY } from './account-onboarding';
import { analyticsSession, resetAnalytics } from "./analytics";
import { notifySessionLogout, publishSessionIdentity } from "./session-sync";
import { CONVERSATION_DRAFTS_KEY, GUEST_DRAFT_HANDOFF_KEY } from "./conversation-drafts";
import { carryGuestUniversity } from './guest-university';
import { forgetOfflineOwner } from '../lib/library-offline.ts';
export type CampusSession = {
  analyticsId?: string;
  analyticsAudience?: 'customer'|'internal'|'test'|'unknown';
  authenticated: boolean;
  /** Todavía no usó su mes gratis. */
  freePending?: boolean;
  /** Fin de sus días gratis, si los tiene. */
  freeUntil?: string;
  planByRole?: boolean;
  email?: string;
  plan?: string;
  plusTest?: boolean;
  aiReady: boolean;
  accessBlocked?: boolean;
  accessUnavailable?: boolean;
  university?: { id: number | null; name: string; shortName: string | null } | null;
  universityConfirmed?: boolean;
  profesAvailable?: boolean;
  features?: { schedulePlanning: boolean };
  usage?: { remaining: number; limit: number; period: string };
  // Pregunta de muestra para invitados. Solo la ofrece el backend cuando está encendida y con cupo.
  guestSample?: { available: boolean; remaining: number; limit: number };
  banner?: {
    connected: boolean;
    fullName?: string | null;
    career?: string | null;
    entryYear?: number | null;
    catalogTerm?: string | null;
    enrolledCount?: number;
    projectedCount?: number;
  };
};

export type CampusProfilePreview = {
  authenticated: boolean;
  savedAt?: number;
  cleanName?: string;
  shortName?: string;
  initials?: string;
  subTitle?: string;
  bannerConnected?: boolean;
  plan?: string;
  plusTest?: boolean;
  remaining?: number;
  period?: string;
  accessUnavailable?: boolean;
};

declare global {
  interface Window {
    __campusSessionBootstrap?: { promise: Promise<CampusSession> };
  }
}

// Display data only: never use this snapshot to grant access or enable actions.
export function getCampusProfilePreview(): CampusProfilePreview | null {
  try {
    const raw = sessionStorage.getItem("campus_ui_profile");
    const profile = raw ? JSON.parse(raw) as CampusProfilePreview : null;
    return profile?.authenticated && typeof profile.savedAt === "number"
      && Date.now() - profile.savedAt < 15 * 60 * 1000 ? profile : null;
  } catch { return null; }
}

let cachedSession: CampusSession | undefined;
let pendingSession: Promise<CampusSession> | undefined;

export function getCampusSession(forceRefresh = false): Promise<CampusSession> {
  if (forceRefresh) {
    cachedSession = undefined;
    pendingSession = undefined;
    if (typeof window !== "undefined") delete window.__campusSessionBootstrap;
  }
  if (cachedSession) return Promise.resolve(cachedSession);
  if (pendingSession) return pendingSession;

  const early = typeof window !== "undefined" ? window.__campusSessionBootstrap : undefined;
  const request = early?.promise ?? fetch("/api/app/session/", {
    credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(8000),
  }).then(async response => {
    if (!response.ok) throw new Error("No se pudo comprobar la sesión.");
    return response.json() as Promise<CampusSession>;
  });
  if (typeof window !== "undefined" && !early) window.__campusSessionBootstrap = { promise: request };

  const pending = request.then(async value => {
    // A response from before logout/refresh must not repopulate the session.
    if (pendingSession !== pending) return getCampusSession();
    value = await carryGuestUniversity(value, () => pendingSession === pending);
    if (pendingSession !== pending) return getCampusSession();
    if (pendingSession === pending) {
      if(!value.accessUnavailable)await reconcilePushOwner(value.authenticated?(value.analyticsId??value.email??null):null).catch(()=>{});
      // Otra cuenta o ninguna: el reporte guardado de este navegador ya no es suyo.
      if (!value.accessUnavailable)
        forgetReport(value.authenticated ? (value.analyticsId ?? value.email ?? "authenticated") : null);
      await publishSessionIdentity(value, () => pendingSession === pending);
      if (pendingSession !== pending) return getCampusSession();
      if (value.accessUnavailable) {
        pendingSession = undefined;
        if (typeof window !== "undefined") delete window.__campusSessionBootstrap;
      } else {
        cachedSession = value;
        try { analyticsSession(value); } catch { /* Metrics must never invalidate a verified session. */ }
      }
    }
    return value;
  }).catch(error => {
    if (pendingSession !== pending) return getCampusSession();
    if (pendingSession === pending) {
      pendingSession = undefined;
      if (typeof window !== "undefined") delete window.__campusSessionBootstrap;
    }
    throw error;
  });
  pendingSession = pending;
  return pending;
}

export function clearCampusSession(notify = true): void {
  try { forgetOfflineOwner(localStorage); } catch { /* Local storage may be unavailable. */ }
  try {
    // Sin estas marcas /app no vuelve a mostrar la pantalla de quien ya salió.
    localStorage.removeItem("campus_signed_in");
    localStorage.removeItem("campus_home_ok");
  } catch { /* Local storage may be unavailable. */ }
  forgetReport();
  cachedSession = undefined;
  pendingSession = undefined;
  if (typeof window !== "undefined") delete window.__campusSessionBootstrap;
  try {
    sessionStorage.removeItem("campus_ui_profile");
    sessionStorage.removeItem(CONVERSATION_DRAFTS_KEY);
    sessionStorage.removeItem(GUEST_DRAFT_HANDOFF_KEY);
    sessionStorage.removeItem(ACCOUNT_HANDOFF_KEY);
    sessionStorage.removeItem("campus-question");
  } catch { /* Storage is optional. */ }
  if (typeof window !== "undefined") {
    try { resetAnalytics(true); } catch { /* Logout also works when analytics is unavailable. */ }
  }
  if (notify && typeof window !== "undefined") notifySessionLogout();
}

export function canConnectMiupc(session: CampusSession): boolean {
  return session.authenticated && session.universityConfirmed === true
    && session.profesAvailable !== false && session.university?.shortName === "UPC";
}
