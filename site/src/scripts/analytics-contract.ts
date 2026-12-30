import { PROFESSOR_UNIVERSITY_SLUGS } from '../lib/professor-universities.mjs';

// Explicit event/property contracts: never export text, URLs with parameters,
// academic content, file names, email, OAuth codes or receipts.
export const events = new Set([
  'campus_meta_webview_exit_error', 'campus_meta_webview_bridge_error', 'campus_browser_extension_error',
  'campus_proactive_notice_opened','campus_proactive_context_copied','campus_proactive_preferences_saved','campus_proactive_deleted',
  'campus_calendar_feed_created','campus_calendar_feed_opened','campus_calendar_feed_reset','campus_calendar_feed_removed',
  // Compartir los apuntes de una clase de Campito: crear el enlace, mandarlo (cómo, nunca a quién) y desactivarlo.
  'campus_class_share_created','campus_class_share_sent','campus_class_share_disabled',
  // Quien recibe el enlace sin cuenta va a crearla; descargar la transcripción (formato, nunca el texto).
  'campus_class_shared_signup_started','campus_class_transcript_downloaded',
  'campus_agent_examples_viewed','campus_agent_example_started',
  'campus_agent_followup_saved','campus_agent_support_opened',
  'campus_guest_signup_invite_viewed','campus_guest_signup_started','campus_guest_signup_dismissed',
  'campus_guest_sample_assigned','campus_guest_sample_served','campus_guest_sample_cta_clicked',
  'campus_guest_wall_viewed','campus_guest_wall_cta_clicked',
  'campus_materials_handoff_ready','campus_materials_handoff_copied',
  'campus_plus_offer_viewed','campus_plus_step_viewed','campus_plus_checkout_started','campus_plus_quote_expired','campus_plus_flow_opened','campus_feedback_submitted',
  // La oferta del primer mes dentro de la app (banner): cuándo se ve y cuándo la ocultan.
  'campus_plus_promo_viewed','campus_plus_promo_dismissed',
  'campus_agent_response_received','campus_agent_activity','campus_agent_interrupted',
  'campus_memory_viewed', 'campus_plus_checkout_viewed', 'campus_plus_receipt_selected', 'campus_plus_submit_started', 'campus_plus_status_viewed', 'campus_plus_payment_copied',
  'campus_page_viewed', 'campus_section_viewed', 'campus_cta_viewed', 'campus_cta_clicked', 'campus_verano_demo_clicked',
  'campus_verano_search_used',
  // Horario de verano: agregar una sección, abrir el horario y tocar guardar (nunca el curso ni el NRC).
  'campus_verano_section_added', 'campus_verano_schedule_opened', 'campus_verano_schedule_save_clicked',
  'campus_tool_started', 'campus_tool_completed', 'campus_tool_result_invalid', 'campus_tool_copied',
  'campus_review_form_started', 'campus_review_previewed', 'campus_review_received', 'campus_review_failed',
  'campus_details_opened', 'campus_university_step_viewed', 'campus_university_selected',
  // Home: universidad elegida en el selector y pedidos de una universidad sin Campus (solo el código, nunca el nombre).
  'campus_home_university_selected', 'campus_university_requested',
  'campus_account_access_completed', 'campus_conversation_restored', 'campus_university_carried',
  'campus_session_ready', 'campus_usage_updated', 'campus_question_submitted', 'campus_answer_displayed',
  'campus_flow_failed', 'campus_question_retried', 'campus_connector_copied', 'campus_upload_selected',
  'campus_turnitin_step_viewed', 'campus_turnitin_payment_copied',
  'campus_turnitin_submit_started', 'campus_turnitin_status_updated', 'campus_turnitin_history_refreshed', 'campus_turnitin_history_filtered',
  'campus_turnitin_reports_opened', 'campus_turnitin_report_requested', 'campus_turnitin_report_displayed', 'campus_turnitin_download_clicked',
  'campus_turnitin_submitted', 'campus_logout_completed', '$feature_flag_called',
]);
// Experimentos A/B: cada flag y sus variantes posibles. Solo estos viajan como
// exposición ($feature_flag_called) y como propiedad $feature/<flag> de los eventos.
export const experiments: Record<string, readonly string[]> = {
  'campito-hero-angle': ['control', 'ponte-al-dia', 'trabajo'],
  'verano-banner-beneficio-plus': ['control', 'test'],
  'verano-boton-beneficio-plus': ['control', 'test'],
  'verano-boton-plus-estandar': ['control', 'test'],
  'verano-demo-ia': ['control', 'test'],
  // Muro del asistente sin cuenta: el actual contra uno que enseña una respuesta de ejemplo antes de pedir la cuenta.
  'guest-wall-preview': ['control', 'preview'],
};
const experimentValue = (key: string, value: unknown, input: Record<string, unknown>): boolean => {
  if (typeof value !== 'string') return false;
  if (key.startsWith('$feature/')) return Boolean(experiments[key.slice(9)]?.includes(value));
  if (key === '$feature_flag') return Object.hasOwn(experiments, value);
  if (key === '$feature_flag_response') return typeof input.$feature_flag === 'string' && Boolean(experiments[input.$feature_flag]?.includes(value));
  return false;
};
// Fixed PostHog paths and labels. Dynamic URLs resolve to these families.
const otherPath = '/:other/';
const routePages = new Map<string, string>(Object.entries({
  '/': 'home',
  '/upc-compra-ucal/': 'ucal',
  '/ucal/avisos/': 'ucal_announcements',
  '/campito/': 'campito',
  '/empezar/': 'start',
  '/sorteos/': 'review_raffle',
  '/sorteos/bases/': 'review_raffle',
  '/app/': 'app',
  '/app/asistente/': 'assistant',
  '/app/clases/': 'classes_app',
  '/app/novedades/': 'updates_app',
  '/app/copilot/': 'connect',
  '/app/perfil/': 'profile',
  '/app/plus/': 'plus',
  '/app/bienvenida/': 'welcome',
  '/app/turnitin/': 'turnitin_app',
  '/app/biblioteca/': 'library_app',
  '/app/resenas/': 'campus_reviews',
  '/app/:other/': 'app_other',
  '/turnitin/': 'turnitin',
  '/profes/': 'professors',
  '/profes/resena/': 'professor_review_link',
  '/escribir-mi-resena/': 'review_raffle',
  '/profes/resenas/': 'professor_reviews',
  '/biblioteca/': 'library',
  '/biblioteca/:item/': 'library_item',
  '/opiniones-campus/': 'campus_reviews',
  '/clase/:token/': 'shared_class',
  '/herramientas/': 'tools',
  '/herramientas/promedio-ponderado/': 'tool_average',
  '/herramientas/promedio-ponderado/utp/': 'tool_average',
  '/herramientas/promedio-ponderado/upn/': 'tool_average',
  '/herramientas/promedio-ponderado/cientifica/': 'tool_average',
  '/herramientas/promedio-ponderado/continental/': 'tool_average',
  '/herramientas/promedio-ponderado/usil/': 'tool_average',
  '/herramientas/promedio-ponderado/usmp/': 'tool_average',
  '/herramientas/promedio-ponderado/upao/': 'tool_average',
  '/herramientas/promedio-ponderado/unsa/': 'tool_average',
  '/herramientas/promedio-ponderado/upsjb/': 'tool_average',
  '/herramientas/promedio-ponderado/unicesar/': 'tool_average',
  '/herramientas/citar-tesis-apa-7/': 'tool_thesis',
  '/herramientas/citar-figura-apa-7/': 'tool_figure',
  '/herramientas/estudiar-pdf/': 'tool_study',
  '/herramientas/cursos-verano-electivos/': 'tool_courses',
  '/herramientas/formato-apa-7/': 'tool_apa_format',
  '/herramientas/normas-apa-7ma-edicion/': 'tool_apa_rules',
  '/herramientas/:tool/': 'tool_other',
  '/upc/verano-2027/': 'verano',
  '/upc/verano-2027/epe/': 'verano',
  '/upc/verano-2027/matricula/': 'verano',
  '/upc/verano-2027/:carrera/': 'verano',
  '/campus-cli/': 'cli',
  '/blackboard-upc/': 'blackboard_upc',
  '/blackboard-chatgpt/': 'chatgpt',
  '/blackboard-cli/': 'terminal',
  '/blackboard-mcp/': 'mcp',
  '/blog/': 'blog',
  '/privacidad/': 'privacy',
  '/about/': 'about',
  '/contacto/': 'contact',
  '/reclamos/': 'complaints',
  '/terminos/': 'terms',
  '/cancelaciones-y-devoluciones/': 'refunds',
  '/no-afiliacion/': 'independence',
  [otherPath]: 'other',
}));
for (const university of PROFESSOR_UNIVERSITY_SLUGS) {
  const directory = `/profes/${university}/`;
  routePages.set(directory, 'professor_directory');
  routePages.set(`${directory}:professor/`, 'professor_profile');
  routePages.set(`${directory}:professor/escribir/`, 'professor_review_form');
}
const pageLabels = [...new Set(routePages.values())];

