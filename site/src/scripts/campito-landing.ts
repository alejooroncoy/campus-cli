// Página de Campito: la clase con memoria, las funciones en pestañas y el
// experimento del ángulo de la portada (campito-hero-angle).
import { experimentVariant } from './analytics.ts';
import { CHARACTER_NAME } from '../lib/character.mjs';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Tres versiones (experimento campito-hero-angle). Los apuntes se llenan igual y la
// escena termina distinto: control pregunta «¿qué acaba de explicar?»; «ponte-al-dia»
// vuelve de una llamada del trabajo y pregunta qué se perdió; «trabajo» pregunta qué
// hay que hacer y Campito marca lo que el profe no dijo. Sin animación queda en el final.
const CAPTIONS = [
  '«El PI Planning alinea a todos los equipos al inicio.»',
  '«No confundan el System Demo con el demo quincenal.»',
  '«Para la práctica calificada, este ejercicio es el que más vale.»',
];

function setupDemo(stage: HTMLElement, angle: string): void {
  const browser = stage.querySelector<HTMLElement>('.cf-browser');
  const notes = [...stage.querySelectorAll<HTMLElement>('[data-note]')];
  const caption = stage.querySelector<HTMLElement>('[data-cf-caption]');
  const replay = stage.querySelector<HTMLButtonElement>('[data-cf-replay]');
  if (!browser) return;
  const finale = angle === 'trabajo' ? 'summary' : 'ask';
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    notes.forEach((note) => note.classList.add('is-on'));
    browser.dataset.step = finale;
    return;
  }

  let run = 0;
  async function play(): Promise<void> {
    const id = ++run;
    const alive = () => id === run;
    if (replay) replay.hidden = true;
    browser!.dataset.step = 'class';
    notes.forEach((note) => note.classList.remove('is-on'));
    await wait(700);
    for (const [index, note] of notes.entries()) {
      if (!alive()) return;
      if (caption) caption.textContent = CAPTIONS[index] ?? caption.textContent;
      await wait(900);
      if (!alive()) return;
      note.classList.add('is-on');
      await wait(1100);
    }
    if (!alive()) return;
    browser!.dataset.step = finale;
    if (replay) replay.hidden = false;
  }

  replay?.addEventListener('click', () => void play());
  // Empieza cuando la escena se ve, no al cargar la página.
  const seen = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      seen.disconnect();
      void play();
    }
  }, { threshold: 0.35 });
  seen.observe(stage);
}

// Pestañas accesibles: clic, flechas, Inicio y Fin.
function setupTabs(root: HTMLElement): void {
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const select = (tab: HTMLButtonElement, focus = false) => {
    for (const other of tabs) {
      const on = other === tab;
      other.setAttribute('aria-selected', String(on));
      other.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(other.getAttribute('aria-controls') ?? '');
      if (panel) panel.hidden = !on;
    }
    if (focus) tab.focus();
  };
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (event) => {
      // El orden se lee del DOM: las versiones del experimento reordenan las pestañas.
      const order = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
      const index = order.indexOf(tab);
      const next = { ArrowDown: index + 1, ArrowRight: index + 1, ArrowUp: index - 1, ArrowLeft: index - 1, Home: 0, End: order.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      select(order[(next + order.length) % order.length], true);
    });
  });
}

