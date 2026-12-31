import { CampitoLoop } from './CampitoWait';
import { useState } from 'react';
import { downloadName, transcriptText, type Turn } from '../lib/campu-live-notes';
import { track } from '../scripts/analytics';

// Descargar la transcripción de una clase: un .txt con cada turno y su minuto,
// o un PDF que se baja directo. La librería del PDF (jsPDF) se carga recién al
// tocar el botón, para no pesar en la página.
export type Printable = { course: string; recordedAt?: string | null; durationMs?: number; list: Turn[] };
type Props = { read: () => Printable | null; source: 'owner' | 'shared' };

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function TranscriptDownload({ read, source }: Props) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');

  function txt() {
    const data = read();
    if (!data) return;
    save(new Blob([transcriptText(data)], { type: 'text/plain;charset=utf-8' }), downloadName(data.course, data.recordedAt, 'txt'));
    track('campus_class_transcript_downloaded', { download_format: 'txt', download_source: source });
  }
  async function pdf() {
    const data = read();
    if (!data || busy) return;
    setBusy(true); setError('');
    try {
      const [{ jsPDF }, { transcriptPdf }] = await Promise.all([import('jspdf'), import('../lib/transcript-pdf')]);
      save(transcriptPdf(jsPDF, data).output('blob'), downloadName(data.course, data.recordedAt, 'pdf'));
      track('campus_class_transcript_downloaded', { download_format: 'pdf', download_source: source });
    } catch {
      setError('No pude preparar el PDF. Prueba otra vez o usa «Descargar .txt».');
    } finally {
      setBusy(false);
    }
  }

  return <div className="campu-download">
    <button type="button" className="app-button app-button--secondary" onClick={txt}>Descargar .txt</button>
    <button type="button" className="app-button app-button--secondary" onClick={() => void pdf()} disabled={busy} aria-busy={busy}>{busy ? <><CampitoLoop scene="write" />Preparando PDF…</> : 'Descargar PDF'}</button>
    {error && <p className="campu-muted" role="alert">{error}</p>}
  </div>;
}
