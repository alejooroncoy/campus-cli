import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jsPDF } from 'jspdf';
import { turns } from '../src/lib/campu-live-notes.ts';
import { pdfSafe, transcriptPdf } from '../src/lib/transcript-pdf.ts';

test('el PDF de la transcripción conserva acentos, quita lo que Helvetica no puede mostrar y pagina', () => {
  assert.equal(pdfSafe('¿Qué pasó, señor? «Ñandú» – 5 € 😀 中'), '¿Qué pasó, señor? «Ñandú» – 5 €');
  const entries = Array.from({ length: 80 }, (_, i) => ({
    id: 'a' + i, kind: 'audio', startMs: i * 25_000, endMs: i * 25_000 + 20_000, status: 'ready', audioSource: 'tab',
    text: `Párrafo ${i}: la planificación del sprint y cómo estimar el backlog, con más detalle para ocupar varias líneas en la página.`,
    speaker: { name: i % 2 ? 'Ana Pérez' : null, role: i % 2 ? 'teacher' : undefined },
  }));
  entries.push({ id: 'c', kind: 'chat', startMs: 30_000, endMs: 30_000, text: '¿se puede en pdf? 🙏', author: 'Luis Ramos' });
  const doc = transcriptPdf(jsPDF, { course: 'Gestión Ágil de Proyectos', recordedAt: '2026-11-27T19:00:00.000Z', durationMs: 2_000_000, list: turns(entries) });
  const pages = doc.getNumberOfPages();
  assert.ok(pages >= 3, `una clase larga ocupa varias páginas (${pages})`);
  const raw = doc.output();
  // jsPDF escribe el texto en WinAnsi: «ó», «Á» y «¿» son un solo byte cada uno.
  assert.ok(raw.includes('(Gestión Ágil de Proyectos) Tj'), 'el título con sus acentos');
  assert.ok(raw.includes('(¿se puede en pdf?) Tj'), 'el chat, sin el emoji');
  assert.match(raw, new RegExp(`\\(1 de ${pages}\\)`), 'pie con el número de página');
  assert.ok(!raw.includes('🙏'));
});
