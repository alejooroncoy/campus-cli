// Alta en cuatro pantallas. El paso y la IA viven en la URL para sobrevivir a recargas y al regreso de Google.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const MCP = 'https://mcp.campuscli.com/mcp';
  const params = new URLSearchParams(location.search);
  const movil = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  const IAS = {
    claude: {
      name: 'Claude', open: 'https://claude.ai/new', cta: 'Conectar en Claude',
      url: `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Campito&connectorUrl=${encodeURIComponent(MCP)}`,
      steps: ['Se abre Claude con Campito ya escrito.', 'Pulsa «Add» y autoriza tu cuenta.'],
    },
    chatgpt: {
      name: 'ChatGPT', open: 'https://chatgpt.com/', cta: 'Copiar dirección y abrir ChatGPT', copy: true,
      url: 'https://chatgpt.com/plugins',
      steps: ['En Plugins, pulsa «+» y elige «Add custom MCP server».', 'Escribe «Campito», pega la dirección y crea el plugin.', 'Autoriza tu cuenta. En el chat, elígelo con @.'],
    },
    gemini: {
      name: 'Gemini', open: 'https://gemini.google.com/app', cta: 'Copiar dirección y abrir Gemini', copy: true,
      url: 'https://gemini.google.com/customize/connectors?pageId=none&hl=en',
      steps: ['En Apps conectadas, elige «Create custom app».', 'Pega la dirección como «MCP Server URL» y deja vacíos los demás campos.', 'Continúa y autoriza tu cuenta.'],
    },
  };

  const say = text => { $('[data-status]').textContent = text; };
  const copy = async text => {
    try { await navigator.clipboard.writeText(text); say('Copiado'); return true; }
    catch { say('No se pudo copiar. Selecciona el texto y cópialo.'); return false; }
  };

  let current = 1;
  function show(step) {
    current = step;
    $$('[data-step]').forEach(s => { s.hidden = s.dataset.step !== String(step); });
    $$('[data-tab]').forEach(t => {
      t.classList.toggle('done', Number(t.dataset.tab) < step);
      if (Number(t.dataset.tab) === step) t.setAttribute('aria-current', 'step'); else t.removeAttribute('aria-current');
    });
  }
  function go(step, replace = false) {
    show(step);
    params.set('paso', step);
    history[replace ? 'replaceState' : 'pushState']({ step }, '', `?${params}`);
    $(`[data-step="${step}"] h1`).focus({ preventScroll: true });
    scrollTo(0, 0);
  }

  function pick(key) {
    const ia = Object.hasOwn(IAS, key) ? IAS[key] : null;
    if (!ia) return false;
    params.set('ia', key);
    $$('[data-ia]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ia === key)));
    $('[data-list]').replaceChildren(...ia.steps.map(t => Object.assign(document.createElement('li'), { textContent: t })));
    const a = $('[data-connect]');
    a.href = ia.url; a.textContent = ia.cta;
    a.onclick = () => { if (ia.copy) copy(MCP); };
    $('[data-how]').hidden = false;
    $('[data-next]').hidden = false;
    $$('[data-ia-name]').forEach(n => { n.textContent = ia.name; });
    $$('[data-open]').forEach(n => { n.href = ia.open; n.textContent = `Abrir ${ia.name}`; });
    return true;
  }

  // Google rechaza el inicio de sesión dentro de los navegadores de Instagram y Facebook: avisar cómo salir.
  if (/Instagram|FBAN|FBAV/.test(navigator.userAgent)) $('[data-webview]').hidden = false;

  $$('[data-go]').forEach(b => b.addEventListener('click', () => go(Number(b.dataset.go))));
  $$('[data-ia]').forEach(b => b.addEventListener('click', () => {
    if (pick(b.dataset.ia)) history.replaceState(history.state, '', `?${params}`);
  }));
  $$('[data-copy]').forEach(b => b.addEventListener('click', async () => {
    if (!await copy($('[data-copy-text]', b.parentNode).textContent)) return;
    b.textContent = 'Copiado'; setTimeout(() => { b.textContent = 'Copiar'; }, 1800);
  }));
  $('[data-phone]').hidden = !movil;
  $('[data-share]').addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}?paso=2`;
    if (navigator.share) { try { await navigator.share({ title: 'Conectar Campito', url }); } catch {} }
    else location.href = `https://wa.me/?text=${encodeURIComponent(`Para conectar Campito desde mi compu: ${url}`)}`;
  });
  addEventListener('popstate', e => show(e.state?.step || 1));

  pick(params.get('ia'));
  go(Math.min(4, Math.max(1, parseInt(params.get('paso'), 10) || 1)), true);
  // Con sesión iniciada la cuenta ya existe: se salta el primer paso.
  if (current === 1) {
    fetch('/api/app/session', { credentials: 'same-origin' })
      .then(r => r.ok ? r.json() : null)
      .then(session => { if (session?.authenticated && current === 1) go(2, true); })
      .catch(() => {});
  }
})();
