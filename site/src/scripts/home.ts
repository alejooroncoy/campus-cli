/**
 * Movimiento de la portada de Campito: líneas entre universidad e IA, avisos que rotan,
 * video, diálogo de universidades y botón fijo. Sin JavaScript la página se lee entera.
 */

import { universityRequest } from './university-request';

const SVG = 'http://www.w3.org/2000/svg';

/** Posición de un elemento dentro del flujo según el layout, sin transformaciones: los rebotes de entrada no la mueven. */
function layoutBox(el: HTMLElement, flow: HTMLElement): { x: number; y: number; w: number; h: number } {
  let x = 0; let y = 0; let node: HTMLElement | null = el;
  while (node && node !== flow) { x += node.offsetLeft; y += node.offsetTop; node = node.offsetParent as HTMLElement | null; }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

/**
 * Líneas de la universidad a Campito y de Campito a tu IA, con puntos que viajan.
 * Entran por un punto en el borde izquierdo del cuerpo y salen por el derecho (medidos sobre el
 * póster del video), así no cruzan a Campito ni asoman por las zonas transparentes del video.
 */
function drawLinks(flow: HTMLElement, svg: SVGSVGElement, campu: HTMLElement, calm: boolean): void {
  if (!flow.offsetWidth || !campu.offsetWidth) return;
  // Sin los estilos de la portada el SVG participa en el tamaño de flow. Cambiar el
  // viewBox redimensionaría el contenedor que observa ResizeObserver.
  if (getComputedStyle(svg).position !== 'absolute') return;
  svg.setAttribute('viewBox', `0 0 ${flow.offsetWidth} ${flow.offsetHeight}`);
  svg.replaceChildren();
  // En celular el flujo va en columna y las líneas se ocultan por CSS.
  if (getComputedStyle(svg).display === 'none') return;
  const c = layoutBox(campu, flow);
  const hubY = c.y + c.h * 0.56;
  const hubs = { in: c.x + c.w * 0.08, out: c.x + c.w * 0.88 };
  const add = (el: HTMLElement, out: boolean, k: number): void => {
    const r = layoutBox(el, flow);
    const x = out ? r.x - 6 : r.x + r.w + 6;
    const y = r.y + r.h / 2;
    const hub = out ? hubs.out : hubs.in;
    const [x1, y1, x2, y2] = out ? [hub, hubY, x, y] : [x, y, hub, hubY];
    const mid = (x1 + x2) / 2;
    const d = `M${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
    const base = document.createElementNS(SVG, 'path'); base.setAttribute('d', d); svg.append(base);
    const dash = document.createElementNS(SVG, 'path'); dash.setAttribute('d', d); dash.setAttribute('class', 'dash');
    dash.id = `home-link-${out ? 'o' : 'i'}${k}`; svg.append(dash);
    if (calm) return;
    const begin = `${(1.6 + k * 0.45 + (out ? 1.2 : 0)).toFixed(2)}s`;
    const dot = document.createElementNS(SVG, 'circle'); dot.setAttribute('r', '5.5'); dot.setAttribute('visibility', 'hidden');
    const show = document.createElementNS(SVG, 'set');
    show.setAttribute('attributeName', 'visibility'); show.setAttribute('to', 'visible'); show.setAttribute('begin', begin);
    const move = document.createElementNS(SVG, 'animateMotion');
    move.setAttribute('dur', '2.4s'); move.setAttribute('repeatCount', 'indefinite'); move.setAttribute('begin', begin);
    const path = document.createElementNS(SVG, 'mpath'); path.setAttribute('href', `#${dash.id}`);
    move.append(path); dot.append(show, move); svg.append(dot);
  };
  flow.querySelectorAll<HTMLElement>('[data-from]').forEach((el, k) => add(el, false, k));
  flow.querySelectorAll<HTMLElement>('[data-to]').forEach((el, k) => add(el, true, k));
  for (const x of [hubs.in, hubs.out]) {
    const port = document.createElementNS(SVG, 'circle');
    port.setAttribute('class', 'port'); port.setAttribute('r', '6'); port.setAttribute('cx', String(x)); port.setAttribute('cy', String(hubY));
    svg.append(port);
  }
  if (paused) svg.pauseAnimations();
}

/** Avisos que se turnan junto a Campito en la portada: [antetítulo, texto, urgente]. */
const ALERTS: Array<[string, string, boolean]> = [
  ['{name} · 7:58 p. m.', '«Esto viene en el parcial»', false],
  ['Te perdiste 6 minutos', 'Explicó el VAN en el min 48', false],
  ['{name} · 8:05 p. m.', 'El profe dijo tu nombre', true],
  ['{name} en ChatGPT', 'Tienes 2 entregas esta semana', false],
];

/** Pausa del movimiento (WCAG 2.2.2). Se recuerda en este navegador. */
const MOTION_KEY = 'campus-home-motion';
let paused = false;
const cleanups: Array<() => void> = [];

function flowHero(root: HTMLElement, calm: boolean): void {
  const flow = root.querySelector<HTMLElement>('[data-flow]');
  const svg = root.querySelector<SVGSVGElement>('[data-links]');
  const campu = root.querySelector<HTMLElement>('[data-campu]');
  if (!flow || !svg || !campu) return;
  const draw = (): void => drawLinks(flow, svg, campu, calm);
  window.addEventListener('load', draw, { once: true });
  // Las fuentes cambian el ancho de los chips; el póster fija el tamaño de Campito.
  document.fonts?.ready.then(() => { if (root.isConnected) draw(); }).catch(() => { /* Sin fuentes, se queda el trazo anterior. */ });
  campu.addEventListener('loadedmetadata', draw, { once: true });
  if ('ResizeObserver' in window) { const ro = new ResizeObserver(draw); ro.observe(flow); cleanups.push(() => ro.disconnect()); }
  draw();

  const alert = root.querySelector<HTMLElement>('[data-alert]');
  const title = alert?.querySelector('strong');
  const eyebrow = alert?.querySelector('small');
  if (!alert || !title || !eyebrow || calm) return;
  const name = eyebrow.textContent?.split(' · ')[0] ?? 'Campito';
  const targets = Array.from(root.querySelectorAll<HTMLElement>('[data-to]'));
  let n = 0;
  const timer = window.setInterval(() => {
    if (paused || document.hidden) return;
    alert.classList.add('swap');
    window.setTimeout(() => {
      n = (n + 1) % ALERTS.length;
      const [small, text, hot] = ALERTS[n];
      eyebrow.textContent = small.replace('{name}', name);
      title.textContent = text;
      alert.classList.toggle('hot', hot);
      alert.classList.remove('swap');
      const k = n % targets.length;
      const chip = targets[k];
      const line = svg.querySelector(`#home-link-o${k}`);
      chip?.classList.add('ping'); line?.classList.add('hot');
      window.setTimeout(() => { chip?.classList.remove('ping'); line?.classList.remove('hot'); }, 1200);
    }, 300);
  }, 3200);
  cleanups.push(() => window.clearInterval(timer));
}

/** Videos en bucle: solo corren en pantalla, y nunca con «reducir movimiento» ni en pausa. */
function videos(root: HTMLElement, calm: boolean): void {
  const all = Array.from(root.querySelectorAll<HTMLVideoElement>('video[data-loop], video[data-film]'));
  const button = root.querySelector<HTMLButtonElement>('[data-pause]');
  if (calm) { if (button) button.hidden = true; return; }
  const visible = new Set<HTMLVideoElement>();
  const sync = (video: HTMLVideoElement): void => {
    // El video con sonido lo maneja la persona con sus controles.
    if (video.controls) return;
    if (!paused && visible.has(video)) video.play().catch(() => { /* El navegador decide. */ });
    else video.pause();
  };
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => entries.forEach((entry) => {
      const video = entry.target as HTMLVideoElement;
      if (entry.isIntersecting) visible.add(video); else visible.delete(video);
      sync(video);
    }), { threshold: 0.2 });
    all.forEach((v) => { v.muted = true; io.observe(v); });
    cleanups.push(() => io.disconnect());
  }
  const svg = root.querySelector<SVGSVGElement>('[data-links]');
  const apply = (value: boolean): void => {
    paused = value;
    root.classList.toggle('is-paused', value);
    if (button) button.textContent = value ? 'Reanudar animación' : 'Pausar animación';
    if (value) svg?.pauseAnimations(); else svg?.unpauseAnimations();
    all.forEach(sync);
  };
  try { apply(localStorage.getItem(MOTION_KEY) === 'paused'); } catch { /* Sin almacenamiento, empieza en movimiento. */ }
  button?.addEventListener('click', () => {
    apply(!paused);
    try { if (paused) localStorage.setItem(MOTION_KEY, 'paused'); else localStorage.removeItem(MOTION_KEY); } catch { /* Opcional. */ }
  });
}

