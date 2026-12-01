// Exceptions use the existing analytics transport and identity. Never export
// messages, rejection values, DOM text, arbitrary URLs or source-code context.
import { safeAnalyticsProperties } from './analytics-contract.ts';
const types = new Set(['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError', 'EvalError', 'AggregateError', 'AbortError']);
const sources = new Set(['window_error', 'unhandled_rejection', 'handled_flow']);
const origins = new Set(['first_party', 'cross_origin', 'unavailable']);
const codes = new Set(['exception', 'opaque_script', 'resize_observer_loop', 'unknown']);
const asset = /^\/_astro\/[A-Za-z0-9_.-]{1,240}\.m?js$/;
type Frame = { filename: string; lineno: number; colno: number; in_app: true };
export type BrowserErrorDetails = { filename?: unknown; lineno?: unknown; colno?: unknown; message?: unknown };
const coordinate = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100_000_000;

function framesFrom(error: unknown, origin: string): Frame[] {
  const stack = error instanceof Error ? error.stack : undefined;
  if (typeof stack !== 'string') return [];
  const frames: Frame[] = [];
  // V8 has a message header; Firefox/Safari start with the throwing frame.
  // The matcher ignores headers without discarding either browser's frame.
  for (const line of stack.split('\n').slice(0, 51)) {
    const match = line.match(/(https?:\/\/[^\s()]+):(\d+):(\d+)\)?$/);
    if (!match) continue;
    try {
      const url = new URL(match[1]);
      const lineno = Number(match[2]), colno = Number(match[3]);
      if (url.origin === origin && !url.search && !url.hash && asset.test(url.pathname) && coordinate(lineno) && coordinate(colno)) {
        frames.push({ filename: url.pathname, lineno, colno, in_app: true });
      }
    } catch { /* Ignore malformed or cross-origin frames. */ }
  }
  return frames.reverse(); // PostHog expects oldest to newest.
}

export function browserException(error: unknown, source: string, origin: string, details?: BrowserErrorDetails): Record<string, unknown> {
  let name = 'Error', frames: Frame[] = [], sourceOrigin = 'unavailable', code = 'unknown';
  try {
    if (error instanceof Error && types.has(error.name)) name = error.name;
    frames = framesFrom(error, origin);
    if (error instanceof Error) code = 'exception';
    if (details?.message === 'Script error.') code = 'opaque_script';
    if (details?.message === 'ResizeObserver loop completed with undelivered notifications.'
      || details?.message === 'ResizeObserver loop limit exceeded') code = 'resize_observer_loop';
    if (typeof details?.filename === 'string' && details.filename) {
      const url = new URL(details.filename);
      if (['https:', 'http:'].includes(url.protocol)) sourceOrigin = url.origin === origin ? 'first_party' : 'cross_origin';
      if (!frames.length && url.origin === origin && !url.search && !url.hash && asset.test(url.pathname)
        && coordinate(details.lineno) && coordinate(details.colno)) {
        frames = [{ filename: url.pathname, lineno: details.lineno, colno: details.colno, in_app: true }];
      }
    }
    if (frames.length) sourceOrigin = 'first_party';
  } catch { /* Even a hostile rejection object must not break analytics. */ }
  return safeExceptionProperties({ exception_type: name, exception_source: source, exception_frames: frames,
    exception_origin: sourceOrigin, exception_code: code });
}

/** Rebuild the payload at every boundary, including persisted queues. */
export function safeExceptionProperties(input: Record<string, unknown>): Record<string, unknown> {
  const safe = safeAnalyticsProperties(input);
  const name = types.has(input.exception_type as string) ? input.exception_type as string : 'Error';
  const source = sources.has(input.exception_source as string) ? input.exception_source as string : 'handled_flow';
  const sourceOrigin = origins.has(input.exception_origin as string) ? input.exception_origin as string : 'unavailable';
  const code = codes.has(input.exception_code as string) ? input.exception_code as string : 'unknown';
  const frames: Frame[] = Array.isArray(input.exception_frames) ? input.exception_frames.slice(-50).flatMap(frame =>
    frame && typeof frame === 'object' && typeof frame.filename === 'string' && asset.test(frame.filename)
      && coordinate(frame.lineno) && coordinate(frame.colno)
      ? [{ filename: frame.filename, lineno: frame.lineno, colno: frame.colno, in_app: true as const }] : []) : [];
  // Callers supply only the already-filtered page/step/error_kind contract.
  const signature = [source, safe.page, safe.step, safe.error_kind, name,
    ...frames.map(frame => `${frame.filename}:${frame.lineno}:${frame.colno}`),
    ...(!frames.length && (sourceOrigin !== 'unavailable' || ['opaque_script', 'resize_observer_loop'].includes(code))
      ? [sourceOrigin, code] : [])].join(':');
  let hash = 2166136261;
  for (let i = 0; i < signature.length; i++) hash = Math.imul(hash ^ signature.charCodeAt(i), 16777619);
  const fingerprint = `campus-web:${(hash >>> 0).toString(16).padStart(8, '0')}`;
  const label = source === 'handled_flow' ? 'CampusWebFlowFailure' : name;
  return {
    exception_type: name, exception_source: source, exception_frames: frames,
    exception_origin: sourceOrigin, exception_code: code,
    $exception_list: [{ type: label, value: source === 'handled_flow' ? `${safe.step ?? 'other'}:${safe.error_kind ?? 'unknown'}` : name,
      ...(frames.length ? { stacktrace: { frames } } : {}),
      mechanism: { type: source, handled: source === 'handled_flow', synthetic: source === 'handled_flow' } }],
    $exception_fingerprint: fingerprint, $exception_level: 'error', $exception_handled: source === 'handled_flow',
  };
}

export function startBrowserErrorTracking(target: Window, report: (error: unknown, source: string, details?: BrowserErrorDetails) => void): void {
  target.addEventListener('error', event => {
    // Resource load errors have no ErrorEvent; don't inspect DOM targets.
    if ('error' in event && (event.error || event.message)) report(event.error, 'window_error', event);
  });
  target.addEventListener('unhandledrejection', event => report(event.reason, 'unhandled_rejection'));
}
