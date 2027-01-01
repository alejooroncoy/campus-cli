export {};
// La clave del enlace viaja en el fragmento y en cuerpos POST. No se envía
// en peticiones de página, parámetros de OAuth ni URLs de descarga.
const statusLine = document.querySelector<HTMLElement>('#status')!;
const login = document.querySelector<HTMLElement>('#login')!;
const retry = document.querySelector<HTMLButtonElement>('#retry')!;
const files = document.querySelector<HTMLElement>('#files')!;
const library = document.querySelector<HTMLAnchorElement>('.library')!;
const pending = 'library-link-after-login';
const valid = (value: string) => /^[\w-]{43}$/.test(value);
type Asset = { id: string; name: string; size: number };
type Shared = { expiresAt: string; works: { title: string; course: string; files: Asset[] }[] };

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

const request = (action: 'open' | 'download', fileId?: string) =>
  fetch('/api/app/library/links/' + action + '/', {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, fileId }),
    signal: AbortSignal.timeout(60000),
  });

function unavailable(code: number) {
  files.replaceChildren();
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

async function openLink() {
  if (!valid(token)) { unavailable(404); return; }
  retry.hidden = true;
  statusLine.textContent = 'Comprobando el enlace…';
  try {
    const res = await request('open');
    if (!res.ok) { unavailable(res.status); return; }
    const data: Shared = await res.json();
    const remaining = Date.parse(data.expiresAt) - Date.now();
    if (remaining <= 0) { unavailable(404); return; }
    setTimeout(() => unavailable(404), remaining);
    statusLine.textContent = 'Disponible hasta el ' + new Date(data.expiresAt).toLocaleString('es-PE', {dateStyle:'medium', timeStyle:'short'}) + '.';
    library.hidden = false;
    for (const work of data.works) {
      const card = document.createElement('article');
      const title = document.createElement('h2'), course = document.createElement('p');
      title.textContent = work.title;
      course.textContent = work.course;
      card.append(title, course);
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
  } catch { unavailable(503); }
}

retry.addEventListener('click', openLink);
void openLink();
