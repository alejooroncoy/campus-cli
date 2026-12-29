import { z } from 'zod';
import { assignments, legacyAssignments, contents, grades, page, timestamp } from './pages.js';
import { Agent } from 'undici';
import { publicLookup } from '../../security/public-network.js';
import { reconnect, sessionCookie, moodleSite, type MoodleSession } from './connection.js';
export * from './connection.js';
export { isMoodleLogin, isMoodleRoot, isMoodleSsoPath } from './pages.js';

// The catalog accepts custom domains. Pin only public DNS answers on each new socket.
const dispatcher = new Agent({ connect: { lookup: publicLookup } });

const course = { courseId: z.string().regex(/^[1-9]\d{0,14}$/).describe('ID de moodle_list_courses') };
const courses = {
  limit: z.number().int().min(1).max(100).optional(),
  offset: z.number().int().min(0).max(1_000_000).optional(),
  classification: z.enum(['all', 'inprogress', 'past', 'future']).optional(),
};
export const moodleTools = [
  { name: 'moodle_whoami', title: 'Perfil de Moodle', description: 'Comprueba la identidad de la sesión de Moodle.', schema: {} },
  { name: 'moodle_list_courses', title: 'Mis cursos de Moodle', description: 'Cursos de Moodle. Continúa con nextOffset mientras tenga valor.', schema: courses },
  { name: 'moodle_list_contents', title: 'Contenido del curso', description: 'Secciones, materiales y actividades visibles en Moodle. Los enlaces no prueban que se haya leído un archivo.', schema: course },
  { name: 'moodle_list_assignments', title: 'Tareas del curso', description: 'Tareas de tipo assign con fecha de entrega UTC y estado en Moodle. dueDateText conserva el texto de la universidad cuando falta una fecha UTC. No incluye exámenes ni Turnitin.', schema: course },
  { name: 'moodle_get_grades', title: 'Calificaciones del curso', description: 'Informe personal de Moodle con rango, peso y comentarios. Un guion no equivale a cero.', schema: course },
] as const;

const courseResponse = z.object({
  courses: z.array(z.object({
    id: z.number().int().positive(), fullname: z.string(), shortname: z.string(),
    startdate: z.number().optional(), enddate: z.number().optional(), progress: z.number().nullable().optional(),
  })),
  nextoffset: z.number().int().nonnegative(),
});
const method = 'core_course_get_enrolled_courses_by_timeline_classification';

class MissingOverview extends Error {}

async function request(session: MoodleSession, path: string, body?: string) {
  const cookie = sessionCookie(session);
  const site = moodleSite(session.connection);
  const target = new URL(path, site);
  if (!target.href.startsWith(site)) throw new Error('Ruta de Moodle no permitida.');
  const init: RequestInit & { dispatcher: Agent } = {
    dispatcher,
    method: body ? 'POST' : 'GET', redirect: 'manual', signal: AbortSignal.timeout(20_000),
    headers: { cookie: cookie.name + '=' + cookie.value, ...(body ? { 'content-type': 'application/json' } : {}) },
    body,
  };
  const response = await fetch(target, init).catch(() => { throw new Error('Moodle no respondió a tiempo.'); });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 404 && path.startsWith('course/overview.php?')) throw new MissingOverview();
    if ([301, 302, 303, 307, 308, 401].includes(response.status)) throw new Error(reconnect(session.universityId));
    throw new Error('Moodle no permitió la lectura (HTTP ' + response.status + ').');
  }
  if (!response.body) throw new Error('Respuesta vacía de Moodle.');
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 8 * 1024 * 1024) {
      await reader.cancel();
      throw new Error('La respuesta de Moodle supera 8 MiB.');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function listCourses(session: MoodleSession, input: unknown) {
  const { limit = 50, offset = 0, classification = 'all' } = z.strictObject(courses).parse(input);
  const { sesskey } = page(session.connection, await request(session, 'my/'), session.userId);
  // Moodle's dashboard read uses POST. No caller-supplied AJAX methods or paths.
  const path = 'lib/ajax/service.php?sesskey=' + encodeURIComponent(sesskey) + '&info=' + method;
  const raw = await request(session, path, JSON.stringify([{ index: 0, methodname: method,
    args: { classification, limit, offset, sort: 'fullname' } }]));
  let reply;
  try { reply = JSON.parse(raw)?.[0]; } catch { throw new Error('Respuesta de cursos de Moodle no reconocida.'); }
  if (['invalidsesskey', 'requireloginerror', 'servicerequireslogin'].includes(reply?.exception?.errorcode)) throw new Error(reconnect(session.universityId));
  const parsed = courseResponse.safeParse(reply?.data);
  if (reply?.error || !parsed.success) throw new Error('Moodle no pudo devolver los cursos.');
  const { courses: rows, nextoffset } = parsed.data;
  if (rows.length >= limit && nextoffset <= offset) throw new Error('Moodle devolvió una página de cursos sin avance.');
  const results = rows.map(row => ({
    id: String(row.id), name: row.fullname, shortName: row.shortname, progress: row.progress ?? null,
    startDate: timestamp(row.startdate), endDate: timestamp(row.enddate), url: moodleSite(session.connection) + 'course/view.php?id=' + row.id,
  }));
  return { results, nextOffset: rows.length < limit ? null : nextoffset };
}

export async function readMoodle(session: MoodleSession, tool: string, args: Record<string, unknown>) {
  switch (tool) {
    case 'moodle_whoami': {
      z.strictObject({}).parse(args);
      const { id, name } = page(session.connection, await request(session, 'my/'), session.userId);
      return { id, name, universityId: session.universityId, provider: 'moodle' };
    }
    case 'moodle_list_courses': return listCourses(session, args);
    case 'campus_check_connection': {
      const { results, nextOffset } = await listCourses(session, {});
      return { status: 'connected', provider: 'moodle', universityId: session.universityId, identityVerified: true,
        coursesListed: true, courseCount: nextOffset === null ? results.length : null, nextOffset };
    }
    case 'moodle_list_contents':
    case 'moodle_list_assignments':
    case 'moodle_get_grades': {
      const { courseId } = z.strictObject(course).parse(args);
      const load = async (path: string) => page(session.connection, await request(session, path), session.userId, courseId).body;
      if (tool === 'moodle_list_contents') return { courseId, sections: contents(await load('course/view.php?id=' + courseId), moodleSite(session.connection)) };
      if (tool === 'moodle_get_grades') return { courseId, grades: grades(await load('grade/report/user/index.php?id=' + courseId), moodleSite(session.connection)) };
      const site = moodleSite(session.connection);
      try {
        const overview = await load('course/overview.php?id=' + courseId + '&expand%5B%5D=assign');
        return { courseId, assignments: assignments(overview, site) };
      } catch (error) {
        if (!(error instanceof MissingOverview)) throw error;
        return { courseId, assignments: legacyAssignments(await load('mod/assign/index.php?id=' + courseId), site) };
      }
    }
    default: throw new Error('Esta conexión de Moodle solo admite las herramientas moodle_*.');
  }
}

export async function moodleResult(session: MoodleSession, tool: string, args: Record<string, unknown>) {
  const value = await readMoodle(session, tool, args);
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }] };
}
