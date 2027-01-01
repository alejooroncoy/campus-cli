export {};
// La clave del enlace viaja en el fragmento y en cuerpos POST. No se envía
// en peticiones de página, parámetros de OAuth ni URLs de descarga.
const statusLine = document.querySelector<HTMLElement>('#status')!;
const login = document.querySelector<HTMLElement>('#login')!;
const retry = document.querySelector<HTMLButtonElement>('#retry')!;
const files = document.querySelector<HTMLElement>('#files')!;
const library = document.querySelector<HTMLAnchorElement>('.library')!;
const panel = document.querySelector<HTMLElement>('#save-panel')!;
const selectAll = document.querySelector<HTMLInputElement>('#all')!;
const selectLabel = document.querySelector<HTMLElement>('#all-label')!;
const save = document.querySelector<HTMLButtonElement>('#save')!;
const feedback = document.querySelector<HTMLElement>('#saved')!;
const received = document.querySelector<HTMLAnchorElement>('#received')!;
const pending = 'library-link-after-login';
const valid = (value: string) => /^[\w-]{43}$/.test(value);
type Asset = { id: string; name: string; size: number };
type Note = { title: string; course: string; files: Asset[]; saved: boolean };
type Shared = { expiresAt: string; own: boolean; works: Note[] };

function readToken() {
  let token = window.location.hash.slice(1);
  try {
    const stored = sessionStorage.getItem(pending);
    sessionStorage.removeItem(pending);
    if (!token && stored) {
      const saved = JSON.parse(stored);
      if (saved.until > Date.now() && valid(saved.token)) {
        token = saved.token;
        history.replaceState(null, '', location.pathname + '#' + token);
      }
    }
  } catch { /* Si se bloqueó el almacenamiento, se puede reabrir el enlace. */ }
  return token;
}
const token = readToken();
document.querySelector('#signin')!.addEventListener('click', () => {
  try { sessionStorage.setItem(pending, JSON.stringify({ token, until: Date.now() + 30 * 60000 })); } catch {}
});
window.addEventListener('hashchange', () => location.reload());
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

const request = (action: 'open' | 'download' | 'save', fileId?: string, refs?: string[]) =>
  fetch('/api/app/library/links/' + action + '/', {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, fileId, refs }),
    signal: AbortSignal.timeout(60000),
  });

function unavailable(code: number) {
  files.replaceChildren();
  panel.hidden = true;
  login.hidden = code !== 401;
  library.hidden = true;
  retry.hidden = code === 401 || code === 404;
  statusLine.textContent = code === 401 ? 'Para abrir este enlace necesitas una cuenta de Campus.'
    : code === 404 ? 'El enlace venció o ya no está disponible. Pide uno nuevo a quien te lo envió.'
      : 'No pudimos abrir los apuntes. Inténtalo de nuevo.';
}

async function download(asset: Asset, button: HTMLButtonElement) {
  button.disabled = true;
  button.textContent = 'Descargando…';
  try {
    const res = await request('download', asset.id);
    if (!res.ok) { unavailable(res.status); return; }
    const blob = await res.blob();
    if (blob.size !== asset.size) throw new Error();
    const href = URL.createObjectURL(blob);
    const anchor = Object.assign(document.createElement('a'), { href, download: asset.name });
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(href), 30000);
  } catch { statusLine.textContent = 'No pudimos descargar el archivo. Inténtalo de nuevo.'; }
  finally { button.disabled = false; button.textContent = 'Descargar'; }
}

