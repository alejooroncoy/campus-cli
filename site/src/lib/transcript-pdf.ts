// La transcripción de una clase como PDF, para descargarlo directo (sin el
// diálogo de imprimir). Recibe el constructor de jsPDF para cargarlo solo al
// tocar el botón. Misma maqueta que el PDF de la extensión (transcript-pdf.js).
import { clock, duration, limaDate, type Turn } from './campu-live-notes.ts';

export type PdfInput = { course: string; recordedAt?: string | null; durationMs?: number; list: Turn[] };
type Doc = any;

// Helvetica del PDF usa WinAnsi: acentos, ñ, ¿¡, «», comillas y rayas sí;
// emojis y otros alfabetos no (saldrían como basura), así que se quitan.
const WIN_ANSI = /[^\n -~ -ÿ€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/gu;
export const pdfSafe = (text: string) => text.normalize('NFC').replace(WIN_ANSI, '').replace(/[ \t]{2,}/g, ' ').trim();

const INK: [number, number, number] = [16, 42, 58], MUTED: [number, number, number] = [96, 117, 130], TEACHER: [number, number, number] = [8, 110, 145];

export function transcriptPdf(JsPDF: new (options: object) => Doc, data: PdfInput): Doc {
  const doc = new JsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const M = 54, TIME = 40, X = M + TIME, CONTENT = W - M - X, BOTTOM = H - M - 10;
  let y = M;
  doc.setProperties({ title: pdfSafe(data.course), subject: 'Transcripción de la clase', creator: 'Campito · Campus' });

  const style = (size: number, bold = false, color = INK, italic = false) => {
    doc.setFont('helvetica', bold && italic ? 'bolditalic' : bold ? 'bold' : italic ? 'italic' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  const lineHeight = (size: number) => size * 1.42;
  // Deja espacio para `h` puntos o pasa a la página siguiente.
  const room = (h: number) => { if (y + h > BOTTOM) { doc.addPage(); y = M; } };
  const lines = (text: string, size: number, width: number) => { doc.setFontSize(size); return doc.splitTextToSize(pdfSafe(text), width) as string[]; };
  const block = (text: string, x: number, width: number, size: number) => {
    for (const line of lines(text, size, width)) { room(lineHeight(size)); doc.text(line, x, y, { baseline: 'top' }); y += lineHeight(size); }
  };

  // Encabezado: curso, fecha y duración, y la advertencia de siempre.
  style(18, true);
  block(data.course, M, W - 2 * M, 18);
  y += 2;
  style(10, false, MUTED);
  block([limaDate(data.recordedAt ?? undefined), data.durationMs ? duration(data.durationMs) : ''].filter(Boolean).join(' · '), M, W - 2 * M, 10);
  y += 2;
  style(8.5, false, MUTED);
  block('Transcripción automática de Campito, sin revisión humana. Los nombres salen del indicador de la sala.', M, W - 2 * M, 8.5);
  y += 8;
  doc.setDrawColor(212, 225, 230);
  doc.line(M, y, W - M, y);
  y += 14;

  const time = (ms: number, size: number, color = MUTED) => { style(size, false, color); doc.text(clock(ms), M, y, { baseline: 'top' }); };
  for (const t of data.list) {
    if (t.type === 'gap') {
      room(lineHeight(9.5) + 6);
      style(9.5, false, MUTED, true);
      block(`${t.text} · ${clock(t.start)}–${clock(t.end)}`, X, CONTENT, 9.5);
      y += 8;
      continue;
    }
    const who = t.type === 'chat' ? `${t.author} · chat` : t.who.label;
    const paragraphs = t.type === 'chat' ? [{ start: t.start, parts: [t.text] }] : t.paragraphs.filter((p) => p.parts.length);
    // El nombre nunca queda solo al pie de una página: va con su primera línea.
    room(lineHeight(9.5) + lineHeight(10.5));
    time(t.start, 9.5);
    style(9.5, true, t.type === 'turn' && t.who.kind === 'teacher' ? TEACHER : INK);
    block(who, X, CONTENT, 9.5);
    y += 1;
    paragraphs.forEach((p, i) => {
      const text = p.parts.join(' ');
      if (i > 0) { room(lineHeight(10.5)); time(p.start, 8.5); }
      style(10.5);
      block(text, X, CONTENT, 10.5);
      y += 3;
    });
    y += 7;
  }

  // Pie: de dónde salió y en qué página va.
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    style(8, false, MUTED);
    doc.text('Apuntes tomados por Campito · campuscli.com/campito', M, H - M / 2, { baseline: 'middle' });
    doc.text(`${i} de ${pages}`, W - M, H - M / 2, { baseline: 'middle', align: 'right' });
  }
  return doc;
}
