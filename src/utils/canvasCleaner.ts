import type { BackgroundType, BoxRect, BrushStroke, TextBubble } from '../types/manga';

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (!Number.isFinite(num)) return [255, 255, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function getLuminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * Sample dominant background color inside a speech bubble box
 * using percentile/mode filtering so dark text pixels don't skew the fill color.
 */
export function sampleBubbleBackgroundColor(
  imageData: ImageData,
  box: BoxRect,
  bgType: BackgroundType
): string {
  if (bgType === 'solid_white') return '#ffffff';
  if (bgType === 'solid_black') return '#111111';

  const { width, height, data } = imageData;
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(width - 1, Math.ceil(box.x + box.w));
  const y1 = Math.min(height - 1, Math.ceil(box.y + box.h));

  // Sample a ring along the box edges (avoiding text center)
  const samples: Array<[number, number, number, number]> = [];
  const stepX = Math.max(1, Math.floor((x1 - x0) / 24));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 24));

  const pushPx = (px: number, py: number) => {
    const idx = (py * width + px) * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    samples.push([r, g, b, getLuminance(r, g, b)]);
  };

  for (let x = x0; x <= x1; x += stepX) {
    pushPx(x, y0);
    pushPx(x, y1);
  }
  for (let y = y0; y <= y1; y += stepY) {
    pushPx(x0, y);
    pushPx(x1, y);
  }

  if (samples.length === 0) return '#ffffff';
  // Sort by luminance and pick upper-median (biases toward clean bubble interior vs text/outline)
  samples.sort((a, b) => a[3] - b[3]);
  const median = samples[Math.floor(samples.length * 0.65)];
  return rgbToHex(median[0], median[1], median[2]);
}

