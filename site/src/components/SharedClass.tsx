import { useEffect, useRef, useState } from 'react';
import { clock, duration, limaDate, turns, type LiveEntry } from '../lib/campu-live-notes';
import { track } from '../scripts/analytics';
import TranscriptDownload from './TranscriptDownload';

// Apuntes de una clase que un alumno compartió con un enlace. Con cuenta Campus
// se ven el resumen y la transcripción; sin ella, el servidor manda solo de qué
// clase se trata y la página invita a crear la cuenta para leerla (el texto ni
// llega al navegador). La pestaña «Pregúntale a Campito» invita a tener a
// Campito en tus propias clases.
type Summary = { highlights: string[]; tasks: { title: string; detail?: string; due?: string; atMs: number }[]; topics: { title: string; atMs: number }[] };
type SharedSession = { course: string; recordedAt: string | null; state: 'live' | 'ended' };
type Shared = { locked?: false; session: SharedSession; durationMs: number; summary: Summary | null; entries: LiveEntry[] };
type Locked = { locked: true; session: SharedSession; durationMs: number; counts: { highlights: number; tasks: number; topics: number; lines: number } };
type Tab = 'summary' | 'transcript' | 'ask';
type Props = { storeUrl: string; trial: boolean };

export default function SharedClass({ storeUrl, trial }: Props) {
  const [data, setData] = useState<Shared | Locked | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('summary');
  const transcript = useRef<HTMLDivElement>(null), pendingJump = useRef<number | null>(null);

  // En el celular, Chrome no instala extensiones: el botón del encabezado
  // lleva a conocer Campito en vez de a la Chrome Web Store.
  useEffect(() => {
    if (!matchMedia('(pointer: coarse)').matches) return;
    for (const a of document.querySelectorAll<HTMLAnchorElement>('a[data-phone-href]')) a.href = a.dataset.phoneHref!;
  }, []);

  useEffect(() => {
    const token = location.pathname.match(/^\/clase\/([A-Za-z0-9_-]{22})\/?$/)?.[1];
    if (!token) { setError('Este enlace no está completo. Pídele a quien te lo mandó que lo copie otra vez.'); return; }
    // Con la cookie de Campus: con sesión llegan los apuntes completos.
    fetch(`/api/app/live-classes/public/${token}/`, { cache: 'no-store', credentials: 'same-origin' })
      .then(async (r) => {
        const value = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(value.error ?? 'No pudimos abrir esta clase.');
        setData(value);
        if (!value.locked && !value.summary) setTab('transcript');
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'No pudimos abrir esta clase.'));
  }, []);

  useEffect(() => {
    if (tab !== 'transcript' || pendingJump.current === null || !transcript.current) return;
    const rows = [...transcript.current.querySelectorAll<HTMLElement>('p[data-start]')];
    const target = rows.filter((r) => Number(r.dataset.start) <= pendingJump.current!).pop() ?? rows[0];
    pendingJump.current = null;
    if (!target) return;
    target.scrollIntoView({ block: 'center' });
    target.classList.add('flash');
    setTimeout(() => target.classList.remove('flash'), 1600);
  }, [tab]);

  function jumpTo(ms: number) { pendingJump.current = ms; setTab('transcript'); }
  const stamp = (ms: number) => <button type="button" className="campu-ts" title="Ver en la transcripción" onClick={() => jumpTo(ms)}>{clock(ms)}</button>;

  if (error) return <section className="classes-card shared-class-card"><h1 className="shared-class-title">Esta clase ya no está disponible</h1><p className="campu-muted">{error}</p><Invite storeUrl={storeUrl} trial={trial} /></section>;
  if (!data) return <section className="classes-card shared-class-card" aria-busy="true"><p className="campu-muted">Abriendo los apuntes de la clase…</p></section>;
  if (data.locked) return <LockedClass data={data} />;

  // «Tú» es quien compartió: para quien lee, no es «tú».
  const list = turns(data.entries).map((t) => t.type === 'turn' && t.who.kind === 'you' ? { ...t, who: { ...t.who, label: 'Quien compartió la clase' } } : t);
  const summary = data.summary;
  return <>
    <section className="classes-card campu-notes shared-class-card" aria-labelledby="shared-class-title">
      <div className="campu-head">
        <span className="classes-eyebrow">Te compartieron esta clase</span>
        <h1 id="shared-class-title" className="shared-class-title">{data.session.course}</h1>
        <div className="campu-meta">
          {data.session.recordedAt && <span>{limaDate(data.session.recordedAt)}</span>}
          {data.durationMs ? <span>{duration(data.durationMs)}</span> : null}
          {data.session.state === 'live' && <span className="campu-state" data-live="true">● En curso</span>}
        </div>
      </div>

      <div className="campu-tabs" role="tablist" aria-label="Vistas de la clase">
        {([['summary', 'Resumen'], ['transcript', 'Transcripción'], ['ask', 'Pregúntale a Campito']] as const).map(([key, label]) =>
          <button key={key} role="tab" id={`campu-tab-${key}`} aria-controls={`campu-panel-${key}`} aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>)}
      </div>

      {tab === 'summary' && <div id="campu-panel-summary" role="tabpanel" aria-labelledby="campu-tab-summary">
        {!summary ? <p className="campu-empty">Esta clase todavía no tiene resumen. Revisa la transcripción.</p> : <>
          <h2 className="shared-class-section">Lo importante</h2>
          <ul className="campu-highlights">{summary.highlights.map((h, i) => <li key={i}>{h}</li>)}</ul>
          <h2 className="shared-class-section">Tareas y fechas que mencionó</h2>
          {summary.tasks.length ? summary.tasks.map((t, i) => <div key={i} className="campu-task shared-class-task">
            <span aria-hidden="true">•</span>
            <div><strong>{t.title}</strong>{(t.detail || t.due) && <small>{[t.detail, t.due && `Para: ${t.due}`].filter(Boolean).join(' · ')}</small>}</div>
            {stamp(t.atMs)}
          </div>) : <p className="campu-muted">No se mencionaron tareas ni fechas en esta clase.</p>}
          <h2 className="shared-class-section">Temas</h2>
          {summary.topics.map((t, i) => <div key={i} className="campu-topic"><span>{t.title}</span>{stamp(t.atMs)}</div>)}
        </>}
      </div>}

      {tab === 'transcript' && <div id="campu-panel-transcript" role="tabpanel" aria-labelledby="campu-tab-transcript">
        {list.length > 0 && <div className="campu-toolbar shared-class-toolbar">
          <TranscriptDownload source="shared" read={() => ({ course: data.session.course, recordedAt: data.session.recordedAt, durationMs: data.durationMs, list })} />
        </div>}
        <div ref={transcript} className="campu-transcript" aria-label="Transcripción de la clase">
          {list.map((t, i) => t.type === 'gap'
            ? <div key={i} className="campu-gap">{t.text} · {clock(t.start)}–{clock(t.end)}</div>
            : <article key={i} className={`campu-turn ${t.type === 'chat' ? 'chat' : t.who.kind}`}>
              <time>{clock(t.start)}</time>
              <div>
                <strong>{t.type === 'chat' ? `${t.author} · chat` : t.who.label}</strong>
                {(t.type === 'chat' ? [{ start: t.start, parts: [t.text] }] : t.paragraphs).map((p, j) => <p key={j} data-start={p.start}>
                  {j > 0 && <time className="campu-inline-time">{clock(p.start)}</time>}
                  {p.parts.join(' ')}
                </p>)}
              </div>
            </article>)}
        </div>
        {!list.length && <p className="campu-empty">Esta clase todavía no tiene texto.</p>}
      </div>}

      {tab === 'ask' && <div id="campu-panel-ask" role="tabpanel" aria-labelledby="campu-tab-ask" className="shared-class-ask">
        <p>Con Campito puedes preguntarle a tus propias clases: «¿qué tengo que entregar y para cuándo?», «¿qué explicó del tema principal?». Te responde con lo que se dijo y el minuto exacto.</p>
        <Invite storeUrl={storeUrl} trial={trial} />
      </div>}

      <p className="campu-muted shared-class-note">Texto y resumen automáticos, sin revisión humana. Los nombres salen del indicador visible de la sala: son probables, no una verificación de quién habló.</p>
    </section>
    {tab !== 'ask' && <Invite storeUrl={storeUrl} trial={trial} boxed />}
  </>;
}

