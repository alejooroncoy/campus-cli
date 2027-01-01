import { useEffect, useRef, useState } from 'react';
import { MAX_PHOTOS, PHOTO_TYPES, type Photo } from '../lib/library-photos';

type PickerProps = { disabled: boolean; onAdd: (files: File[]) => void };

export function PickPhotos({ disabled, onAdd, more = false }: PickerProps & { more?: boolean }) {
  const text = more ? 'Añadir fotos' : 'Elegir fotos';
  return <label className="mybib-second mybib-picker">
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="2" /><path d="m4 18 5-5 3 3 5-6 4 5" />
    </svg>
    {text}
    <input type="file" className="app-sr-only" accept={PHOTO_TYPES} multiple disabled={disabled}
      onChange={event => { onAdd(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
  </label>;
}

export default function LibraryPhotos({ photos, onChange, disabled, onAdd }: PickerProps & {
  photos: Photo[]; onChange: (next: Photo[]) => void;
}) {
  const [page, setPage] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = strip.current;
    const selected = row?.children[page] as HTMLElement | undefined;
    if (row && selected) row.scrollLeft = selected.offsetLeft - (row.clientWidth - selected.offsetWidth) / 2;
  }, [page, photos]);

  function move(offset: number) {
    const next = [...photos];
    const target = page + offset;
    [next[page], next[target]] = [next[target], next[page]];
    onChange(next);
    setPage(target);
  }

  function remove() {
    onChange(photos.filter((_, i) => i !== page));
    setPage(Math.max(0, Math.min(page, photos.length - 2)));
  }

  return <div className="mybib-photos ph-no-capture">
    <strong aria-live="polite">Página {page + 1} de {photos.length}</strong>
    <img className="mybib-preview" src={photos[page].preview} alt={`Vista previa de la página ${page + 1}`} />
    <div className="mybib-strip" role="group" aria-label="Páginas del PDF" ref={strip}>
      {photos.map((photo, i) => <button type="button" key={photo.id} aria-label={`Ver página ${i + 1}`}
        aria-pressed={i === page} onClick={() => setPage(i)}>
        <img src={photo.preview} alt="" /><span>{i + 1}</span>
      </button>)}
    </div>
    <div className="mybib-tools">
      <button type="button" aria-label="Mover página antes" disabled={disabled || page === 0} onClick={() => move(-1)}>← Antes</button>
      <button type="button" aria-label="Mover página después" disabled={disabled || page === photos.length - 1} onClick={() => move(1)}>Después →</button>
      <button type="button" aria-label="Quitar página" disabled={disabled} onClick={remove}>Quitar</button>
    </div>
    {photos.length < MAX_PHOTOS && <PickPhotos disabled={disabled} onAdd={onAdd} more />}
    <small>Un solo PDF en este orden.</small>
  </div>;
}
