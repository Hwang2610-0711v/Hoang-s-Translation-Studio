import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  Download,
  Settings,
  Wand2,
  Play,
  Layers,
  Loader2,
  ChevronDown,
  FileArchive,
  Image as ImageIcon,
  Eraser,
  ArrowLeft,
  Save,
} from 'lucide-react';
import type { ViewMode } from '../types/manga';

interface TopHeaderProps {
  taskTitle: string;
  onTaskTitleChange: (title: string) => void;
  hasUnsavedChanges: boolean;
  isSaving: boolean;
  onBackToDashboard: () => void;
  onSaveTask: () => void;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  hasActivePage: boolean;
  hasPages: boolean;
  isBusy: boolean;
  hasApiKey: boolean;
  complexCountOnPage: number;
  onTranslateCurrentPage: () => void;
  onTranslateChapter: () => void;
  onRedrawComplexOnPage: () => void;
  onOpenSettingsTab: () => void;
  onExportCurrent: (format: 'png' | 'jpeg', mode: 'translated' | 'clean') => void;
  onExportZip: (format: 'png' | 'jpeg', mode: 'translated' | 'clean') => void;
}

const VIEW_MODES: Array<{ id: ViewMode; label: string }> = [
  { id: 'translated', label: 'Đã dịch' },
  { id: 'clean', label: 'Chỉ Clean' },
  { id: 'original', label: 'Ảnh gốc' },
  { id: 'compare', label: 'So sánh' },
];

