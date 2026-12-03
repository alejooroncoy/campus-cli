import { summerOpinions } from '../lib/verano-opinions.mjs';

type Opinion = ReturnType<typeof summerOpinions>;
const requests = new Map<number, Promise<Opinion>>();
const queue: (() => void)[] = [];
let running = 0;
const advance = () => { while (running < 4 && queue.length) queue.shift()!(); };
const nodes = (id: number) => document.querySelectorAll<HTMLDetailsElement>(`[data-profesor-id="${id}"]`);
const make = (tag: string, className: string, content = '') => { const element = document.createElement(tag); element.className = className; element.textContent = content; return element; };
const formatScore = (value: number) => new Intl.NumberFormat('es-PE', { maximumFractionDigits: 1 }).format(value);
function dateLabel(value: string) {
  if (!value) return '';
  const parsed = new Date(value);
  return /^\d{4}-\d{2}-\d{2}/.test(value) && Number.isFinite(parsed.getTime())
    ? new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Lima' }).format(parsed) : value;
}

function render(node: HTMLDetailsElement, opinion: Opinion) {
  const summary = node.querySelector<HTMLElement>('[data-profesor-resumen]');
  if (summary) summary.textContent = opinion.sources.length ? opinion.sources.slice(0, 2).map(source =>
    `${source.label}: ${source.score == null ? 'Sin puntuación' : `${formatScore(source.score)}/${source.scale}`} · ${source.ratingCount} valoraciones`).join(' · ')
    + (opinion.sources.length > 2 ? ` · +${opinion.sources.length - 2} fuentes` : '') : 'Sin opiniones publicadas';
  const container = node.querySelector<HTMLElement>('[data-profesor-fuentes]');
  if (!container) return;
  container.replaceChildren();
  if (!opinion.sources.length) container.append(make('p', '', 'Todavía no hay opiniones públicas disponibles de este profesor.'));
  for (const source of opinion.sources) {
    const section = make('section', 'v-profesor-fuente');
    const heading = make('h3', '', source.label);
    const rating = source.score == null ? 'Sin puntuación' : `${formatScore(source.score)} / ${source.scale}`;
    section.append(heading, make('p', 'v-profesor-puntuacion', `${rating} · ${source.ratingCount} ${source.ratingCount === 1 ? 'valoración' : 'valoraciones'}`));
    if (source.ratingCount > 0 && source.ratingCount < 5) section.append(make('p', 'v-profesor-nota', 'Hay pocas valoraciones; lee las experiencias antes de decidir.'));
    if (source.course) section.append(make('p', 'v-profesor-nota', `Curso indicado en la fuente: ${source.course}`));
    for (const comment of source.comments) {
      const article = make('article', 'v-profesor-comentario');
      article.append(make('p', '', comment.text));
      const metadata = [comment.rating == null ? '' : `${formatScore(comment.rating)}/${source.scale}`, comment.course, dateLabel(comment.date)].filter(Boolean).join(' · ');
      if (metadata) article.append(make('p', 'v-profesor-nota', metadata));
      section.append(article);
    }
    if (!source.comments.length) section.append(make('p', 'v-profesor-nota', source.unavailable
      ? 'Los comentarios no están disponibles aquí. Puedes consultarlos en la fuente.' : 'Esta fuente no tiene comentarios de texto disponibles.'));
    if (source.url) {
      const link = document.createElement('a'); link.href = source.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.textContent = `Ver fuente en ${source.label} (abre otra pestaña)`; section.append(link);
    }
    container.append(section);
  }
  const fullProfile = node.querySelector<HTMLAnchorElement>('.v-profesor-ficha');
  if (fullProfile) fullProfile.href = opinion.href;
}

function load(node: HTMLDetailsElement) {
  const id = Number(node.dataset.profesorId);
  if (!Number.isSafeInteger(id) || id < 1) return;
  if (!requests.has(id)) {
    const pending = new Promise<Opinion>((resolve, reject) => {
      queue.push(() => {
        running++;
        void fetch(`/api/app/profes/public/?id=${id}&university=upc`, { signal: AbortSignal.timeout(12000), cache: 'no-store' })
          .then(async response => { if (!response.ok) throw Error(`professor_${response.status}`); return summerOpinions(await response.json(), { id, name: node.dataset.profesorNombre }); })
          .then(resolve, reject).finally(() => { running--; advance(); });
      });
      advance();
    });
    requests.set(id, pending);
    nodes(id).forEach(element => {
      element.setAttribute('aria-busy', 'true');
      const summary = element.querySelector<HTMLElement>('[data-profesor-resumen]'); if (summary) summary.textContent = 'Consultando opiniones…';
      element.querySelector<HTMLButtonElement>('[data-profesor-reintentar]')!.hidden = true;
      element.querySelector<HTMLElement>('[data-profesor-estado]')!.textContent = '';
    });
    void pending.then(opinion => nodes(id).forEach(element => { render(element, opinion); element.removeAttribute('aria-busy'); }), () => {
      requests.delete(id);
      nodes(id).forEach(element => {
        element.removeAttribute('aria-busy');
        element.querySelector<HTMLElement>('[data-profesor-resumen]')!.textContent = 'Opiniones temporalmente no disponibles';
        element.querySelector<HTMLElement>('[data-profesor-estado]')!.textContent = 'No pudimos consultar las opiniones. Puedes volver a cargar o abrir la ficha del profesor.';
        element.querySelector<HTMLButtonElement>('[data-profesor-reintentar]')!.hidden = false;
      });
    });
  }
}
document.addEventListener('toggle', event => {
  const target = event.target;
  if (!(target instanceof HTMLDetailsElement) || !target.open) return;
  if (target.matches('[data-profesor-id]')) load(target);
  else if (target.matches('[data-curso]')) target.querySelectorAll<HTMLDetailsElement>('[data-profesor-id]').forEach(load);
}, true);
document.querySelectorAll<HTMLDetailsElement>('[data-curso][open] [data-profesor-id]').forEach(load);
document.querySelectorAll<HTMLButtonElement>('[data-profesor-reintentar]').forEach(button => button.addEventListener('click', () => {
  const parent = button.closest<HTMLDetailsElement>('[data-profesor-id]'); if (parent) load(parent);
}));
