export async function shareAverageResult(grade: string, mode: 'credits' | 'percentages', campito: HTMLImageElement | null) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas no disponible');

  ctx.fillStyle = '#e2f6fb';
  ctx.fillRect(0, 0, 1080, 1080);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.roundRect(58, 58, 964, 964, 46);
  ctx.fill();

  ctx.fillStyle = '#076583';
  ctx.font = 'bold 36px system-ui, sans-serif';
  ctx.fillText('Campus', 112, 155);

  ctx.fillStyle = '#102a3a';
  ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.fillText(mode === 'credits' ? 'Mi promedio ponderado' : 'Mi nota del curso', 112, 292);

  ctx.font = 'bold 178px system-ui, sans-serif';
  const value = grade.replace('.', ',');
  ctx.fillText(value, 107, 495);
  const gradeWidth = ctx.measureText(value).width;
  ctx.fillStyle = '#506d7f';
  ctx.font = '44px system-ui, sans-serif';
  ctx.fillText('/ 20', 125 + gradeWidth, 495);

  ctx.fillStyle = '#506d7f';
  ctx.font = '30px system-ui, sans-serif';
  ctx.fillText('Resultado de la calculadora de Campus', 112, 568);

  ctx.fillStyle = '#e2f6fb';
  ctx.beginPath();
  ctx.roundRect(112, 676, 856, 232, 28);
  ctx.fill();
  if (campito?.complete && campito.naturalWidth > 0) ctx.drawImage(campito, 771, 707, 164, 164);

  ctx.fillStyle = '#102a3a';
  ctx.font = 'bold 36px system-ui, sans-serif';
  ctx.fillText('Conoce a Campito', 148, 746);
  ctx.font = '29px system-ui, sans-serif';
  ctx.fillText('Apuntes y materiales de tu curso', 148, 799);
  ctx.fillText('campuscli.com/campito', 148, 847);

  // Encode synchronously so native sharing retains the click's user activation.
  const encoded = canvas.toDataURL('image/png').split(',')[1];
  const bytes = Uint8Array.from(atob(encoded), byte => byte.charCodeAt(0));
  const name = mode === 'credits' ? 'mi-promedio-campus.png' : 'mi-nota-campus.png';
  const file = new File([bytes], name, { type: 'image/png' });
  const payload = { files: [file] };

  if (navigator.canShare?.(payload)) {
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
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