const categories: Record<string, readonly string[]> = {
  example:['professor_reviews','course_professors','grade_workbook','study_plan','academic_work'],
  guest_sample_arm:['sample','gate'],
  guest_wall_variant:['control','preview','example'],
  calculation_mode: ['credits', 'percentages', 'needed'],
  calculation_scale: ['0-20', '0-5', '1-7', '0-10', '0-100'],
  // Por qué el cálculo no dio resultado: solo la categoría, nunca los valores escritos.
  invalid_reason: ['empty_field', 'grade_range', 'credits_range', 'percent_sum', 'no_rows'],
  tool: ['average', 'thesis', 'figure', 'study', 'courses', 'apa_format', 'apa_rules'],
  selection_method:['quick','search','saved'],
  share_method:['native','copy','whatsapp'],
  download_format:['txt','pdf'],
  download_source:['owner','shared'],
  failure_reason:['wrong_answer','incorrect_information','not_found','technical_problem','other'],
  analytics_audience:['customer','internal','test','unknown'],
  plus_step:['guest','ready','university','payment','flow','pending','active','rejected','unavailable','loading'],
  // Cómo se llegó a Flow: al pulsar pagar, al retomar un pago sin terminar o desde el enlace de respaldo.
  flow_source:['checkout','resume','link'],
  activity:['connecting','search','course','reviews','answer','academic','grades'],
  feedback_kind:['agent','plus'],reason:['resolved','not_resolved','price','unclear_value','payment_difficult','not_needed','technical_problem','other'],
  home_university: ['upc', 'upn', 'ulima', 'palermo', 'otra'],
  page: pageLabels,
  target: [...pageLabels.filter(page => page !== 'home' && page !== 'shared_class'),
    'plans', 'features', 'whatsapp', 'auth', 'campito_install', 'google', 'outlook', 'apple', 'copy'],
  connector_guide: ['direct'],
  location: ['connector_guide', 'header', 'hero', 'trial', 'free', 'plus', 'features', 'research', 'onboarding', 'faq', 'closing', 'footer', 'app', 'professor_profile', 'professor_profile_cta', 'tool_result', 'tool_footer', 'review_invite', 'review_gate', 'plus_promo', 'sidebar_plan', 'verano_banner', 'welcome', 'other'],
  verano_program: ['pregrado', 'epe'],
  schedule_source: ['button', 'bar'],
  section: ['plans', 'features', 'assignments', 'in_class', 'exam_review', 'research', 'onboarding', 'faq', 'closing'],
  intent: ['trial', 'free', 'plus', 'connect', 'turnitin', 'signup', 'support', 'navigate', 'ask', 'install'],
  selected_plan: ['trial', 'free', 'plus'], current_plan: ['guest', 'free', 'plus', 'unavailable'],
  plus_status: ['payment_review', 'active', 'rejected'], offer: ['founder', 'standard'],
  step: ['plus', 'session', 'university', 'question', 'connector', 'upload', 'turnitin', 'document', 'payment', 'report', 'history'],
  error_code: ['AI_FAILED', 'APP_UNAVAILABLE', 'NO_ANSWER', 'OTHER'],
  error_kind: ['network', 'rejected', 'stream', 'clipboard', 'validation', 'unavailable'],
  order_status: ['all', 'payment_review', 'processing', 'completed', 'payment_rejected'],
  previous_status: ['payment_review', 'processing', 'completed', 'payment_rejected'],
  report_kind: ['similarity', 'ai'],
  provider: ['chatgpt', 'claude', 'gemini'],
  aiClient: ['chatgpt', 'gemini', 'claude', 'cursor', 'vscode'],
  aiClientSource: ['handoff_url'],
  upload_kind: ['document', 'receipt'], copy_kind: ['name', 'url'],
  entry_channel: ['mcp', 'campaign', 'referral', 'direct'],
  viewport: ['mobile', 'tablet', 'desktop'], environment: ['development', 'production'],
  client_shell: ['android_app', 'ios_app', 'web'],
};
const numbers = new Set(['remaining', 'limit', 'duration_ms', 'position', 'amount_cents', 'http_status']);
const booleans = new Set(['proactive_enabled','email_enabled','push_enabled','callback_requested','authenticated', 'supported', 'valid', 'new_conversation', 'university_confirmed', 'is_test','is_internal']);
// The source is closed per channel: a known AI client, a known campaign source
// or, only for referrals, a bare hostname. Campaign IDs are numeric.
const entrySources: Record<string, readonly string[]> = { mcp: categories.aiClient, campaign: ['meta', 'email'] };
function entryValue(key: string, value: unknown, input: Record<string, unknown>): boolean {
  if (typeof value !== 'string') return false;
  const channel = input.entry_channel as string;
  if (key === 'entry_campaign') return channel === 'campaign' && /^[0-9]{6,32}$/.test(value);
  if (key === 'entry_source') return channel === 'referral'
    ? /^[a-z0-9](?:[a-z0-9.-]{0,98}[a-z0-9])?$/.test(value) : Boolean(entrySources[channel]?.includes(value));
  return false;
}
export function safeAnalyticsProperties(input: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([key, value]) =>
    (['trace_id','conversation_id'].includes(key) && typeof value==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value))
    || ((Object.hasOwn(categories, key) && categories[key].includes(value as string))
      || (key === 'entry_landing' && categories.page.includes(value as string)))
    || (['entry_source', 'entry_campaign'].includes(key) && entryValue(key, value, input))
    || experimentValue(key, value, input)
    || (numbers.has(key) && typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 86_400_000)
    || (booleans.has(key) && typeof value === 'boolean')));
}
type NativeShell = { CampusNative?: { platform?: unknown }; ReactNativeWebView?: unknown };
/**
 * Dónde corre la página: la app de Campus marca su WebView con `window.CampusNative` antes de cargar
 * la web. Se lee del navegador, nunca de lo que mande quien llama a track(), para que la APK se pueda
 * medir aparte de la web (encuesta, Mis clases, páginas vistas).
 */
