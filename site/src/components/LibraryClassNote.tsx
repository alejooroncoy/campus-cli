import { useEffect, useRef, useState } from 'react';
import { clock } from '../lib/campu-live-notes';
import { classDay } from '../lib/class-day';
import './library-class-note.css';

export type ClassNote = {
  id: string;
  course: string;
  recordedAt?: string;
  highlights: string[];
  topics: { title: string; atMs?: number }[];
  tasks: { title: string; detail?: string; due?: string }[];
};

export default function LibraryClassNote({ note }: { note: ClassNote }) {
  const { course, recordedAt, highlights, topics, tasks } = note;
  const date = recordedAt && Number.isFinite(Date.parse(recordedAt)) ? classDay(recordedAt) : null;
  const sections = [
    { name: 'Resumen', count: highlights.length },
    { name: 'Temas', count: topics.length },
    { name: 'Tareas', count: tasks.length },
  ].filter(section => section.count);
  const [view, setView] = useState(sections[0]?.name);
  // Mis clases y Mi biblioteca comparten las marcas locales de cada sesión.
  const key = 'campu-done-' + note.id;
  const [done, setDone] = useState(() => {
    try { return new Set<number>(JSON.parse(localStorage.getItem(key) ?? '[]')); }
    catch { return new Set<number>(); }
  });
  function toggle(index: number) {
    const next = new Set(done);
    if (next.has(index)) next.delete(index); else next.add(index);
    setDone(next);
    try { localStorage.setItem(key, JSON.stringify([...next])); } catch { /* Navegación privada */ }
  }
  const card = useRef<HTMLDetailsElement>(null);
  function reveal() {
    const element = card.current;
    if (element?.open && element.getBoundingClientRect().bottom > window.innerHeight - 90)
      element.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  useEffect(reveal, [view]);
  if (!sections.length) return null;

  return <details className="class-note" ref={card} onToggle={reveal}>
    <summary>
      {date && <time dateTime={recordedAt}><span>{date.month}</span>{date.number}</time>}
      <span className="class-note-title"><strong>{course}</strong>
        <span className="class-note-preview">{highlights[0] || topics[0]?.title || tasks[0]?.title}</span>
      </span>
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6" /></svg>
    </summary>
    <div className="class-note-switch" role="group" aria-label="Contenido del apunte">
      {sections.map(section => <button key={section.name} type="button" aria-pressed={view === section.name}
        onClick={() => setView(section.name)}>{section.name}{section.name !== 'Resumen' && <span>{section.count}</span>}</button>)}
    </div>
    {view === 'Resumen' && <ul className="class-note-ideas">
      {highlights.map((text, i) => <li key={i}>{text}</li>)}
    </ul>}
    {view === 'Temas' && <ol className="class-note-topics">
      {topics.map(({ title, atMs }, i) => <li key={i}>
        {typeof atMs === 'number' && <span>{clock(atMs)}</span>}{title}
      </li>)}
    </ol>}
    {view === 'Tareas' && <ul className="class-note-tasks">
      {tasks.map((task, i) => <li key={i}>
        <label><input type="checkbox" checked={done.has(i)} onChange={() => toggle(i)} /><strong>{task.title}</strong></label>
        {task.due && <span><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>{task.due}</span>}
        {task.detail && <p>{task.detail}</p>}
      </li>)}
    </ul>}
  </details>;
}
