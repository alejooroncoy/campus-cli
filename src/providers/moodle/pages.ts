import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import { reconnect, moodleSite, type MoodleConnection } from './connection.js';

type Element = DefaultTreeAdapterTypes.Element;
type Node = DefaultTreeAdapterTypes.Node;
type Match = (element: Element) => boolean;
const attr = (e: Element, key: string) => e.attrs.find(a => a.name === key)?.value;
const has = (name: string): Match => e => attr(e, 'class')?.split(/\s+/).includes(name) ?? false;

function* elements(root: Node, match: Match, skip?: Match): Generator<Element> {
  if (!('childNodes' in root)) return;
  for (const e of root.childNodes) {
    if (!('tagName' in e) || skip?.(e)) continue;
    if (match(e)) yield e;
    yield* elements(e, match, skip);
  }
}
const first = (root: Node, match: Match): Element | undefined => elements(root, match).next().value;
function text(node?: Node): string {
  if (!node) return '';
  if ('value' in node) return node.value;
  if (!('childNodes' in node) || ('tagName' in node && (['script','style','template'].includes(node.tagName)
    || has('visually-hidden')(node) || has('accesshide')(node) || has('sr-only')(node)))) return '';
  return node.childNodes.map(text).join(' ').replace(/\s+/g, ' ').trim();
}

export function timestamp(value: unknown) {
  const ms = Number(value) * 1000;
  return ms > 0 && ms <= 8.64e15 ? new Date(ms).toISOString() : null;
}

function bootstrap(doc: Node) {
  // Read only Moodle's JSON bootstrap. Never evaluate scripts or return the session key.
  const script = first(doc, e => e.tagName === 'script' && e.childNodes.some(n => 'value' in n && n.value.includes('M.cfg')));
  const raw = script?.childNodes.map(n => 'value' in n ? n.value : '').join('').match(/\bM\.cfg\s*=\s*(\{.*?\});/s)?.[1];
  let config;
  try { config = JSON.parse(raw ?? ''); } catch { throw new Error('No se pudo reconocer la configuración de Moodle.'); }
  return config;
}

/** Resolve only local actions. A page may not nominate a new login origin. */
function actionPath(value: string | undefined, site: string) {
  if (!value) return '';
  try {
    const url = new URL(value, site + 'login/index.php');
    return !url.username && !url.password && url.href.startsWith(site)
      ? url.pathname.slice(new URL(site).pathname.length) : '';
  } catch { return ''; }
}

export function isMoodleSsoPath(path: string) {
  return /^auth\/(?:oauth2|oidc|saml2|cas|shibboleth)\/(?:login(?:\.php|\/)?|index\.php|auth\.php)?$/.test(path);
}

/** An independent public page can identify a site with a forced SSO redirect. */
export function isMoodleRoot(html: string, site: string) {
  try { return bootstrap(parse(html))?.wwwroot === site.slice(0, -1); }
  catch { return false; }
}

export function isMoodleLogin(html: string, site: string): boolean {
  try {
    const doc = parse(html);
    const cfg = bootstrap(doc);
    if (cfg?.wwwroot !== site.slice(0, -1) || Number(cfg.userId ?? 0) !== 0
      || first(doc, e => e.tagName === 'a' && actionPath(attr(e, 'href'), site) === 'login/logout.php')) return false;
    const native = !!first(doc, e => e.tagName === 'form' && attr(e, 'method')?.toLowerCase() === 'post'
      && actionPath(attr(e, 'action'), site) === 'login/index.php'
      && ['username', 'password', 'logintoken'].every(name =>
        !!first(e, field => field.tagName === 'input' && attr(field, 'name') === name)));
    const sso = !!first(doc, e => (e.tagName === 'a' || e.tagName === 'form')
      && isMoodleSsoPath(actionPath(attr(e, e.tagName === 'a' ? 'href' : 'action'), site)));
    return native || sso;
  } catch { return false; }
}

export function page(connection: MoodleConnection, html: string, userId?: string, courseId?: string): { body: Element; id: string; name: string | null; sesskey: string } {
  const doc = parse(html);
  const site = moodleSite(connection);
  const body = first(doc, e => e.tagName === 'body');
  const logout = first(doc, e => e.tagName === 'a' && attr(e, 'href')?.split('?')[0] === site + 'login/logout.php');
  if (!body || !logout) throw new Error(reconnect(connection.id));
  const config = bootstrap(doc);
  const id = String(config?.userId);
  if (config?.wwwroot !== site.slice(0, -1) || !/^[1-9]\d*$/.test(id) || (userId && userId !== id)
    || !/^[a-zA-Z0-9]+$/.test(config.sesskey ?? '')) throw new Error(reconnect(connection.id));
  if (courseId && String(config.courseId) !== courseId) throw new Error('Moodle no abrió el curso solicitado.');
  return { body, id, name: text(first(body, has('usertext'))) || null, sesskey: String(config.sesskey) };
}

