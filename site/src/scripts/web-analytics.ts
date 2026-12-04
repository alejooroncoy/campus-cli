import { analyticsPage, analyticsUniversity } from './analytics-contract.ts';
import { PROFESSOR_UNIVERSITY_SLUGS } from '../lib/professor-universities.mjs';

export const webEvents = new Set(['$pageview', '$pageleave', '$web_vitals']);
const scrollFields = ['last_scroll', 'max_scroll', 'last_content', 'max_content'];
export const vitalNames = ['CLS', 'FCP', 'INP', 'LCP'] as const;
// Only numeric, shared campaign IDs, never names, recipient IDs or raw URLs.
export function marketingCampaign(search: string): Record<string, string> {
  const query = new URLSearchParams(search);
  const sources = query.getAll('utm_source');
  const campaigns = query.getAll('utm_campaign');
  const source = sources.length===1 ? ({facebook:'meta',instagram:'meta',fb:'meta',ig:'meta',meta:'meta',email:'email'} as Record<string,string>)[sources[0].toLowerCase()] : undefined;
  if (!source || campaigns.length !== 1
    || !/^[0-9]{6,32}$/.test(campaigns[0])) return {};
  return { utm_source: source, utm_campaign: campaigns[0] };
}
export const metaCampaign = marketingCampaign;
// Fixed public labels only: never accept arbitrary campaign content or user data.
const engageContents = new Set([
  'remontada_upecinos', 'mejoralo_upecinos',
  'remontada_virtualidad', 'mejoralo_virtualidad',
  'remontada_working_student', 'mejoralo_working_student',
]);
export function engageCampaign(search: string): Record<string, string> {
  const query = new URLSearchParams(search);
  const source = query.getAll('utm_source');
  const medium = query.getAll('utm_medium');
  const campaign = query.getAll('utm_campaign');
  const content = query.getAll('utm_content');
  if (source.length !== 1 || source[0] !== 'viva_engage'
    || medium.length !== 1 || medium[0] !== 'social'
    || campaign.length !== 1 || campaign[0] !== 'grupo_de_la_u'
    || content.length !== 1 || !engageContents.has(content[0])) return {};
  return { utm_source: source[0], utm_medium: medium[0], utm_campaign: campaign[0], utm_content: content[0] };
}
// Cuentas aliadas que publican contenido pagado (memes universitarios). Solo esta lista cerrada:
// basta `utm_source` exacto; el resto de la consulta se ignora y nunca se exporta.
export const partnerSources: Record<string, string | undefined> = {
  ulimenito: 'ulima', jateoupc: 'upc', jateousil: undefined, jateopucp: undefined,
};
export function partnerCampaign(search: string): Record<string, string> {
  const sources = new URLSearchParams(search).getAll('utm_source');
  if (sources.length !== 1 || !Object.hasOwn(partnerSources, sources[0])) return {};
  return { utm_source: sources[0], utm_medium: 'partner', utm_campaign: 'partner' };
}
/** Universidad sugerida por la cuenta aliada de la que llegó la visita (sin guardar nada). */
export function partnerUniversity(search: string): string | undefined {
  const source = partnerCampaign(search).utm_source;
  return source ? partnerSources[source] : undefined;
}
const whatsappCampaignLabels = {
  utm_source: 'whatsapp',
  utm_medium: 'social',
  utm_campaign: 'mismo_prompt',
};
function whatsappCampaign(search: string): Record<string, string> {
  const query = new URLSearchParams(search);
  const matches = Object.entries(whatsappCampaignLabels).every(([key, value]) => {
    const values = query.getAll(key);
    return values.length === 1 && values[0] === value;
  });
  return matches && !query.has('utm_content') ? whatsappCampaignLabels : {};
}
// These are route families, never user-provided paths, slugs or conversation IDs.
const paths: Record<string, string> = {
  tools: '/herramientas/', tool_average: '/herramientas/promedio-ponderado/',
  tool_thesis: '/herramientas/citar-tesis-apa-7/', tool_figure: '/herramientas/citar-figura-apa-7/',
  tool_study: '/herramientas/estudiar-pdf/', tool_courses: '/herramientas/cursos-verano-electivos/',
  tool_apa_format: '/herramientas/formato-apa-7/', tool_apa_rules: '/herramientas/normas-apa-7ma-edicion/',
  home: '/', ucal: '/upc-compra-ucal/', app: '/app/', assistant: '/app/asistente/', connect: '/app/copilot/',
  profile: '/app/perfil/', plus: '/app/plus/', turnitin_app: '/app/turnitin/',
  turnitin: '/turnitin/', campito: '/campito/', professors: '/profes/', professor_directory: '/profes/upc/',
  professor_profile: '/profes/upc/:professor/', professor_review_form: '/profes/upc/:professor/escribir/',
  professor_review_link: '/profes/resena/', professor_reviews: '/profes/resenas/', library: '/biblioteca/', library_item: '/biblioteca/:item/',
  library_app: '/app/biblioteca/', campus_reviews: '/opiniones-campus/', cli: '/campus-cli/',
  blackboard_upc: '/blackboard-upc/', chatgpt: '/blackboard-chatgpt/', terminal: '/blackboard-cli/',
  mcp: '/blackboard-mcp/', blog: '/blog/', privacy: '/privacidad/', about: '/about/',
  contact: '/contacto/', terms: '/terminos/', independence: '/no-afiliacion/', shared_class: '/clase/:token/', other: '/:other/',
};
// Las fichas de profesores llevan la universidad (familia cerrada) en la ruta; la UPC conserva /profes/upc/.
const professorFamilies = ['professor_directory', 'professor_profile', 'professor_review_form'];
const professorPath = (page: string, university: string) => paths[page].replace('/profes/upc/', `/profes/${university}/`);
const validPaths = new Set([...Object.values(paths), ...PROFESSOR_UNIVERSITY_SLUGS.flatMap(university => professorFamilies.map(page => professorPath(page, university)))]);
const validPath = (value: unknown) => typeof value === 'string' && validPaths.has(value);
const origin = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return;
  try { const url = new URL(value); if (url.protocol === 'https:' || url.protocol === 'http:') return url.origin; } catch { /* Optional. */ }
};