export const TopHeader: React.FC<TopHeaderProps> = ({
  taskTitle,
  onTaskTitleChange,
  hasUnsavedChanges,
  isSaving,
  onBackToDashboard,
  onSaveTask,
  viewMode,
  onViewModeChange,
  hasActivePage,
  hasPages,
  isBusy,
  hasApiKey,
  complexCountOnPage,
  onTranslateCurrentPage,
  onTranslateChapter,
  onRedrawComplexOnPage,
  onOpenSettingsTab,
  onExportCurrent,
  onExportZip,
}) => {
  const [exportOpen, setExportOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  return (
    <header className="h-10 shrink-0 border-b border-slate-800/90 bg-[#0f1523]/95 backdrop-blur px-2.5 flex items-center justify-between gap-2 z-30">
      {/* Left: Back to lobby + Brand + Task Title + Save */}
      <div className="flex items-center gap-1.5 min-w-0">
        <button
          type="button"
          onClick={onBackToDashboard}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700/70 whitespace-nowrap shrink-0 cursor-pointer"
          title="Quay về sảnh Dashboard"
        >
          <ArrowLeft className="w-3 h-3" />
          <span className="hidden sm:inline">Sảnh</span>
        </button>

        <div className="w-6 h-6 rounded-md bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shrink-0">
          <Sparkles className="w-3.5 h-3.5 text-white" />
        </div>

        <input
          type="text"
          value={taskTitle}
          onChange={(e) => onTaskTitleChange(e.target.value)}
          placeholder="Tên tác vụ..."
          className="w-28 sm:w-36 lg:w-44 bg-transparent hover:bg-slate-900/70 focus:bg-slate-900 border border-transparent focus:border-indigo-500/60 rounded px-1.5 py-0.5 text-xs font-semibold text-white truncate focus:outline-none"
          title="Nhấp để đổi tên tác vụ"
        />

        <button
          type="button"
          disabled={isSaving || isBusy || !hasPages}
          onClick={onSaveTask}
          className={`relative inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap shrink-0 transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
            hasUnsavedChanges
              ? 'bg-sky-600/25 hover:bg-sky-600/35 text-sky-200 border-sky-500/45'
              : 'bg-slate-800/80 hover:bg-slate-700 text-slate-300 border-slate-700/70'
          }`}
          title="Lưu tiến trình về sảnh Dashboard"
        >
          {isSaving ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Save className="w-3 h-3" />
          )}
          <span className="hidden md:inline">Lưu</span>
          {hasUnsavedChanges && !isSaving && (
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
          )}
        </button>
      </div>

      {/* View Mode Segmented Control */}
      <div className="hidden md:flex items-center bg-slate-900/90 border border-slate-800 rounded-md p-0.5 gap-0.5 shrink-0">
        {VIEW_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onViewModeChange(m.id)}
            className={`px-2 py-0.5 rounded text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
              viewMode === m.id
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Actions (100% preserved) */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onTranslateCurrentPage}
          disabled={!hasActivePage || isBusy}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 disabled:cursor-not-allowed text-white transition whitespace-nowrap cursor-pointer"
          title="Quét, Clean & Dịch trang đang chọn"
        >
          {isBusy ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Wand2 className="w-3 h-3" />
          )}
          <span>Dịch trang này</span>
        </button>

        <button
          type="button"
          onClick={onTranslateChapter}
          disabled={!hasPages || isBusy}
          className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed text-slate-200 border border-slate-700/80 transition whitespace-nowrap cursor-pointer"
          title="Dịch lần lượt cả chương & tự động nhớ Glossary / xưng hô"
        >
          <Play className="w-3 h-3 text-emerald-400" />
          <span className="hidden lg:inline">Dịch cả chương</span>
        </button>

        {complexCountOnPage > 0 && (
          <button
            type="button"
            onClick={onRedrawComplexOnPage}
            disabled={isBusy}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 disabled:opacity-45 transition whitespace-nowrap cursor-pointer"
            title="Chạy AI Redraw đám mây cho các vùng nền phức tạp / SFX trên trang này"
          >
            <Layers className="w-3 h-3" />
            <span className="hidden lg:inline">Redraw vùng khó</span>
            <span className="px-1 rounded-full bg-amber-500/25 text-[10px]">
              {complexCountOnPage}
            </span>
          </button>
        )}

        {/* Export Dropdown */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setExportOpen((v) => !v)}
            disabled={!hasPages}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-emerald-600/90 hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed text-white transition whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span className="hidden sm:inline">Xuất</span>
            <ChevronDown className="w-3 h-3" />
          </button>

          {exportOpen && (
            <div className="absolute right-0 mt-1.5 w-56 rounded-xl bg-slate-900 border border-slate-700/80 shadow-2xl p-1.5 z-50">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Trang hiện tại
              </div>
              <button
                type="button"
                disabled={!hasActivePage}
                onClick={() => {
                  setExportOpen(false);
                  onExportCurrent('png', 'translated');
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 text-indigo-400" />
                Tải trang này (PNG đã dịch)
              </button>
              <button
                type="button"
                disabled={!hasActivePage}
                onClick={() => {
                  setExportOpen(false);
                  onExportCurrent('jpeg', 'translated');
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 text-sky-400" />
                Tải trang này (JPG đã dịch)
              </button>
              <button
                type="button"
                disabled={!hasActivePage}
                onClick={() => {
                  setExportOpen(false);
                  onExportCurrent('png', 'clean');
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5 text-amber-400" />
                Tải bản chỉ Clean (PNG)
              </button>

              <div className="my-1 border-t border-slate-800" />
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Cả chương (ZIP)
              </div>
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExportZip('png', 'translated');
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <FileArchive className="w-3.5 h-3.5 text-emerald-400" />
                Tải ZIP cả chương (PNG dịch)
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExportZip('png', 'clean');
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <FileArchive className="w-3.5 h-3.5 text-amber-400" />
                Tải ZIP cả chương (Chỉ Clean)
              </button>
            </div>
          )}
        </div>

        {/* Settings button with key status dot */}
        <button
          type="button"
          onClick={onOpenSettingsTab}
          className="relative inline-flex items-center justify-center w-7 h-7 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700/80 text-slate-200 transition cursor-pointer"
          title={hasApiKey ? 'Cài đặt AI (Đã gắn API Key)' : 'Cài đặt AI (Chưa có API Key)'}
        >
          <Settings className="w-3.5 h-3.5" />
          <span
            className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full border border-[#0f1523] ${
              hasApiKey ? 'bg-emerald-400' : 'bg-amber-400'
            }`}
          />
        </button>
      </div>
    </header>
  );
};
