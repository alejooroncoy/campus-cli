import { summerOpinions } from '../lib/verano-opinions.mjs';

type Opinion = ReturnType<typeof summerOpinions>;
const requests = new Map<number, Promise<Opinion>>();
const queue: (() => void)[] = [];
let running = 0;
const advance = () => { while (running < 4 && queue.length) queue.shift()!(); };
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
  if (!Number.isSafeInteger(id) || id < 1 || node.dataset.opinionesEstado === 'loading' || node.dataset.opinionesEstado === 'ready') return;
  if (!node.querySelector('[data-profesor-fuentes]')) {
    const template = document.querySelector<HTMLTemplateElement>('[data-verano-opiniones]');
    const container = node.querySelector('.v-profesor-contenido');
    if (!template || !container) return;
    container.prepend(template.content.cloneNode(true));
  }
  node.dataset.opinionesEstado = 'loading';
  node.setAttribute('aria-busy', 'true');
  node.querySelector<HTMLElement>('[data-profesor-resumen]')!.textContent = 'Consultando opiniones…';
  node.querySelector<HTMLButtonElement>('[data-profesor-reintentar]')!.hidden = true;
  node.querySelector<HTMLElement>('[data-profesor-estado]')!.textContent = '';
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
  }
  const pending = requests.get(id)!;
  void pending.then(opinion => {
    render(node, opinion);
    node.dataset.opinionesEstado = 'ready';
    node.removeAttribute('aria-busy');
  }, () => {
    // Several panels can share the same request. A late rejection must not
    // evict a newer retry, and opening another course must reuse cached data.
    if (requests.get(id) === pending) requests.delete(id);
    node.dataset.opinionesEstado = 'error';
    node.removeAttribute('aria-busy');
    node.querySelector<HTMLElement>('[data-profesor-resumen]')!.textContent = 'Opiniones temporalmente no disponibles';
    node.querySelector<HTMLElement>('[data-profesor-estado]')!.textContent = 'No pudimos consultar las opiniones. Puedes volver a cargar o abrir la ficha del profesor.';
    node.querySelector<HTMLButtonElement>('[data-profesor-reintentar]')!.hidden = false;
  });
}
document.addEventListener('toggle', event => {
  const target = event.target;
  if (!(target instanceof HTMLDetailsElement) || !target.open) return;
  if (target.matches('[data-profesor-id]')) load(target);
}, true);
document.querySelectorAll<HTMLDetailsElement>('[data-profesor-id][open]').forEach(load);
document.addEventListener('click', event => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('[data-profesor-reintentar]');
  const parent = button?.closest<HTMLDetailsElement>('[data-profesor-id]');
  if (parent) load(parent);
});
