import { useEffect, useId, useState } from 'react';

type Option = { id: number; name: string };
type Props<T extends Option> = {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onPick: (item: T) => void;
  search: (query: string) => Promise<T[]>;
  detail?: (item: T) => string;
  suggestOnFocus?: boolean;
  empty: string;
};

export default function LibraryAutocomplete<T extends Option>({ label, placeholder, value, onChange, onPick, search, detail, suggestOnFocus, empty }: Props<T>) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [results, setResults] = useState<T[]>([]);
  const [status, setStatus] = useState('');
  const query = value.trim();
  const enabled = open && (query.length >= 2 || !!suggestOnFocus);
  const expanded = enabled && results.length > 0;

  useEffect(() => {
    setActive(-1);
    setResults([]);
    setStatus('');
    if (!enabled) return;
    let current = true;
    const timer = window.setTimeout(async () => {
      setStatus('Buscando…');
      try {
        const items = await search(query);
        if (!current) return;
        setResults(items);
        setStatus(items.length ? '' : empty);
      } catch {
        if (current) setStatus('No se pudieron cargar las sugerencias. Vuelve a intentarlo.');
      }
    }, 220);
    return () => { current = false; window.clearTimeout(timer); };
  }, [enabled, query, search, empty]);

  useEffect(() => {
    if (expanded && active >= 0) document.getElementById(id + active)?.scrollIntoView({ block: 'nearest' });
  }, [active, expanded, id]);

  function pick(item: T) {
    setOpen(false);
    onPick(item);
  }

  return <div className="mybib-field mybib-combo">
    <label htmlFor={id}>{label}</label>
    <input id={id} role="combobox" aria-autocomplete="list" aria-expanded={expanded}
      aria-controls={expanded ? id + '-list' : undefined} aria-activedescendant={expanded && active >= 0 ? id + active : undefined}
      value={value} maxLength={160} autoComplete="off" placeholder={placeholder}
      onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={() => setOpen(false)}
      onChange={event => { setOpen(true); setActive(-1); onChange(event.target.value); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') setOpen(false);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          setOpen(true);
          if (expanded) setActive(event.key === 'ArrowDown' ? (active + 1) % results.length : active <= 0 ? results.length - 1 : active - 1);
        }
        if (event.key === 'Enter' && expanded && results[active]) {
          event.preventDefault();
          pick(results[active]);
        }
      }} />
    {expanded && <ul id={id + '-list'} role="listbox" className="mybib-options" aria-label={label}>
      {results.map((item, i) => <li key={item.id} id={id + i} role="option" aria-selected={active === i}
        onMouseDown={event => event.preventDefault()} onClick={() => pick(item)}>
        {item.name}{detail && <small>{detail(item)}</small>}
      </li>)}
    </ul>}
    {enabled && status && <small role="status" className="mybib-hint">{status}</small>}
  </div>;
}
