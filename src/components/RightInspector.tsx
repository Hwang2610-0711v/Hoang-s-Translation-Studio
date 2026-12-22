import React, { useState, useRef, useEffect } from 'react';
import {
  MessageSquareText,
  BookMarked,
  Settings2,
  Sparkles,
  Trash2,
  Copy,
  RefreshCw,
  Loader2,
  Plus,
  Lock,
  Unlock,
  Download,
  Upload,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Bold,
  Italic,
  CaseSensitive,
  Eye,
  EyeOff,
  Eraser,
  KeyRound,
  AlertTriangle,
} from 'lucide-react';
import {
  GEMINI_VISION_MODELS,
  MANGA_FONTS,
  REDRAW_MODELS,
  SOURCE_LANGS,
  STYLE_PRESETS,
  TARGET_LANGS,
  type ApiSettings,
  type BubbleStyle,
  type ChapterMemory,
  type CleanMode,
  type GlossaryEntry,
  type MangaPage,
  type ProviderId,
  type RedrawModelId,
  type StylePresetId,
  type TextBubble,
} from '../types/manga';
import { createId } from '../utils/geometry';
import { fetchAvailableModels } from '../services/aiProvider';

export type InspectorTab = 'bubbles' | 'memory' | 'settings';

interface RightInspectorProps {
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  focusTextTick: number;
  page: MangaPage | null;
  selectedBubble: TextBubble | null;
  memory: ChapterMemory;
  settings: ApiSettings;
  isBusy: boolean;
  onSelectBubble: (id: string) => void;
  onUpdateBubble: (id: string, patch: Partial<TextBubble>) => void;
  onUpdateBubbleStyle: (id: string, stylePatch: Partial<BubbleStyle>) => void;
  onDeleteBubble: (id: string) => void;
  onDuplicateBubble: (id: string) => void;
  onReOcrBubble: (id: string) => void;
  onRedrawBubble: (id: string) => void;
  onClearRedrawPatch: (id: string) => void;
  onUpdateMemory: (updater: (prev: ChapterMemory) => ChapterMemory) => void;
  onUpdateSettings: (patch: Partial<ApiSettings>) => void;
  onClearApiKey: () => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

const CLEAN_MODES: Array<{ id: CleanMode; label: string }> = [
  { id: 'smart', label: 'Tự động giữ viền' },
  { id: 'ellipse', label: 'Hình bầu dục' },
  { id: 'rect', label: 'Hình chữ nhật' },
  { id: 'blur_inpaint', label: 'Làm mờ nền (0đ)' },
  { id: 'ai_redraw', label: 'AI Redraw (Cloud)' },
  { id: 'none', label: 'Không xóa nền' },
];

export const RightInspector: React.FC<RightInspectorProps> = ({
  activeTab,
  onTabChange,
  focusTextTick,
  page,
  selectedBubble,
  memory,
  settings,
  isBusy,
  onSelectBubble,
  onUpdateBubble,
  onUpdateBubbleStyle,
  onDeleteBubble,
  onDuplicateBubble,
  onReOcrBubble,
  onRedrawBubble,
  onClearRedrawPatch,
  onUpdateMemory,
  onUpdateSettings,
  onClearApiKey,
  onNotify,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const glossaryImportRef = useRef<HTMLInputElement>(null);
  const [showKey, setShowKey] = useState(false);
  const [showRedrawKey, setShowRedrawKey] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);

  useEffect(() => {
    if (focusTextTick > 0 && activeTab === 'bubbles' && textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.select();
    }
  }, [focusTextTick, activeTab]);

  const handleFetchModels = async () => {
    setLoadingModels(true);
    try {
      const base =
        settings.provider === 'openai'
          ? 'https://api.openai.com/v1'
          : settings.provider === 'openrouter'
            ? 'https://openrouter.ai/api/v1'
            : settings.baseUrl;
      const list = await fetchAvailableModels(base, settings.apiKey, settings.useProxy);
      setFetchedModels(list);
      onNotify(`Đã tải ${list.length} model khả dụng.`, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể lấy danh sách model.',
        'error'
      );
    } finally {
      setLoadingModels(false);
    }
  };

  const handleAddGlossary = () => {
    const entry: GlossaryEntry = {
      id: createId('gl'),
      sourceTerm: '',
      targetTerm: '',
      pronounRule: '',
      note: '',
      locked: true,
    };
    onUpdateMemory((prev) => ({ ...prev, glossary: [entry, ...prev.glossary] }));
  };

  const handleUpdateGlossary = (id: string, patch: Partial<GlossaryEntry>) => {
    onUpdateMemory((prev) => ({
      ...prev,
      glossary: prev.glossary.map((g) => (g.id === id ? { ...g, ...patch } : g)),
    }));
  };

  const handleDeleteGlossary = (id: string) => {
    onUpdateMemory((prev) => ({
      ...prev,
      glossary: prev.glossary.filter((g) => g.id !== id),
    }));
  };

  const handleExportGlossary = () => {
    const blob = new Blob([JSON.stringify(memory, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'manga_glossary.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportGlossary = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<ChapterMemory>;
      if (!Array.isArray(parsed.glossary)) {
        throw new Error('File JSON không đúng định dạng Glossary.');
      }
      onUpdateMemory((prev) => ({
        ...prev,
        glossary: parsed.glossary!,
        stylePreset: parsed.stylePreset ?? prev.stylePreset,
        customInstructions: parsed.customInstructions ?? prev.customInstructions,
      }));
      onNotify(`Đã nhập ${parsed.glossary.length} mục Glossary.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi đọc file Glossary.', 'error');
    }
  };

  return (
    <aside className="w-80 shrink-0 border-l border-slate-800/90 bg-[#0d1321] flex flex-col min-h-0">
      {/* Tabs */}
      <div className="grid grid-cols-3 border-b border-slate-800/90 p-1.5 gap-1 bg-[#0b101d] shrink-0">
        {[
          { id: 'bubbles' as InspectorTab, label: 'Khung thoại', icon: MessageSquareText },
          { id: 'memory' as InspectorTab, label: 'Xưng hô', icon: BookMarked },
          { id: 'settings' as InspectorTab, label: 'Cài đặt AI', icon: Settings2 },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                active
                  ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/35'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto min-h-0 p-3 space-y-3">
        {/* ================= TAB 1: BUBBLES ================= */}
        {activeTab === 'bubbles' && (
          <>
            {!page ? (
              <div className="text-center py-10 text-xs text-slate-500">
                Chọn hoặc tải một trang truyện để chỉnh sửa khung thoại.
              </div>
            ) : (
              <>
                {/* Ordered Bubble List */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <span>Các khung trên trang ({page.bubbles.length})</span>
                  </div>
                  {page.bubbles.length === 0 ? (
                    <div className="p-3 rounded-xl border border-dashed border-slate-700/80 text-[11px] text-slate-400 text-center">
                      Chưa có khung nào. Bấm <strong className="text-indigo-300">Dịch trang này</strong> hoặc dùng công cụ <strong className="text-emerald-300">Thêm khung (B)</strong>.
                    </div>
                  ) : (
                    <div className="max-h-40 overflow-y-auto space-y-1 pr-0.5">
                      {page.bubbles.map((b) => {
                        const active = selectedBubble?.id === b.id;
                        const isComplex = b.backgroundType === 'complex_art' && !b.redrawPatch;
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => onSelectBubble(b.id)}
                            className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-xs transition flex items-start gap-2 cursor-pointer ${
                              active
                                ? 'bg-indigo-500/15 border-indigo-500/60 text-white'
                                : 'bg-slate-900/50 border-slate-800/80 text-slate-300 hover:bg-slate-800/70'
                            }`}
                          >
                            <span className="shrink-0 w-5 h-5 rounded bg-slate-800 text-[10px] font-bold flex items-center justify-center text-indigo-300">
                              {b.order}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-medium">
                                {b.translatedText || b.originalText || '(Khung trống)'}
                              </p>
                              <div className="flex items-center gap-1.5 mt-0.5 text-[10px]">
                                <span className="text-slate-500 uppercase">{b.kind}</span>
                                {isComplex && (
                                  <span className="text-amber-400 font-semibold">· Nền khó</span>
                                )}
                                {b.redrawPatch && (
                                  <span className="text-emerald-400 font-semibold">· Đã Redraw</span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Selected Bubble Editor */}
                {selectedBubble && (
                  <div className="pt-2 border-t border-slate-800/90 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">
                        Chỉnh sửa khung #{selectedBubble.order}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateBubble(selectedBubble.id, {
                              hidden: !selectedBubble.hidden,
                            })
                          }
                          className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                          title={selectedBubble.hidden ? 'Hiện khung' : 'Ẩn khung'}
                        >
                          {selectedBubble.hidden ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateBubble(selectedBubble.id)}
                          className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                          title="Nhân bản khung"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteBubble(selectedBubble.id)}
                          className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 cursor-pointer"
                          title="Xóa khung"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Texts */}
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold text-slate-400">
                        Chữ gốc (OCR)
                      </label>
                      <input
                        type="text"
                        value={selectedBubble.originalText}
                        onChange={(e) =>
                          onUpdateBubble(selectedBubble.id, { originalText: e.target.value })
                        }
                        className="w-full rounded-lg bg-slate-900 border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                        placeholder="Chữ gốc..."
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-semibold text-slate-300">
                          Bản dịch (hỗ trợ **đậm**, *nghiêng*)
                        </label>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onReOcrBubble(selectedBubble.id)}
                          className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-400 hover:text-indigo-300 disabled:opacity-40 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          OCR &amp; Dịch lại
                        </button>
                      </div>
                      <textarea
                        ref={textareaRef}
                        rows={3}
                        value={selectedBubble.translatedText}
                        onChange={(e) =>
                          onUpdateBubble(selectedBubble.id, {
                            translatedText: e.target.value,
                          })
                        }
                        className="w-full rounded-lg bg-slate-900 border border-indigo-500/40 px-2.5 py-2 text-xs text-white focus:border-indigo-400 focus:outline-none resize-y leading-relaxed"
                        placeholder="Nhập lời thoại đã dịch..."
                      />
                    </div>

                    {/* Clean & Cloud AI Redraw */}
                    <div className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-300">
                          Clean &amp; AI Redraw
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {selectedBubble.backgroundType}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <select
                          value={selectedBubble.cleanMode}
                          onChange={(e) =>
                            onUpdateBubble(selectedBubble.id, {
                              cleanMode: e.target.value as CleanMode,
                            })
                          }
                          className="flex-1 rounded-lg bg-slate-950 border border-slate-700/80 px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                        >
                          {CLEAN_MODES.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="color"
                          value={selectedBubble.cleanColor || '#ffffff'}
                          onChange={(e) =>
                            onUpdateBubble(selectedBubble.id, { cleanColor: e.target.value })
                          }
                          className="w-7 h-7 rounded border border-slate-700 bg-transparent cursor-pointer shrink-0"
                          title="Màu nền Clean"
                        />
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={selectedBubble.redrawLoading || isBusy}
                          onClick={() => onRedrawBubble(selectedBubble.id)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/35 disabled:opacity-45 transition cursor-pointer"
                        >
                          {selectedBubble.redrawLoading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {selectedBubble.redrawPatch
                              ? 'Redraw lại vùng này'
                              : 'AI Redraw vùng này'}
                          </span>
                        </button>
                        {selectedBubble.redrawPatch && (
                          <button
                            type="button"
                            onClick={() => onClearRedrawPatch(selectedBubble.id)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-slate-700 cursor-pointer"
                            title="Xóa patch AI Redraw"
                          >
                            <Eraser className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Typography */}
                    <div className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-2.5">
                      <span className="block text-[11px] font-semibold text-slate-300">
                        Font &amp; Kiểu chữ
                      </span>

                      <select
                        value={selectedBubble.style.fontFamily}
                        onChange={(e) =>
                          onUpdateBubbleStyle(selectedBubble.id, {
                            fontFamily: e.target.value,
                          })
                        }
                        className="w-full rounded-lg bg-slate-950 border border-slate-700/80 px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                      >
                        {MANGA_FONTS.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))}
                      </select>

                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedBubble.style.autoFontSize}
                            onChange={(e) =>
                              onUpdateBubbleStyle(selectedBubble.id, {
                                autoFontSize: e.target.checked,
                              })
                            }
                            className="accent-indigo-500 rounded"
                          />
                          Tự căn cỡ chữ
                        </label>
                        {!selectedBubble.style.autoFontSize && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="range"
                              min={8}
                              max={72}
                              value={selectedBubble.style.fontSize}
                              onChange={(e) =>
                                onUpdateBubbleStyle(selectedBubble.id, {
                                  fontSize: Number(e.target.value),
                                })
                              }
                              className="w-20 accent-indigo-500"
                            />
                            <span className="text-[10px] font-mono text-slate-300 w-7">
                              {selectedBubble.style.fontSize}px
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Format & Align buttons */}
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateBubbleStyle(selectedBubble.id, {
                                bold: !selectedBubble.style.bold,
                              })
                            }
                            className={`p-1.5 rounded-md border text-xs cursor-pointer ${
                              selectedBubble.style.bold
                                ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                                : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white'
                            }`}
                            title="In đậm"
                          >
                            <Bold className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateBubbleStyle(selectedBubble.id, {
                                italic: !selectedBubble.style.italic,
                              })
                            }
                            className={`p-1.5 rounded-md border text-xs cursor-pointer ${
                              selectedBubble.style.italic
                                ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                                : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white'
                            }`}
                            title="In nghiêng"
                          >
                            <Italic className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateBubbleStyle(selectedBubble.id, {
                                uppercase: !selectedBubble.style.uppercase,
                              })
                            }
                            className={`p-1.5 rounded-md border text-xs cursor-pointer ${
                              selectedBubble.style.uppercase
                                ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                                : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white'
                            }`}
                            title="VIẾT HOA"
                          >
                            <CaseSensitive className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          {[
                            { id: 'left' as const, icon: AlignLeft },
                            { id: 'center' as const, icon: AlignCenter },
                            { id: 'right' as const, icon: AlignRight },
                          ].map((al) => {
                            const Icon = al.icon;
                            return (
                              <button
                                key={al.id}
                                type="button"
                                onClick={() =>
                                  onUpdateBubbleStyle(selectedBubble.id, {
                                    align: al.id,
                                  })
                                }
                                className={`p-1.5 rounded-md border cursor-pointer ${
                                  selectedBubble.style.align === al.id
                                    ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                                    : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Colors & Outline */}
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <label className="flex items-center justify-between bg-slate-950 px-2 py-1 rounded-lg border border-slate-800">
                          <span className="text-slate-400">Màu chữ</span>
                          <input
                            type="color"
                            value={selectedBubble.style.color}
                            onChange={(e) =>
                              onUpdateBubbleStyle(selectedBubble.id, {
                                color: e.target.value,
                              })
                            }
                            className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                          />
                        </label>
                        <label className="flex items-center justify-between bg-slate-950 px-2 py-1 rounded-lg border border-slate-800">
                          <span className="text-slate-400">Màu viền</span>
                          <input
                            type="color"
                            value={selectedBubble.style.strokeColor}
                            onChange={(e) =>
                              onUpdateBubbleStyle(selectedBubble.id, {
                                strokeColor: e.target.value,
                              })
                            }
                            className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                          />
                        </label>
                      </div>

                      <div className="space-y-1.5 text-[11px] text-slate-400">
                        <label className="flex items-center justify-between gap-2">
                          <span>Độ dày viền chữ</span>
                          <span className="font-mono text-slate-200">
                            {selectedBubble.style.strokeWidth}px
                          </span>
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={12}
                          step={0.5}
                          value={selectedBubble.style.strokeWidth}
                          onChange={(e) =>
                            onUpdateBubbleStyle(selectedBubble.id, {
                              strokeWidth: Number(e.target.value),
                            })
                          }
                          className="w-full accent-indigo-500 cursor-pointer"
                        />

                        <label className="flex items-center justify-between gap-2">
                          <span>Nền đệm chữ (cho SFX)</span>
                          <span className="font-mono text-slate-200">
                            {Math.round(selectedBubble.style.bgPillOpacity * 100)}%
                          </span>
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={selectedBubble.style.bgPillOpacity}
                          onChange={(e) =>
                            onUpdateBubbleStyle(selectedBubble.id, {
                              bgPillOpacity: Number(e.target.value),
                            })
                          }
                          className="w-full accent-indigo-500 cursor-pointer"
                        />

                        <label className="flex items-center justify-between gap-2">
                          <span>Xoay chữ</span>
                          <span className="font-mono text-slate-200">
                            {selectedBubble.style.rotation}°
                          </span>
                        </label>
                        <input
                          type="range"
                          min={-45}
                          max={45}
                          step={1}
                          value={selectedBubble.style.rotation}
                          onChange={(e) =>
                            onUpdateBubbleStyle(selectedBubble.id, {
                              rotation: Number(e.target.value),
                            })
                          }
                          className="w-full accent-indigo-500 cursor-pointer"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* ================= TAB 2: MEMORY & GLOSSARY ================= */}
        {activeTab === 'memory' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Văn phong dịch
              </label>
              <select
                value={memory.stylePreset}
                onChange={(e) =>
                  onUpdateMemory((prev) => ({
                    ...prev,
                    stylePreset: e.target.value as StylePresetId,
                  }))
                }
                className="w-full rounded-lg bg-slate-900 border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                {Object.entries(STYLE_PRESETS).map(([id, p]) => (
                  <option key={id} value={id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <textarea
                rows={2}
                value={memory.customInstructions}
                onChange={(e) =>
                  onUpdateMemory((prev) => ({
                    ...prev,
                    customInstructions: e.target.value,
                  }))
                }
                placeholder="Ghi chú riêng cho AI (vd: giữ nguyên kính ngữ -kun/-chan, gọi nhân vật chính là 'cậu')..."
                className="w-full rounded-lg bg-slate-900 border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {/* Glossary */}
            <div className="space-y-2 pt-2 border-t border-slate-800/80">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Từ điển &amp; Xưng hô ({memory.glossary.length})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleExportGlossary}
                    className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                    title="Xuất Glossary JSON"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => glossaryImportRef.current?.click()}
                    className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                    title="Nhập Glossary JSON"
                  >
                    <Upload className="w-3.5 h-3.5" />
                  </button>
                  <input
                    ref={glossaryImportRef}
                    type="file"
                    accept="application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleImportGlossary(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleAddGlossary}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-semibold cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Thêm
                  </button>
                </div>
              </div>

              <p className="text-[10px] text-slate-500 leading-relaxed">
                AI tự trích xuất tên nhân vật &amp; xưng hô khi dịch từng trang. Các mục có <strong className="text-amber-300">Khóa</strong> sẽ không bao giờ bị ghi đè.
              </p>

              <div className="space-y-1.5">
                {memory.glossary.length === 0 ? (
                  <div className="p-3 rounded-xl border border-dashed border-slate-700 text-center text-[11px] text-slate-500">
                    Chưa có mục từ điển nào.
                  </div>
                ) : (
                  memory.glossary.map((g) => (
                    <div
                      key={g.id}
                      className="p-2 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1.5"
                    >
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={g.sourceTerm}
                          onChange={(e) =>
                            handleUpdateGlossary(g.id, { sourceTerm: e.target.value })
                          }
                          placeholder="Từ gốc"
                          className="w-1/2 rounded bg-slate-950 border border-slate-700/80 px-1.5 py-1 text-[11px] text-slate-200 focus:border-indigo-500 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={g.targetTerm}
                          onChange={(e) =>
                            handleUpdateGlossary(g.id, { targetTerm: e.target.value })
                          }
                          placeholder="Bản dịch"
                          className="w-1/2 rounded bg-slate-950 border border-slate-700/80 px-1.5 py-1 text-[11px] text-emerald-300 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={g.pronounRule}
                          onChange={(e) =>
                            handleUpdateGlossary(g.id, { pronounRule: e.target.value })
                          }
                          placeholder="Xưng hô (vd: anh / em)"
                          className="flex-1 rounded bg-slate-950 border border-slate-800 px-1.5 py-1 text-[10px] text-slate-300 focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateGlossary(g.id, { locked: !g.locked })
                          }
                          className={`p-1 rounded cursor-pointer ${
                            g.locked
                              ? 'text-amber-300 bg-amber-500/15'
                              : 'text-slate-500 hover:text-slate-300'
                          }`}
                          title={g.locked ? 'Đang khóa (không ghi đè)' : 'Mở khóa'}
                        >
                          {g.locked ? (
                            <Lock className="w-3 h-3" />
                          ) : (
                            <Unlock className="w-3 h-3" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteGlossary(g.id)}
                          className="p-1 rounded text-slate-500 hover:text-rose-400 cursor-pointer"
                          title="Xóa mục"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Rolling Page Summaries */}
            <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Mạch truyện đã nhớ ({memory.pageSummaries.length})
                </span>
                {memory.pageSummaries.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMemory((prev) => ({ ...prev, pageSummaries: [] }))
                    }
                    className="text-[10px] text-rose-400 hover:text-rose-300 cursor-pointer"
                  >
                    Xóa hết
                  </button>
                )}
              </div>
              {memory.pageSummaries.length === 0 ? (
                <p className="text-[10px] text-slate-500">
                  Tóm tắt ngắn của các trang vừa dịch sẽ tự xuất hiện tại đây để trang sau dịch liền mạch.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {memory.pageSummaries.map((s) => (
                    <div
                      key={s.pageId}
                      className="p-2 rounded-lg bg-slate-900/60 border border-slate-800 text-[10px] text-slate-300"
                    >
                      <div className="font-semibold text-indigo-300">{s.pageName}</div>
                      <p className="text-slate-400 mt-0.5 leading-relaxed">{s.summary}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 3: SETTINGS ================= */}
        {activeTab === 'settings' && (
          <div className="space-y-3">
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex gap-2 text-[10px] text-amber-200 leading-relaxed">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
              <div>
                API key được lưu cục bộ ngay trên trình duyệt của bạn (không gửi qua server trung gian). Khuyên dùng chế độ chỉ lưu trong phiên làm việc khi dùng web công khai.
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Nhà cung cấp AI (OCR &amp; Dịch)
              </label>
              <select
                value={settings.provider}
                onChange={(e) => {
                  const provider = e.target.value as ProviderId;
                  const defaultModel =
                    provider === 'google'
                      ? 'gemini-4-hydrogen'
                      : provider === 'openai'
                        ? 'gpt-4.1-mini'
                        : provider === 'openrouter'
                          ? 'google/gemini-2.5-flash'
                          : settings.model;
                  const defaultBase =
                    provider === 'openai'
                      ? 'https://api.openai.com/v1'
                      : provider === 'openrouter'
                        ? 'https://openrouter.ai/api/v1'
                        : settings.baseUrl;
                  onUpdateSettings({ provider, model: defaultModel, baseUrl: defaultBase });
                }}
                className="w-full rounded-lg bg-slate-900 border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              >
                <option value="google">Google Gemini (Khuyên dùng)</option>
                <option value="openai">OpenAI</option>
                <option value="openrouter">OpenRouter</option>
                <option value="openai-compatible">OpenAI-Compatible (Custom URL)</option>
              </select>

              {settings.provider === 'openai-compatible' && (
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">Base URL</label>
                  <input
                    type="url"
                    value={settings.baseUrl}
                    onChange={(e) => onUpdateSettings({ baseUrl: e.target.value })}
                    placeholder="https://api.example.com/v1"
                    className="w-full rounded-lg bg-slate-900 border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              )}

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] text-slate-400 flex items-center gap-1">
                    <KeyRound className="w-3 h-3" /> API Key chính
                  </label>
                  {settings.apiKey && (
                    <button
                      type="button"
                      onClick={onClearApiKey}
                      className="text-[10px] text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      Xóa key
                    </button>
                  )}
                </div>
                <div className="flex gap-1">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={settings.apiKey}
                    onChange={(e) => onUpdateSettings({ apiKey: e.target.value })}
                    placeholder={settings.provider === 'google' ? 'AIza...' : 'sk-...'}
                    className="flex-1 rounded-lg bg-slate-900 border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                  >
                    {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.saveKeyInSessionOnly}
                  onChange={(e) =>
                    onUpdateSettings({ saveKeyInSessionOnly: e.target.checked })
                  }
                  className="accent-indigo-500"
                />
                Chỉ lưu key trong phiên trình duyệt (an toàn hơn)
              </label>

              {/* Model selection */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] text-slate-400">Model OCR &amp; Dịch</label>
                  {settings.provider !== 'google' && (
                    <button
                      type="button"
                      disabled={loadingModels}
                      onClick={handleFetchModels}
                      className="text-[10px] font-semibold text-indigo-400 hover:text-indigo-300 disabled:opacity-40 cursor-pointer"
                    >
                      {loadingModels ? 'Đang tải...' : 'Lấy danh sách'}
                    </button>
                  )}
                </div>

                {settings.provider === 'google' && (
                  <select
                    value={
                      GEMINI_VISION_MODELS.some((m) => m.id === settings.model)
                        ? settings.model
                        : 'custom'
                    }
                    onChange={(e) => {
                      if (e.target.value !== 'custom') {
                        onUpdateSettings({ model: e.target.value });
                      }
                    }}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none mb-1"
                  >
                    {GEMINI_VISION_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                    <option value="custom">Model tùy chỉnh...</option>
                  </select>
                )}

                {fetchedModels.length > 0 && settings.provider !== 'google' && (
                  <select
                    value={settings.model}
                    onChange={(e) => onUpdateSettings({ model: e.target.value })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none mb-1"
                  >
                    {fetchedModels.map((id) => (
                      <option key={id} value={id}>
                        {id}
                      </option>
                    ))}
                  </select>
                )}

                <input
                  type="text"
                  value={settings.model}
                  onChange={(e) => onUpdateSettings({ model: e.target.value })}
                  placeholder="vd: gemini-4-hydrogen"
                  className="w-full rounded-lg bg-slate-900 border border-slate-700/80 px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {settings.provider !== 'google' && (
                <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.useProxy}
                    onChange={(e) => onUpdateSettings({ useProxy: e.target.checked })}
                    className="accent-indigo-500"
                  />
                  Dùng Vercel Proxy (`/api/proxy`) để tránh lỗi CORS
                </label>
              )}
            </div>

            {/* Cloud AI Redraw Config */}
            <div className="pt-2.5 border-t border-slate-800/80 space-y-2">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                Cloud AI Redraw (0% tải máy)
              </span>
              <select
                value={settings.redrawModel}
                onChange={(e) =>
                  onUpdateSettings({ redrawModel: e.target.value as RedrawModelId })
                }
                className="w-full rounded-lg bg-slate-900 border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
              >
                {REDRAW_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-slate-400">
                {REDRAW_MODELS.find((m) => m.id === settings.redrawModel)?.desc}
              </p>

              {settings.provider !== 'google' && (
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">
                    Gemini Key riêng cho Redraw
                  </label>
                  <div className="flex gap-1">
                    <input
                      type={showRedrawKey ? 'text' : 'password'}
                      value={settings.redrawApiKey}
                      onChange={(e) =>
                        onUpdateSettings({ redrawApiKey: e.target.value })
                      }
                      placeholder="AIza..."
                      className="flex-1 rounded-lg bg-slate-900 border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-200 font-mono focus:border-amber-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRedrawKey((v) => !v)}
                      className="px-2 rounded-lg bg-slate-800 text-slate-300 cursor-pointer"
                    >
                      {showRedrawKey ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              <label className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.autoRedrawComplex}
                  onChange={(e) =>
                    onUpdateSettings({ autoRedrawComplex: e.target.checked })
                  }
                  className="accent-amber-500 mt-0.5"
                />
                <span>
                  Tự động gọi AI Redraw cho vùng nền phức tạp khi dịch trang
                  <span className="block text-[10px] text-slate-500">
                    Tắt (mặc định) để tiết kiệm quota — bạn vẫn có thể bấm Redraw thủ công từng vùng khó.
                  </span>
                </span>
              </label>
            </div>

            {/* Translation & Layout defaults */}
            <div className="pt-2.5 border-t border-slate-800/80 space-y-2">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Ngôn ngữ &amp; Bố cục
              </span>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[10px] text-slate-400">Ngôn ngữ gốc</label>
                  <select
                    value={settings.sourceLang}
                    onChange={(e) => onUpdateSettings({ sourceLang: e.target.value })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700/80 px-2 py-1.5 text-xs text-slate-200 focus:outline-none"
                  >
                    {SOURCE_LANGS.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-slate-400">Ngôn ngữ đích</label>
                  <select
                    value={settings.targetLang}
                    onChange={(e) => onUpdateSettings({ targetLang: e.target.value })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700/80 px-2 py-1.5 text-xs text-slate-200 focus:outline-none"
                  >
                    {TARGET_LANGS.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] text-slate-400">Thứ tự đọc</label>
                <select
                  value={settings.readingDirection}
                  onChange={(e) =>
                    onUpdateSettings({
                      readingDirection: e.target.value as 'rtl' | 'ltr',
                    })
                  }
                  className="w-full rounded-lg bg-slate-900 border border-slate-700/80 px-2 py-1.5 text-xs text-slate-200 focus:outline-none"
                >
                  <option value="rtl">Phải → Trái (Manga Nhật)</option>
                  <option value="ltr">Trái → Phải (Manhwa / Manhua / Comic)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] text-slate-400">Font chữ mặc định</label>
                <select
                  value={settings.defaultFont}
                  onChange={(e) => onUpdateSettings({ defaultFont: e.target.value })}
                  className="w-full rounded-lg bg-slate-900 border border-slate-700/80 px-2 py-1.5 text-xs text-slate-200 focus:outline-none"
                >
                  {MANGA_FONTS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.detectOutsideText}
                  onChange={(e) =>
                    onUpdateSettings({ detectOutsideText: e.target.checked })
                  }
                  className="accent-indigo-500"
                />
                Quét cả chữ ngoài bóng thoại (SFX / narration)
              </label>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
