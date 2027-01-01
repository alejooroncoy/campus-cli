import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import './library-private-links.css';

type Entry = { id: string; title: string };
type Link = { id: string; token: string; expiresAt: string; works: Entry[] };
type Note = { id: string; revision: number; data: { title: string }; course: { name: string }; files: { name: string }[] };
export const canSharePrivately = (work: Note) => work.files.length > 0 && !('sourceUrl' in work.data);
export type PrivateLinkActions = { openFor: (id: string) => void };
type Props = {
  ref: Ref<PrivateLinkActions>;
  works: Note[]; hasMore: boolean; more: () => Promise<void>;
  request: <T>(path: string, body?: unknown) => Promise<T>;
  onActive: (ids: string[]) => void;
};

const expiry = (date: string) => new Date(date).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
const active = (link: Link) => Date.parse(link.expiresAt) > Date.now();

export default function LibraryPrivateLinks({ ref, works, hasMore, more, request, onActive }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<'pick' | 'manage' | 'created' | null>(null);
  const [createdId, setCreatedId] = useState('');
  const [links, setLinks] = useState<Link[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [firstId, setFirstId] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [hours, setHours] = useState(168);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [listError, setListError] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState('');
  const attempt = useRef('');
  const version = useRef(0);
  const eligible = works.filter(canSharePrivately);
  // Al abrir desde una tarjeta, mostrarla primero aunque esté varias páginas abajo.
  if (firstId) eligible.sort((a, b) => Number(b.id === firstId) - Number(a.id === firstId));
  const selected = eligible.filter(work => chosen.includes(work.id));

  async function refresh() {
    const id = ++version.current;
    try {
      const data = await request<{ links: Link[] }>('links');
      if (version.current !== id) return;
      setLinks((data.links ?? []).filter(active)); setListError(false);
    } catch { if (version.current === id) setListError(true); }
  }
  useEffect(() => {
    void refresh();
    window.addEventListener('focus', refresh);
    return () => { version.current++; window.removeEventListener('focus', refresh); };
  }, []);
  useEffect(() => {
    onActive(links.flatMap(link => link.works.map(w => w.id)));
    if (!links.length) return;
    const timeout = setTimeout(() => setLinks(current => current.filter(active)),
      Math.min(2_147_000_000, Math.max(0, Math.min(...links.map(l => Date.parse(l.expiresAt))) - Date.now() + 100)));
    return () => clearTimeout(timeout);
  }, [links, onActive]);

  useImperativeHandle(ref, () => ({ openFor: id => open('pick', id) }));
  function open(next: 'pick' | 'manage', id = '') {
    setFirstId(id); setChosen(id ? [id] : []);
    if (id) attempt.current = crypto.randomUUID();
    setMode(next); setHours(168); setAccepted(false); setError(''); setMessage(''); setConfirm('');
    if (next === 'manage') void refresh();
    dialog.current?.showModal();
  }
  function toggle(id: string) {
    setChosen(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
    attempt.current = crypto.randomUUID();
    setAccepted(false); setError('');
  }
  async function create() {
    if (busy || !accepted || !selected.length) return;
    setBusy(true); setError('');
    try {
      const link = await request<Omit<Link, 'works'>>('links', {
        requestId: attempt.current, accepted: 'library-private-v1', hours,
        works: selected.map(({ id, revision }) => ({ id, revision })),
      });
      version.current++;
      const created = { ...link, works: selected.map(w => ({ id: w.id, title: w.data.title })) };
      setLinks(current => [created, ...current.filter(l => l.id !== created.id)]);
      setCreatedId(link.id); setMode('created');
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function revoke(id: string) {
    setBusy(true); setError(''); setMessage('');
    try {
      await request('links/revoke', { id });
      version.current++;
      setLinks(current => current.filter(link => link.id !== id));
      setConfirm(''); setMode('manage'); setMessage('Enlace desactivado.');
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return <>
    <div className="bib-link-bar">
      {!!eligible.length && <button className="mybib-main" type="button" onClick={() => open('pick')}>
        <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3" /><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" /></svg>
        Compartir en privado
      </button>}
      <button className="mybib-second" type="button" onClick={() => open('manage')}>Mis enlaces{links.length ? ` (${links.length})` : ''}</button>
    </div>
    <dialog ref={dialog} className="bib-dialog ph-no-capture" aria-labelledby="bib-link-title" onClose={() => setMode(null)}
      onCancel={e => { if (busy) e.preventDefault(); }}>
      <header>
        <h2 id="bib-link-title">{mode === 'pick' ? 'Compartir en privado' : mode === 'created' ? 'Enlace creado' : 'Mis enlaces'}</h2>
        <button type="button" className="mybib-second" aria-label="Cerrar" disabled={busy} onClick={() => dialog.current?.close()}>×</button>
      </header>
      {mode && (mode === 'pick' ? <>
        <label className="bib-expiry">Duración del enlace
          <select value={hours} disabled={busy} onChange={e => {
            setHours(Number(e.target.value)); setAccepted(false); setError(''); attempt.current = crypto.randomUUID();
          }}>
            <option value="1">1 hora</option><option value="24">24 horas</option><option value="72">3 días</option>
            <option value="168">7 días</option><option value="720">30 días</option>
          </select>
        </label>
        <p>Quien tenga el enlace y una cuenta de Campus podrá descargar o guardar los apuntes. Las copias se conservan aunque el enlace venza o lo desactives.</p>
        <div className="bib-choices">
          {eligible.map(work => <label key={work.id}>
            <input type="checkbox" checked={chosen.includes(work.id)}
              disabled={busy || (chosen.length >= 50 && !chosen.includes(work.id))} onChange={() => toggle(work.id)} />
            <span><strong>{work.data.title}</strong><small>{work.course.name} · {work.files.map(f => f.name).join(', ')}</small></span>
          </label>)}
          {hasMore && <button type="button" className="mybib-second" disabled={busy} onClick={async () => {
            setBusy(true); try { await more(); } finally { setBusy(false); }
          }}>Ver más apuntes</button>}
        </div>
        <label className="bib-agree"><input type="checkbox" checked={accepted} disabled={busy || !selected.length}
          onChange={e => setAccepted(e.target.checked)} />Tengo permiso para compartir estos archivos y revisé que no incluyan datos personales ni evaluaciones en curso.</label>
        <button type="button" className="mybib-main mybib-wide" disabled={busy || !selected.length || !accepted} onClick={create}>
          {selected.length ? `Crear enlace para ${selected.length} ${selected.length === 1 ? 'apunte' : 'apuntes'}` : 'Crear enlace'}
        </button>
        {chosen.length === 50 && <small>El límite es de 50 apuntes por enlace.</small>}
      </> : <>
        <p>Quien reciba el enlace puede reenviarlo. Al desactivarlo se bloquean nuevas descargas y guardados. Las copias anteriores se conservan.</p>
        {mode === 'manage' && listError && <button type="button" className="mybib-second" onClick={refresh}>Reintentar cargar enlaces</button>}
        {mode === 'manage' && !links.length && !listError && <p>No tienes enlaces activos.</p>}
        {mode === 'created' && !links.some(l => l.id === createdId) && <p>Este enlace ya no está activo.</p>}
        <div className="bib-choices">
          {(mode === 'created' ? links.filter(l => l.id === createdId) : links).map(link =>
            <article key={link.id}>
              <strong>{link.works.map(w => w.title).join(' · ')}</strong>
              <small>Vence el {expiry(link.expiresAt)}</small>
              {confirm === link.id ? <div className="mybib-actions">
                <button type="button" className="mybib-second" disabled={busy} onClick={() => setConfirm('')}>Cancelar</button>
                <button type="button" className="mybib-main" disabled={busy} onClick={() => revoke(link.id)}>Sí, desactivar</button>
              </div> : <LinkActions link={link} disable={() => setConfirm(link.id)} />}
            </article>)}
        </div>
      </>)}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
    </dialog>
  </>;
}

function LinkActions({ link, disable }: { link: Link; disable: () => void }) {
  const url = new URL('/apuntes/compartidos/#' + link.token, window.location.origin).href;
  const [message, setMessage] = useState('');
  const input = useRef<HTMLInputElement>(null);
  async function copy() {
    try { await navigator.clipboard.writeText(url); setMessage('Enlace copiado'); }
    catch { input.current?.select(); setMessage('Copia el enlace seleccionado.'); }
  }
  async function send() {
    try { await navigator.share({ title: 'Apuntes de Campus', url }); }
    catch (e) { if ((e as Error).name !== 'AbortError') setMessage('Copia el enlace para enviarlo.'); }
  }
  return <>
    <input aria-label="Enlace privado" ref={input} type="text" readOnly value={url} onFocus={e => e.target.select()} />
    <div className="mybib-actions">
      <button type="button" className="mybib-main" onClick={copy}>Copiar enlace</button>
      {typeof navigator.share === 'function' && <button type="button" className="mybib-second" onClick={send}>Enviar</button>}
      <button type="button" className="bib-disable" onClick={disable}>Desactivar</button>
    </div>
    {message && <small role="status">{message}</small>}
  </>;
}
