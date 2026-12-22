import JSZip from 'jszip';
import type { MangaPage } from '../types/manga';
import { loadImageElement } from '../services/aiProvider';
import { extractOriginalImageData, renderPageToCanvas } from './renderPage';

async function loadPatchImagesForPage(page: MangaPage): Promise<Map<string, HTMLImageElement>> {
  const map = new Map<string, HTMLImageElement>();
  const urls = page.bubbles
    .map((b) => b.redrawPatch?.dataUrl)
    .filter((u): u is string => Boolean(u));

  await Promise.all(
    urls.map(async (url) => {
      try {
        const im = await loadImageElement(url);
        map.set(url, im);
      } catch {
        // Ignore broken patch
      }
    })
  );
  return map;
}

function stripExtension(filename: string): string {
  return filename.replace(/\.[^.]+$/, '') || 'page';
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function renderPageBlob(
  page: MangaPage,
  format: 'png' | 'jpeg',
  mode: 'translated' | 'clean'
): Promise<Blob> {
  const img = await loadImageElement(page.imageUrl);
  const imageData = extractOriginalImageData(img);
  const patchImages = await loadPatchImagesForPage(page);

  const canvas = document.createElement('canvas');
  renderPageToCanvas(
    canvas,
    page,
    img,
    {
      showClean: true,
      showText: mode === 'translated',
      showBoxes: false,
      patchImages,
    },
    imageData
  );

  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const quality = format === 'jpeg' ? 0.94 : undefined;

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error(`Không thể xuất ảnh ${page.name}`));
      },
      mime,
      quality
    );
  });
}

export async function exportSinglePage(
  page: MangaPage,
  format: 'png' | 'jpeg',
  mode: 'translated' | 'clean'
): Promise<void> {
  const blob = await renderPageBlob(page, format, mode);
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  const suffix = mode === 'clean' ? '_clean' : '_vi';
  triggerDownload(blob, `${stripExtension(page.name)}${suffix}.${ext}`);
}

export async function exportChapterZip(
  pages: MangaPage[],
  format: 'png' | 'jpeg',
  mode: 'translated' | 'clean',
  onProgress?: (done: number, total: number) => void
): Promise<void> {
  const zip = new JSZip();
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  const total = pages.length;

  for (let i = 0; i < total; i++) {
    const page = pages[i];
    const blob = await renderPageBlob(page, format, mode);
    const pad = String(i + 1).padStart(3, '0');
    zip.file(`${pad}_${stripExtension(page.name)}.${ext}`, blob);
    onProgress?.(i + 1, total);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const suffix = mode === 'clean' ? 'clean' : 'translated';
  triggerDownload(zipBlob, `manga_chapter_${suffix}.zip`);
}
