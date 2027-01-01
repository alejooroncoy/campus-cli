import { useEffect, useState } from 'react';

type Copy = { id: string; title: string; course: string; files: { id: string; name: string }[] };
type Page = { works: Copy[]; hasMore: boolean };
type Props = { request: <T>(path: string, body?: unknown) => Promise<T> };

export default function LibraryReceived({ request }: Props) {
  const [items, setItems] = useState<Copy[]>([]);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState('');
  async function load(next: number) {
    setBusy(true); setError(''); setConfirm('');
    try {
      const result = await request<Page>('links/received?page=' + next);
      if (!result.works.length && next > 1) return await load(next - 1);
      setItems(result.works); setPage(next); setMore(result.hasMore);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(1); }, []);
  async function remove(id: string) {
    setBusy(true); setNotice('');
    try {
      await request('links/remove', { id, confirm: true });
      setNotice('Quitaste la copia de tu biblioteca.');
      await load(page);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <section aria-label="Recibidos" className="mybib-received ph-no-capture">
    <p role="status">{notice}</p>
    {error && <p role="alert">{error} <button className="mybib-second" onClick={() => void load(page)}>Reintentar</button></p>}
    {busy && !items.length && <p role="status">Buscando tus apuntes…</p>}
    {!busy && !error && !items.length && <div className="mybib-empty">
      <strong>Aquí verás los apuntes que guardes</strong>
      <p>Abre el enlace que te envíe un compañero, elige los apuntes y toca «Guardar en mi biblioteca».</p>
    </div>}
    {!!items.length && <>
      <p>Estas copias son privadas y se conservan aunque venza el enlace.</p>
      <ul className="mybib-list">{items.map(item => <li key={item.id} className="mybib-card">
        <div className="mybib-card__head">
          <div><strong>{item.title}</strong><small>{item.course}</small></div>
          <span className="mybib-chip">Solo tú</span>
        </div>
        <div className="mybib-actions mybib-work-actions">
          {item.files.map(file => <a key={file.id} className="mybib-second mybib-download"
            href={`/api/app/library/links/received/${item.id}/files/${file.id}/`} download={file.name}
            aria-label={`Descargar ${file.name}`} title={file.name}>{item.files.length === 1 ? 'Descargar' : file.name}</a>)}
          <button type="button" className="mybib-second" disabled={busy} onClick={() => setConfirm(item.id)}>Quitar</button>
        </div>
        {confirm === item.id && <div className="mybib-confirm">
          <p>¿Quitar esta copia? Para volver a guardarla necesitarás un enlace activo.</p>
          <div className="mybib-actions">
            <button type="button" className="mybib-second" disabled={busy} onClick={() => setConfirm('')}>Cancelar</button>
            <button type="button" className="mybib-main" disabled={busy} onClick={() => void remove(item.id)}>Sí, quitar</button>
          </div>
        </div>}
      </li>)}</ul>
      {(more || page > 1) && <div className="mybib-actions">
        {page > 1 && <button className="mybib-second" disabled={busy} onClick={() => void load(page - 1)}>Anterior</button>}
        {more && <button className="mybib-second" disabled={busy} onClick={() => void load(page + 1)}>Siguiente</button>}
      </div>}
    </>}
  </section>;
}
