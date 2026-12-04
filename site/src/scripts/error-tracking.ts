// Exceptions use the existing analytics transport and identity. Never export
// messages, rejection values, DOM text, arbitrary URLs or source-code context.
// Única excepción: el identificador que nombra un ReferenceError. Es un nombre de código, nunca un dato del alumno.
import { safeAnalyticsProperties } from './analytics-contract.ts';
const types = new Set(['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError', 'EvalError', 'AggregateError', 'AbortError']);
const sources = new Set(['window_error', 'unhandled_rejection', 'handled_flow']);
const origins = new Set(['first_party', 'cross_origin', 'extension', 'unavailable']);
const codes = new Set(['exception', 'opaque_script', 'resize_observer_loop', 'unknown']);
// Bundles de Astro y los scripts clásicos propios de la app (inline externalizados y el arranque de sesión).
const asset = /^\/(?:_astro\/[A-Za-z0-9_.-]{1,240}\.m?js|assets\/campus-bootstrap-[a-f0-9]{8,64}\.js|campus-session-bootstrap\.js)$/;
const extensionProtocols = new Set(['chrome-extension:', 'moz-extension:', 'safari-web-extension:', 'safari-extension:']);
// Solo un identificador sacado del texto fijo del motor para ReferenceError, nunca texto libre.
const identifier = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/;
const missingPatterns = [/^(\S+) is not defined$/, /^Can't find variable: (\S+)$/, /^Cannot access '(\S+)' before initialization$/,
  /^can't access lexical declaration '(\S+)' before initialization$/];
type Frame = { filename: string; lineno: number; colno: number; in_app: true };
export type BrowserErrorDetails = { filename?: unknown; lineno?: unknown; colno?: unknown; message?: unknown };
const coordinate = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100_000_000;

function stackFrom(error: unknown, origin: string): { frames: Frame[]; origin: string } {
  const stack = error instanceof Error ? error.stack : undefined;
  if (typeof stack !== 'string') return { frames: [], origin: 'unavailable' };
  const frames: Frame[] = [];
  let firstParty = false, extension = false, crossOrigin = false;
  // V8 has a message header; Firefox/Safari start with the throwing frame.
  // The matcher ignores headers without discarding either browser's frame.
  for (const line of stack.split('\n').slice(0, 51)) {
    const match = line.match(/([a-z][a-z-]*:\/\/[^\s()]+):(\d+):(\d+)\)?$/);
    if (!match) continue;
    try {
      const url = new URL(match[1]);
      if (extensionProtocols.has(url.protocol)) { extension = true; continue; }
      if (!['https:', 'http:'].includes(url.protocol)) continue;
      if (url.origin !== origin) { crossOrigin = true; continue; }
      firstParty = true;
      const lineno = Number(match[2]), colno = Number(match[3]);
      if (!url.search && !url.hash && asset.test(url.pathname) && coordinate(lineno) && coordinate(colno)) {
        frames.push({ filename: url.pathname, lineno, colno, in_app: true });
      }
    } catch { /* Ignore malformed frames. */ }
  }
  // Un frame de extensión en cualquier parte indica que el fallo no vino solo del código de la página.
  const where = extension ? 'extension' : firstParty ? 'first_party' : crossOrigin ? 'cross_origin' : 'unavailable';
  return { frames: frames.reverse(), origin: where }; // PostHog expects oldest to newest.
}

function missingIdentifier(error: unknown): string | undefined {
  if (!(error instanceof Error) || error.name !== 'ReferenceError' || typeof error.message !== 'string') return;
  for (const pattern of missingPatterns) {
    const name = error.message.match(pattern)?.[1];
    if (name && identifier.test(name)) return name;
  }
}

export function browserException(error: unknown, source: string, origin: string, details?: BrowserErrorDetails): Record<string, unknown> {
  let name = 'Error', frames: Frame[] = [], sourceOrigin = 'unavailable', code = 'unknown', missing: string | undefined;
  try {
    if (error instanceof Error && types.has(error.name)) name = error.name;
    ({ frames, origin: sourceOrigin } = stackFrom(error, origin));
    missing = missingIdentifier(error);
    if (error instanceof Error) code = 'exception';
    if (details?.message === 'Script error.') code = 'opaque_script';
    if (details?.message === 'ResizeObserver loop completed with undelivered notifications.'
      || details?.message === 'ResizeObserver loop limit exceeded') code = 'resize_observer_loop';
    if (typeof details?.filename === 'string' && details.filename) {
      const url = new URL(details.filename);
      if (extensionProtocols.has(url.protocol)) sourceOrigin = 'extension';
      else if (['https:', 'http:'].includes(url.protocol) && sourceOrigin !== 'extension') sourceOrigin = url.origin === origin ? 'first_party' : 'cross_origin';
      if (!frames.length && url.origin === origin && !url.search && !url.hash && asset.test(url.pathname)
        && coordinate(details.lineno) && coordinate(details.colno)) {
        frames = [{ filename: url.pathname, lineno: details.lineno, colno: details.colno, in_app: true }];
      }
    }
    if (frames.length && sourceOrigin !== 'extension') sourceOrigin = 'first_party';
  } catch { /* Even a hostile rejection object must not break analytics. */ }
  return safeExceptionProperties({ exception_type: name, exception_source: source, exception_frames: frames,
    exception_origin: sourceOrigin, exception_code: code, ...(missing ? { exception_missing: missing } : {}) });
}

/** Rebuild the payload at every boundary, including persisted queues. */
export function safeExceptionProperties(input: Record<string, unknown>): Record<string, unknown> {
  const safe = safeAnalyticsProperties(input);
  const name = types.has(input.exception_type as string) ? input.exception_type as string : 'Error';
  const source = sources.has(input.exception_source as string) ? input.exception_source as string : 'handled_flow';
  const sourceOrigin = origins.has(input.exception_origin as string) ? input.exception_origin as string : 'unavailable';
  const code = codes.has(input.exception_code as string) ? input.exception_code as string : 'unknown';
  const missing = name === 'ReferenceError' && typeof input.exception_missing === 'string' && identifier.test(input.exception_missing)
    ? input.exception_missing : undefined;
  const frames: Frame[] = Array.isArray(input.exception_frames) ? input.exception_frames.slice(-50).flatMap(frame =>
    frame && typeof frame === 'object' && typeof frame.filename === 'string' && asset.test(frame.filename)
      && coordinate(frame.lineno) && coordinate(frame.colno)
      ? [{ filename: frame.filename, lineno: frame.lineno, colno: frame.colno, in_app: true as const }] : []) : [];
  // Callers supply only the already-filtered page/step/error_kind contract.
  const signature = [source, safe.page, safe.step, safe.error_kind, name, ...(missing ? [missing] : []),
    ...frames.map(frame => `${frame.filename}:${frame.lineno}:${frame.colno}`),
    ...(!frames.length && (sourceOrigin !== 'unavailable' || ['opaque_script', 'resize_observer_loop'].includes(code))
      ? [sourceOrigin, code] : [])].join(':');
  let hash = 2166136261;
  for (let i = 0; i < signature.length; i++) hash = Math.imul(hash ^ signature.charCodeAt(i), 16777619);
  const fingerprint = `campus-web:${(hash >>> 0).toString(16).padStart(8, '0')}`;
  const label = source === 'handled_flow' ? 'CampusWebFlowFailure' : name;
  return {
    exception_type: name, exception_source: source, exception_frames: frames,
    exception_origin: sourceOrigin, exception_code: code, ...(missing ? { exception_missing: missing } : {}),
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