function sound(root: HTMLElement): void {
  const button = root.querySelector<HTMLButtonElement>('[data-sound]');
  const video = root.querySelector<HTMLVideoElement>('[data-film]');
  if (!button || !video) return;
  button.addEventListener('click', () => {
    video.muted = false; video.loop = false; video.controls = true; video.currentTime = 0;
    video.removeAttribute('tabindex');
    button.hidden = true;
    video.play().catch(() => { /* Quedan los controles para reproducirlo. */ });
    video.focus();
  });
}

function dialog(root: HTMLElement): void {
  const box = root.querySelector<HTMLDialogElement>('[data-unis]');
  if (!box) return;
  root.querySelectorAll<HTMLButtonElement>('[data-see]').forEach((b) => b.addEventListener('click', () => box.showModal()));
  universityRequest(box);
  box.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => box.close()));
  // Un clic en el fondo llega al propio <dialog>, no a su contenido.
  box.addEventListener('click', (event) => { if (event.target === box) box.close(); });
}

/** El botón fijo aparece cuando ningún botón de prueba de la página está a la vista. */
function dock(root: HTMLElement): void {
  const bar = root.querySelector<HTMLElement>('[data-dock]');
  if (!bar || !('IntersectionObserver' in window)) return;
  const seen = new Set<Element>();
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) seen.add(e.target); else seen.delete(e.target); });
    bar.classList.toggle('on', seen.size === 0);
  });
  root.querySelectorAll('[data-cta="hero"], [data-cta="final"]').forEach((el) => io.observe(el));
  cleanups.push(() => io.disconnect());
}

