// Google rechaza el inicio de sesión dentro de los navegadores de Instagram y Facebook: avisar cómo salir.
if (/Instagram|FBAN|FBAV/.test(navigator.userAgent)) {
  const note = document.querySelector('[data-em-webview]');
  if (note) note.hidden = false;
}

// Ejemplos del hero: rotan solos hasta que la persona elige uno. Sin movimiento si lo pidió el sistema.
const demo = document.querySelector('[data-em-demo]');
if (demo) {
  const tabs = [...demo.querySelectorAll('[data-em-tab]')];
  const panels = [...demo.querySelectorAll('[data-em-panel]')];
  const campitos = [...demo.querySelectorAll('[data-em-campito]')];
  let current = 0, timer;
  const show = index => {
    current = index;
    tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === index)));
    panels.forEach((panel, i) => panel.classList.toggle('is-on', i === index));
    campitos.forEach((campito, i) => campito.classList.toggle('is-on', i === index));
  };
  const stop = () => clearInterval(timer);
  tabs.forEach((tab, i) => tab.addEventListener('click', () => { stop(); show(i); }));
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    timer = setInterval(() => { if (!document.hidden) show((current + 1) % panels.length); }, 4500);
  }
}
