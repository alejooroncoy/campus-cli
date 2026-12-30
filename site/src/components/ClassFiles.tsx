import { useCallback, useEffect, useRef, useState } from 'react';

// Fotos y PDF de una clase: se guardan en la cuenta (cifrados) con una copia en este navegador.
// Si la cuenta no puede subirlos, se quedan aquí y se reintenta la próxima vez. Campito todavía no los lee.
type ClassFile = { id: string; key: string; name: string; type: string; blob: Blob; thumb?: string; addedAt: number; synced?: boolean };
type Shown = { id: string; name: string; type: string; size: number; thumb?: string; local?: ClassFile; remote?: { partCount: number } };
type Remote = { id: string; name: string; type: string; bytes: number; thumb?: string; partCount: number };
const PART_BYTES = 1024 * 1024;

async function api(owner: string, classId: string, path = '', init: RequestInit = {}) {
  const response = await fetch(`/api/app/classes/files/${classId}${path}`, { ...init, headers: { ...init.headers, 'x-campus-class-owner': owner }, credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || 'No se pudo conectar con tu cuenta.');
  return response;
}

// Quitar un archivo mientras sube: la subida se corta o se espera antes de borrarlo de la cuenta.
const removed = new Set<string>(), uploading = new Map<string, Promise<void>>();

function upload(owner: string, classId: string, file: ClassFile) {
  let pending = uploading.get(file.id);
  if (!pending) uploading.set(file.id, pending = send(owner, classId, file).finally(() => uploading.delete(file.id)));
  return pending;
}

async function send(owner: string, classId: string, file: ClassFile) {
  if (removed.has(file.id)) return;
  const thumb = file.thumb && file.thumb.length <= 40_000 ? file.thumb : undefined;
  await api(owner, classId, `/${file.id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: file.name.slice(0, 200), type: file.type, bytes: file.blob.size, thumb }) });
  for (let part = 0; part * PART_BYTES < file.blob.size && !removed.has(file.id); part++)
    await api(owner, classId, `/${file.id}/${part}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file.blob.slice(part * PART_BYTES, (part + 1) * PART_BYTES) });
  if (!removed.has(file.id)) await run('readwrite', store => store.put({ ...file, synced: true }));
}
const MAX_BYTES = 20 * 1024 * 1024;
// Sin SVG: abierto desde el propio sitio podría ejecutar código.
const ACCEPT = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'application/pdf'];