/** Con la sesión abierta la portada lleva a la cuenta en vez de ofrecer otra vez el alta. */
async function member(root: HTMLElement): Promise<void> {
  const response = await fetch('/api/app/session/', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!response.ok || !(await response.json())?.authenticated) return;
  document.querySelectorAll<HTMLElement>('[data-login]').forEach((el) => el.remove());
  root.querySelector('[data-back]')?.remove();
  const links = [document.querySelector<HTMLAnchorElement>('#home-action'), ...root.querySelectorAll<HTMLAnchorElement>('a[data-cta][href="/empezar/"]')];
  links.forEach((link) => {
    if (!link) return;
    link.href = '/app/';
    // El de la cabecera conserva su flecha.
    if (link.firstChild) link.firstChild.textContent = link.id === 'home-action' ? 'Ir a mi cuenta ' : 'Ir a mi cuenta';
  });
}

function teardown(): void { while (cleanups.length) cleanups.pop()?.(); paused = false; }

function setupHome(): void {
  const root = document.querySelector<HTMLElement>('.home-campito');
  if (!root || root.dataset.homeReady) return;
  root.dataset.homeReady = 'true';
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  flowHero(root, calm);
  videos(root, calm);
  sound(root);
  dialog(root);
  dock(root);
  member(root).catch(() => { /* Sin respuesta, la portada queda como para una visita nueva. */ });
}

document.addEventListener('astro:before-swap', teardown);
document.addEventListener('astro:page-load', setupHome);
if (document.readyState !== 'loading') setupHome();
else document.addEventListener('DOMContentLoaded', setupHome);
