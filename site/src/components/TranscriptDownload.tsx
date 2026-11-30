import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { clock, downloadName, duration, limaDate, transcriptText, type Turn } from '../lib/campu-live-notes';
import { track } from '../scripts/analytics';

// Descargar la transcripción de una clase: un .txt con cada turno y su minuto,
// o un PDF con «Guardar como PDF» del navegador (sin librerías). Para el PDF se
// pinta una copia limpia de la transcripción directo en <body> y se imprime
// solo esa; se quita al cerrar el diálogo.
export type Printable = { course: string; recordedAt?: string | null; durationMs?: number; list: Turn[] };
type Props = { read: () => Printable | null; source: 'owner' | 'shared' };

export default function TranscriptDownload({ read, source }: Props) {
  const [printing, setPrinting] = useState<Printable | null>(null);

  useEffect(() => {
    if (!printing) return;
    // El título de la página es el nombre de archivo que propone el navegador.
    const title = document.title;
    document.title = downloadName(printing.course, printing.recordedAt, 'pdf').replace(/\.pdf$/, '');
    document.documentElement.classList.add('campu-printing');
    // Se termina al cerrar el diálogo. Algunos navegadores de celular no avisan
    // con afterprint: también al salir del modo impresión, y si no llega nada,
    // al volver a tocar el botón o al cambiar de pestaña (la limpieza de abajo).
    const done = () => setPrinting(null);
    const media = matchMedia('print');
    const left = (e: MediaQueryListEvent) => { if (!e.matches) done(); };
    addEventListener('afterprint', done);
    media.addEventListener?.('change', left);
    const timer = setTimeout(() => print(), 60);
    return () => {
      clearTimeout(timer);
      removeEventListener('afterprint', done);
      media.removeEventListener?.('change', left);
      document.title = title;
      document.documentElement.classList.remove('campu-printing');
    };
  }, [printing]);

  function txt() {
    const data = read();
    if (!data) return;
    const url = URL.createObjectURL(new Blob([transcriptText(data)], { type: 'text/plain;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: downloadName(data.course, data.recordedAt, 'txt') });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    track('campus_class_transcript_downloaded', { download_format: 'txt', download_source: source });
  }
  function pdf() {
    const data = read();
    if (!data) return;
    track('campus_class_transcript_downloaded', { download_format: 'pdf', download_source: source });
    // Un objeto nuevo en cada toque: si el anterior quedó colgado, se limpia y se vuelve a imprimir.
    setPrinting({ ...data });
  }

  return <div className="campu-download">
    <button type="button" className="app-button app-button--secondary" onClick={txt}>Descargar .txt</button>
    <button type="button" className="app-button app-button--secondary" onClick={pdf}>Guardar en PDF</button>
    {printing && createPortal(<PrintedTranscript {...printing} />, document.body)}
  </div>;
}

function PrintedTranscript({ course, recordedAt, durationMs, list }: Printable) {
  return <div className="campu-print">
    <h1>{course}</h1>
    <p className="campu-print-meta">{[limaDate(recordedAt ?? undefined), durationMs ? duration(durationMs) : ''].filter(Boolean).join(' · ')}</p>
    <p className="campu-print-note">Transcripción automática de Campito, sin revisión humana. Los nombres salen del indicador de UClass.</p>
    {list.map((t, i) => t.type === 'gap'
      ? <p key={i} className="campu-print-gap">{t.text} · {clock(t.start)}–{clock(t.end)}</p>
      : <div key={i} className="campu-print-turn">
        <p className="campu-print-who"><time>{clock(t.start)}</time> {t.type === 'chat' ? `${t.author} · chat` : t.who.label}</p>
        {(t.type === 'chat' ? [{ start: t.start, parts: [t.text] }] : t.paragraphs).map((p, j) =>
          <p key={j}>{j > 0 && <time>{clock(p.start)} </time>}{p.parts.join(' ')}</p>)}
      </div>)}
    <p className="campu-print-note">Apuntes tomados por Campito · campuscli.com/campito</p>
  </div>;
}