/** Reapply at the SDK boundary and when restoring a queued event. */
export function safeWebProperties(input: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  if (['meta', 'email'].includes(input.utm_source as string) && typeof input.utm_campaign === 'string'
    && /^[0-9]{6,32}$/.test(input.utm_campaign)) {
    safe.utm_source = input.utm_source; safe.utm_campaign = input.utm_campaign;
  } else if (input.utm_source === 'viva_engage' && input.utm_medium === 'social'
    && input.utm_campaign === 'grupo_de_la_u' && typeof input.utm_content === 'string'
    && engageContents.has(input.utm_content)) {
    safe.utm_source = input.utm_source; safe.utm_medium = input.utm_medium;
    safe.utm_campaign = input.utm_campaign; safe.utm_content = input.utm_content;
  } else if (typeof input.utm_source === 'string' && Object.hasOwn(partnerSources, input.utm_source)
    && input.utm_medium === 'partner' && input.utm_campaign === 'partner') {
    safe.utm_source = input.utm_source; safe.utm_medium = 'partner'; safe.utm_campaign = 'partner';
  } else if (Object.entries(whatsappCampaignLabels).every(([key, value]) => input[key] === value)) {
    Object.assign(safe, whatsappCampaignLabels);
  }
  const base = origin(input.$current_url);
  if (base && validPath(input.$pathname)) {
    safe.$current_url = base + input.$pathname;
    safe.$pathname = input.$pathname;
    safe.$host = new URL(base).host;
  }
  const referrer = origin(input.$referrer);
  if (referrer) { safe.$referrer = referrer + '/'; safe.$referring_domain = new URL(referrer).hostname; }
  else if (input.$referrer === '$direct') { safe.$referrer = '$direct'; safe.$referring_domain = '$direct'; }
  if (['Desktop', 'Mobile', 'Tablet'].includes(input.$device_type as string)) safe.$device_type = input.$device_type;
  for (const key of ['$pageview_id', '$prev_pageview_id']) {
    if (typeof input[key] === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input[key])) safe[key] = input[key];
  }
  for (const field of scrollFields) {
    for (const suffix of ['', '_percentage']) {
      const key = `$prev_pageview_${field}${suffix}`, value = input[key];
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        safe[key] = Math.min(value, suffix ? 1 : 100_000_000);
      }
    }
  }
  for (const name of vitalNames) {
    const key = `$web_vitals_${name}_value`, value = input[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 900_000) safe[key] = value;
  }
  if (validPath(input.$prev_pageview_pathname)) safe.$prev_pageview_pathname = input.$prev_pageview_pathname;
  if (typeof input.$prev_pageview_duration === 'number' && Number.isFinite(input.$prev_pageview_duration)
    && input.$prev_pageview_duration >= 0) safe.$prev_pageview_duration = Math.min(input.$prev_pageview_duration, 86400);
  return safe;
}

/** Numeric geometry only, following PostHog's previous-pageview contract. */
export class ScrollDepth {
  private lastScroll = 0;
  private maxScroll = 0;
  private maxScrollHeight = 0;
  private lastContent = 0;
  private maxContent = 0;
  private maxContentHeight = 0;
  measure(element: Element | null | undefined): void {
    if (!element) return;
    const height = Math.max(0, element.scrollHeight), viewport = Math.max(0, element.clientHeight);
    this.lastScroll = Math.max(0, Math.min(element.scrollTop, height - viewport));
    this.maxScroll = Math.max(this.maxScroll, this.lastScroll);
    this.maxScrollHeight = Math.max(this.maxScrollHeight, height - viewport);
    this.lastContent = Math.min(height, this.lastScroll + viewport);
    this.maxContent = Math.max(this.maxContent, this.lastContent);
    this.maxContentHeight = Math.max(this.maxContentHeight, height);
  }
  properties(): Record<string, number> {
    const result: Record<string, number> = {};
    for (const [field, raw, rawHeight] of [
      ['last_scroll', this.lastScroll, this.maxScrollHeight], ['max_scroll', this.maxScroll, this.maxScrollHeight],
      ['last_content', this.lastContent, this.maxContentHeight], ['max_content', this.maxContent, this.maxContentHeight],
    ] as const) {
      const value = Math.ceil(raw), height = Math.ceil(rawHeight);
      result[`$prev_pageview_${field}`] = value;
      result[`$prev_pageview_${field}_percentage`] = height <= 1 ? 1 : Math.min(1, value / height);
    }
    return result;
  }
}

export function webPageProperties(pathname: string, siteOrigin: string, referrer: string, width: number, search = '') {
  const page = analyticsPage(pathname), university = analyticsUniversity(pathname);
  const path = university && professorFamilies.includes(page) ? professorPath(page, university) : paths[page] ?? paths.other;
  return safeWebProperties({ $current_url: siteOrigin, $pathname: path,
    $referrer: referrer || '$direct', $device_type: width < 761 ? 'Mobile' : width < 1200 ? 'Tablet' : 'Desktop',
    ...marketingCampaign(search), ...engageCampaign(search), ...whatsappCampaign(search), ...partnerCampaign(search) });
}
