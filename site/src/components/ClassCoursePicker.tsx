import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { courseKey } from '../lib/class-day';

export type CourseChoice = { key: string; id: string; name: string };
type Props = {
  owner: string;
  courses: { id: string; name: string }[];
  folders: { key: string; name: string; count: number }[];
  selectedKey?: string;
  busy: boolean;
  loading: boolean;
  status: string;
  onRefresh: () => void;
  onChoose: (course: CourseChoice) => void;
  onHistory: () => void;
};

const unassigned = courseKey('');
const tone = (key: string) => [...key].reduce((n, c) => n + c.charCodeAt(0), 0) % 4;

// Hasta que haya clases sincronizadas, el nombre solo existe en este navegador y para esta cuenta.
function manualNames(storageKey: string): string[] {
  try {
    const names: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(names) ? names.filter(n => typeof n === 'string' && n.trim() && n.length <= 160) : [];
  } catch { return []; }
}

export default function ClassCoursePicker({ owner, courses, folders, selectedKey, busy, loading, status, onRefresh, onChoose, onHistory }: Props) {
  const storageKey = 'campus-manual-courses-v1:' + owner;
  const [manual, setManual] = useState(() => manualNames(storageKey));
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const update = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setManual(manualNames(storageKey));
    };
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, [storageKey]);

  // Una sola fila por curso. Si aparece en la matrícula, se usa su nombre e ID oficiales.
  const options = new Map<string, CourseChoice>();
  for (const name of manual) {
    const key = courseKey(name);
    options.set(key, { key, id: '', name });
  }
  for (const { id, name } of courses) {
    const key = courseKey(name);
    if (!options.get(key)?.id) options.set(key, { key, id, name });
  }
  const counts = new Map(folders.map(f => [f.key, f.count]));
  for (const { key, name } of folders) {
    if (key !== unassigned && !options.has(key)) options.set(key, { key, id: '', name });
  }
  const withoutCourse = counts.get(unassigned);

  function addCourse(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!input.current || busy) return;
    const name = input.current.value.trim().replace(/\s+/g, ' ');
    const key = courseKey(name);
    const existing = manualNames(storageKey);
    if (!name || !key) {
      setError('Escribe el nombre del curso.');
    } else if (key === unassigned || key === 'sin curso') {
      setError('Usa otro nombre para distinguirlo de las clases sin curso.');
    } else if (options.has(key) || existing.some(n => courseKey(n) === key)) {
      setError('Este curso ya está en tu lista.');
    } else {
      const names = [name, ...existing];
      try {
        localStorage.setItem(storageKey, JSON.stringify(names));
      } catch {
        setError('No se pudo guardar el curso. Revisa el almacenamiento de este navegador.');
        return;
      }
      setManual(names);
      dialog.current?.close();
      if (list.current) list.current.scrollTop = 0;
      onChoose({ key, id: '', name });
      return;
    }
    input.current.focus();
  }

  return <>
    <div className="classes-course-source">
      <span id="class-course-source" role="status">{loading ? 'Buscando tus cursos…' : status}</span>
      <div className="classes-course-actions">
        <button type="button" disabled={busy || loading} aria-describedby="class-course-source" onClick={onRefresh}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 10a8 8 0 1 0-1 6M20 4v6h-6" /></svg>
          {loading ? 'Actualizando…' : 'Actualizar cursos'}
        </button>
        <button type="button" disabled={busy} aria-haspopup="dialog" aria-controls="class-add-course" onClick={() => {
          setError('');
          if (input.current) input.current.value = '';
          dialog.current?.showModal();
          input.current?.focus();
        }}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 4v16M4 12h16" /></svg>
          Agregar curso
        </button>
      </div>
    </div>
    <dialog ref={dialog} className="classes-course-dialog" id="class-add-course" aria-labelledby="class-add-title">
      <form onSubmit={addCourse} noValidate>
        <h2 id="class-add-title">Agregar curso</h2>
        <label htmlFor="class-course-name">Nombre del curso</label>
        <input ref={input} id="class-course-name" required maxLength={160} autoComplete="off" placeholder="Ej. Cálculo II"
          aria-describedby={error ? 'class-course-error' : 'class-course-hint'} aria-invalid={!!error} onChange={() => setError('')} />
        {error ? <p id="class-course-error" role="alert">{error}</p>
          : <p id="class-course-hint">El curso se guarda en este navegador. Tu matrícula no cambia.</p>}
        <div className="classes-course-submit">
          <button type="submit" className="app-button" disabled={busy}>Guardar</button>
          <button type="button" onClick={() => dialog.current?.close()}>Cancelar</button>
        </div>
      </form>
    </dialog>
    <ul className="cq-courses" ref={list}>
      {[...options.values()].map(c => {
        const count = counts.get(c.key);
        return <li key={c.key}>
          <button type="button" className="cq-course" disabled={busy} data-tone={tone(c.key)} aria-pressed={selectedKey === c.key} onClick={() => onChoose(c)}>
            <span aria-hidden="true">{[...c.name][0]?.toUpperCase()}</span>
            <span><b>{c.name}</b>{count ? <small>{count === 1 ? '1 clase guardada' : `${count} clases guardadas`}</small>
              : !c.id && <small>Agregado manualmente</small>}</span>
            <i aria-hidden="true">›</i>
          </button>
        </li>;
      })}
    </ul>
    {withoutCourse && <button type="button" className="classes-unassigned" disabled={busy} onClick={onHistory}>
      {withoutCourse === 1 ? 'Ver 1 clase sin curso' : `Ver ${withoutCourse} clases sin curso`}
    </button>}
  </>;
}
