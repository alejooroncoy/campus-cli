// La entrada de Campito en /empezar. Va en el <head> y sin `defer`: así la pantalla oscura es lo
// primero que se dibuja y el video se empieza a bajar antes que todo lo demás.
(() => {
  const query = new URLSearchParams(location.search);
  const stored = key => { try { return sessionStorage.getItem(key); } catch { return null; } };
  // Solo al llegar por primera vez: no al volver de Google, al retomar un paso ni sin movimiento.
  const skip = matchMedia('(prefers-reduced-motion: reduce)').matches || query.has('paso') || query.has('alta')
    || stored('campus_entrada') || stored('campus_alta_nueva');
  // El 3D espera a que el video esté asegurado, para no quitarle internet.
  let ready;
  window.campitoEntrada = new Promise(done => { ready = done; });
  if (skip) { ready(); return; }

  const stage = Object.assign(document.createElement('div'), { className: 'st-entrada' });
  const video = document.createElement('video');
  // Safari solo deja arrancar solo un video marcado como silencioso también en el atributo.
  video.setAttribute('muted', '');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.setAttribute('aria-label', 'Campito se enciende y forma su nombre');
  video.src = matchMedia('(max-aspect-ratio: 1/1)').matches
    ? '/assets/empezar/entrada-movil.v1.mp4'
    : '/assets/empezar/entrada-ancho.v1.mp4';
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Saltar' });
  stage.append(video, button);
  document.documentElement.append(stage);

  let gone = false;
  // Si no arranca pronto, mejor mostrar la página que dejar la pantalla oscura.
  const slow = setTimeout(() => close(false), 2000);
  // Tope total: un video que arranca y se traba no avisa con `ended` ni `error`.
  const limit = setTimeout(() => close(false), 8000);
  function close(played) {
    if (gone) return;
    gone = true;
    clearTimeout(slow);
    clearTimeout(limit);
    ready();
    stage.classList.add('off');
    setTimeout(() => stage.remove(), 460);
    if (!played) return;
    try { sessionStorage.setItem('campus_entrada', '1'); } catch { /* Opcional. */ }
    dispatchEvent(new Event('campito:entrada'));
  }
  video.addEventListener('playing', () => clearTimeout(slow), { once: true });
  video.addEventListener('canplaythrough', ready, { once: true });
  video.addEventListener('ended', () => close(true));
  video.addEventListener('error', () => close(false));
  button.addEventListener('click', () => close(true));
  video.play().catch(() => close(false));
})();