function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('campus-class-files', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files', { keyPath: 'id' }).createIndex('key', 'key');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction('files', mode), request = work(transaction.objectStore('files'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}
const list = (key: string) => run<ClassFile[]>('readonly', store => store.index('key').getAll(key));
const drop = (id: string) => run('readwrite', store => store.delete(id));

/** Al eliminar una clase se van también sus archivos. */
export async function removeClassFiles(owner: string, classIds: string[]) {
  for (const id of classIds) {
    for (const file of await list(`${owner}|${id}`)) {
      removed.add(file.id);
      await uploading.get(file.id)?.catch(() => {});
      await drop(file.id);
    }
    // También los de la cuenta: una clase que solo estaba en este equipo no los borra en el servidor.
    try {
      const remote: Remote[] = (await (await api(owner, id)).json()).files;
      for (const file of remote) await api(owner, id, `/${file.id}`, { method: 'DELETE' });
    } catch { /* Sin cuenta disponible: queda en la cuenta hasta que se quite desde la clase. */ }
  }
}

const fileSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

/** Miniatura como data: porque la política de la página no permite imágenes blob:. */
async function thumbnail(file: File) {
  if (!file.type.startsWith('image/')) return undefined;
  try {
    const image = await createImageBitmap(file), size = 192, canvas = document.createElement('canvas');
    const scale = Math.max(size / image.width, size / image.height);
    canvas.width = canvas.height = size;
    canvas.getContext('2d')!.drawImage(image, (size - image.width * scale) / 2, (size - image.height * scale) / 2, image.width * scale, image.height * scale);
    image.close();
    return canvas.toDataURL('image/jpeg', .8);
  } catch { return undefined; } // HEIC en navegadores que no lo dibujan: queda el nombre.
}

export default function ClassFiles({ owner, classId }: { owner: string; classId: string }) {
  const key = `${owner}|${classId}`;
  const [files, setFiles] = useState<Shown[]>([]), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [over, setOver] = useState(false);
  // Al cambiar de clase, lo que aún esté cargando de la anterior ya no pinta nada.
  const current = useRef(key);
  current.current = key;

  const load = useCallback(async () => {
    const local = (await list(key)).sort((a, b) => a.addedAt - b.addedAt);
    // Lo de este navegador se ve al instante; subirlo y traer lo de la cuenta viene después.
    if (current.current === key) setFiles(shown => [...shown.filter(f => !local.some(l => l.id === f.id)), ...local.map(file => ({ id: file.id, name: file.name, type: file.type, size: file.blob.size, thumb: file.thumb, local: file }))]);
    let remote: Remote[] | null = null;
    try { remote = (await (await api(owner, classId)).json()).files; } catch { /* Sin cuenta disponible: se muestra lo de este navegador. */ }
    if (remote) {
      for (const file of local) {
        if (remote.some(r => r.id === file.id)) continue;
        // Ya estaba en la cuenta y no aparece: se quitó desde otro dispositivo.
        if (file.synced) { await drop(file.id); continue; }
        // La lista se pidió antes de subirlo: se anota aquí para que no parezca quitado.
        try { await upload(owner, classId, file); if (removed.has(file.id)) continue; file.synced = true; remote.push({ id: file.id, name: file.name, type: file.type, bytes: file.blob.size, thumb: file.thumb, partCount: Math.ceil(file.blob.size / PART_BYTES) }); }
        catch (e) { if (current.current === key) setNote((e as Error).message); }
      }
    }
    if (current.current !== key) return;
    const here = local.filter(file => !removed.has(file.id) && (!file.synced || !remote || remote.some(r => r.id === file.id)));
    setFiles([
      ...here.map(file => ({ id: file.id, name: file.name, type: file.type, size: file.blob.size, thumb: file.thumb, local: file, remote: remote?.find(r => r.id === file.id) })),
      ...(remote ?? []).filter(r => !removed.has(r.id) && !local.some(file => file.id === r.id)).map(r => ({ id: r.id, name: r.name, type: r.type, size: r.bytes, thumb: r.thumb, remote: { partCount: r.partCount } })),
    ]);
  }, [key, owner, classId]);
  useEffect(() => { setFiles([]); setNote(''); void load().catch(() => setNote('Este navegador no permite guardar archivos.')); }, [load]);

  async function add(picked: File[]) {
    setNote(''); setBusy(true);
    for (const file of picked) {
      if (!ACCEPT.includes(file.type)) { setNote('Solo fotos o PDF.'); continue; }
      if (file.size > MAX_BYTES) { setNote(`«${file.name}» pasa de 20 MB.`); continue; }
      try {
        const entry: ClassFile = { id: crypto.randomUUID(), key, name: file.name || 'captura.png', type: file.type, blob: file, thumb: await thumbnail(file), addedAt: Date.now() };
        await run('readwrite', store => store.put(entry));
      } catch { setNote('No se pudo guardar. Puede que no quede espacio en este navegador.'); }
    }
    await load().catch(() => {});
    setBusy(false);
  }
  async function open(file: Shown) {
    // La pestaña se abre en el mismo toque: después de descargar, el navegador la bloquearía.
    const tab = file.local ? null : window.open('', '_blank');
    try {
      let blob = file.local?.blob;
      if (!blob) {
        const parts: Blob[] = [];
        for (let part = 0; part < file.remote!.partCount; part++) parts.push(await (await api(owner, classId, `/${file.id}/${part}`)).blob());
        blob = new Blob(parts, { type: file.type });
      }
      const url = URL.createObjectURL(blob);
      if (tab) tab.location.replace(url);
      else { const link = document.createElement('a'); link.href = url; link.target = '_blank'; link.rel = 'noopener'; link.click(); }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) { tab?.close(); setNote((e as Error).message); }
  }
  async function remove(file: Shown) {
    if (!window.confirm(`¿Quitar «${file.name}» de esta clase?`)) return;
    try {
      removed.add(file.id);
      const pending = uploading.get(file.id);
      await pending?.catch(() => {});
      if (pending || file.remote || file.local?.synced) await api(owner, classId, `/${file.id}`, { method: 'DELETE' });
      await drop(file.id);
      setNote('');
      await load();
    } catch { removed.delete(file.id); setNote('No se pudo quitar. Inténtalo otra vez.'); }
  }
  const saved = files.length > 0 && files.every(file => file.remote || file.local?.synced);

  return <div className="cq-files" data-over={over}
    onDragOver={event => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
    onDrop={event => { event.preventDefault(); setOver(false); void add([...event.dataTransfer.files]); }}
    onPaste={event => { const pasted = [...event.clipboardData.files]; if (pasted.length) { event.preventDefault(); void add(pasted); } }}>
    <h3>Apuntes de la clase</h3>
    {files.length > 0 && <ul aria-label="Fotos y PDF de esta clase">{files.map(file => <li key={file.id}>
      <button type="button" className="cq-file" onClick={() => void open(file)} aria-label={`Abrir ${file.name}`}>
        <span className="cq-file__icon" data-pdf={file.type === 'application/pdf'} aria-hidden="true">{file.thumb ? <img src={file.thumb} alt="" /> : file.type === 'application/pdf' ? 'PDF' : 'Foto'}</span>
        <span className="cq-file__text"><strong>{file.name}</strong><small>{fileSize(file.size)} · {file.remote || file.local?.synced ? 'Toca para abrir' : 'Solo en este navegador'}</small></span>
      </button>
      <button type="button" className="cq-file-remove" onClick={() => void remove(file)} aria-label={`Quitar ${file.name}`}>×</button>
    </li>)}</ul>}
    <label className="cq-add">{files.length ? '+ Agregar otro' : '+ Agregar foto o PDF'}<input type="file" accept={ACCEPT.join(',')} multiple onChange={event => { const picked = [...(event.target.files ?? [])]; event.target.value = ''; void add(picked); }} /></label>
    <small role="status">{busy ? 'Guardando…' : note || (saved ? 'Guardados en tu cuenta. Campito todavía no los lee.' : 'Campito todavía no los lee.')}</small>
  </div>;
}