function drawFeatheredEllipseFill(
  ctx: CanvasRenderingContext2D,
  box: BoxRect,
  color: string,
  insetRatio = 0.04
): void {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const rx = Math.max(4, box.w * (0.5 + insetRatio));
  const ry = Math.max(4, box.h * (0.5 + insetRatio));

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(rx, ry);

  const grad = ctx.createRadialGradient(0, 0, 0.72, 0, 0, 1);
  grad.addColorStop(0, color);
  grad.addColorStop(0.86, color);
  grad.addColorStop(1, hexWithAlpha(color, 0));

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function hexWithAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Fast, outline-preserving bounded flood-fill cleaner inside a bubble box.
 * Falls back safely to feathered ellipse if the flood touches >35% of the ROI perimeter
 * (indicating an open/unbounded bubble or complex art).
 */
function cleanSolidBubbleFloodFill(
  ctx: CanvasRenderingContext2D,
  imageData: ImageData,
  box: BoxRect,
  fillHex: string,
  isDarkBg: boolean
): boolean {
  const imgW = imageData.width;
  const imgH = imageData.height;
  const src = imageData.data;

  const pad = Math.max(4, Math.min(20, Math.round(Math.min(box.w, box.h) * 0.08)));
  const x0 = Math.max(0, Math.floor(box.x - pad));
  const y0 = Math.max(0, Math.floor(box.y - pad));
  const x1 = Math.min(imgW - 1, Math.ceil(box.x + box.w + pad));
  const y1 = Math.min(imgH - 1, Math.ceil(box.y + box.h + pad));

  const rw = x1 - x0 + 1;
  const rh = y1 - y0 + 1;
  if (rw < 8 || rh < 8 || rw * rh > 650_000) return false;

  const [fr, fg, fb] = hexToRgb(fillHex);
  const bgLum = getLuminance(fr, fg, fb);

  // Pixel counts as "background-compatible" if close in luminance to the bubble interior
  const isBgLike = (lx: number, ly: number): boolean => {
    const idx = ((y0 + ly) * imgW + (x0 + lx)) * 4;
    const lum = getLuminance(src[idx], src[idx + 1], src[idx + 2]);
    return isDarkBg ? lum <= bgLum + 55 : lum >= Math.min(205, bgLum - 48);
  };

  // Flood fill from multiple seed points around the inner border of `box`
  const visited = new Uint8Array(rw * rh);
  const queue = new Int32Array(rw * rh);
  let head = 0;
  let tail = 0;

  const seedPoints: Array<[number, number]> = [
    [Math.round((box.x + box.w * 0.15) - x0), Math.round((box.y + box.h * 0.15) - y0)],
    [Math.round((box.x + box.w * 0.85) - x0), Math.round((box.y + box.h * 0.15) - y0)],
    [Math.round((box.x + box.w * 0.15) - x0), Math.round((box.y + box.h * 0.85) - y0)],
    [Math.round((box.x + box.w * 0.85) - x0), Math.round((box.y + box.h * 0.85) - y0)],
    [Math.round((box.x + box.w * 0.5) - x0), Math.round((box.y + box.h * 0.12) - y0)],
    [Math.round((box.x + box.w * 0.5) - x0), Math.round((box.y + box.h * 0.88) - y0)],
  ];

  for (const [sx, sy] of seedPoints) {
    if (sx < 0 || sy < 0 || sx >= rw || sy >= rh) continue;
    const pos = sy * rw + sx;
    if (!visited[pos] && isBgLike(sx, sy)) {
      visited[pos] = 1;
      queue[tail++] = pos;
    }
  }

  if (tail === 0) return false;

  let perimeterHits = 0;
  const perimeterTotal = (rw + rh) * 2;

  while (head < tail) {
    const pos = queue[head++];
    const lx = pos % rw;
    const ly = (pos - lx) / rw;

    if (lx === 0 || ly === 0 || lx === rw - 1 || ly === rh - 1) {
      perimeterHits++;
    }

    if (lx > 0) {
      const n = pos - 1;
      if (!visited[n] && isBgLike(lx - 1, ly)) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (lx < rw - 1) {
      const n = pos + 1;
      if (!visited[n] && isBgLike(lx + 1, ly)) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (ly > 0) {
      const n = pos - rw;
      if (!visited[n] && isBgLike(lx, ly - 1)) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (ly < rh - 1) {
      const n = pos + rw;
      if (!visited[n] && isBgLike(lx, ly + 1)) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  // Leak guard: if flood spilled out heavily into the page margin, fallback to clean ellipse
  if (perimeterHits > perimeterTotal * 0.35) {
    return false;
  }

  // Now identify "interior non-visited" pixels (the text!) by marking exterior connected to ROI edges
  const exterior = new Uint8Array(rw * rh);
  head = 0;
  tail = 0;

  const pushExt = (lx: number, ly: number) => {
    const p = ly * rw + lx;
    if (!visited[p] && !exterior[p]) {
      exterior[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let lx = 0; lx < rw; lx++) {
    pushExt(lx, 0);
    pushExt(lx, rh - 1);
  }
  for (let ly = 0; ly < rh; ly++) {
    pushExt(0, ly);
    pushExt(rw - 1, ly);
  }

  while (head < tail) {
    const pos = queue[head++];
    const lx = pos % rw;
    const ly = (pos - lx) / rw;

    if (lx > 0) {
      const n = pos - 1;
      if (!visited[n] && !exterior[n]) {
        exterior[n] = 1;
        queue[tail++] = n;
      }
    }
    if (lx < rw - 1) {
      const n = pos + 1;
      if (!visited[n] && !exterior[n]) {
        exterior[n] = 1;
        queue[tail++] = n;
      }
    }
    if (ly > 0) {
      const n = pos - rw;
      if (!visited[n] && !exterior[n]) {
        exterior[n] = 1;
        queue[tail++] = n;
      }
    }
    if (ly < rh - 1) {
      const n = pos + rw;
      if (!visited[n] && !exterior[n]) {
        exterior[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  // Build text mask = enclosed pixels inside bubble box (not exterior, not bg)
  const textMask = new Uint8Array(rw * rh);
  const bx0 = Math.max(0, Math.floor(box.x) - x0);
  const by0 = Math.max(0, Math.floor(box.y) - y0);
  const bx1 = Math.min(rw - 1, Math.ceil(box.x + box.w) - x0);
  const by1 = Math.min(rh - 1, Math.ceil(box.y + box.h) - y0);

  let foundTextPx = 0;
  for (let ly = by0; ly <= by1; ly++) {
    for (let lx = bx0; lx <= bx1; lx++) {
      const p = ly * rw + lx;
      if (!visited[p] && !exterior[p]) {
        textMask[p] = 1;
        foundTextPx++;
      }
    }
  }

  // Also include very interior edges of anti-aliased text via 2px dilation strictly within box
  if (foundTextPx < 8) {
    return false;
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = rw;
  outCanvas.height = rh;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return false;

  const patchData = outCtx.createImageData(rw, rh);
  const dst = patchData.data;

  for (let ly = by0; ly <= by1; ly++) {
    for (let lx = bx0; lx <= bx1; lx++) {
      const p = ly * rw + lx;
      let hit = textMask[p] === 1;
      if (!hit) {
        // Dilate 2px to wipe anti-aliasing halos around Japanese/Korean/Chinese strokes
        const xStart = Math.max(bx0, lx - 2);
        const xEnd = Math.min(bx1, lx + 2);
        const yStart = Math.max(by0, ly - 2);
        const yEnd = Math.min(by1, ly + 2);
        for (let ny = yStart; ny <= yEnd && !hit; ny++) {
          for (let nx = xStart; nx <= xEnd; nx++) {
            if (textMask[ny * rw + nx] === 1) {
              // Avoid erasing thick solid border connected to exterior
              if (!exterior[p]) {
                hit = true;
                break;
              }
            }
          }
        }
      }
      if (hit) {
        const i = p * 4;
        dst[i] = fr;
        dst[i + 1] = fg;
        dst[i + 2] = fb;
        dst[i + 3] = 255;
      }
    }
  }

  outCtx.putImageData(patchData, 0, 0);
  ctx.drawImage(outCanvas, x0, y0);
  return true;
}

/**
 * Lightweight 0đ edge-diffusion + blur preview for complex_art areas
 * before the user chooses to run Cloud AI Redraw.
 */
function drawBlurInpaintPreview(
  ctx: CanvasRenderingContext2D,
  originalImg: HTMLImageElement,
  box: BoxRect
): void {
  const x = Math.max(0, Math.floor(box.x));
  const y = Math.max(0, Math.floor(box.y));
  const w = Math.max(4, Math.floor(box.w));
  const h = Math.max(4, Math.floor(box.h));

  // Sample small blurred crop expanded by 10px
  const pad = Math.max(6, Math.round(Math.min(w, h) * 0.14));
  const sx = Math.max(0, x - pad);
  const sy = Math.max(0, y - pad);
  const sw = Math.min(originalImg.naturalWidth - sx, w + pad * 2);
  const sh = Math.min(originalImg.naturalHeight - sy, h + pad * 2);

  const tmp = document.createElement('canvas');
  tmp.width = Math.max(12, Math.round(w / 6));
  tmp.height = Math.max(12, Math.round(h / 6));
  const tCtx = tmp.getContext('2d');
  if (!tCtx) return;

  tCtx.filter = 'blur(3px)';
  tCtx.drawImage(originalImg, sx, sy, sw, sh, 0, 0, tmp.width, tmp.height);

  ctx.save();
  const radius = Math.min(w, h) * 0.22;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.clip();
  ctx.filter = 'blur(6px)';
  ctx.drawImage(tmp, 0, 0, tmp.width, tmp.height, x - 4, y - 4, w + 8, h + 8);
  ctx.restore();
}

export function cleanBubbleOnCanvas(
  ctx: CanvasRenderingContext2D,
  originalImg: HTMLImageElement,
  originalImageData: ImageData | null,
  bubble: TextBubble,
  patchImages: Map<string, HTMLImageElement>
): void {
  if (bubble.hidden || bubble.cleanMode === 'none') return;

  const box = bubble.box;

  // Priority: if user has generated an AI Redraw patch & mode allows it, composite it cleanly
  if (bubble.redrawPatch && (bubble.cleanMode === 'ai_redraw' || bubble.cleanMode === 'blur_inpaint' || bubble.cleanMode === 'smart')) {
    const patchImg = patchImages.get(bubble.redrawPatch.dataUrl);
    if (patchImg) {
      const { cropBox, featherPx } = bubble.redrawPatch;
      // Render patch into an offscreen mask clipped ONLY to the bubble region with feathered edges
      const off = document.createElement('canvas');
      off.width = Math.max(1, Math.round(cropBox.w));
      off.height = Math.max(1, Math.round(cropBox.h));
      const oCtx = off.getContext('2d');
      if (oCtx) {
        oCtx.drawImage(patchImg, 0, 0, off.width, off.height);
        oCtx.globalCompositeOperation = 'destination-in';

        const pad = Math.max(4, Math.round(featherPx));
        const mx = box.x - cropBox.x - pad;
        const my = box.y - cropBox.y - pad;
        const mw = box.w + pad * 2;
        const mh = box.h + pad * 2;

        oCtx.filter = `blur(${Math.max(2, Math.round(featherPx * 0.6))}px)`;
        oCtx.fillStyle = '#ffffff';
        oCtx.beginPath();
        oCtx.roundRect(mx, my, mw, mh, Math.min(mw, mh) * 0.2);
        oCtx.fill();

        ctx.drawImage(off, cropBox.x, cropBox.y);
        return;
      }
    }
  }

  const fillColor =
    bubble.cleanColor ||
    (originalImageData
      ? sampleBubbleBackgroundColor(originalImageData, box, bubble.backgroundType)
      : bubble.backgroundType === 'solid_black'
        ? '#111111'
        : '#ffffff');

  const [fr, fg, fb] = hexToRgb(fillColor);
  const isDarkBg = getLuminance(fr, fg, fb) < 120;

  if (bubble.cleanMode === 'rect') {
    ctx.save();
    ctx.fillStyle = fillColor;
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, Math.min(box.w, box.h) * 0.08);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (bubble.cleanMode === 'ellipse') {
    drawFeatheredEllipseFill(ctx, box, fillColor, 0.03);
    return;
  }

  if (bubble.cleanMode === 'blur_inpaint' || bubble.cleanMode === 'ai_redraw') {
    drawBlurInpaintPreview(ctx, originalImg, box);
    return;
  }

  // Default: 'smart' — bounded flood-fill outline preservation for solid bubbles,
  // feathered ellipse fallback if flood leaks, blur preview for complex_art.
  if (bubble.backgroundType === 'complex_art') {
    drawBlurInpaintPreview(ctx, originalImg, box);
    return;
  }

  if (originalImageData) {
    const ok = cleanSolidBubbleFloodFill(ctx, originalImageData, box, fillColor, isDarkBg);
    if (ok) return;
  }

  // Safe fallback: gently feathered ellipse strictly matching box
  drawFeatheredEllipseFill(ctx, box, fillColor, 0.01);
}

/**
 * Apply manual user brush strokes:
 * - 'clean': paint solid color over missed text fragments
 * - 'restore': paint back exact original manga pixels from originalImg
 */
export function applyBrushStrokes(
  ctx: CanvasRenderingContext2D,
  originalImg: HTMLImageElement,
  strokes: BrushStroke[]
): void {
  if (!strokes.length) return;

  for (const stroke of strokes) {
    if (!stroke.points.length) continue;

    if (stroke.tool === 'clean') {
      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;
      ctx.lineWidth = stroke.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (stroke.points.length === 1) {
        const pt = stroke.points[0];
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, stroke.size / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
        }
        ctx.stroke();
      }
      ctx.restore();
      continue;
    }

    // Restore original pixels using stroke mask
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of stroke.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
    const pad = Math.ceil(stroke.size / 2) + 2;
    const x0 = Math.max(0, Math.floor(minX - pad));
    const y0 = Math.max(0, Math.floor(minY - pad));
    const x1 = Math.min(originalImg.naturalWidth, Math.ceil(maxX + pad));
    const y1 = Math.min(originalImg.naturalHeight, Math.ceil(maxY + pad));
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0) continue;

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = w;
    maskCanvas.height = h;
    const mCtx = maskCanvas.getContext('2d');
    if (!mCtx) continue;

    mCtx.strokeStyle = '#ffffff';
    mCtx.fillStyle = '#ffffff';
    mCtx.lineWidth = stroke.size;
    mCtx.lineCap = 'round';
    mCtx.lineJoin = 'round';

    if (stroke.points.length === 1) {
      const pt = stroke.points[0];
      mCtx.beginPath();
      mCtx.arc(pt.x - x0, pt.y - y0, stroke.size / 2, 0, Math.PI * 2);
      mCtx.fill();
    } else {
      mCtx.beginPath();
      mCtx.moveTo(stroke.points[0].x - x0, stroke.points[0].y - y0);
      for (let i = 1; i < stroke.points.length; i++) {
        mCtx.lineTo(stroke.points[i].x - x0, stroke.points[i].y - y0);
      }
      mCtx.stroke();
    }

    mCtx.globalCompositeOperation = 'source-in';
    mCtx.drawImage(originalImg, x0, y0, w, h, 0, 0, w, h);

    ctx.drawImage(maskCanvas, x0, y0);
  }
}
