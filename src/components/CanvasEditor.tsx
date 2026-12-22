import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  MousePointer2,
  SquarePlus,
  Paintbrush,
  RotateCcw,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Eye,
  EyeOff,
  SplitSquareHorizontal,
  Upload,
  Sparkles,
} from 'lucide-react';
import type {
  BoxRect,
  BrushStroke,
  EditorTool,
  MangaPage,
  TextBubble,
  ViewMode,
} from '../types/manga';
import { MAX_PAGES_PER_TASK } from '../types/account';
import { loadImageElement } from '../services/aiProvider';
import { clampBox, createId } from '../utils/geometry';
import { extractOriginalImageData, renderPageToCanvas } from '../utils/renderPage';

interface CanvasEditorProps {
  page: MangaPage | null;
  viewMode: ViewMode;
  tool: EditorTool;
  brushSize: number;
  brushColor: string;
  showBoxes: boolean;
  selectedBubbleId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onToolChange: (tool: EditorTool) => void;
  onBrushSizeChange: (size: number) => void;
  onBrushColorChange: (color: string) => void;
  onToggleBoxes: () => void;
  onSelectBubble: (id: string | null) => void;
  onUpdateBubbleBox: (id: string, box: BoxRect, commitHistory?: boolean) => void;
  onCreateBox: (box: BoxRect) => void;
  onAddBrushStroke: (stroke: BrushStroke) => void;
  onCommitHistory: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onQuickEditText: (id: string) => void;
  onTriggerUpload: () => void;
}

type HandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const HANDLES: Array<{ dir: HandleDir; style: React.CSSProperties; cursor: string }> = [
  { dir: 'nw', style: { top: -5, left: -5 }, cursor: 'nwse-resize' },
  { dir: 'n', style: { top: -5, left: '50%', transform: 'translateX(-50%)' }, cursor: 'ns-resize' },
  { dir: 'ne', style: { top: -5, right: -5 }, cursor: 'nesw-resize' },
  { dir: 'e', style: { top: '50%', right: -5, transform: 'translateY(-50%)' }, cursor: 'ew-resize' },
  { dir: 'se', style: { bottom: -5, right: -5 }, cursor: 'nwse-resize' },
  { dir: 's', style: { bottom: -5, left: '50%', transform: 'translateX(-50%)' }, cursor: 'ns-resize' },
  { dir: 'sw', style: { bottom: -5, left: -5 }, cursor: 'nesw-resize' },
  { dir: 'w', style: { top: '50%', left: -5, transform: 'translateY(-50%)' }, cursor: 'ew-resize' },
];

