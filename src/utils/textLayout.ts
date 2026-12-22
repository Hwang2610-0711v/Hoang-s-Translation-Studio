import type { TextBubble } from '../types/manga';

export interface StyledToken {
  text: string;
  bold: boolean;
  italic: boolean;
  isSpace?: boolean;
}

export interface WrappedLine {
  tokens: StyledToken[];
  width: number;
}

const MARKDOWN_PATTERN = /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*]+\*)/g;

/**
 * Parse inline markdown emphasis markers (**bold**, *italic*, ***bold-italic***)
 * into styled word tokens while preserving explicit line breaks.
 */
export function parseStyledParagraphs(
  text: string,
  baseBold = false,
  baseItalic = false,
  uppercase = false
): StyledToken[][] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized.split('\n');
  return paragraphs.map((para) => {
    const tokens: StyledToken[] = [];
    const parts = para.split(MARKDOWN_PATTERN);

    for (const part of parts) {
      if (!part) continue;
      let chunk = part;
      let bold = baseBold;
      let italic = baseItalic;

      if (part.startsWith('***') && part.endsWith('***') && part.length > 6) {
        chunk = part.slice(3, -3);
        bold = true;
        italic = true;
      } else if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        chunk = part.slice(2, -2);
        bold = true;
      } else if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
        chunk = part.slice(1, -1);
        italic = true;
      }

      if (uppercase) chunk = chunk.toUpperCase();

      const words = chunk.split(/\s+/).filter(Boolean);
      for (const word of words) {
        tokens.push({ text: word, bold, italic });
      }
    }

    return tokens;
  });
}

/**
 * Dynamic Programming balanced line breaking (Knuth-Plass-inspired).
 * Minimizes squared slack across lines so speech bubbles look balanced
 * instead of leaving lonely 1-word orphan tails.
 */
export function wrapTokensBalanced(
  tokens: StyledToken[],
  maxLineWidth: number,
  measureWord: (token: StyledToken) => number,
  spaceWidth: number
): WrappedLine[] {
  const n = tokens.length;
  if (n === 0) return [];
  if (maxLineWidth <= 0) {
    return [{ tokens, width: tokens.reduce((s, t) => s + measureWord(t), 0) }];
  }

  const widths = tokens.map((t) => measureWord(t));

  // Precompute prefix sums for O(1) line width queries
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    prefix[i + 1] = prefix[i] + widths[i];
  }

  const lineWidthOf = (i: number, j: number): number => {
    // Inclusive i..j
    return prefix[j + 1] - prefix[i] + (j - i) * spaceWidth;
  };

  const dp = new Float64Array(n + 1).fill(Infinity);
  const nextBreak = new Int32Array(n + 1).fill(n);
  dp[n] = 0;

  for (let i = n - 1; i >= 0; i--) {
    for (let j = i; j < n; j++) {
      const w = lineWidthOf(i, j);
      // Allow a single oversized word to occupy its own line so DP always succeeds
      if (j > i && w > maxLineWidth) break;

      const slack = Math.max(0, maxLineWidth - w);
      // Balance every line evenly (slightly gentler penalty on final line, still discouraging tiny orphans)
      const isLastLine = j === n - 1;
      const orphanPenalty = isLastLine && i === j && i > 0 ? (maxLineWidth * 0.4) ** 2 : 0;
      const cost = (isLastLine ? slack * slack * 0.45 : slack * slack) + orphanPenalty;

      if (cost + dp[j + 1] < dp[i]) {
        dp[i] = cost + dp[j + 1];
        nextBreak[i] = j + 1;
      }
    }
  }

  const lines: WrappedLine[] = [];
  let i = 0;
  while (i < n) {
    const j = nextBreak[i];
    const lineTokens = tokens.slice(i, j);
    const width = lineWidthOf(i, j - 1);
    lines.push({ tokens: lineTokens, width });
    i = j;
  }

  return lines;
}

/**
 * Convenience string-based balanced wrapper (great for tests and pure calculations).
 */
export function wrapTextBalanced(
  text: string,
  maxLineWidth: number,
  measureText: (str: string) => number
): string[] {
  const paragraphs = parseStyledParagraphs(text);
  const spaceW = measureText(' ');
  const out: string[] = [];

  for (const paraTokens of paragraphs) {
    const lines = wrapTokensBalanced(
      paraTokens,
      maxLineWidth,
      (t) => measureText(t.text),
      spaceW
    );
    for (const line of lines) {
      out.push(line.tokens.map((t) => t.text).join(' '));
    }
  }

  return out;
}

function makeCanvasFont(
  family: string,
  size: number,
  bold: boolean,
  italic: boolean
): string {
  const weight = bold ? '700' : '400';
  const style = italic ? 'italic' : 'normal';
  return `${style} ${weight} ${size}px "${family}", "Be Vietnam Pro", "Roboto Local", sans-serif`;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(num)) return `rgba(255,255,255,${alpha})`;
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
}

