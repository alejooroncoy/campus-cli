// Las fotos nunca se suben por separado. El PDF sigue los mismos límites y la
// misma revisión que cualquier otro documento de la biblioteca.
export const MAX_PHOTOS = 20;
export const MAX_FILE = 5 * 1024 * 1024;
export const PHOTO_TYPES = 'image/jpeg,image/png,image/webp';
export type Photo = { file: File; preview: string; id: string };

async function decode(file: File) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`No pudimos abrir «${file.name}». Prueba con otra foto JPG, PNG o WebP.`);
  }
}

function draw(image: ImageBitmap, canvas: HTMLCanvasElement, edge: number) {
  const scale = Math.min(1, edge / Math.max(image.width, image.height));
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No hay memoria suficiente. Prueba con menos fotos.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
}

export async function addPhotos(previous: Photo[], files: File[]): Promise<Photo[]> {
  if (previous.length + files.length > MAX_PHOTOS)
    throw new Error(`Puedes juntar hasta ${MAX_PHOTOS} fotos en un apunte.`);
  const next = [...previous];
  const canvas = document.createElement('canvas');
  for (const file of files) {
    if (!PHOTO_TYPES.split(',').includes(file.type) || !file.size || file.size > 20 * 1024 * 1024)
      throw new Error('Elige fotos JPG, PNG o WebP de hasta 20 MB cada una.');
    const image = await decode(file);
    try {
      draw(image, canvas, 520);
      next.push({ file, preview: canvas.toDataURL('image/jpeg', .82), id: crypto.randomUUID() });
    } finally { image.close(); }
  }
  return next;
}

async function pageImage(file: File, budget: number) {
  const image = await decode(file);
  const canvas = document.createElement('canvas');
  try {
    // El lienzo respeta la orientación y descarta los metadatos de la cámara.
    for (const [edge, quality] of [[2048, .89], [1800, .8], [1500, .73], [1200, .68], [960, .62]]) {
      draw(image, canvas, edge);
      const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (jpeg && jpeg.size <= budget)
        return { jpeg, width: canvas.width, height: canvas.height };
    }
    throw new Error('El PDF supera los 5 MB. Quita alguna foto e inténtalo otra vez.');
  } finally {
    image.close();
    canvas.width = canvas.height = 0;
  }
}

export async function photosPdf(photos: Photo[], title: string): Promise<File> {
  const { jsPDF } = await import('jspdf');
  // Reservar espacio para el índice, las páginas y las fuentes del PDF.
  const budget = Math.floor((MAX_FILE - 64 * 1024) / photos.length);
  const pages: Blob[] = [];
  let pdf: InstanceType<typeof jsPDF> | undefined;
  for (const { file } of photos) {
    const { jpeg, width, height } = await pageImage(file, budget);
    const orientation = width > height ? 'landscape' : 'portrait';
    if (!pdf) pdf = new jsPDF({ format: 'a4', orientation, unit: 'pt', putOnlyUsedFonts: true });
    else pdf.addPage('a4', orientation);
    const w = pdf.internal.pageSize.getWidth(), h = pdf.internal.pageSize.getHeight();
    const scale = Math.min(w / width, h / height);
    const pw = width * scale, ph = height * scale;
    pdf.addImage(new Uint8Array(await jpeg.arrayBuffer()), 'JPEG', (w - pw) / 2, (h - ph) / 2, pw, ph, String(pages.length));
    pages.push(jpeg);
  }
  if (!pdf) throw new Error('Elige al menos una foto.');
  // Evitar que la fecha y el ID aleatorio cambien los bytes en cada reintento.
  const digest = await crypto.subtle.digest('SHA-256', await new Blob(pages).arrayBuffer());
  pdf.setFileId(Array.from(new Uint8Array(digest, 0, 16), b => b.toString(16).padStart(2, '0')).join(''));
  pdf.setCreationDate("D:19700101000000+00'00'");
  const blob = pdf.output('blob');
  if (blob.size > MAX_FILE) throw new Error('El PDF supera los 5 MB. Quita alguna foto.');
  const name = title.replace(/[^\p{L}\p{N} _-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  return new File([blob], (name || 'Apunte') + '.pdf', { type: 'application/pdf' });
}
