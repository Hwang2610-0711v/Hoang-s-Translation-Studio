import type { MangaPage } from '../types/manga';
import { applyBrushStrokes, cleanBubbleOnCanvas } from './canvasCleaner';
import { renderBubbleTextOnCanvas } from './textLayout';

export interface RenderOptions {
  showClean: boolean;
  showText: boolean;
  showBoxes?: boolean;
  selectedBubbleId?: string | null;
  patchImages?: Map<string, HTMLImageElement>;
}

/**
 * Unified WYSIWYG page renderer used by BOTH the live Canvas Editor
 * AND full-resolution PNG/JPG/ZIP export.
 */
export function renderPageToCanvas(
  canvas: HTMLCanvasElement,
  page: MangaPage,
  originalImg: HTMLImageElement,
  options: RenderOptions,
  cachedImageData?: ImageData | null
): void {
  const w = originalImg.naturalWidth || page.width;
  const h = originalImg.naturalHeight || page.height;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, w, h);
  // Layer 1: Original manga artwork
  ctx.drawImage(originalImg, 0, 0, w, h);

  const patches = options.patchImages ?? new Map<string, HTMLImageElement>();

  // Layer 2: Smart Clean + AI Redraw patches + manual brush strokes
  if (options.showClean) {
    for (const bubble of page.bubbles) {
      cleanBubbleOnCanvas(ctx, originalImg, cachedImageData ?? null, bubble, patches);
    }
    applyBrushStrokes(ctx, originalImg, page.brushStrokes);
  }

  // Layer 3: Balanced Vietnamese / translated text
  if (options.showText) {
    for (const bubble of page.bubbles) {
      renderBubbleTextOnCanvas(ctx, bubble);
    }
  }

  // Optional editor overlay boxes
  if (options.showBoxes) {
    for (const bubble of page.bubbles) {
      if (bubble.hidden) continue;
      const isSelected = bubble.id === options.selectedBubbleId;
      const isComplex = bubble.backgroundType === 'complex_art' && !bubble.redrawPatch;

      ctx.save();
      ctx.strokeStyle = isSelected
        ? '#6366f1'
        : isComplex
          ? 'rgba(245, 158, 11, 0.85)'
          : 'rgba(99, 102, 241, 0.45)';
      ctx.lineWidth = isSelected ? Math.max(2, w / 360) : Math.max(1.2, w / 650);
      ctx.setLineDash(isSelected ? [] : [Math.max(4, w / 160), Math.max(3, w / 220)]);
      ctx.strokeRect(bubble.box.x, bubble.box.y, bubble.box.w, bubble.box.h);
      ctx.restore();
    }
  }
}

export function extractOriginalImageData(img: HTMLImageElement): ImageData | null {
  try {
    const off = document.createElement('canvas');
    off.width = img.naturalWidth;
    off.height = img.naturalHeight;
    const ctx = off.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, off.width, off.height);
  } catch {
    return null;
  }
}
