// Exceptions use the existing analytics transport and identity. Never export
// messages, rejection values, DOM text, arbitrary URLs or source-code context.
// Única excepción: el identificador que nombra un ReferenceError. Es un nombre de código, nunca un dato del alumno.
import { safeAnalyticsProperties } from './analytics-contract.ts';
const types = new Set(['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError', 'EvalError', 'AggregateError', 'AbortError']);
const sources = new Set(['window_error', 'unhandled_rejection', 'handled_flow']);
const origins = new Set(['first_party', 'cross_origin', 'extension', 'unavailable']);
const codes = new Set(['exception', 'opaque_script', 'resize_observer_loop', 'unknown']);
// Bundles de Astro y los scripts clásicos propios de la app (inline externalizados y el arranque de sesión).
const asset = /^\/(?:_astro\/[A-Za-z0-9_.-]{1,240}\.m?js|assets\/campus-bootstrap-[a-f0-9]{8,64}\.js|campus-(?:session|conversation)-bootstrap\.js)$/;
// Los arranques se cargan con una versión fija (?v=4); solo esa forma de query se acepta y nunca se exporta.
const versioned = /^\/campus-(?:session|conversation)-bootstrap\.js$/;
const allowedQuery = (url: URL) => !url.hash && (!url.search || (versioned.test(url.pathname) && /^\?v=\d{1,4}$/.test(url.search)));
// Esquema anclado y líneas acotadas: una regex sin ancla tarda más de 1 s con un mensaje largo.
const frameUrl = /(?:^|[\s(@])((?:https?|chrome-extension|moz-extension|safari-(?:web-)?extension):\/\/[^\s()]+):(\d+):(\d+)\)?$/;
const maxFrameLine = 2_000;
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
  // V8 antepone el mensaje (texto libre, puede tener URLs): ahí solo cuentan las líneas «    at ».
  // Firefox y Safari no incluyen el mensaje y empiezan directo por el frame que lanzó el error.
  const lines = stack.split('\n');
  const v8 = lines.some(line => /^\s+at\s/.test(line));
  for (const line of lines.filter(line => !v8 || /^\s+at\s/.test(line)).slice(0, 51)) {
    if (line.length > maxFrameLine) continue;
    const match = line.match(frameUrl);
    if (!match) continue;
    try {
      const url = new URL(match[1]);
      if (extensionProtocols.has(url.protocol)) { extension = true; continue; }
      if (!['https:', 'http:'].includes(url.protocol)) continue;
      if (url.origin !== origin) { crossOrigin = true; continue; }
      firstParty = true;
      const lineno = Number(match[2]), colno = Number(match[3]);
      if (allowedQuery(url) && asset.test(url.pathname) && coordinate(lineno) && coordinate(colno)) {
        frames.push({ filename: url.pathname, lineno, colno, in_app: true });
      }
    } catch { /* Ignore malformed frames. */ }
  }
  // Las extensiones envuelven fetch o addEventListener y aparecen en stacks propios: solo cuentan si no hay frames de la página.
  const where = firstParty ? 'first_party' : crossOrigin ? 'cross_origin' : extension ? 'extension' : 'unavailable';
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
      if (extensionProtocols.has(url.protocol) && sourceOrigin === 'unavailable') sourceOrigin = 'extension';
      else if (['https:', 'http:'].includes(url.protocol)) sourceOrigin = url.origin === origin ? 'first_party' : 'cross_origin';
      if (!frames.length && url.origin === origin && allowedQuery(url) && asset.test(url.pathname)
        && coordinate(details.lineno) && coordinate(details.colno)) {
        frames = [{ filename: url.pathname, lineno: details.lineno, colno: details.colno, in_app: true }];
      }
    }
    if (frames.length) sourceOrigin = 'first_party';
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
  const signature = [source, safe.page, safe.step, safe.error_kind, ...(safe.error_code ? [safe.error_code] : []), name, ...(missing ? [missing] : []),
    ...frames.map(frame => `${frame.filename}:${frame.lineno}:${frame.colno}`),
    ...(!frames.length && (sourceOrigin !== 'unavailable' || ['opaque_script', 'resize_observer_loop'].includes(code))
      ? [sourceOrigin, code] : [])].join(':');
  let hash = 2166136261;
  for (let i = 0; i < signature.length; i++) hash = Math.imul(hash ^ signature.charCodeAt(i), 16777619);
  const fingerprint = `campus-web:${(hash >>> 0).toString(16).padStart(8, '0')}`;
  const label = source === 'handled_flow' ? 'CampusWebFlowFailure' : name;
  return {
    exception_type: name, exception_source: source, exception_frames: frames,
    ...(['plain', 'custom', 'dom', 'absent'].includes(input.exception_family as string)
      ? { exception_family: input.exception_family } : {}),
    ...(['visible', 'hidden', 'pagehide'].includes(input.exception_visibility as string)
      ? { exception_visibility: input.exception_visibility } : {}),
    ...(typeof input.exception_meta_android === 'boolean' ? { exception_meta_android: input.exception_meta_android } : {}),
    ...(code === 'opaque_script' && ['first_party', 'cross_origin', 'extension'].includes(input.exception_script_origin as string)
      ? { exception_script_origin: input.exception_script_origin } : {}),
    exception_origin: sourceOrigin, exception_code: code, ...(missing ? { exception_missing: missing } : {}),
    $exception_list: [{ type: label, value: source === 'handled_flow' ? `${safe.step ?? 'other'}:${safe.error_kind ?? 'unknown'}${safe.error_code ? `:${safe.error_code}` : ''}` : name,
      ...(frames.length ? { stacktrace: { frames } } : {}),
      mechanism: { type: source, handled: source === 'handled_flow', synthetic: source === 'handled_flow' } }],
    $exception_fingerprint: fingerprint, $exception_level: 'error', $exception_handled: source === 'handled_flow',
  };
}

