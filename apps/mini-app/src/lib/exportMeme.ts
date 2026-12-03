export const exportMemeNames = {
  pepe: 'Pepe',
  wojak: 'Wojak',
  doge: 'Doge',
  gigachad: 'GigaChad',
  'this-is-fine': 'This Is Fine',
  'keyboard-cat': 'Keyboard Cat',
} as const;

export type ExportMeme = keyof typeof exportMemeNames;
const images: Partial<Record<ExportMeme, Promise<HTMLImageElement>>> = {};

/** Decode only the selected cutout and share it across exports. */
export function loadExportMeme(character: ExportMeme): Promise<HTMLImageElement> {
  const cached = images[character];
  if (cached) return cached;
  const image = new Image();
  image.src = `/brand/${character}.webp`;
  const request = image.decode().then(() => image).catch((error: unknown) => {
    delete images[character];
    throw error;
  });
  images[character] = request;
  return request;
}

export function drawExportMeme(ctx: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, width: number, height: number) {
  const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
  const w = image.naturalWidth * scale;
  const h = image.naturalHeight * scale;
  ctx.drawImage(image, x + (width - w) / 2, y + height - h, w, h);
}