// El HTML es la versión control; las otras cambian título, subtítulo, el final de la
// escena y qué función se muestra primero.
type Angle = { title: string; lead: string; ask?: { question: string; answer: string }; tab?: string };
const ANGLES: Record<string, Angle> = {
  'ponte-al-dia': {
    title: '¿Te llamaron del trabajo en plena clase? Ponte al <em>día.</em>',
    lead: `${CHARACTER_NAME} sigue tu clase virtual mientras atiendes. Al volver, pregúntale qué te perdiste y te resume esos minutos, con el minuto de cada cosa.`,
    ask: {
      question: 'Me llamaron del trabajo. ¿Qué me perdí?',
      answer: 'En los últimos 12 minutos: explicó el System Demo frente al demo quincenal, cómo calcular el CPI y el SPI con valor ganado, y que ese ejercicio será el de mayor puntaje en la práctica calificada.<span>Profesor · min 95 a 107</span>',
    },
    tab: 'cf-tab-ask',
  },
  trabajo: {
    title: 'Sal de clase sabiendo qué hay que <em>hacer.</em>',
    lead: `${CHARACTER_NAME} acompaña tu clase virtual. ¿Dejaron un trabajo y no te quedó del todo claro? Pregúntale qué hay que hacer: te lo explica con lo que dijo el profe y te marca lo que falta preguntarle.`,
    tab: 'cf-tab-summary',
  },
};

function applyAngle(root: HTMLElement, angle: string): void {
  const version = ANGLES[angle];
  if (!version) return;
  const copy: Record<string, string> = { title: version.title, lead: version.lead };
  root.querySelectorAll<HTMLElement>('[data-cf-copy]').forEach((el) => {
    const html = copy[el.dataset.cfCopy ?? ''];
    if (html) el.innerHTML = html;
  });
  if (version.ask) {
    root.querySelectorAll<HTMLElement>('[data-cf-ask]').forEach((el) => {
      const html = version.ask![el.dataset.cfAsk as 'question' | 'answer'];
      if (html) el.innerHTML = html;
    });
  }
  const tab = version.tab ? root.querySelector<HTMLButtonElement>('#' + version.tab) : null;
  if (tab?.parentElement) { tab.parentElement.prepend(tab); tab.click(); }
}

async function start(): Promise<void> {
  const root = document.querySelector<HTMLElement>('.cf');
  if (!root) return;
  root.dataset.angle = 'pending';
  const angle = await experimentVariant('campito-hero-angle', 800);
  applyAngle(root, angle);
  root.dataset.angle = angle;
  document.querySelectorAll<HTMLElement>('[data-cf-demo]').forEach((stage) => setupDemo(stage, angle));
  // Quien llega desde el ícono de Campito en Meet o Teams viene a `#pedir`. El titular del
  // experimento cambia la altura de la portada mientras carga y el navegador puede dejarlo
  // arriba: se reafirma aquí, ya con la página estable.
  if (location.hash === '#pedir') document.getElementById('pedir')?.scrollIntoView({ block: 'start', behavior: 'instant' });
}

// «Cuéntanos qué usas»: si el alumno llega desde el ícono de Campito en una plataforma que
// todavía no escuchamos (Meet, Teams), la dirección trae `plataforma` y los utm. Se pasan tal
// cual al formulario para saber cuál pidió, y se le explica por qué no pasó nada. Solo se
// aceptan etiquetas cortas en minúsculas: nunca se copia un texto libre de la dirección.
const PLATFORM_NAMES = new Map([['meet', 'Google Meet'], ['teams', 'Microsoft Teams']]);
const FORM_PARAMS = ['plataforma', 'utm_source', 'utm_medium', 'utm_campaign'];

function setupRequest(): void {
  const link = document.querySelector<HTMLAnchorElement>('[data-cf-request]');
  if (!link) return;
  const from = new URLSearchParams(location.search);
  const to = new URL(link.href);
  for (const key of FORM_PARAMS) {
    const value = from.get(key);
    if (value && /^[a-z0-9_-]{1,40}$/.test(value)) to.searchParams.set(key, value);
  }
  link.href = to.toString();
  const name = PLATFORM_NAMES.get(from.get('plataforma') ?? '');
  const note = document.querySelector<HTMLElement>('[data-cf-platform-note]');
  if (name && note) {
    note.textContent = `Abriste ${CHARACTER_NAME} en ${name}. Todavía no lo escuchamos.`;
    note.hidden = false;
  }
}

document.querySelectorAll<HTMLElement>('[data-cf-tabs]').forEach(setupTabs);
void start();
setupRequest();
