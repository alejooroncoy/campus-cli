import { assistantReturnPath, connectAiHref } from './assistant-handoff';
import { PROFESSOR_UNIVERSITY_SLUGS } from '../lib/professor-universities.mjs';
import { plusReturnPath, requestedProgram } from './plus-reservation';

// Fichas de profesores de cualquier universidad con catálogo público (lista cerrada).
const professorReturn = new RegExp(`^/profes/(?:${PROFESSOR_UNIVERSITY_SLUGS.join('|')})/[a-z0-9]+(?:-[a-z0-9]+)*/(?:escribir/)?$`);

// La bienvenida tras crear la cuenta devuelve al alumno a donde iba, también a páginas públicas
// (fichas de profes, verano). Solo rutas propias sin consulta: nunca otro sitio ni la API.
const publicReturn = /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*$/;
export const WELCOME_PATH = '/app/bienvenida/';
export function welcomeReturnPath(value: string | null): string | null {
  if (!value || value.startsWith(WELCOME_PATH)) return null;
  const app = universityReturnPath(value);
  if (app) return app;
  return value.length < 200 && publicReturn.test(value) && !value.startsWith('/app/') && !value.startsWith('/api/') ? value : null;
}
export const welcomeHref = (back: string) => `${WELCOME_PATH}?return=${encodeURIComponent(back)}`;

export function universityReturnPath(value: string | null): string | null {
  if (!value) return null;
  if (value === WELCOME_PATH) return value;
  if (value.startsWith(WELCOME_PATH + '?')) {
    const back = welcomeReturnPath(new URLSearchParams(value.slice(WELCOME_PATH.length)).get('return'));
    return back ? welcomeHref(back) : WELCOME_PATH;
  }
  if (value.length < 220 && professorReturn.test(value)) return value;
  // El formulario recupera el borrador y espera un envío explícito.
  if (value === '/escribir-mi-resena/' || value === '/profes/resena/') return value;
  const chat = assistantReturnPath(value);
  if (chat) return chat;
  if (value === '/app/') return '/app/asistente/';
  if (value === '/app/perfil/' || value === '/app/copilot/' || value === '/app/plus/') return value;
  if (value.startsWith('/app/plus/?')) return plusReturnPath(requestedProgram(value.slice('/app/plus/'.length)));
  if (value.startsWith('/app/copilot/?')) {
    const back = assistantReturnPath(new URLSearchParams(value.slice('/app/copilot/?'.length)).get('return'));
    return back ? connectAiHref(back) : '/app/copilot/';
  }
  return null;
}
export function universitySetupHref(pathname: string, search = '') {
  const modalParam = search && new URLSearchParams(search).get('modal') === 'review' ? '?modal=review' : '';
  const candidate = pathname.includes('?') ? pathname : `${pathname}${modalParam}`;
  const back = universityReturnPath(pathname === '/app/copilot/' || pathname === '/app/plus/' || pathname === WELCOME_PATH ? pathname + search : candidate) ?? '/app/asistente/';
  return `/app/perfil/?universidad=pendiente&return=${encodeURIComponent(back)}`;
}
export function universityDoneHref(search: string) {
  const params = new URLSearchParams(search);
  return universityReturnPath(params.get('return')) ?? (params.get('universidad') === 'pendiente' ? '/app/asistente/' : '/app/perfil/');
}