// Older clients saved extension errors in two retry queues. Restored events
// bypass the browser listeners, so compact them before either queue can flush.
export function migrateQueuedExtensionErrors<T>(queue: T[], messageOf: (item: T) => Record<string, unknown> | undefined): T[] {
  const seen = new Set<string>();
  const migrated = queue.filter(item => {
    const message = messageOf(item);
    if (message?.event !== '$exception') return true;
    const props = message.properties as Record<string, unknown> | undefined;
    if (props?.exception_origin !== 'extension' || !Array.isArray(props.exception_frames) || props.exception_frames.length
      || (props.exception_source !== 'unhandled_rejection' && props.exception_source !== 'window_error')) return true;

    const context = JSON.stringify([message.distinct_id ?? props.distinct_id, props.$session_id, props.$window_id, props.page]);
    if (seen.has(context)) return false;
    seen.add(context);
    // Keep the original UUID, time and attribution. Never replay exception data as diagnostic properties.
    message.event = 'campus_browser_extension_error';
    const diagnostic = safeAnalyticsProperties(props);
    for (const key of ['client_shell', 'token', '$lib_custom_api_host', 'distinct_id', '$session_id', '$window_id',
      '$process_person_profile', '$geoip_disable']) {
      if (Object.hasOwn(props, key)) diagnostic[key] = props[key];
    }
    message.properties = diagnostic;
    return true;
  });
  return seen.size ? migrated : queue;
}

// A custom error can be redacted to "Error". Keep it in Error Tracking.
function plainError(error: unknown): boolean {
  try { return error instanceof Error && Object.getPrototypeOf(error) === Error.prototype && error.name === 'Error'; }
  catch { return false; }
}

// El logger inyectado por Meta puede perder su puente Java antes de pagehide.
// https://phabricator.wikimedia.org/T442518. Nunca exportar el mensaje ni el script.
function metaBridgeFailure(event: ErrorEvent): boolean {
  try {
    if (event.error.message !== 'Error invoking postMessage: Java object is gone') return false;
    const script = 'iabjs://navigation_performance_logger_android';
    if (event.filename && event.filename !== script) return false;
    const lines = (event.error.stack as string | undefined)?.split('\n').slice(1) ?? [];
    // Exigir evidencia positiva del script y descartar trazas mixtas.
    return (event.filename === script || lines.length > 0) && lines.every(line =>
      line.length <= maxFrameLine && /^\s+at (?:[\w.]+ \()?iabjs:\/\/navigation_performance_logger_android:\d+:\d+\)?$/.test(line));
  } catch { return false; }
}