export function clientShell(scope: NativeShell | undefined = typeof window === 'undefined' ? undefined : window as NativeShell): 'android_app' | 'ios_app' | 'web' {
  const platform = scope?.ReactNativeWebView ? scope.CampusNative?.platform : undefined;
  return platform === 'android' ? 'android_app' : platform === 'ios' ? 'ios_app' : 'web';
}
// Fichas públicas de profesores: /profes/<universidad>/, /profes/<universidad>/<profesor>/ y su /escribir/.
// La universidad sale de la lista cerrada; el slug del profesor nunca sale de esta función.
const professorRoute = new RegExp(`^/profes/(${PROFESSOR_UNIVERSITY_SLUGS.join('|')})/(?:([a-z0-9]+(?:-[a-z0-9]+)*)/(escribir/)?)?$`);
const normalizedPath = (path: string) => path.split(/[?#]/, 1)[0].replace(/\/$/, '') + '/';
/** Universidad de una ruta de fichas (upc, upn, ulima, palermo o ucv); undefined fuera de esas rutas. */
export function analyticsUniversity(path: string): string | undefined {
  return normalizedPath(path).match(professorRoute)?.[1];
}
export function isAnalyticsPath(value: unknown): value is string {
  return typeof value === 'string' && routePages.has(value);
}
export function analyticsPath(input: string): string {
  const path = normalizedPath(input);
  if (routePages.has(path)) return path;
  if (path === '/ucal/') return '/upc-compra-ucal/';
  if (path === '/app/review/' || /^\/app\/(?:profes|asistente)\//.test(path)) return '/app/asistente/';
  if (path.startsWith('/app/clases/')) return '/app/clases/';
  if (path.startsWith('/app/')) return '/app/:other/';

  const professor = path.match(professorRoute);
  if (professor) {
    const [, university, slug, review] = professor;
    return `/profes/${university}/${slug ? ':professor/' : ''}${review ? 'escribir/' : ''}`;
  }
  if (/^\/clase\/[^/]+\/$/.test(path)) return '/clase/:token/';
  if (path.startsWith('/upc/verano-2027/')) return '/upc/verano-2027/:carrera/';
  if (path.startsWith('/biblioteca/')) return '/biblioteca/:item/';
  if (path.startsWith('/herramientas/')) return '/herramientas/:tool/';
  if (path.startsWith('/blog/')) return '/blog/';
  if (path.startsWith('/blackboard-mcp/')) return '/blackboard-mcp/';
  return otherPath;
}
export function analyticsPage(path: string): string {
  return routePages.get(analyticsPath(path)) ?? 'other';
}
