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

/** Validate the public sign-in page without submitting the form or evaluating scripts. */
export function isMoodleLogin(html: string, site: string): boolean {
  try {
    const doc = parse(html);
    if (bootstrap(doc)?.wwwroot !== site.slice(0, -1)) return false;
    const form = first(doc, e => e.tagName === 'form' && attr(e, 'method')?.toLowerCase() === 'post'
      && attr(e, 'action') === site + 'login/index.php');
    return !!form && ['username', 'password', 'logintoken'].every(name =>
      !!first(form, e => e.tagName === 'input' && attr(e, 'name') === name));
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
  const section = (e: Element) => attr(e, 'data-for') === 'section';
  const sections = Array.from(elements(body, section), block => {
    const activities = Array.from(elements(block, e => attr(e, 'data-for') === 'cmitem', section), item => {
      const id = attr(item, 'data-id');
      const type = attr(item, 'class')?.match(/\bmodtype_(\w+)/)?.[1];
      if (!id || !/^\d+$/.test(id) || !type) throw new Error('Actividad de Moodle no reconocida.');
      const named = first(item, e => attr(e, 'data-activityname') !== undefined);
      const name = (named && attr(named, 'data-activityname')) || text(first(item, has('instancename'))) || null;
      // Only return the canonical link if the page exposes it. Never copy query tokens.
      const url = site + 'mod/' + type + '/view.php?id=' + id;
      const link = first(item, e => e.tagName === 'a' && attr(e, 'href')?.split(/[&#]/)[0] === url);
      return { id, type, name, url: link ? url : null };
    });
    return { id: attr(block, 'data-id'), name: attr(block, 'data-sectionname') || text(first(block, has('sectionname'))), activities };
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