export function startBrowserErrorTracking(target: Window, track: (event: string, properties: Record<string, unknown>) => void): void {
  // En los navegadores de Meta para Android aparecen errores anónimos justo al salir.
  // Solo separamos el diagnóstico si pagehide confirma la salida en la misma ventana de 100 ms.
  const ua = target.navigator?.userAgent ?? '';
  const metaAndroid = /\bAndroid\b/i.test(ua) && /\b(?:FB_IAB\/|Instagram\b)/i.test(ua);
  const exitWindowMs = 100;
  let hiddenAt = -Infinity;
  target.addEventListener('pagehide', () => { hiddenAt = performance.now(); }, true);
  target.addEventListener('pageshow', () => { hiddenAt = -Infinity; }, true);
  function details(error: unknown, source: string, event?: BrowserErrorDetails) {
    const props = browserException(error, source, target.location.origin, event);
    // Sin traza se perdía la distinción entre un Error común, un rechazo del
    // SDK y un error nativo. El contexto no interviene en la agrupación.
    if (props.exception_origin === 'unavailable') {
      // "Script error." oculta filename. Durante la ejecución de un script
      // clásico todavía podemos clasificar su elemento sin enviar la URL.
      if (props.exception_code === 'opaque_script') {
        try {
          const script = target.document.currentScript;
          if (script instanceof HTMLScriptElement && script.src) {
            const url = new URL(script.src);
            if (extensionProtocols.has(url.protocol)) props.exception_script_origin = 'extension';
            else if (['https:', 'http:'].includes(url.protocol)) {
              props.exception_script_origin = url.origin === target.location.origin ? 'first_party' : 'cross_origin';
            }
          }
        } catch { /* El error original se conserva aunque no se pueda leer el origen. */ }
      }
      props.exception_meta_android = metaAndroid;
      props.exception_visibility = Number.isFinite(hiddenAt) ? 'pagehide' : target.document?.visibilityState;
      try {
        props.exception_family = error == null ? 'absent' : plainError(error) ? 'plain'
          : error instanceof DOMException ? 'dom' : 'custom';
      } catch { /* An opaque rejection can be a revoked proxy. */ }
    }
    return props;
  }
  let extensionReported = false;
  function send(properties: Record<string, unknown>, diagnostic?: 'exit' | 'bridge') {
    try {
      // A single injected script can reject thousands of promises. Never export its URL or ID.
      if (properties.exception_origin === 'extension') {
        if (extensionReported) return;
        extensionReported = true;
        track('campus_browser_extension_error', {});
      } else if (diagnostic === 'bridge') track('campus_meta_webview_bridge_error', {});
      else if (diagnostic === 'exit') track('campus_meta_webview_exit_error', {});
      else track('$exception', properties);
    } catch { /* Error reporting must never create another unhandled error. */ }
  }
  target.addEventListener('error', event => {
    // Resource load errors have no ErrorEvent; don't inspect DOM targets.
    if (!('error' in event) || !(event.error || event.message)) return;
    const props = details(event.error, 'window_error', event);
    if (metaAndroid && props.exception_origin === 'unavailable' && props.exception_code === 'opaque_script'
      && props.exception_family === 'absent' && props.exception_visibility === 'hidden') return send(props, 'exit');
    if (!metaAndroid || props.exception_origin !== 'unavailable' || props.exception_code !== 'exception'
      || !plainError(event.error)) return send(props);
    if (metaBridgeFailure(event)) return send(props, 'bridge');

    const started = performance.now();
    if (started - hiddenAt <= exitWindowMs) return send(props, 'exit');
    // Keep only sanitized properties while waiting. A delayed timer alone is not evidence of exit.
    const onHide = () => {
      clearTimeout(timer);
      send(props, performance.now() - started <= exitWindowMs ? 'exit' : undefined);
    };
    const timer = setTimeout(() => {
      target.removeEventListener('pagehide', onHide, true);
      send(props);
    }, exitWindowMs);
    target.addEventListener('pagehide', onHide, { once: true, capture: true });
  });
  target.addEventListener('unhandledrejection', event => send(details(event.reason, 'unhandled_rejection')));
}