function showNotes(data: Shared) {
  const selected = new Set<string>();
  const choices = new Map<string, HTMLInputElement>();
  let saving = false;
  const ref = (work: Note) => work.files[0].id;
  const available = () => data.works.filter(work => !work.saved);
  if (!data.own && available().length === 1) selected.add(ref(available()[0]));
  function update() {
    const total = available().length;
    panel.hidden = data.own;
    selectLabel.hidden = total < 2;
    selectAll.checked = total > 0 && total === selected.size;
    selectAll.indeterminate = !!selected.size && selected.size < total;
    selectAll.disabled = saving;
    save.hidden = !total;
    save.disabled = saving || !selected.size;
    save.textContent = saving ? 'Guardando…' : 'Guardar en mi biblioteca' + (selected.size ? ' (' + selected.size + ')' : '');
    received.hidden = !data.works.some(work => work.saved);
    for (const [id, input] of choices) {
      input.checked = selected.has(id);
      input.disabled = saving;
      input.closest('article')!.classList.toggle('picked', input.checked);
    }
  }
  function render() {
    files.replaceChildren();
    choices.clear();
    for (const work of data.works) {
      const card = document.createElement('article');
      const title = document.createElement('h2'), course = document.createElement('p');
      title.textContent = work.title;
      course.textContent = work.course;
      const info = document.createElement('div');
      info.append(title, course);
      if (work.saved || data.own) {
        const saved = document.createElement('span');
        saved.className = 'saved-note';
        saved.textContent = data.own ? 'Es tu apunte' : '✓ Guardado en Recibidos';
        card.append(saved, info);
      } else {
        const label = document.createElement('label');
        label.className = 'pick-note';
        const pick = document.createElement('input');
        pick.type = 'checkbox';
        const id = ref(work);
        choices.set(id, pick);
        pick.onchange = () => {
          if (pick.checked) selected.add(id); else selected.delete(id);
          update();
        };
        label.append(pick, info);
        card.append(label);
      }
      for (const asset of work.files) {
        const item = document.createElement('div');
        item.className = 'file';
        const name = document.createElement('span');
        name.textContent = asset.name;
        const button = document.createElement('button');
        button.className = 'download';
        button.textContent = 'Descargar';
        button.setAttribute('aria-label', 'Descargar ' + asset.name);
        button.addEventListener('click', () => void download(asset, button));
        item.append(name, button);
        card.append(item);
      }
      files.append(card);
    }
    update();
  }
  selectAll.onchange = () => {
    selected.clear();
    if (selectAll.checked) available().forEach(work => selected.add(ref(work)));
    update();
  };
  save.onclick = async () => {
    if (saving || !selected.size) return;
    saving = true;
    update();
    try {
      const res = await request('save', undefined, [...selected]);
      if (!res.ok) {
        if (res.status === 401 || res.status === 404) { unavailable(res.status); return; }
        throw new Error();
      }
      if (panel.hidden) return;
      for (const work of data.works) if (selected.has(ref(work))) work.saved = true;
      feedback.textContent = selected.size === 1 ? 'Apunte guardado en tu biblioteca.' : selected.size + ' apuntes guardados en tu biblioteca.';
      selected.clear();
      render();
      received.focus({ preventScroll: true });
    } catch { feedback.textContent = 'No pudimos guardar la selección. Inténtalo de nuevo.'; }
    finally {
      saving = false;
      if (!panel.hidden) update();
    }
  };
  feedback.textContent = available().length ? 'Las copias son privadas. Podrás verlas incluso después de que venza el enlace.' : 'Ya guardaste todos los apuntes de este enlace.';
  render();
}

async function openLink() {
  if (!valid(token)) { unavailable(404); return; }
  retry.hidden = true;
  statusLine.textContent = 'Comprobando el enlace…';
  try {
    const res = await request('open');
    if (!res.ok) { unavailable(res.status); return; }
    const data: Shared = await res.json();
    const until = Date.parse(data.expiresAt);
    if (until <= Date.now()) { unavailable(404); return; }
    function checkExpiry() {
      const remaining = until - Date.now();
      if (remaining <= 0) unavailable(404);
      else setTimeout(checkExpiry, Math.min(remaining, 2_147_000_000));
    }
    checkExpiry();
    statusLine.textContent = 'Disponible hasta el ' + new Date(data.expiresAt).toLocaleString('es-PE', {dateStyle:'medium', timeStyle:'short'}) + '.';
    library.hidden = false;
    showNotes(data);
  } catch { unavailable(503); }
}

retry.addEventListener('click', openLink);
void openLink();
