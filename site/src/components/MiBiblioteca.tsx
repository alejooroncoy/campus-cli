import CampitoWait from './CampitoWait';
import LibraryReceived from './LibraryReceived';
import LibraryClassNote, { type ClassNote } from './LibraryClassNote';
import LibraryAutocomplete from './LibraryAutocomplete';
import LibraryPhotos, { PickPhotos } from './LibraryPhotos';
import LibraryPrivateLinks, { canSharePrivately, type PrivateLinkActions } from './LibraryPrivateLinks';
import { addPhotos, MAX_FILE, MAX_PHOTOS, photosPdf, type Photo } from '../lib/library-photos';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { HOME_ICONS } from '../lib/home-icons.mjs';

// Tu biblioteca: apuntes con curso y profe, subir y compartir, y puntos con canjes.
// Usa la API de la biblioteca; el saldo y los canjes los decide el servidor.
type Status = 'draft' | 'pending' | 'published' | 'rejected' | 'withdrawn';
type Work = { id: string; revision: number; publicPath?: string; status: Status; note?: string; data: { title: string; professor: string }; course: { name: string }; files: { id: string; name: string }[]; replayedRequest?: boolean };
type Prize = { id: string; name: string; cost: number; image: string };
type Points = {
  balance: number; classmates: number; fromDownloads: number; downloads: Record<string, number>;
  approved: { workId: string; title: string; points: number; at: string }[];
  redemptions: { id: string; name: string; cost: number; status: string; at: string }[];
  prizes: Prize[];
};
type Course = { id: number; name: string; code?: string; university: string };
type Tab = 'apuntes' | 'recibidos' | 'subir' | 'puntos';

const CHIPS: Record<Status, [string, string]> = { draft: ['Solo tú', ''], pending: ['En revisión', 'is-wait'], published: ['Compartido', 'is-shared'], rejected: ['Por corregir', 'is-wait'], withdrawn: ['Solo tú', ''] };
const KINDS = [['apuntes', 'Apuntes'], ['resumen', 'Resumen'], ['practica', 'Práctica'], ['trabajo', 'Trabajo'], ['proyecto', 'Proyecto']] as const;
const MAX_TOTAL = 12 * 1024 * 1024;

class RequestError extends Error { constructor(message: string, readonly status: number) { super(message); } }
/** Banner escribe «APELLIDOS, NOMBRES»; el nombre público sugerido es solo el primero. */
const firstName = (full: string) => {
  const first = (full.includes(',') ? full.split(',')[1] : full).trim().split(/\s+/)[0] ?? '';
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
};

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60000),
  });
  const value = await response.json().catch(() => null);
  if (!response.ok || !value) throw new RequestError(value?.error ?? 'No pudimos conectar. Inténtalo de nuevo.', response.status);
  return value as T;
}
const library = <T,>(path: string, body?: unknown) => request<T>('/api/app/library/' + path, body);
const base64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(new Error('No pudimos leer el archivo.'));
  reader.readAsDataURL(file);
});
// Para comparar nombres sin fijarse en tildes, mayúsculas ni espacios.
const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const unique = <T,>(items: T[], key: (item: T) => string) => [...new Map(items.map(item => [key(item), item] as const).reverse()).values()].reverse();
const day = (value?: string) => value ? new Date(value).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', timeZone: 'America/Lima' }) : '';
const Art = ({ name }: { name: keyof typeof HOME_ICONS }) => <svg viewBox="0 0 48 49" aria-hidden="true" dangerouslySetInnerHTML={{ __html: HOME_ICONS[name] }} />;