export function contents(body: Element, site: string) {
  const section = (e: Element) => attr(e, 'data-for') === 'section'
    || (has('section')(e) && /^section-\d+$/.test(attr(e, 'id') ?? ''));
  const sections = Array.from(elements(body, section), block => {
    const activities = Array.from(elements(block, e => attr(e, 'data-for') === 'cmitem'
      || (has('activity')(e) && /^module-\d+$/.test(attr(e, 'id') ?? '')), section), item => {
      const id = attr(item, 'data-id') ?? attr(item, 'id')?.match(/^module-(\d+)$/)?.[1];
      const type = attr(item, 'class')?.match(/\bmodtype_(\w+)/)?.[1];
      if (!id || !/^\d+$/.test(id) || !type) throw new Error('Actividad de Moodle no reconocida.');
      const named = first(item, e => attr(e, 'data-activityname') !== undefined);
      const name = (named && attr(named, 'data-activityname')) || text(first(item, has('instancename'))) || null;
      // Only return the canonical link if the page exposes it. Never copy query tokens.
      const url = site + 'mod/' + type + '/view.php?id=' + id;
      const link = first(item, e => e.tagName === 'a' && attr(e, 'href')?.split(/[&#]/)[0] === url);
      return { id, type, name, url: link ? url : null };
    });
    return { id: attr(block, 'data-id') ?? attr(block, 'id')?.slice(8), name: attr(block, 'data-sectionname') || text(first(block, has('sectionname'))), activities };
  });
  if (!sections.length) throw new Error('Moodle no mostró secciones reconocibles del curso.');
  return sections;
}

export function assignments(body: Element, site: string) {
  const table = first(body, e => has('course-overview-table')(e)
    && !!first(e, th => attr(th, 'data-mdl-overview-column') === 'submissionstatus'));
  if (!table) throw new Error('Moodle no mostró la tabla de tareas del curso.');
  return Array.from(elements(table, e => e.tagName === 'tr' && !!first(e, cell => cell.tagName === 'td')), row => {
    const id = attr(row, 'data-mdl-overview-cmid');
    const field = (name: string) => {
      const cell = first(row, e => attr(e, 'data-mdl-overview-item') === name);
      return cell && (attr(cell, 'data-mdl-overview-value') ?? text(cell));
    };
    const name = field('name');
    if (!id || !/^\d+$/.test(id) || !name) throw new Error('Fila de tareas de Moodle no reconocida.');
    return { id, name, dueDate: timestamp(field('duedate')), submissionStatus: field('submissionstatus') || null,
      url: site + 'mod/assign/view.php?id=' + id };
  });
}

export function grades(body: Element, site: string) {
  const table = first(body, e => e.tagName === 'table' && has('user-grade')(e));
  if (!table) throw new Error('Moodle no mostró el informe de calificaciones.');
  const results = [];
  for (const row of elements(table, e => e.tagName === 'tr')) {
    const field = (name: string) => text(first(row, has('column-' + name))) || null;
    const cell = first(row, e => e.tagName === 'td' && has('column-grade')(e));
    if (!cell) continue;
    const link = first(row, e => e.tagName === 'a' && !!attr(e, 'href')?.startsWith(site + 'mod/assign/view.php?id='));
    const assignmentId = link && attr(link, 'href')?.match(/[?]id=(\d+)\b/)?.[1];
    results.push({ name: field('itemname'), assignmentId, grade: text(cell) || null, range: field('range'),
      weight: field('weight'), percentage: field('percentage'), feedback: field('feedback') });
  }
  if (!results.length) throw new Error('No se reconocieron calificaciones visibles en el informe.');
  return results;
}

/** Older Moodle /mod/assign/index.php uses a localized, four or five column
 * table. Preserve its printed date without guessing the locale or time zone. */
export function legacyAssignments(body: Element, site: string) {
  const result = [];
  for (const table of elements(body, e => e.tagName === 'table' && has('generaltable')(e))) {
    for (const row of elements(table, e => e.tagName === 'tr')) {
      const cells = row.childNodes.filter((e): e is Element => 'tagName' in e && e.tagName === 'td');
      if (!cells.length || (cells.length === 1 && first(row, e => e.tagName === 'hr'))) continue;
      const nameCell = cells.at(-4);
      const link = nameCell && first(nameCell, e => e.tagName === 'a');
      const href = link && attr(link, 'href');
      if (!href || !href.startsWith(site + 'mod/assign/view.php?') || ![4, 5].includes(cells.length)) {
        throw new Error('Fila de la tabla de tareas de Moodle no reconocida.');
      }
      const id = new URL(href).searchParams.get('id');
      const name = text(link);
      if (!id || !/^\d+$/.test(id) || !name) throw new Error('Fila de tareas de Moodle no reconocida.');
      const displayed = text(cells.at(-3));
      result.push({ id, name, dueDate: null, dueDateText: displayed && displayed !== '-' ? displayed : null,
        submissionStatus: text(cells.at(-2)) || null, url: site + 'mod/assign/view.php?id=' + id });
    }
  }
  if (!result.length) throw new Error('Moodle no mostró la tabla de tareas del curso.');
  return result;
}
