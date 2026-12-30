import type { GradeScale } from './grade-needed';

type Mode = 'credits' | 'percentages';

const palettes = {
  celeste: { background: '#def5fc', circle: '#b4eaf9', ink: '#075772' },
  lila: { background: '#eee8fc', circle: '#ddcef9', ink: '#533388' },
  menta: { background: '#e1f5eb', circle: '#bce8d3', ink: '#21634f' },
};

function suggestMessage(grade: string, { min, max }: GradeScale) {
  // Mismo corte en cualquier escala: 14 y 17 sobre 20.
  const score = (Number(grade) - min) / (max - min);
  if (score < 0.7) return 'Voy a reforzar los temas que más me costaron.';
  if (score < 0.85) return 'Un buen paso. Quiero seguir mejorando.';
  return '¡El esfuerzo valió la pena!';
}

function writeMessage(ctx: CanvasRenderingContext2D, message: string, x: number, y: number, width: number) {
  let line = '';
  for (const word of message.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      ctx.fillText(line, x, y, width);
      y += 47;
      line = word;
    } else {
      line = next;
    }
  }
  ctx.fillText(line, x, y, width);
}

export function setupShareAverageEditor(calculator: HTMLElement, fallback: HTMLImageElement | null) {
  const dialog = calculator.querySelector<HTMLDialogElement>('[data-share-editor]')!;
  const canvas = dialog.querySelector<HTMLCanvasElement>('[data-share-preview]')!;
  const title = dialog.querySelector<HTMLInputElement>('[data-share-title]')!;
  const message = dialog.querySelector<HTMLTextAreaElement>('[data-share-message]')!;
  const color = dialog.querySelector<HTMLSelectElement>('[data-share-color]')!;
  const format = dialog.querySelector<HTMLSelectElement>('[data-share-format]')!;
  const copyButton = dialog.querySelector<HTMLButtonElement>('[data-share-copy]')!;
  const downloadButton = dialog.querySelector<HTMLButtonElement>('[data-share-download]')!;
  const sendButton = dialog.querySelector<HTMLButtonElement>('[data-share-send]')!;
  const status = dialog.querySelector<HTMLElement>('[data-share-status]')!;
  const campito = new Image();
  campito.src = '/assets/campu/campito-compartir-resultado.webp';
  let current: { grade: string; mode: Mode; scale: GradeScale } | undefined;

  function paint() {
    if (!current) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const story = format.value === 'story';
    canvas.height = story ? 1920 : 1080;
    const palette = palettes[color.value as keyof typeof palettes];
    const top = story ? 156 : 0;
    const defaultTitle = current.mode === 'credits' ? 'Mi promedio ponderado' : 'Mi nota del curso';
    const cardTitle = title.value.trim() || defaultTitle;
    const grade = current.grade.replace('.', ',');
    canvas.setAttribute('aria-label', `Vista previa con Campito. ${cardTitle}: ${grade} sobre ${current.scale.max}.`);

    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = palette.circle;
    ctx.beginPath();
    ctx.ellipse(story ? 545 : 845, story ? 1340 : 743, story ? 345 : 340, story ? 350 : 305, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette.ink;
    ctx.font = 'bold 33px system-ui, sans-serif';
    ctx.fillText('Campus', 92, 122 + top);

    ctx.fillStyle = '#102a3a';
    ctx.font = 'bold 70px system-ui, sans-serif';
    ctx.fillText(cardTitle, 89, 268 + top, 900);
    ctx.font = 'bold 212px system-ui, sans-serif';
    ctx.fillText(grade, 81, 503 + top);
    const gradeWidth = ctx.measureText(grade).width;
    ctx.fillStyle = palette.ink;
    ctx.font = 'bold 46px system-ui, sans-serif';
    ctx.fillText(`/ ${current.scale.max}`, 111 + gradeWidth, 503 + top);

    ctx.fillStyle = '#102a3a';
    ctx.font = '36px system-ui, sans-serif';
    writeMessage(ctx, message.value.trim(), 92, 603 + top, story ? 890 : 465);

    const illustration = campito.complete && campito.naturalWidth ? campito : fallback;
    if (illustration?.complete && illustration.naturalWidth) {
      const size = story ? 800 : 510;
      const scale = Math.min(size / illustration.naturalWidth, size / illustration.naturalHeight);
      const width = illustration.naturalWidth * scale;
      const height = illustration.naturalHeight * scale;
      ctx.drawImage(illustration, (story ? 540 : 803) - width / 2, (story ? 1340 : 743) - height / 2, width, height);
    }

    ctx.fillStyle = '#102a3a';
    ctx.font = 'bold 36px system-ui, sans-serif';
    ctx.fillText('Conoce a Campito', 92, canvas.height - 116);
    ctx.fillStyle = palette.ink;
    ctx.font = '30px system-ui, sans-serif';
    ctx.fillText('campuscli.com', 92, canvas.height - 72);
  }

  function makeFile() {
    // Keep PNG encoding inside the user gesture for sharing and clipboard writes.
    const encoded = canvas.toDataURL('image/png').split(',')[1];
    const bytes = Uint8Array.from(atob(encoded), byte => byte.charCodeAt(0));
    const name = current?.mode === 'credits' ? 'mi-promedio-campus.png' : 'mi-nota-campus.png';
    return new File([bytes], name, { type: 'image/png' });
  }

  async function copyImage() {
    copyButton.disabled = true;
    status.textContent = '';
    try {
      const file = makeFile();
      const pixels = file.slice(0, file.size, 'image/png');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pixels })]);
      status.textContent = 'Imagen copiada.';
    } catch {
      status.textContent = 'No pudimos copiar la imagen. Puedes descargar el PNG.';
    } finally {
      copyButton.disabled = false;
    }
  }

  async function exportImage(share: boolean) {
    status.textContent = '';
    sendButton.disabled = true;
    downloadButton.disabled = true;
    try {
      const file = makeFile();
      const payload = { files: [file] };
      if (share && navigator.canShare?.(payload)) {
        try {
          await navigator.share(payload);
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') return;
        }
      }

      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      status.textContent = 'No pudimos preparar la imagen. Inténtalo de nuevo.';
    } finally {
      sendButton.disabled = false;
      downloadButton.disabled = false;
    }
  }

  campito.addEventListener('load', paint);
  dialog.addEventListener('input', paint);
  copyButton.hidden = typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write;
  copyButton.addEventListener('click', () => void copyImage());
  sendButton.addEventListener('click', () => void exportImage(true));
  downloadButton.addEventListener('click', () => void exportImage(false));

  return {
    open(grade: string, mode: Mode, scale: GradeScale) {
      if (current?.mode !== mode) title.value = mode === 'credits' ? 'Mi promedio ponderado' : 'Mi nota del curso';
      if (current?.mode !== mode || current.grade !== grade || current.scale.max !== scale.max) message.value = suggestMessage(grade, scale);
      current = { grade, mode, scale };
      status.textContent = '';
      paint();
      if (!dialog.open) dialog.showModal();
    },
    close() {
      if (dialog.open) dialog.close();
    },
  };
}