export default function MiBiblioteca() {
  const [tab, setTab] = useState<Tab>('apuntes');
  const [works, setWorks] = useState<Work[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [points, setPoints] = useState<Points | null>(null);
  const [pointsError, setPointsError] = useState('');
  const [notes, setNotes] = useState<ClassNote[]>([]);
  const [noteLimit, setNoteLimit] = useState(5);
  const [name, setName] = useState('');
  const [guest, setGuest] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState<string | null>(null);
  const [linked, setLinked] = useState<string[]>([]);
  const privateLinks = useRef<PrivateLinkActions>(null);
  const [toast, setToast] = useState('');
  const [party, setParty] = useState(false);
  const redemption = useRef<{ prize: string; id: string } | null>(null);

  async function loadWorks(next = 1) {
    try {
      const data = await library<{ works: Work[]; hasMore: boolean }>('mine?page=' + next);
      setWorks(current => next === 1 ? data.works : [...(current ?? []), ...data.works]);
      setHasMore(data.hasMore); setPage(next); setError('');
    } catch (failure) {
      if ((failure as RequestError).status === 401) setGuest(true);
      else setError((failure as Error).message);
    }
  }
  const loadPoints = () => library<Points>('points').then(data => { setPoints(data); setPointsError(''); }, failure => setPointsError((failure as Error).message));

  useEffect(() => {
    void loadWorks();
    void loadPoints();
    void request<{ notes: ClassNote[] }>('/api/app/live-classes/web/notes/', {}).then(data => setNotes(data.notes ?? []), () => {});
    void request<{ banner?: { fullName?: string | null } }>('/api/app/session/').then(data => setName(firstName(data.banner?.fullName ?? '')), () => {});
  }, []);

  useEffect(() => {
    const navigate = () => setTab(location.hash === '#recibidos' ? 'recibidos' : 'apuntes');
    navigate();
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function show(next: Tab) {
    if (next === 'recibidos' || location.hash === '#recibidos')
      history.replaceState(history.state, '', location.pathname + location.search + (next === 'recibidos' ? '#recibidos' : ''));
    setParty(false); setTab(next); setSharing(null); setNotice(''); setError('');
  }

  async function change(work: Work, action: 'submit' | 'withdraw') {
    setBusy(true); setError(''); setNotice(''); setToast('');
    try {
      const result = await library<{ work: Work }>(`works/${work.id}/${action}`, action === 'submit' ? { revision: work.revision, publishConsent: true, rightsConsent: true } : { revision: work.revision });
      setSharing(null);
      setWorks(list => list?.map(item => item.id === work.id ? result.work : item) ?? null);
      if (action === 'submit') setToast('Apunte enviado a revisión.');
      else setNotice(work.status === 'pending' ? 'Cancelaste la revisión.' : 'Retiraste el apunte de la biblioteca pública.');
    } catch (failure) {
      await loadWorks();
      setError((failure as Error).message);
    }
    setBusy(false);
  }

  async function redeem({ id: prize, name: prizeName, cost }: Prize) {
    if (!window.confirm(`¿Canjear ${prizeName} por ${cost} puntos?`)) return;
    // El mismo identificador en un reintento, para no canjear dos veces.
    if (redemption.current?.prize !== prize) redemption.current = { prize, id: crypto.randomUUID() };
    setBusy(true); setNotice(''); setError('');
    try {
      setPoints(await library<Points>('points/redeem', { prize, requestId: redemption.current.id }));
      redemption.current = null;
      setNotice(prize === 'preguntas' ? 'Listo: ya tienes 5 preguntas más.' : 'Pedido. Te escribimos a tu correo para entregarlo.');
    } catch (failure) { setError((failure as Error).message); }
    setBusy(false);
  }

  if (guest) return <div className="mybib-empty"><p>Entra con tu cuenta para ver tus apuntes.</p><a className="mybib-main" href="/app/perfil/">Entrar</a></div>;

  if (party) return <Party onMore={() => show('subir')} onBack={() => show('apuntes')} />;

  return <>
    <div className="mybib-tabs" role="group" aria-label="Tu biblioteca">
      {([['apuntes', 'Mis apuntes'], ['recibidos', 'Recibidos'], ['subir', 'Subir'], ['puntos', 'Mis puntos']] as const).map(([id, label]) =>
        <button key={id} type="button" aria-pressed={tab === id} onClick={() => show(id)}>{label}</button>)}
    </div>
    <div role="status" className="mybib-toast" aria-live="polite">{toast}</div>
    <p className="mybib-notice" role="status">{notice}</p>
    {error && <p className="mybib-notice is-error" role="alert">{error}</p>}

    {tab === 'recibidos' && <LibraryReceived request={library} />}
    {tab === 'apuntes' && <section aria-label="Mis apuntes">
      {!!works?.length && <LibraryPrivateLinks ref={privateLinks} works={works} hasMore={hasMore} more={() => loadWorks(page + 1)}
        request={library} onActive={setLinked} />}
      {!works ? <p className="mybib-rule">{error ? <button type="button" className="mybib-second" onClick={() => loadWorks()}>Reintentar</button> : <CampitoWait label="Cargando tus apuntes…" />}</p>
        : !works.length ? notes.length ? null : <div className="mybib-empty"><Art name="Biblioteca" /><p>Todavía no has subido archivos.</p><button type="button" className="mybib-main" onClick={() => show('subir')}>Subir el primero</button></div>
          : <ul className="mybib-list">{works.map(work => <li key={work.id} className="mybib-card">
            <div className="mybib-card__head">
              <Art name="Biblioteca" />
              <div><strong id={`mybib-title-${work.id}`}>{work.data.title}</strong><small>{[work.course.name, work.data.professor && `Prof. ${work.data.professor}`].filter(Boolean).join(' · ')}</small>
                {!!points?.downloads[work.id] && <small>{points.downloads[work.id]} {points.downloads[work.id] === 1 ? 'compañero lo descargó' : 'compañeros lo descargaron'}</small>}</div>
              <span className={`mybib-chip ${CHIPS[work.status][1]}`}>{linked.includes(work.id) && ['draft', 'withdrawn'].includes(work.status) ? 'Por enlace' : CHIPS[work.status][0]}</span>
            </div>
            {work.status === 'published' && <PublicLink path={work.publicPath ?? `/biblioteca/trabajos/trabajo-${work.id}/`} />}
            {work.status === 'rejected' && work.note && <p className="mybib-note">{work.note}</p>}
            <div className="mybib-actions mybib-work-actions">
              {work.files.map(file => <a key={file.id} className="mybib-second mybib-download"
                href={`/api/app/library/works/${work.id}/files/${file.id}/?original=1`} download={file.name}
                aria-label={`Descargar ${file.name}`} title={file.name}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" /></svg>
                {work.files.length === 1 ? 'Descargar' : file.name}
              </a>)}
              {canSharePrivately(work) && <button type="button" className="mybib-second mybib-share" disabled={busy}
                aria-haspopup="dialog" aria-describedby={`mybib-title-${work.id}`} title="Compartir en privado"
                onClick={() => { setSharing(null); privateLinks.current?.openFor(work.id); }}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 10.5l6.8-4m-6.8 7 6.8 4" />
                </svg>
                Compartir
              </button>}
              {(work.status === 'draft' || work.status === 'rejected' || work.status === 'withdrawn') && sharing !== work.id && <button type="button" className="mybib-main" onClick={() => setSharing(work.id)}>Publicar</button>}
              {(work.status === 'published' || work.status === 'pending') && <button type="button" className="mybib-second" disabled={busy} onClick={() => change(work, 'withdraw')}>{work.status === 'pending' ? 'Cancelar revisión' : 'Retirar publicación'}</button>}
            </div>
            {sharing === work.id && <div className="mybib-confirm">
              <p>¿Es tuyo y podemos publicarlo? Sin exámenes resueltos, archivos del profesor ni datos de otras personas.</p>
              <div className="mybib-actions">
                <button type="button" className="mybib-second" disabled={busy} onClick={() => setSharing(null)}>Cancelar</button>
                <button type="button" className="mybib-main" disabled={busy} onClick={() => change(work, 'submit')}>Enviar a revisión</button>
              </div>
            </div>}
          </li>)}</ul>}
      {hasMore && <button type="button" className="mybib-second mybib-more" onClick={() => loadWorks(page + 1)}>Ver más</button>}
      {!!notes.length && <>
        <h2>Apuntes de Campito</h2>
        <ul className="mybib-list">{notes.slice(0, noteLimit).map(note =>
          <li key={note.id}><LibraryClassNote note={note} /></li>)}</ul>
        {notes.length > noteLimit && <button type="button" className="mybib-second mybib-more" onClick={() => setNoteLimit(n => n + 5)}>Ver más apuntes</button>}
      </>}
      <p className="mybib-rule"><a href="/biblioteca/">Ver apuntes de otros estudiantes</a></p>
    </section>}

    {tab === 'subir' && <Upload name={name} onDone={async shared => { await loadWorks(); setTab('apuntes'); if (shared) setParty(true); else setNotice('Guardado. Solo lo ves tú. Para enviarlo a amigos, elige «Compartir en privado».'); }} />}

    {tab === 'puntos' && <section aria-label="Mis puntos">
      {!points ? <p className="mybib-rule">{pointsError || <CampitoWait scene="check" label="Consultando tus puntos…" />} {pointsError && <button type="button" className="mybib-second" onClick={() => loadPoints()}>Reintentar</button>}</p> : <>
        <div className="mybib-wallet"><small>Tienes</small><p><b>{points.balance}</b> puntos</p><span>Ganas 10 al aprobar un apunte (hasta 3 por semana) y 5 por cada 10 compañeros que lo descargan.</span></div>
        <h2>Canjear</h2>
        <table className="mybib-prizes">
          <thead><tr><th scope="col">Premio</th><th scope="col">Puntos</th><th scope="col"><span className="app-sr-only">Canjear</span></th></tr></thead>
          <tbody>{points.prizes.map(prize => <tr key={prize.id}>
            <th scope="row"><span><img src={prize.image} alt="" width="56" height="56" loading="lazy" /><span>{prize.name}{prize.cost > points.balance && <small>Te faltan {prize.cost - points.balance}</small>}</span></span></th>
            <td>{prize.cost}</td>
            <td><button type="button" className="mybib-main" disabled={busy || prize.cost > points.balance} aria-label={`Canjear ${prize.name}`} onClick={() => redeem(prize)}>Canjear</button></td>
          </tr>)}</tbody>
        </table>
        <h2>Movimientos</h2>
        {!points.approved.length && !points.redemptions.length && !points.fromDownloads ? <p className="mybib-rule">Todavía no tienes movimientos.</p> : <ul className="mybib-list">
          {!!points.fromDownloads && <li className="mybib-row"><div><strong>{points.classmates} descargas de compañeros</strong><small>En total</small></div><b>+{points.fromDownloads}</b></li>}
          {[...points.approved.map(item => ({ key: item.workId, title: `Aprobaron «${item.title}»`, at: item.at, value: `+${item.points}`, spent: false })),
            ...points.redemptions.map(item => ({ key: item.id, title: `${item.name}${item.status === 'pending' ? ' (por entregar)' : item.status === 'rejected' ? ' (devuelto)' : ''}`, at: item.at, value: item.status === 'rejected' ? '0' : `−${item.cost}`, spent: true }))]
            .sort((a, b) => b.at.localeCompare(a.at))
            .map(move => <li key={move.key} className="mybib-row"><div><strong>{move.title}</strong><small>{day(move.at)}</small></div><b className={move.spent ? 'is-spent' : ''}>{move.value}</b></li>)}
        </ul>}
        <p className="mybib-rule">Los puntos no se pasan a otra persona. El Yape lo revisamos antes de enviarlo.</p>
      </>}
    </section>}
  </>;
}

// Festejo al compartir. El confeti es solo adorno y se apaga si el sistema pide menos movimiento.
function Party({ onMore, onBack }: { onMore: () => void; onBack: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { window.scrollTo(0, 0); heading.current?.focus({ preventScroll: true }); }, []);
  return <div className="mybib-party">
    <div className="mybib-confetti" aria-hidden="true">{Array.from({ length: 60 }, (_, i) => <i key={i} style={{
      left: `${(i * 37) % 100}%`, background: ['#ffcc33', '#1fa855', '#22b8ec', '#ff6b6b', '#0b5d94'][i % 5],
      animationDelay: `${(i % 12) * 0.12}s`, animationDuration: `${2.2 + (i % 5) * 0.35}s`,
    }} />)}</div>
    <img src="/assets/campu/campu-wave-v2-192.webp" alt="" width="128" height="128" />
    <h2 ref={heading} tabIndex={-1}>¡Felicitaciones!</h2>
    <p>Estamos revisando tu apunte. Cuando lo aprobemos, encontrarás el enlace público en «Mis apuntes» y ganarás tus puntos.</p>
    <button type="button" className="mybib-main mybib-wide" onClick={onMore}>Compartir otro</button>
    <button type="button" className="mybib-second mybib-wide" onClick={onBack}>Ver mis apuntes</button>
  </div>;
}

function PublicLink({ path }: { path: string }) {
  const [message, setMessage] = useState('');
  const url = new URL(path, window.location.origin).href;
  async function copy() {
    try { await navigator.clipboard.writeText(url); setMessage('Enlace copiado'); }
    catch { setMessage('Selecciona el enlace y cópialo manualmente.'); }
  }
  return <div className="mybib-public">
    <a href={url} target="_blank" rel="noopener noreferrer">{url}</a>
    <div className="mybib-actions">
      <a className="mybib-main" href={url} target="_blank" rel="noopener noreferrer">Ver publicación</a>
      <button type="button" className="mybib-second" onClick={copy}>Copiar enlace</button>
    </div>
    <small role="status">{message}</small>
  </div>;
}

async function searchCourses(query: string) {
  const data = await library<{ courses: Course[] }>('catalog?q=' + encodeURIComponent(query));
  return unique(data.courses, item => plain(item.name) + '|' + item.university + '|' + item.code);
}

function Upload({ name, onDone }: { name: string; onDone: (shared: boolean) => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState('');
  const [title, setTitle] = useState('');
  const [query, setQuery] = useState('');
  const [course, setCourse] = useState<Course | null>(null);
  const [professor, setProfessor] = useState('');
  const [kind, setKind] = useState<string>('apuntes');
  const [author, setAuthor] = useState('');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const attempt = useRef(crypto.randomUUID());
  // Si guardar funcionó y compartir no, el reintento no crea un segundo apunte.
  const saved = useRef<Work | null>(null);

  useEffect(() => { if (name) setAuthor(current => current || name); }, [name]);
  const searchProfessors = useCallback(async (typed: string) => {
    const path = typed.length >= 2 ? 'q=' + encodeURIComponent(typed.slice(0, 100)) : 'courseId=' + course!.id;
    const data = await request<{ professors: { id: number; name: string }[] }>('/api/app/profes/review-professors?' + path);
    return unique(data.professors ?? [], item => plain(item.name)).filter(item => plain(item.name).includes(plain(typed)));
  }, [course]);

  function select(next: File[], pages: Photo[] = []) {
    setFiles(next); setPhotos(pages); setConsent(false); setError(''); setFileError('');
    saved.current = null; attempt.current = crypto.randomUUID();
  }

  async function choosePhotos(next: File[]) {
    if (!next.length || busy || reading) return;
    setReading(true); setFileError('');
    try { select([], await addPhotos(photos, next)); }
    catch (failure) { setFileError((failure as Error).message); }
    finally { setReading(false); }
  }

  function choose(next: File[]) {
    if (!next.length || busy || reading) return;
    if (next.length > 3 || next.some(file => !/\.(pdf|docx|md)$/i.test(file.name) || file.size > MAX_FILE) || next.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL) {
      setFileError('Elige hasta 3 documentos PDF, Word o Markdown, de 5 MB cada uno y 12 MB en total.'); return;
    }
    select(next);
    setTitle(current => current || next[0].name.replace(/\.[^.]+$/, '').slice(0, 160));
  }

  async function save(share: boolean) {
    if (busy || reading) return;
    const missing = !files.length && !photos.length ? 'Elige fotos o documentos.' : title.trim().length < 5 ? 'Ponle un título de al menos 5 letras.'
      : !course ? 'Elige el curso.' : author.trim().length < 2 ? 'Escribe el nombre que verán los demás.'
        : share && !consent ? 'Marca que es tuyo para compartirlo.' : '';
    if (missing) { setError(missing); return; }
    setBusy(true); setError('');
    try {
      const data = { courseId: course!.id, title: title.trim(), summary: '', kind, author: author.trim(), professor: professor.trim(), evaluator: '', period: '', stage: 'material', group: null, grade: null, feedback: '', rubricStatus: 'unavailable', rubricTitle: '', criteria: [] };
      const documents = photos.length ? [await photosPdf(photos, data.title)] : files;
      const payload = { requestId: attempt.current, data, files: await Promise.all(documents.map(async file => ({ name: file.name, base64: await base64(file) }))) };
      const previous = saved.current;
      let { work } = previous ? await library<{ work: Work }>('works/' + previous.id, { ...payload, revision: previous.revision }) : await library<{ work: Work }>('works', payload);
      // La primera respuesta pudo perderse: el borrador recuperado recibe lo que se confirma ahora.
      if (!previous && work.replayedRequest) {
        if (work.status !== 'draft' || work.revision !== 1) throw new Error('Un intento anterior ya cambió este apunte. Míralo en «Mis apuntes».');
        saved.current = work;
        ({ work } = await library<{ work: Work }>('works/' + work.id, { ...payload, revision: work.revision }));
      }
      saved.current = work;
      if (share) await library(`works/${work.id}/submit`, { revision: work.revision, publishConsent: true, rightsConsent: true });
      onDone(share);
    } catch (failure) {
      setError(saved.current && share ? `Quedó guardado solo para ti. ${(failure as Error).message}` : (failure as Error).message);
      setBusy(false);
    }
  }

  return <form className="mybib-form" onSubmit={(event: FormEvent) => event.preventDefault()} noValidate>
    <div className="mybib-drop" aria-busy={reading}>
      {photos.length ? <LibraryPhotos photos={photos} disabled={busy || reading} onChange={next => select([], next)} onAdd={choosePhotos} />
        : <>
          <Art name="Biblioteca" />
          {files.length ? <strong>{files.map(file => file.name).join(', ')}</strong> : <>
            <PickPhotos disabled={busy || reading} onAdd={choosePhotos} />
            <small>Hasta {MAX_PHOTOS} fotos JPG, PNG o WebP.<br />Las uniremos en un solo PDF.</small>
          </>}
          <label className="mybib-second mybib-picker">{files.length ? 'Cambiar documentos' : 'Elegir documentos'}
            <input type="file" className="app-sr-only" accept=".pdf,.docx,.md" multiple disabled={busy || reading}
              onChange={event => { choose(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
          </label>
          <small>PDF, Word o Markdown · hasta 5 MB</small>
          {!!files.length && <button className="mybib-second" type="button" disabled={busy} onClick={() => select([])}>Quitar documentos</button>}
        </>}
      {reading && <small role="status">Preparando fotos…</small>}
      {fileError && <p className="mybib-notice is-error" role="alert">{fileError}</p>}
    </div>
    <label>Título<input value={title} maxLength={160} placeholder="Ej. Límites y derivadas" onChange={event => setTitle(event.target.value)} /></label>
    {course ? <div className="mybib-field"><span>Curso</span><button type="button" className="mybib-picked" onClick={() => { setCourse(null); setProfessor('');  }} aria-label={`Cambiar curso: ${course.name}`}><span>{course.name}<small>{course.university}</small></span><b aria-hidden="true">✕</b></button></div>
      : <LibraryAutocomplete label="Curso" placeholder="Busca por nombre o código" value={query} onChange={setQuery}
          search={searchCourses} onPick={item => { setCourse(item); setQuery(''); }}
          detail={item => [item.code, item.university].filter(Boolean).join(' · ')}
          empty="No encontramos ese curso. Prueba con otra palabra o su código." />}
    <LibraryAutocomplete label="Profe" placeholder="Escribe el nombre o apellido" value={professor} onChange={setProfessor}
      search={searchProfessors} suggestOnFocus={!!course} onPick={item => setProfessor(item.name)}
      empty="Si tu profe no aparece, escribe su nombre completo." />
    <div className="mybib-field"><span>¿Qué es?</span><div className="mybib-kinds" role="group" aria-label="Tipo">{KINDS.map(([id, label]) => <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>)}</div></div>
    <label>Tu nombre público<input value={author} maxLength={60} onChange={event => setAuthor(event.target.value)} /></label>
    <label className="mybib-consent"><input type="checkbox" checked={consent} disabled={busy || reading} onChange={event => setConsent(event.target.checked)} />Es mío y pueden publicarlo. Sin exámenes resueltos, archivos del profesor ni datos de otras personas.</label>
    {error && <p className="mybib-notice is-error" role="alert">{error}</p>}
    {busy && <CampitoWait scene="write" label="Guardando tu apunte…" />}
    <div className="mybib-send">
      <button type="button" className="mybib-main mybib-wide" disabled={busy || reading} onClick={() => save(true)}>Compartir y ganar puntos</button>
      <button type="button" className="mybib-second mybib-wide" disabled={busy || reading} onClick={() => save(false)}>Guardar solo para mí</button>
    </div>
  </form>;
}
