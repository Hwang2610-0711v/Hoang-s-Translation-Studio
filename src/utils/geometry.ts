import type { BoxRect } from '../types/manga';

/**
 * Convert normalized Gemini box_2d [ymin, xmin, ymax, xmax] in [0, 1000]
 * into clamped pixel coordinates { x, y, w, h }.
 */
export function descaleBox2d(
  box2d: unknown,
  imageWidth: number,
  imageHeight: number,
  minSizePx = 12
): BoxRect | null {
  if (!Array.isArray(box2d) || box2d.length !== 4) return null;
  const nums = box2d.map((n) => Number(n));
  if (nums.some((n) => !Number.isFinite(n))) return null;

  let [ymin, xmin, ymax, xmax] = nums;

  // Guard against inverted coordinates from noisy model outputs
  if (ymin > ymax) [ymin, ymax] = [ymax, ymin];
  if (xmin > xmax) [xmin, xmax] = [xmax, xmin];

  // Clamp normalized values to [0, 1000]
  ymin = Math.max(0, Math.min(1000, ymin));
  xmin = Math.max(0, Math.min(1000, xmin));
  ymax = Math.max(0, Math.min(1000, ymax));
  xmax = Math.max(0, Math.min(1000, xmax));

  const x = Math.round((xmin / 1000) * imageWidth);
  const y = Math.round((ymin / 1000) * imageHeight);
  const x2 = Math.round((xmax / 1000) * imageWidth);
  const y2 = Math.round((ymax / 1000) * imageHeight);

  const w = x2 - x;
  const h = y2 - y;

  if (w < minSizePx || h < minSizePx) return null;

  return {
    x: Math.max(0, Math.min(imageWidth - 1, x)),
    y: Math.max(0, Math.min(imageHeight - 1, y)),
    w: Math.max(minSizePx, Math.min(imageWidth - x, w)),
    h: Math.max(minSizePx, Math.min(imageHeight - y, h)),
  };
}

export function clampBox(box: BoxRect, imageWidth: number, imageHeight: number, minSize = 14): BoxRect {
  const w = Math.max(minSize, Math.min(imageWidth, box.w));
  const h = Math.max(minSize, Math.min(imageHeight, box.h));
  const x = Math.max(0, Math.min(imageWidth - w, box.x));
  const y = Math.max(0, Math.min(imageHeight - h, box.y));
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

export function computeCropBoxWithPadding(
  box: BoxRect,
  imageWidth: number,
  imageHeight: number,
  paddingRatio = 0.5,
  minPadding = 28,
  maxPadding = 120,
  minSide = 192
): BoxRect {
  const pad = Math.min(
    maxPadding,
    Math.max(minPadding, Math.round(Math.max(box.w, box.h) * paddingRatio))
  );

  let x1 = Math.max(0, box.x - pad);
  let y1 = Math.max(0, box.y - pad);
  let x2 = Math.min(imageWidth, box.x + box.w + pad);
  let y2 = Math.min(imageHeight, box.y + box.h + pad);

  // Expand to minSide if possible so generative editors get enough context
  const targetW = Math.min(imageWidth, minSide);
  const targetH = Math.min(imageHeight, minSide);
  if (x2 - x1 < targetW) {
    const extra = targetW - (x2 - x1);
    x1 = Math.max(0, x1 - Math.floor(extra / 2));
    x2 = Math.min(imageWidth, x1 + targetW);
    x1 = Math.max(0, x2 - targetW);
  }
  if (y2 - y1 < targetH) {
    const extra = targetH - (y2 - y1);
    y1 = Math.max(0, y1 - Math.floor(extra / 2));
    y2 = Math.min(imageHeight, y1 + targetH);
    y1 = Math.max(0, y2 - targetH);
  }

  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function createId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