export const CanvasEditor: React.FC<CanvasEditorProps> = ({
  page,
  viewMode,
  tool,
  brushSize,
  brushColor,
  showBoxes,
  selectedBubbleId,
  canUndo,
  canRedo,
  onToolChange,
  onBrushSizeChange,
  onBrushColorChange,
  onToggleBoxes,
  onSelectBubble,
  onUpdateBubbleBox,
  onCreateBox,
  onAddBrushStroke,
  onCommitHistory,
  onUndo,
  onRedo,
  onQuickEditText,
  onTriggerUpload,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const mainCanvasRef = useRef<HTMLCanvasElement>(null);
  const origCanvasRef = useRef<HTMLCanvasElement>(null);

  const [zoom, setZoom] = useState(1);
  const [fitScale, setFitScale] = useState(1);
  const [comparePos, setComparePos] = useState(50);
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [cachedImageData, setCachedImageData] = useState<ImageData | null>(null);
  const [patchImages, setPatchImages] = useState<Map<string, HTMLImageElement>>(new Map());

  const [draftBox, setDraftBox] = useState<BoxRect | null>(null);
  const [liveStroke, setLiveStroke] = useState<BrushStroke | null>(null);

  const dragRef = useRef<
    | { type: 'move'; bubbleId: string; startX: number; startY: number; origBox: BoxRect; moved: boolean }
    | { type: 'resize'; bubbleId: string; dir: HandleDir; startX: number; startY: number; origBox: BoxRect; moved: boolean }
    | { type: 'draw'; startX: number; startY: number }
    | { type: 'brush'; stroke: BrushStroke }
    | { type: 'compare' }
    | null
  >(null);

  // Load main page image whenever active page changes
  useEffect(() => {
    let cancelled = false;
    if (!page?.imageUrl) {
      setLoadedImg(null);
      setCachedImageData(null);
      return;
    }
    loadImageElement(page.imageUrl)
      .then((img) => {
        if (cancelled) return;
        setLoadedImg(img);
        setCachedImageData(extractOriginalImageData(img));
      })
      .catch(() => {
        if (!cancelled) setLoadedImg(null);
      });
    return () => {
      cancelled = true;
    };
  }, [page?.imageUrl]);

  // Load any AI redraw patch images for current page
  useEffect(() => {
    if (!page) return;
    const urls = page.bubbles
      .map((b) => b.redrawPatch?.dataUrl)
      .filter((u): u is string => typeof u === 'string' && u.length > 0)
      .filter((u) => !patchImages.has(u));

    if (!urls.length) return;
    let cancelled = false;

    Promise.all(
      urls.map(async (url) => {
        const im = await loadImageElement(url);
        return [url, im] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      setPatchImages((prev) => {
        const next = new Map(prev);
        for (const [k, v] of entries) next.set(k, v);
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [page?.bubbles, patchImages]);

  // Compute fit scale with tighter padding for larger default page view
  const computeFit = useCallback(() => {
    if (!viewportRef.current || !loadedImg) return;
    const vw = Math.max(200, viewportRef.current.clientWidth - 24);
    const vh = Math.max(200, viewportRef.current.clientHeight - 24);
    const s = Math.min(vw / loadedImg.naturalWidth, vh / loadedImg.naturalHeight, 1.8);
    setFitScale(Math.max(0.15, s));
    setZoom(1);
  }, [loadedImg]);

  useEffect(() => {
    computeFit();
    window.addEventListener('resize', computeFit);
    return () => window.removeEventListener('resize', computeFit);
  }, [computeFit]);

  // Render canvases whenever state changes
  useEffect(() => {
    if (!page || !loadedImg || !mainCanvasRef.current) return;

    const effectivePage: MangaPage = liveStroke
      ? { ...page, brushStrokes: [...page.brushStrokes, liveStroke] }
      : page;

    renderPageToCanvas(
      mainCanvasRef.current,
      effectivePage,
      loadedImg,
      {
        showClean: viewMode === 'translated' || viewMode === 'clean' || viewMode === 'compare',
        showText: viewMode === 'translated' || viewMode === 'compare',
        showBoxes: showBoxes && viewMode !== 'compare' && viewMode !== 'original',
        selectedBubbleId: viewMode === 'compare' ? null : selectedBubbleId,
        patchImages,
      },
      cachedImageData
    );

    if (viewMode === 'compare' && origCanvasRef.current) {
      renderPageToCanvas(
        origCanvasRef.current,
        page,
        loadedImg,
        { showClean: false, showText: false, showBoxes: false },
        cachedImageData
      );
    }
  }, [page, loadedImg, cachedImageData, viewMode, showBoxes, selectedBubbleId, patchImages, liveStroke]);

  const effectiveScale = fitScale * zoom;

  const clientToImagePoint = (clientX: number, clientY: number): { x: number; y: number } | null => {
    if (!mainCanvasRef.current || !loadedImg) return null;
    const rect = mainCanvasRef.current.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * loadedImg.naturalWidth;
    const y = ((clientY - rect.top) / rect.height) * loadedImg.naturalHeight;
    return {
      x: Math.max(0, Math.min(loadedImg.naturalWidth, x)),
      y: Math.max(0, Math.min(loadedImg.naturalHeight, y)),
    };
  };

  const findBubbleAt = (x: number, y: number): TextBubble | null => {
    if (!page) return null;
    for (let i = page.bubbles.length - 1; i >= 0; i--) {
      const b = page.bubbles[i];
      if (b.hidden) continue;
      if (x >= b.box.x && x <= b.box.x + b.box.w && y >= b.box.y && y <= b.box.y + b.box.h) {
        return b;
      }
    }
    return null;
  };

  const handleStagePointerDown = (e: React.PointerEvent) => {
    if (!page || !loadedImg || viewMode === 'compare') return;
    if (e.button !== 0) return;

    const pt = clientToImagePoint(e.clientX, e.clientY);
    if (!pt) return;

    if (tool === 'draw_box') {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = { type: 'draw', startX: pt.x, startY: pt.y };
      setDraftBox({ x: pt.x, y: pt.y, w: 0, h: 0 });
      return;
    }

    if (tool === 'brush_clean' || tool === 'brush_restore') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const stroke: BrushStroke = {
        id: createId('st'),
        tool: tool === 'brush_clean' ? 'clean' : 'restore',
        color: brushColor,
        size: brushSize,
        points: [pt],
      };
      dragRef.current = { type: 'brush', stroke };
      setLiveStroke(stroke);
      return;
    }

    // Select / drag bubble
    const hit = findBubbleAt(pt.x, pt.y);
    if (hit) {
      onSelectBubble(hit.id);
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        type: 'move',
        bubbleId: hit.id,
        startX: pt.x,
        startY: pt.y,
        origBox: { ...hit.box },
        moved: false,
      };
    } else {
      onSelectBubble(null);
    }
  };

  const handleHandlePointerDown = (e: React.PointerEvent, bubble: TextBubble, dir: HandleDir) => {
    e.stopPropagation();
    const pt = clientToImagePoint(e.clientX, e.clientY);
    if (!pt) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      type: 'resize',
      bubbleId: bubble.id,
      dir,
      startX: pt.x,
      startY: pt.y,
      origBox: { ...bubble.box },
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || !loadedImg) return;

    if (drag.type === 'compare') {
      if (!mainCanvasRef.current) return;
      const rect = mainCanvasRef.current.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setComparePos(Math.max(0, Math.min(100, pct)));
      return;
    }

    const pt = clientToImagePoint(e.clientX, e.clientY);
    if (!pt) return;

    if (drag.type === 'draw') {
      const x = Math.min(drag.startX, pt.x);
      const y = Math.min(drag.startY, pt.y);
      const w = Math.abs(pt.x - drag.startX);
      const h = Math.abs(pt.y - drag.startY);
      setDraftBox({ x, y, w, h });
      return;
    }

    if (drag.type === 'brush') {
      const last = drag.stroke.points[drag.stroke.points.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 2) {
        drag.stroke = {
          ...drag.stroke,
          points: [...drag.stroke.points, pt],
        };
        setLiveStroke(drag.stroke);
      }
      return;
    }

    if (drag.type === 'move') {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 2) {
        drag.moved = true;
        onCommitHistory();
      }
      if (drag.moved) {
        const nextBox = clampBox(
          {
            ...drag.origBox,
            x: drag.origBox.x + dx,
            y: drag.origBox.y + dy,
          },
          loadedImg.naturalWidth,
          loadedImg.naturalHeight
        );
        onUpdateBubbleBox(drag.bubbleId, nextBox, false);
      }
      return;
    }

    if (drag.type === 'resize') {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 1) {
        drag.moved = true;
        onCommitHistory();
      }
      let { x, y, w, h } = drag.origBox;
      const dir = drag.dir;
      if (dir.includes('e')) w += dx;
      if (dir.includes('s')) h += dy;
      if (dir.includes('w')) {
        const nextW = Math.max(20, w - dx);
        x += w - nextW;
        w = nextW;
      }
      if (dir.includes('n')) {
        const nextH = Math.max(20, h - dy);
        y += h - nextH;
        h = nextH;
      }
      const nextBox = clampBox(
        { x, y, w, h },
        loadedImg.naturalWidth,
        loadedImg.naturalHeight,
        20
      );
      onUpdateBubbleBox(drag.bubbleId, nextBox, false);
    }
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;

    if (drag.type === 'draw' && draftBox && loadedImg) {
      if (draftBox.w >= 20 && draftBox.h >= 20) {
        onCreateBox(clampBox(draftBox, loadedImg.naturalWidth, loadedImg.naturalHeight, 20));
      }
      setDraftBox(null);
    }

    if (drag.type === 'brush') {
      onAddBrushStroke(drag.stroke);
      setLiveStroke(null);
    }
  };

  const selectedBubble = page?.bubbles.find((b) => b.id === selectedBubbleId && !b.hidden) ?? null;

  const displayW = loadedImg ? Math.round(loadedImg.naturalWidth * effectiveScale) : 0;
  const displayH = loadedImg ? Math.round(loadedImg.naturalHeight * effectiveScale) : 0;

  return (
    <main className="flex-1 min-w-0 bg-[#080c14] flex flex-col relative overflow-hidden">
      {/* Main row: Canvas Viewport (left) + Vertical Toolbar (right edge) */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Canvas Viewport (preserves m-auto scroll fix!) */}
        <div
          ref={viewportRef}
          className="flex-1 overflow-auto flex p-3 relative select-none"
          style={{
            backgroundImage:
              'radial-gradient(rgba(148, 163, 184, 0.08) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        >
          {!page ? (
            <div className="m-auto max-w-md text-center space-y-5 p-8 rounded-2xl border border-slate-800/80 bg-[#0e1525]/85 backdrop-blur shadow-2xl">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-indigo-500/20 to-violet-500/20 border border-indigo-500/30 flex items-center justify-center">
                <Sparkles className="w-7 h-7 text-indigo-400" />
              </div>
              <div className="space-y-2">
                <h2 className="text-lg font-bold text-white">
                  Sẵn sàng Clean, Redraw &amp; Dịch truyện
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  100% chạy bằng Cloud API — <strong className="text-slate-200">không tải nặng GPU/CPU máy bạn</strong>.
                  Tải tối đa {MAX_PAGES_PER_TASK} ảnh cho mỗi tác vụ để tự động tách bóng thoại, nhớ mạch xưng hô và chỉnh sửa trực tiếp.
                </p>
              </div>
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={onTriggerUpload}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition shadow-lg shadow-indigo-900/40 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  Tải ảnh truyện lên
                </button>
              </div>
            </div>
          ) : (
            <div
              className="m-auto relative shadow-2xl shadow-black/70 ring-1 ring-slate-700/60 bg-white shrink-0"
              style={{
                width: displayW || undefined,
                height: displayH || undefined,
                cursor:
                  tool === 'draw_box'
                    ? 'crosshair'
                    : tool === 'brush_clean' || tool === 'brush_restore'
                      ? 'cell'
                      : 'default',
              }}
              onPointerDown={handleStagePointerDown}
              onDoubleClick={(e) => {
                const pt = clientToImagePoint(e.clientX, e.clientY);
                if (!pt) return;
                const hit = findBubbleAt(pt.x, pt.y);
                if (hit) {
                  onSelectBubble(hit.id);
                  onQuickEditText(hit.id);
                }
              }}
            >
              {/* Main WYSIWYG Canvas */}
              <canvas
                ref={mainCanvasRef}
                className="block w-full h-full"
              />

              {/* Before / After Compare Overlay */}
              {viewMode === 'compare' && (
                <>
                  <div
                    className="absolute inset-0 overflow-hidden pointer-events-none"
                    style={{ clipPath: `inset(0 ${100 - comparePos}% 0 0)` }}
                  >
                    <canvas ref={origCanvasRef} className="block w-full h-full" />
                    <span className="absolute top-3 left-3 px-2 py-0.5 rounded bg-black/75 text-[11px] font-semibold text-white">
                      Ảnh gốc
                    </span>
                  </div>
                  <span className="absolute top-3 right-3 px-2 py-0.5 rounded bg-indigo-600/90 text-[11px] font-semibold text-white pointer-events-none">
                    Đã dịch
                  </span>
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-indigo-400 shadow-[0_0_12px_rgba(99,102,241,0.9)] cursor-ew-resize z-20"
                    style={{ left: `${comparePos}%` }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                      dragRef.current = { type: 'compare' };
                    }}
                  >
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-indigo-600 border-2 border-white shadow-lg flex items-center justify-center text-white">
                      <SplitSquareHorizontal className="w-4 h-4" />
                    </div>
                  </div>
                </>
              )}

              {/* Selected bubble resize handles */}
              {selectedBubble && viewMode !== 'compare' && viewMode !== 'original' && tool === 'select' && (
                <div
                  className="absolute border-2 border-indigo-400 shadow-[0_0_0_1px_rgba(15,23,42,0.5)] pointer-events-none z-10"
                  style={{
                    left: selectedBubble.box.x * effectiveScale,
                    top: selectedBubble.box.y * effectiveScale,
                    width: selectedBubble.box.w * effectiveScale,
                    height: selectedBubble.box.h * effectiveScale,
                  }}
                >
                  <span className="absolute -top-5 left-0 px-1.5 py-0.2 rounded bg-indigo-600 text-[10px] font-bold text-white whitespace-nowrap">
                    #{selectedBubble.order}
                    {selectedBubble.backgroundType === 'complex_art' && !selectedBubble.redrawPatch && ' · Khó'}
                  </span>
                  {HANDLES.map((h) => (
                    <div
                      key={h.dir}
                      onPointerDown={(e) => handleHandlePointerDown(e, selectedBubble, h.dir)}
                      className="absolute w-2.5 h-2.5 rounded-full bg-white border-2 border-indigo-600 shadow pointer-events-auto"
                      style={{ ...h.style, cursor: h.cursor }}
                    />
                  ))}
                </div>
              )}

              {/* Draft box while drawing */}
              {draftBox && draftBox.w > 2 && draftBox.h > 2 && (
                <div
                  className="absolute border-2 border-dashed border-emerald-400 bg-emerald-400/15 pointer-events-none z-20"
                  style={{
                    left: draftBox.x * effectiveScale,
                    top: draftBox.y * effectiveScale,
                    width: draftBox.w * effectiveScale,
                    height: draftBox.h * effectiveScale,
                  }}
                />
              )}
            </div>
          )}
        </div>

        {/* Floating Brush Settings Popover (shown when Cọ Clean or Khôi phục gốc is active) */}
        {(tool === 'brush_clean' || tool === 'brush_restore') && (
          <div className="absolute top-3 right-14 z-30 w-48 rounded-xl border border-slate-700/90 bg-[#0f1523]/95 backdrop-blur shadow-2xl p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-200">
              <span>{tool === 'brush_clean' ? 'Cọ Clean' : 'Cọ Khôi phục'}</span>
              <span className="font-mono text-indigo-300">{brushSize}px</span>
            </div>
            <input
              type="range"
              min={6}
              max={80}
              value={brushSize}
              onChange={(e) => onBrushSizeChange(Number(e.target.value))}
              className="w-full accent-indigo-500 cursor-pointer"
            />
            {tool === 'brush_clean' && (
              <div className="flex items-center gap-2 pt-0.5">
                <span className="text-[10px] text-slate-400">Màu:</span>
                <button
                  type="button"
                  onClick={() => onBrushColorChange('#ffffff')}
                  className={`w-5 h-5 rounded-full bg-white border ${
                    brushColor.toLowerCase() === '#ffffff'
                      ? 'border-indigo-400 ring-2 ring-indigo-500/40'
                      : 'border-slate-500'
                  } cursor-pointer`}
                  title="Trắng"
                />
                <button
                  type="button"
                  onClick={() => onBrushColorChange('#111111')}
                  className={`w-5 h-5 rounded-full bg-neutral-900 border ${
                    brushColor.toLowerCase() === '#111111'
                      ? 'border-indigo-400 ring-2 ring-indigo-500/40'
                      : 'border-slate-500'
                  } cursor-pointer`}
                  title="Đen"
                />
                <input
                  type="color"
                  value={brushColor}
                  onChange={(e) => onBrushColorChange(e.target.value)}
                  className="w-6 h-6 rounded cursor-pointer bg-transparent border-0"
                  title="Chọn màu tùy chỉnh"
                />
              </div>
            )}
          </div>
        )}

        {/* Vertical Right Editor Toolbar (exact top-to-bottom order from original left-to-right) */}
        <div
          className="w-11 shrink-0 border-l border-slate-800/80 bg-[#0c1220]/95 py-2 flex flex-col items-center gap-1 z-20 overflow-y-auto"
          aria-label="Thanh công cụ chỉnh sửa"
        >
          {/* 1-4: Tools */}
          {[
            { id: 'select' as EditorTool, label: 'Chọn / Kéo', icon: MousePointer2, shortcut: 'V' },
            { id: 'draw_box' as EditorTool, label: 'Thêm khung', icon: SquarePlus, shortcut: 'B' },
            { id: 'brush_clean' as EditorTool, label: 'Cọ Clean', icon: Paintbrush, shortcut: 'C' },
            { id: 'brush_restore' as EditorTool, label: 'Khôi phục gốc', icon: RotateCcw, shortcut: 'R' },
          ].map((t) => {
            const Icon = t.icon;
            const active = tool === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onToolChange(t.id)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition cursor-pointer ${
                  active
                    ? 'bg-indigo-600/90 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/80'
                }`}
                title={`${t.label} (${t.shortcut})`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}

          <div className="w-6 h-px bg-slate-800 my-1 shrink-0" />

          {/* 5-6: Undo / Redo */}
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
            title="Hoàn tác (Ctrl+Z)"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
            title="Làm lại (Ctrl+Y)"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <div className="w-6 h-px bg-slate-800 my-1 shrink-0" />

          {/* 7: Show/Hide bounding boxes */}
          <button
            type="button"
            onClick={onToggleBoxes}
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition cursor-pointer ${
              showBoxes ? 'text-indigo-400 bg-indigo-500/15' : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
            title={showBoxes ? 'Ẩn viền khung thoại' : 'Hiện viền khung thoại'}
          >
            {showBoxes ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          </button>

          <div className="w-6 h-px bg-slate-800 my-1 shrink-0" />

          {/* 8-11: Zoom controls */}
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.3, Number((z - 0.15).toFixed(2))))}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            title="Thu nhỏ"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-[10px] font-mono text-slate-300 leading-tight py-0.5 text-center select-none">
            {Math.round(effectiveScale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.15).toFixed(2))))}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            title="Phóng to"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={computeFit}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            title="Vừa khung hình"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Subtle compact status footer */}
      {page && (
        <div className="h-6 shrink-0 border-t border-slate-800/70 bg-[#0c1220] px-3 flex items-center justify-between gap-3 text-[10px] text-slate-400 whitespace-nowrap overflow-hidden">
          <div className="truncate min-w-0">
            <span className="text-slate-200 font-medium">{page.name}</span>
            <span className="mx-1.5 text-slate-600">·</span>
            <span>{page.width}×{page.height} px</span>
            <span className="mx-1.5 text-slate-600">·</span>
            <span>{page.bubbles.length} khung thoại</span>
          </div>
          <div className="hidden lg:block text-slate-500 shrink-0">
            Mẹo: Nháy đúp vào khung để sửa chữ · Ctrl+Z Hoàn tác · Kéo 8 góc để đổi cỡ khung
          </div>
        </div>
      )}
    </main>
  );
};
