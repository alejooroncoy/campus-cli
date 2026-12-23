// Alta en dos pantallas. El paso sale de lo que dice el servidor, no de lo que la persona afirma.
(() => {
  const $ = s => document.querySelector(s);
  const show = step => {
    document.querySelectorAll('[data-step]').forEach(s => { s.hidden = s.dataset.step !== String(step); });
    document.querySelectorAll('[data-tab]').forEach(t => {
      t.classList.toggle('done', Number(t.dataset.tab) < step);
      if (Number(t.dataset.tab) === step) t.setAttribute('aria-current', 'step'); else t.removeAttribute('aria-current');
    });
  };
  const get = url => fetch(url, { credentials: 'same-origin', cache: 'no-store' }).then(r => r.ok ? r.json() : null);

  // Google rechaza el inicio de sesión dentro de los navegadores de Instagram y Facebook: avisar cómo salir.
  if (/Instagram|FBAN|FBAV/.test(navigator.userAgent)) $('[data-webview]').hidden = false;

  // El chat web pide la universidad: si la del aula conectada es inequívoca, se guarda sola.
  async function saveUniversity(origin) {
    const labels = new URL(origin).hostname.split('.');
    const list = (await get('/api/app/universities'))?.universities || [];
    const matches = list.filter(u => u.shortName && labels.includes(u.shortName.toLowerCase()));
    if (matches.length !== 1) return;
    await fetch('/api/app/university', { method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ universityId: matches[0].id }) });
  }

  async function check() {
    const session = await get('/api/app/session');
    if (!session?.authenticated) return;
    $('[data-connect-label]').textContent = 'Conectar mi universidad';
    const connection = await get('/api/app/blackboard/connection/');
    if (connection?.status !== 'connected') return;
    show(2);
    $('[data-step="2"] h1').focus({ preventScroll: true });
    if (!session.universityConfirmed && connection.origin) await saveUniversity(connection.origin);
    // La comprobación anterior es la que activa el mes: la fecha se lee después.
    const freeUntil = (await get('/api/app/session'))?.freeUntil;
    if (!freeUntil) return;
    const day = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: 'numeric', month: 'long' }).format(new Date(freeUntil));
    $('[data-free]').textContent = `Tienes Campus Plus gratis hasta el ${day}.`;
    $('[data-free]').hidden = false;
  }
  check().catch(() => {});
})();