// Sin cuenta: la cabecera de la clase, cuánto tiene y, detrás de un velo, la
// forma de los apuntes. El texto de abajo es de relleno: el real no llegó.
function LockedClass({ data }: { data: Locked }) {
  const { counts } = data;
  const parts = [
    counts.highlights && `${counts.highlights} ${counts.highlights === 1 ? 'punto importante' : 'puntos importantes'}`,
    counts.tasks && `${counts.tasks} ${counts.tasks === 1 ? 'tarea con su fecha' : 'tareas con su fecha'}`,
    data.durationMs >= 60_000 && `${duration(data.durationMs)} de transcripción`,
  ].filter(Boolean) as string[];
  const has = parts.length ? `Tiene ${parts.length > 1 ? parts.slice(0, -1).join(', ') + ' y ' + parts.at(-1) : parts[0]}.` : '';
  const signup = `/login/?return=${encodeURIComponent(location.pathname)}`;
  const go = () => track('campus_class_shared_signup_started');
  return <section className="classes-card campu-notes shared-class-card" aria-labelledby="shared-class-title">
    <div className="campu-head">
      <span className="classes-eyebrow">Te compartieron esta clase</span>
      <h1 id="shared-class-title" className="shared-class-title">{data.session.course}</h1>
      <div className="campu-meta">
        {data.session.recordedAt && <span>{limaDate(data.session.recordedAt)}</span>}
        {data.durationMs ? <span>{duration(data.durationMs)}</span> : null}
        {data.session.state === 'live' && <span className="campu-state" data-live="true">● En curso</span>}
      </div>
    </div>
    <div className="shared-class-locked">
      <div className="shared-class-veil" aria-hidden="true">
        <h2 className="shared-class-section">Lo importante</h2>
        <ul className="campu-highlights">
          <li>Lo que el profe explicó en esta parte de la clase y por qué importa.</li>
          <li>La fecha de entrega que mencionó y cómo hay que presentarla.</li>
          <li>El tema que va a entrar en la siguiente evaluación.</li>
        </ul>
        <h2 className="shared-class-section">Tareas y fechas que mencionó</h2>
        <div className="campu-task shared-class-task"><span>•</span><div><strong>Entrega del trabajo</strong><small>Detalle de lo que pidió · Para: la fecha que dijo</small></div><span className="campu-ts">0:00</span></div>
        <div className="campu-task shared-class-task"><span>•</span><div><strong>Control de lectura</strong><small>Capítulo que indicó · Para: próxima clase</small></div><span className="campu-ts">0:00</span></div>
      </div>
      <div className="shared-class-gate">
        <img src="/assets/campu/campu-wave-v2-192.webp" width="64" height="64" alt="" />
        <h2>Crea tu cuenta Campus para ver los apuntes</h2>
        <p>{has} Con tu cuenta lees el resumen y la transcripción completa. Es gratis.</p>
        <a className="shared-class-button" href={signup} onClick={go}>Crear mi cuenta gratis</a>
        <a className="shared-class-secondary" href={signup} onClick={go}>Ya tengo cuenta: iniciar sesión</a>
      </div>
    </div>
  </section>;
}

