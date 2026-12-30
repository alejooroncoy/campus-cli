// Alta en tres pantallas: universidad, tu IA y preguntar. Que la universidad está conectada
// lo dice el servidor; que la IA quedó conectada lo dice la persona.
(() => {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const MCP = 'https://mcp.campuscli.com/mcp';
  const params = new URLSearchParams(location.search);
  const movil = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const IAS = {
    claude: {
      video: '/assets/conectar-claude.mp4', name: 'Claude', open: 'https://claude.ai/new', cta: 'Conectar en Claude',
      url: `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Campus&connectorUrl=${encodeURIComponent(MCP)}`,
      steps: ['Se abre Claude con la dirección ya puesta.', 'Verás un aviso: revisa que diga mcp.campuscli.com y toca «Continuar».', 'Autoriza tu cuenta de Campus.'],
    },
    chatgpt: {
      video: '/assets/conectar-chatgpt.mp4', name: 'ChatGPT', open: 'https://chatgpt.com/', cta: 'Copiar dirección y abrir ChatGPT', copy: true,
      url: 'https://chatgpt.com/plugins',
      steps: ['En Complementos, toca «Agregar» y luego «Agregar servidor MCP personalizado».', 'En Nombre escribe Campus y pega la dirección.', 'Marca «Entiendo y quiero continuar» y toca «Crear como complemento».', 'Autoriza tu cuenta de Campus.'],
    },
    gemini: {
      video: '/assets/conectar-gemini.mp4', name: 'Gemini', open: 'https://gemini.google.com/app', cta: 'Conectar en Gemini', copy: true,
      url: `https://gemini.google.com/customize/connectors?pageId=none&hl=es&mcp_url=${encodeURIComponent(MCP)}`,
      steps: ['Se abre Gemini con la dirección ya puesta.', '¿No ves la ventana? Toca «+ Personalizado» (Custom) y pega la dirección.', 'Toca «Siguiente» (Next).', 'Autoriza tu cuenta de Campus.'],
    },
  };

  const say = text => { $('[data-status]').textContent = text; };
  const copy = async text => {
    try { await navigator.clipboard.writeText(text); say('Copiado'); return true; }
    catch { say('No se pudo copiar. Selecciona el texto y cópialo.'); return false; }
  };
  const show = step => {
    $$('[data-step]').forEach(s => { s.hidden = s.dataset.step !== String(step); });
    $$('[data-tab]').forEach(t => {
      t.classList.toggle('done', Number(t.dataset.tab) < step);
      if (Number(t.dataset.tab) === step) t.setAttribute('aria-current', 'step'); else t.removeAttribute('aria-current');
    });
  };
  const go = step => {
    show(step);
    params.set('paso', step);
    history.replaceState(null, '', `?${params}`);
    // Desde aquí el paso va en la dirección; volver a /empezar/ más tarde ya no repite el alta.
    try { sessionStorage.removeItem('campus_alta_nueva'); } catch { /* Opcional. */ }
    $(`[data-step="${step}"] h1`).focus({ preventScroll: true });
    scrollTo(0, 0);
  };
  const pick = key => {
    const ia = Object.hasOwn(IAS, key) ? IAS[key] : null;
    if (!ia) return false;
    params.set('ia', key);
    $$('[data-ia]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ia === key)));
    $('[data-list]').replaceChildren(...ia.steps.map(t => Object.assign(document.createElement('li'), { textContent: t })));
    // Claude ya trae la dirección puesta: mostrarla solo confunde.
    $('[data-address]').hidden = !ia.copy;
    const a = $('[data-connect-ia]');
    a.href = ia.url; a.textContent = ia.cta;
    a.onclick = () => { if (ia.copy) copy(MCP); };
    const video = $('[data-video]');
    video.hidden = !ia.video;
    if (!ia.video) video.pause();
    else if (video.getAttribute('src') !== ia.video) video.src = ia.video;
    $('[data-how]').hidden = false;
    // Sin movimiento si el sistema lo pide: queda el primer cuadro con sus controles.
    if (ia.video && !matchMedia('(prefers-reduced-motion: reduce)').matches) video.play().catch(() => {});
    $$('[data-ia-name]').forEach(n => { n.textContent = ia.name; });
    $('[data-open]').href = ia.open; $('[data-open]').textContent = `Abrir ${ia.name}`;
    return true;
  };

  // Google rechaza el inicio de sesión dentro de los navegadores de Instagram y Facebook: avisar cómo salir.
  if (/Instagram|FBAN|FBAV/.test(navigator.userAgent)) $('[data-webview]').hidden = false;
  $('[data-phone]').hidden = !movil;
  $$('[data-go]').forEach(b => b.addEventListener('click', () => go(Number(b.dataset.go))));
  $$('[data-ia]').forEach(b => b.addEventListener('click', () => {
    if (pick(b.dataset.ia)) history.replaceState(null, '', `?${params}`);
  }));
  $$('[data-copy]').forEach(b => b.addEventListener('click', async () => {
    if (!await copy(b.parentNode.querySelector('[data-copy-text]').textContent)) return;
    b.textContent = 'Copiado'; setTimeout(() => { b.textContent = 'Copiar'; }, 1800);
  }));
  $('[data-share]').addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}?paso=2${params.has('ia') ? `&ia=${params.get('ia')}` : ''}`;
    if (navigator.share) { try { await navigator.share({ title: 'Conectar Campus', url }); } catch {} }
    else location.href = `https://wa.me/?text=${encodeURIComponent(`Para conectar Campus desde mi compu: ${url}`)}`;
  });

  // Los pasos son solo para quien se está dando de alta. Lo dice el servidor al crear la cuenta (?alta=1)
  // o un enlace que ya trae el paso, como el que se manda del celular a la compu. La marca sobrevive a la
  // ida y vuelta del inicio de sesión porque es la misma pestaña.
  const ALTA = 'campus_alta_nueva';
  let alta = params.has('alta') || params.has('paso');
  const marcar = () => { alta = true; try { sessionStorage.setItem(ALTA, '1'); } catch { /* Opcional. */ } };
  try { alta ||= sessionStorage.getItem(ALTA) === '1'; } catch { /* Opcional. */ }
  if (alta) marcar();
  if (params.has('alta')) {
    params.delete('alta');
    history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
  }

  const get = url => fetch(url, { credentials: 'same-origin', cache: 'no-store' }).then(r => r.ok ? r.json() : null);
  // El enlace de invitación se pierde si se abre en otro navegador: el código se puede escribir antes de conectar.
  async function offerInvite() {
    if (!(await get('/api/app/invite/code/'))?.canRedeem) return;
    const box = $('[data-invite]'), form = $('[data-invite-form]'), status = $('[data-invite-status]');
    box.hidden = false;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      // También sirve pegar el enlace completo.
      const code = form.elements.code.value.trim().split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop();
      const answer = await fetch('/api/app/invite/code/', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) }).catch(() => null);
      const data = await answer?.json().catch(() => null);
      if (answer?.ok) { form.hidden = true; status.textContent = 'Listo. Ahora conecta tu universidad.'; }
      else status.textContent = data?.error || 'No pudimos guardar el código. Inténtalo otra vez.';
    });
  }
  async function check() {
    const session = await get('/api/app/session/');
    if (!session?.authenticated) return;
    // Quien ya usó Campus entra a su cuenta sin esperar a que responda la universidad.
    if (!alta && !session.freePending) { location.replace('/app/'); return; }
    $('[data-connect-label]').textContent = 'Conectar mi universidad';
    $('[data-connect]').addEventListener('click', marcar);
    const account = Object.assign(document.createElement('a'), { href: '/app/', textContent: 'Ir a mi cuenta' });
    $('[data-back]').replaceChildren(account);
    const connection = await get('/api/app/blackboard/connection/');
    if (connection?.status !== 'connected') return void offerInvite();
    // Cuentas anteriores al mes gratis: ya tenían la universidad conectada.
    if (!alta) { location.replace('/app/'); return; }
    pick(params.get('ia'));
    go(params.get('paso') === '3' && params.has('ia') ? 3 : 2);
    // La comprobación anterior es la que activa el mes: la fecha se lee después.
    const freeUntil = (await get('/api/app/session/'))?.freeUntil;
    if (!freeUntil) return;
    const day = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: 'numeric', month: 'long' }).format(new Date(freeUntil));
    $('[data-free]').textContent = `Tienes Campus Plus gratis hasta el ${day}.`;
    $('[data-free]').hidden = false;
  }
  check().catch(() => {});
})();
