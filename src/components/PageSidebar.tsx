import React, { useRef, useState } from 'react';
import {
  Upload,
  Trash2,
  ArrowUp,
  ArrowDown,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Square,
  FileImage,
} from 'lucide-react';
import type { MangaPage } from '../types/manga';
import { MAX_PAGES_PER_TASK } from '../types/account';

interface PageSidebarProps {
  pages: MangaPage[];
  activePageId: string | null;
  batchProgress: { running: boolean; current: number; total: number; label: string } | null;
  onSelectPage: (id: string) => void;
  onUploadFiles: (files: FileList | File[]) => void;
  onMovePage: (id: string, dir: -1 | 1) => void;
  onDeletePage: (id: string) => void;
  onCancelBatch: () => void;
}

export const PageSidebar: React.FC<PageSidebarProps> = ({
  pages,
  activePageId,
  batchProgress,
  onSelectPage,
  onUploadFiles,
  onMovePage,
  onDeletePage,
  onCancelBatch,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      onUploadFiles(e.dataTransfer.files);
    }
  };

  return (
    <aside className="w-56 shrink-0 border-r border-slate-800/90 bg-[#0d1321] flex flex-col min-h-0">
      {/* Upload Dropzone */}
      <div className="p-2.5 border-b border-slate-800/80">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          className={`rounded-xl border border-dashed p-3 text-center cursor-pointer transition ${
            dragging
              ? 'border-indigo-400 bg-indigo-500/15'
              : 'border-slate-700/80 bg-slate-900/50 hover:border-indigo-500/60 hover:bg-slate-800/60'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                onUploadFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <Upload className="w-5 h-5 mx-auto text-indigo-400 mb-1" />
          <p className="text-xs font-semibold text-slate-200">Tải ảnh / cả chương</p>
          <p className="text-[10px] text-slate-400 mt-0.5">
            PNG, JPG, WebP (tối đa {MAX_PAGES_PER_TASK} ảnh)
          </p>
        </div>
      </div>

      {/* Batch Progress Bar */}
      {batchProgress?.running && (
        <div className="px-3 py-2.5 border-b border-slate-800/80 bg-indigo-950/30 space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-indigo-300 font-medium truncate pr-2">
              {batchProgress.label}
            </span>
            <button
              type="button"
              onClick={onCancelBatch}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 text-[10px] font-semibold cursor-pointer"
            >
              <Square className="w-2.5 h-2.5 fill-current" />
              Dừng
            </button>
          </div>
          <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-300"
              style={{
                width: `${Math.round((batchProgress.current / Math.max(1, batchProgress.total)) * 100)}%`,
              }}
            />
          </div>
          <p className="text-[10px] text-slate-400">
            Hoàn thành {batchProgress.current}/{batchProgress.total} trang
          </p>
        </div>
      )}

      {/* Header count */}
      <div className="px-3 py-2 flex items-center justify-between text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
        <span>Danh sách trang</span>
        <span
          className={`px-1.5 py-0.5 rounded text-[10px] ${
            pages.length >= MAX_PAGES_PER_TASK
              ? 'text-amber-300 bg-amber-500/20'
              : 'text-slate-300 bg-slate-800'
          }`}
        >
          {pages.length}/{MAX_PAGES_PER_TASK}
        </span>
      </div>

      {/* Page List */}
      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1.5 min-h-0">
        {pages.length === 0 ? (
          <div className="py-10 px-3 text-center text-slate-500 space-y-2">
            <FileImage className="w-8 h-8 mx-auto opacity-40" />
            <p className="text-xs">Chưa có trang truyện nào.</p>
            <p className="text-[11px]">
              Hãy tải ảnh truyện từ máy tính của bạn lên để bắt đầu.
            </p>
          </div>
        ) : (
          pages.map((page, index) => {
            const isActive = page.id === activePageId;
            const complexCount = page.bubbles.filter(
              (b) => b.backgroundType === 'complex_art' && !b.redrawPatch
            ).length;

            return (
              <div
                key={page.id}
                onClick={() => onSelectPage(page.id)}
                className={`group flex gap-2 p-1.5 rounded-xl border cursor-pointer transition ${
                  isActive
                    ? 'bg-indigo-500/15 border-indigo-500/60 shadow-sm'
                    : 'bg-slate-900/40 border-transparent hover:bg-slate-800/60 hover:border-slate-700/60'
                }`}
              >
                {/* Thumbnail */}
                <div className="relative w-12 h-16 rounded-md overflow-hidden bg-slate-800 shrink-0">
                  <img
                    src={page.imageUrl}
                    alt={page.name}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                  <span className="absolute top-0.5 left-0.5 px-1 rounded bg-black/75 text-[9px] font-bold text-white">
                    {index + 1}
                  </span>
                </div>

                {/* Meta */}
                <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                  <div>
                    <p
                      className={`text-xs font-medium truncate ${
                        isActive ? 'text-white' : 'text-slate-200'
                      }`}
                      title={page.name}
                    >
                      {page.name}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {page.bubbles.length} khung
                      {complexCount > 0 && (
                        <span className="ml-1 text-amber-400">· {complexCount} khó</span>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-1 mt-1">
                    <span className="inline-flex items-center gap-1 text-[10px]">
                      {page.status === 'analyzing' && (
                        <span className="text-indigo-400 inline-flex items-center gap-1">
                          <Loader2 className="w-3 h-3 animate-spin" /> Đang dịch
                        </span>
                      )}
                      {page.status === 'translated' && (
                        <span className="text-emerald-400 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Xong
                        </span>
                      )}
                      {page.status === 'cleaned' && (
                        <span className="text-sky-400">Đã clean</span>
                      )}
                      {page.status === 'error' && (
                        <span className="text-rose-400 inline-flex items-center gap-1" title={page.error}>
                          <AlertCircle className="w-3 h-3" /> Lỗi
                        </span>
                      )}
                      {page.status === 'idle' && (
                        <span className="text-slate-500">Chờ xử lý</span>
                      )}
                    </span>

                    <div
                      className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => onMovePage(page.id, -1)}
                        className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                        title="Di chuyển lên"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={index === pages.length - 1}
                        onClick={() => onMovePage(page.id, 1)}
                        className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                        title="Di chuyển xuống"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePage(page.id)}
                        className="p-0.5 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 cursor-pointer"
                        title="Xóa trang"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