function Invite({ storeUrl, trial, boxed = false }: Props & { boxed?: boolean }) {
  // Casi siempre se abre desde WhatsApp en el celular, donde Chrome no instala
  // extensiones: ahí se invita a conocer Campito para agregarlo luego en la compu.
  const [phone, setPhone] = useState(false);
  useEffect(() => { setPhone(matchMedia('(pointer: coarse)').matches); }, []);
  const body = <>
    <img src="/assets/campu/campu-wave-v2-192.webp" width="72" height="72" alt="" loading="lazy" />
    <div>
      <h2>¿Quieres estos apuntes de tus clases?</h2>
      <p>Campito escucha contigo tu clase virtual y te deja el resumen, las tareas con su fecha y cada cosa con su minuto, para que no te quedes atrás.{trial ? ' Tienes un mes gratis desde que conectas tu universidad.' : ''}</p>
      {phone ? <div className="shared-class-actions">
        <a className="shared-class-button" href="/campito/">Conoce Campito</a>
        <small>Se agrega a Chrome en tu computadora. Consulta <a href="/campito/#compatibilidad">dónde funciona</a>.</small>
      </div> : <div className="shared-class-actions">
        <a className="shared-class-button" href={storeUrl}>Agregar Campito a Chrome</a>
        <a className="shared-class-secondary" href="/campito/">Cómo funciona</a>
      </div>}
    </div>
  </>;
  return boxed ? <aside className="shared-class-invite" aria-label="Campito para tus clases">{body}</aside> : <div className="shared-class-invite shared-class-invite--inline">{body}</div>;
}