/**
 * Compute optimal font size + balanced wrapped lines for a bubble.
 */
function layoutBubbleText(
  ctx: CanvasRenderingContext2D,
  bubble: TextBubble
): { fontSize: number; lines: WrappedLine[]; lineHeightPx: number } {
  const { style, box, kind } = bubble;
  const innerW = Math.max(20, box.w - style.padding * 2);
  const innerH = Math.max(20, box.h - style.padding * 2);
  const isOval = kind === 'speech' || kind === 'thought' || kind === 'whisper';
  const usableW = isOval ? innerW * 0.88 : innerW;

  const paragraphs = parseStyledParagraphs(
    bubble.translatedText,
    style.bold,
    style.italic,
    style.uppercase
  );

  const trySize = (size: number) => {
    const measureWord = (t: StyledToken) => {
      ctx.font = makeCanvasFont(style.fontFamily, size, t.bold, t.italic);
      return ctx.measureText(t.text).width;
    };
    ctx.font = makeCanvasFont(style.fontFamily, size, style.bold, style.italic);
    const spaceW = ctx.measureText(' ').width;

    const allLines: WrappedLine[] = [];
    for (const paraTokens of paragraphs) {
      const wrapped = wrapTokensBalanced(paraTokens, usableW, measureWord, spaceW);
      allLines.push(...wrapped);
    }

    const lineHeightPx = size * style.lineHeight;
    const totalH = allLines.length * lineHeightPx;
    const maxW = allLines.reduce((m, l) => Math.max(m, l.width), 0);
    const fits = totalH <= innerH * 0.96 && maxW <= usableW * 1.04;
    return { fontSize: size, lines: allLines, lineHeightPx, fits };
  };

  if (!style.autoFontSize) {
    const res = trySize(Math.max(8, style.fontSize));
    return { fontSize: res.fontSize, lines: res.lines, lineHeightPx: res.lineHeightPx };
  }

  let lo = Math.max(8, style.minFontSize);
  let hi = Math.max(lo, style.maxFontSize);
  let best = trySize(lo);

  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const attempt = trySize(mid);
    if (attempt.fits) {
      best = attempt;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return { fontSize: best.fontSize, lines: best.lines, lineHeightPx: best.lineHeightPx };
}

export function renderBubbleTextOnCanvas(
  ctx: CanvasRenderingContext2D,
  bubble: TextBubble
): void {
  if (bubble.hidden || !bubble.translatedText.trim()) return;

  const { box, style } = bubble;
  const { fontSize, lines, lineHeightPx } = layoutBubbleText(ctx, bubble);
  if (!lines.length) return;

  const totalH = lines.length * lineHeightPx;
  const maxW = lines.reduce((m, l) => Math.max(m, l.width), 0);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;

  ctx.save();
  ctx.translate(cx, cy);
  if (style.rotation !== 0) {
    ctx.rotate((style.rotation * Math.PI) / 180);
  }

  // Optional soft backdrop pill (great for SFX or captions over complex art)
  if (style.bgPillOpacity > 0) {
    const pillPadX = Math.max(6, fontSize * 0.4);
    const pillPadY = Math.max(4, fontSize * 0.25);
    ctx.fillStyle = hexToRgba(style.bgPillColor, style.bgPillOpacity);
    ctx.beginPath();
    ctx.roundRect(
      -maxW / 2 - pillPadX,
      -totalH / 2 - pillPadY,
      maxW + pillPadX * 2,
      totalH + pillPadY * 2,
      Math.min(18, fontSize * 0.6)
    );
    ctx.fill();
  }

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const startY = -totalH / 2 + lineHeightPx / 2;
  const boxInnerLeft = -box.w / 2 + style.padding;
  const boxInnerRight = box.w / 2 - style.padding;

  lines.forEach((line, lineIdx) => {
    const y = startY + lineIdx * lineHeightPx;
    let cursorX = -line.width / 2;
    if (style.align === 'left') cursorX = boxInnerLeft;
    else if (style.align === 'right') cursorX = boxInnerRight - line.width;

    ctx.font = makeCanvasFont(style.fontFamily, fontSize, style.bold, style.italic);
    const spaceW = ctx.measureText(' ').width;

    line.tokens.forEach((token, tokenIdx) => {
      ctx.font = makeCanvasFont(style.fontFamily, fontSize, token.bold, token.italic);
      if (style.strokeWidth > 0) {
        ctx.strokeStyle = style.strokeColor;
        ctx.lineWidth = style.strokeWidth;
        ctx.strokeText(token.text, cursorX, y);
      }
      ctx.fillStyle = style.color;
      ctx.fillText(token.text, cursorX, y);

      cursorX += ctx.measureText(token.text).width;
      if (tokenIdx < line.tokens.length - 1) {
        cursorX += spaceW;
      }
    });
  });

  ctx.restore();
}
