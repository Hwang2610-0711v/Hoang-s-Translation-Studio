import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import {
  DEFAULT_API_SETTINGS,
  DEFAULT_CHAPTER_MEMORY,
  createDefaultBubbleStyle,
  type ApiSettings,
  type BoxRect,
  type BrushStroke,
  type BubbleStyle,
  type ChapterMemory,
  type EditorTool,
  type MangaPage,
  type PageSnapshot,
  type TextBubble,
  type ViewMode,
} from './types/manga';
import {
  MAX_PAGES_PER_TASK,
  type AuthUser,
  type DashboardData,
} from './types/account';
import { AuthScreen } from './components/AuthScreen';
import { Dashboard } from './components/Dashboard';
import { MaxTasksModal, UnsavedLeaveModal } from './components/Modals';
import { TopHeader } from './components/TopHeader';
import { PageSidebar } from './components/PageSidebar';
import { CanvasEditor } from './components/CanvasEditor';
import { RightInspector, type InspectorTab } from './components/RightInspector';
import {
  analyzeAndTranslatePage,
  analyzeSingleCrop,
  loadImageElement,
} from './services/aiProvider';
import { redrawBubbleRegion } from './services/redrawService';
import {
  CloudApiError,
  deleteSavedTask,
  fetchDashboard,
  getMe,
  loadTaskDetail,
  logoutAccount,
  renameSavedTask,
  saveTaskToCloud,
} from './services/cloudApi';
import { mergeGlossaryUpdates } from './utils/glossary';
import { naturalSortFiles } from './utils/naturalSort';
import { createId } from './utils/geometry';
import { exportChapterZip, exportSinglePage } from './utils/exporter';

const SETTINGS_STORAGE_KEY = 'manga_studio_settings_v1';
const MEMORY_STORAGE_KEY = 'manga_studio_memory_v1';
const MAX_HISTORY = 30;

function loadStoredSettings(): ApiSettings {
  try {
    const rawSession = sessionStorage.getItem(SETTINGS_STORAGE_KEY);
    const rawLocal = localStorage.getItem(SETTINGS_STORAGE_KEY);
    const parsed = JSON.parse(rawLocal || '{}') as Partial<ApiSettings>;
    const sessionParsed = rawSession ? (JSON.parse(rawSession) as Partial<ApiSettings>) : {};
    return {
      ...DEFAULT_API_SETTINGS,
      ...parsed,
      ...sessionParsed,
    };
  } catch {
    return DEFAULT_API_SETTINGS;
  }
}

function loadStoredMemory(): ChapterMemory {
  try {
    const raw = localStorage.getItem(MEMORY_STORAGE_KEY);
    if (!raw) return DEFAULT_CHAPTER_MEMORY;
    const parsed = JSON.parse(raw) as Partial<ChapterMemory>;
    return {
      ...DEFAULT_CHAPTER_MEMORY,
      ...parsed,
      glossary: Array.isArray(parsed.glossary) ? parsed.glossary : [],
      pageSummaries: Array.isArray(parsed.pageSummaries) ? parsed.pageSummaries : [],
    };
  } catch {
    return DEFAULT_CHAPTER_MEMORY;
  }
}

function snapshotOf(page: MangaPage): PageSnapshot {
  return {
    bubbles: page.bubbles.map((b) => ({ ...b, box: { ...b.box }, style: { ...b.style } })),
    brushStrokes: page.brushStrokes.map((s) => ({ ...s, points: [...s.points] })),
  };
}

function defaultNewTaskTitle(): string {
  const now = new Date();
  return `Tác vụ ${now.toLocaleDateString('vi-VN')} ${now.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

export const App: React.FC = () => {
  // Auth & Navigation
  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [screen, setScreen] = useState<'dashboard' | 'editor'>('dashboard');
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);

  // Current task metadata
  const [currentTaskId, setCurrentTaskId] = useState<string | null>(null);
  const [currentTaskTitle, setCurrentTaskTitle] = useState<string>(defaultNewTaskTitle);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editorMaxTasksModalOpen, setEditorMaxTasksModalOpen] = useState(false);
  const [pendingLeaveAfterSave, setPendingLeaveAfterSave] = useState(false);
  const [unsavedLeaveModalOpen, setUnsavedLeaveModalOpen] = useState(false);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);

  // Editor state
  const [settings, setSettings] = useState<ApiSettings>(loadStoredSettings);
  const [memory, setMemory] = useState<ChapterMemory>(loadStoredMemory);
  const [pages, setPages] = useState<MangaPage[]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [selectedBubbleId, setSelectedBubbleId] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>('translated');
  const [tool, setTool] = useState<EditorTool>('select');
  const [brushSize, setBrushSize] = useState(20);
  const [brushColor, setBrushColor] = useState('#ffffff');
  const [showBoxes, setShowBoxes] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('bubbles');
  const [focusTextTick, setFocusTextTick] = useState(0);

  const [isBusy, setIsBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    running: boolean;
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const cancelBatchRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [toast, setToast] = useState<{
    msg: string;
    type: 'info' | 'success' | 'error';
  } | null>(null);

  const notify = useCallback((msg: string, type: 'info' | 'success' | 'error' = 'info') => {
    setToast({ msg, type });
    setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 4500);
  }, []);

  const refreshDashboard = useCallback(async () => {
    setDashboardLoading(true);
    try {
      const data = await fetchDashboard();
      setDashboardData(data);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể tải sảnh Dashboard.', 'error');
    } finally {
      setDashboardLoading(false);
    }
  }, [notify]);

  // Initial session check
  useEffect(() => {
    let active = true;
    getMe()
      .then((u) => {
        if (!active) return;
        setUser(u);
        if (u) {
          void refreshDashboard();
        }
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshDashboard]);

  // Persist AI settings (respecting sessionStorage-only key option)
  useEffect(() => {
    try {
      if (settings.saveKeyInSessionOnly) {
        const { apiKey, redrawApiKey, ...safeSettings } = settings;
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(safeSettings));
        sessionStorage.setItem(
          SETTINGS_STORAGE_KEY,
          JSON.stringify({ apiKey, redrawApiKey })
        );
      } else {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
        sessionStorage.removeItem(SETTINGS_STORAGE_KEY);
      }
    } catch {
      // Ignore quota errors
    }
  }, [settings]);

  // Persist chapter memory locally as fallback convenience
  useEffect(() => {
    try {
      localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(memory));
    } catch {
      // Ignore quota errors
    }
  }, [memory]);

  const cleanupBlobUrls = useCallback((list: MangaPage[]) => {
    for (const p of list) {
      if (p.imageUrl.startsWith('blob:')) {
        URL.revokeObjectURL(p.imageUrl);
      }
    }
  }, []);

  const handleAuthenticated = async (loggedInUser: AuthUser) => {
    setUser(loggedInUser);
    setScreen('dashboard');
    await refreshDashboard();
    notify(`Chào mừng ${loggedInUser.username}!`, 'success');
  };

  const handleLogout = async () => {
    try {
      await logoutAccount();
    } catch {
      // ignore
    }
    cleanupBlobUrls(pages);
    setUser(null);
    setDashboardData(null);
    setPages([]);
    setActivePageId(null);
    setSelectedBubbleId(null);
    setCurrentTaskId(null);
    setHasUnsavedChanges(false);
    setScreen('dashboard');
  };

  const handleCreateNewTask = () => {
    cleanupBlobUrls(pages);
    setPages([]);
    setActivePageId(null);
    setSelectedBubbleId(null);
    setCurrentTaskId(null);
    setCurrentTaskTitle(defaultNewTaskTitle());
    setMemory(DEFAULT_CHAPTER_MEMORY);
    setHasUnsavedChanges(false);
    setViewMode('translated');
    setInspectorTab('bubbles');
    setScreen('editor');
  };

  const handleOpenTask = async (taskId: string) => {
    setDashboardLoading(true);
    try {
      const detail = await loadTaskDetail(taskId);
      cleanupBlobUrls(pages);
      const restoredPages: MangaPage[] = detail.pages.map((p) => ({
        ...p,
        history: [],
        future: [],
      }));
      setPages(restoredPages);
      setActivePageId(restoredPages[0]?.id ?? null);
      setSelectedBubbleId(null);
      setCurrentTaskId(detail.id);
      setCurrentTaskTitle(detail.title);
      setMemory(detail.memory ?? DEFAULT_CHAPTER_MEMORY);
      setHasUnsavedChanges(false);
      setViewMode('translated');
      setInspectorTab('bubbles');
      setScreen('editor');
      notify(`Đã mở lại "${detail.title}".`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể mở tác vụ.', 'error');
    } finally {
      setDashboardLoading(false);
    }
  };

  const handleRenameTask = async (taskId: string, title: string) => {
    await renameSavedTask(taskId, title);
    if (currentTaskId === taskId) {
      setCurrentTaskTitle(title);
    }
    await refreshDashboard();
  };

  const handleDeleteTask = async (taskId: string) => {
    await deleteSavedTask(taskId);
    if (currentTaskId === taskId) {
      setCurrentTaskId(null);
      setHasUnsavedChanges(true);
    }
    await refreshDashboard();
  };

  const performSaveTask = async (leaveAfter: boolean): Promise<boolean> => {
    if (pages.length === 0) {
      notify('Chưa có ảnh truyện nào để lưu.', 'info');
      return false;
    }
    if (pages.length > MAX_PAGES_PER_TASK) {
      notify(`Mỗi tác vụ chỉ được tải lên tối đa ${MAX_PAGES_PER_TASK} ảnh.`, 'error');
      return false;
    }

    setIsSaving(true);
    setBatchProgress({
      running: true,
      current: 0,
      total: pages.length,
      label: 'Đang chuẩn bị lưu...',
    });

    try {
      const { task, uploadedUrlMap } = await saveTaskToCloud({
        id: currentTaskId,
        title: currentTaskTitle.trim() || defaultNewTaskTitle(),
        pages,
        memory,
        onProgress: (done, total, label) => {
          setBatchProgress({
            running: true,
            current: done,
            total: Math.max(1, total),
            label,
          });
        },
      });

      // Replace local blob:/data: URLs with uploaded remote URLs for fast incremental saves
      if (uploadedUrlMap.size > 0) {
        setPages((prev) =>
          prev.map((p) => {
            const nextImg = uploadedUrlMap.get(p.imageUrl) ?? p.imageUrl;
            if (nextImg !== p.imageUrl && p.imageUrl.startsWith('blob:')) {
              URL.revokeObjectURL(p.imageUrl);
            }
            return {
              ...p,
              imageUrl: nextImg,
              bubbles: p.bubbles.map((b) =>
                b.redrawPatch
                  ? {
                      ...b,
                      redrawPatch: {
                        ...b.redrawPatch,
                        dataUrl:
                          uploadedUrlMap.get(b.redrawPatch.dataUrl) ?? b.redrawPatch.dataUrl,
                      },
                    }
                  : b
              ),
            };
          })
        );
      }

      setCurrentTaskId(task.id);
      setCurrentTaskTitle(task.title);
      setHasUnsavedChanges(false);
      await refreshDashboard();
      notify(`Đã lưu tiến trình "${task.title}"!`, 'success');

      if (leaveAfter) {
        setUnsavedLeaveModalOpen(false);
        setScreen('dashboard');
      }
      return true;
    } catch (err) {
      if (err instanceof CloudApiError && err.code === 'MAX_TASKS_REACHED') {
        await refreshDashboard();
        setPendingLeaveAfterSave(leaveAfter);
        setUnsavedLeaveModalOpen(false);
        setEditorMaxTasksModalOpen(true);
        return false;
      }
      notify(err instanceof Error ? err.message : 'Lưu tiến trình thất bại.', 'error');
      return false;
    } finally {
      setIsSaving(false);
      setBatchProgress(null);
    }
  };

  const handleBackToDashboard = () => {
    if (isBusy || isSaving) {
      notify('Vui lòng đợi tác vụ hiện tại hoàn tất hoặc bấm Dừng trước.', 'info');
      return;
    }
    if (hasUnsavedChanges && pages.length > 0) {
      setUnsavedLeaveModalOpen(true);
      return;
    }
    setScreen('dashboard');
    void refreshDashboard();
  };

  const handleDeleteFromEditorMaxModal = async (taskId: string) => {
    setDeletingTaskId(taskId);
    try {
      await handleDeleteTask(taskId);
      setEditorMaxTasksModalOpen(false);
      notify('Đã xóa tác vụ cũ. Đang lưu tác vụ hiện tại...', 'info');
      await performSaveTask(pendingLeaveAfterSave);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Xóa tác vụ thất bại.', 'error');
    } finally {
      setDeletingTaskId(null);
    }
  };

  const activePage = pages.find((p) => p.id === activePageId) ?? null;
  const selectedBubble =
    activePage?.bubbles.find((b) => b.id === selectedBubbleId) ?? null;

  const updatePage = useCallback(
    (pageId: string, updater: (p: MangaPage) => MangaPage) => {
      setPages((prev) => prev.map((p) => (p.id === pageId ? updater(p) : p)));
    },
    []
  );

  const commitHistoryForActive = useCallback(() => {
    if (!activePageId) return;
    updatePage(activePageId, (p) => ({
      ...p,
      history: [...p.history.slice(-(MAX_HISTORY - 1)), snapshotOf(p)],
      future: [],
    }));
  }, [activePageId, updatePage]);

  const handleUndo = useCallback(() => {
    if (!activePageId) return;
    updatePage(activePageId, (p) => {
      if (!p.history.length) return p;
      const last = p.history[p.history.length - 1];
      return {
        ...p,
        bubbles: last.bubbles,
        brushStrokes: last.brushStrokes,
        history: p.history.slice(0, -1),
        future: [snapshotOf(p), ...p.future.slice(0, MAX_HISTORY - 1)],
      };
    });
    setHasUnsavedChanges(true);
  }, [activePageId, updatePage]);

  const handleRedo = useCallback(() => {
    if (!activePageId) return;
    updatePage(activePageId, (p) => {
      if (!p.future.length) return p;
      const next = p.future[0];
      return {
        ...p,
        bubbles: next.bubbles,
        brushStrokes: next.brushStrokes,
        history: [...p.history.slice(-(MAX_HISTORY - 1)), snapshotOf(p)],
        future: p.future.slice(1),
      };
    });
    setHasUnsavedChanges(true);
  }, [activePageId, updatePage]);

  // Keyboard shortcuts (only inside editor)
  useEffect(() => {
    if (screen !== 'editor') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !isTyping) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !isTyping) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (isTyping) return;

      if (e.key.toLowerCase() === 'v') setTool('select');
      else if (e.key.toLowerCase() === 'b') setTool('draw_box');
      else if (e.key.toLowerCase() === 'c') setTool('brush_clean');
      else if (e.key.toLowerCase() === 'r') setTool('brush_restore');
      else if (e.key === 'Delete' && selectedBubbleId && activePageId) {
        commitHistoryForActive();
        updatePage(activePageId, (p) => ({
          ...p,
          bubbles: p.bubbles
            .filter((b) => b.id !== selectedBubbleId)
            .map((b, i) => ({ ...b, order: i + 1 })),
        }));
        setSelectedBubbleId(null);
        setHasUnsavedChanges(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, handleUndo, handleRedo, selectedBubbleId, activePageId, commitHistoryForActive, updatePage]);

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    const validFiles = naturalSortFiles(
      Array.from(fileList).filter((f) => f.type.startsWith('image/'))
    );
    if (!validFiles.length) {
      notify('Không tìm thấy file ảnh hợp lệ.', 'error');
      return;
    }

    const remaining = MAX_PAGES_PER_TASK - pages.length;
    if (remaining <= 0) {
      notify(
        `Mỗi tác vụ chỉ được tải lên tối đa ${MAX_PAGES_PER_TASK} ảnh (hiện có ${pages.length}/${MAX_PAGES_PER_TASK}).`,
        'error'
      );
      return;
    }

    const filesToAdd =
      validFiles.length > remaining ? validFiles.slice(0, remaining) : validFiles;
    if (validFiles.length > remaining) {
      notify(
        `Chỉ thêm được ${remaining} ảnh để không vượt giới hạn ${MAX_PAGES_PER_TASK} ảnh / tác vụ.`,
        'info'
      );
    }

    const newPages: MangaPage[] = [];
    for (const file of filesToAdd) {
      const url = URL.createObjectURL(file);
      try {
        const img = await loadImageElement(url);
        newPages.push({
          id: createId('page'),
          name: file.name,
          imageUrl: url,
          width: img.naturalWidth,
          height: img.naturalHeight,
          status: 'idle',
          bubbles: [],
          brushStrokes: [],
          history: [],
          future: [],
        });
      } catch {
        URL.revokeObjectURL(url);
      }
    }

    if (!newPages.length) {
      notify('Không thể đọc ảnh đã chọn.', 'error');
      return;
    }

    setPages((prev) => [...prev, ...newPages]);
    if (!activePageId) {
      setActivePageId(newPages[0].id);
    }
    setHasUnsavedChanges(true);
    notify(`Đã tải lên ${newPages.length} trang truyện.`, 'success');
  };

  const handleMovePage = (id: string, dir: -1 | 1) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
    setHasUnsavedChanges(true);
  };

  const handleDeletePage = (id: string) => {
    setPages((prev) => {
      const page = prev.find((p) => p.id === id);
      if (page?.imageUrl.startsWith('blob:')) {
        URL.revokeObjectURL(page.imageUrl);
      }
      const next = prev.filter((p) => p.id !== id);
      if (activePageId === id) {
        setActivePageId(next[0]?.id ?? null);
        setSelectedBubbleId(null);
      }
      return next;
    });
    setHasUnsavedChanges(true);
  };

  const translateSinglePageInternal = async (
    page: MangaPage,
    currentMemory: ChapterMemory
  ): Promise<ChapterMemory> => {
    updatePage(page.id, (p) => ({ ...p, status: 'analyzing', error: undefined }));
    const img = await loadImageElement(page.imageUrl);

    const res = await analyzeAndTranslatePage(img, page.name, settings, currentMemory);
    let bubbles = res.bubbles;

    if (settings.autoRedrawComplex) {
      const complexIndices = bubbles
        .map((b, i) => (b.backgroundType === 'complex_art' ? i : -1))
        .filter((i) => i >= 0);

      for (const idx of complexIndices) {
        try {
          const patch = await redrawBubbleRegion(img, bubbles[idx].box, settings);
          bubbles = bubbles.map((b, i) =>
            i === idx ? { ...b, redrawPatch: patch, cleanMode: 'ai_redraw' } : b
          );
        } catch {
          // Keep blur preview if redraw fails so translation isn't lost
        }
      }
    }

    updatePage(page.id, (p) => ({
      ...p,
      status: 'translated',
      bubbles,
      summary: res.pageSummary,
      history: [...p.history.slice(-(MAX_HISTORY - 1)), snapshotOf(p)],
      future: [],
    }));
    setHasUnsavedChanges(true);

    const nextGlossary = mergeGlossaryUpdates(
      currentMemory.glossary,
      res.glossaryUpdates
    );
    const nextSummaries = res.pageSummary
      ? [
          ...currentMemory.pageSummaries.filter((s) => s.pageId !== page.id),
          { pageId: page.id, pageName: page.name, summary: res.pageSummary },
        ]
      : currentMemory.pageSummaries;

    return {
      ...currentMemory,
      glossary: nextGlossary,
      pageSummaries: nextSummaries,
    };
  };

  const handleTranslateCurrentPage = async () => {
    if (!activePage || isBusy) return;
    if (!settings.apiKey.trim() && settings.provider !== 'openai-compatible') {
      setInspectorTab('settings');
      notify('Vui lòng nhập API key trong tab "Cài đặt AI" trước khi dịch.', 'error');
      return;
    }

    setIsBusy(true);
    try {
      const nextMemory = await translateSinglePageInternal(activePage, memory);
      setMemory(nextMemory);
      setViewMode('translated');
      setInspectorTab('bubbles');
      notify(`Đã dịch xong "${activePage.name}" và cập nhật mạch xưng hô!`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      updatePage(activePage.id, (p) => ({ ...p, status: 'error', error: msg }));
      notify(msg, 'error');
    } finally {
      setIsBusy(false);
    }
  };

  const handleTranslateChapter = async () => {
    if (!pages.length || isBusy) return;
    if (!settings.apiKey.trim() && settings.provider !== 'openai-compatible') {
      setInspectorTab('settings');
      notify('Vui lòng nhập API key trong tab "Cài đặt AI" trước khi dịch.', 'error');
      return;
    }

    const hasAnyTranslated = pages.some((p) => p.status === 'translated');
    const activeIdx = activePageId ? pages.findIndex((p) => p.id === activePageId) : -1;
    const startIndex = hasAnyTranslated && activeIdx >= 0 ? activeIdx : 0;
    const totalToRun = pages.length - startIndex;

    const priorSummaries =
      startIndex > 0
        ? pages
            .slice(0, startIndex)
            .filter((p) => typeof p.summary === 'string' && p.summary.trim().length > 0)
            .map((p) => ({
              pageId: p.id,
              pageName: p.name,
              summary: p.summary!.trim(),
            }))
        : [];

    cancelBatchRef.current = false;
    setIsBusy(true);
    let rollingMemory: ChapterMemory =
      priorSummaries.length > 0
        ? { ...memory, pageSummaries: priorSummaries }
        : memory;
    let successCount = 0;

    setBatchProgress({
      running: true,
      current: 0,
      total: totalToRun,
      label:
        startIndex > 0
          ? `Đang dịch tiếp từ trang ${startIndex + 1}/${pages.length}...`
          : 'Đang dịch cả chương...',
    });

    try {
      for (let i = startIndex; i < pages.length; i++) {
        if (cancelBatchRef.current) {
          notify(
            startIndex > 0
              ? `Đã dừng. Hoàn thành ${successCount}/${totalToRun} trang (từ trang ${startIndex + 1}).`
              : `Đã dừng. Hoàn thành ${successCount}/${totalToRun} trang.`,
            'info'
          );
          break;
        }
        const page = pages[i];
        setActivePageId(page.id);
        setBatchProgress({
          running: true,
          current: i - startIndex,
          total: totalToRun,
          label: `Đang dịch trang ${i + 1}/${pages.length}: ${page.name}`,
        });

        try {
          rollingMemory = await translateSinglePageInternal(page, rollingMemory);
          setMemory(rollingMemory);
          successCount++;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          updatePage(page.id, (p) => ({ ...p, status: 'error', error: msg }));
          notify(`Lỗi tại ${page.name}: ${msg}`, 'error');
        }
      }

      if (!cancelBatchRef.current) {
        notify(
          startIndex > 0
            ? `Hoàn tất dịch tiếp ${successCount}/${totalToRun} trang (từ trang ${startIndex + 1})!`
            : `Hoàn tất dịch ${successCount}/${totalToRun} trang!`,
          'success'
        );
      }
    } finally {
      setIsBusy(false);
      setBatchProgress(null);
    }
  };

  const handleRedrawBubble = async (bubbleId: string) => {
    if (!activePage) return;
    const bubble = activePage.bubbles.find((b) => b.id === bubbleId);
    if (!bubble) return;

    updatePage(activePage.id, (p) => ({
      ...p,
      bubbles: p.bubbles.map((b) =>
        b.id === bubbleId ? { ...b, redrawLoading: true } : b
      ),
    }));

    try {
      const img = await loadImageElement(activePage.imageUrl);
      const patch = await redrawBubbleRegion(img, bubble.box, settings);
      updatePage(activePage.id, (p) => ({
        ...p,
        bubbles: p.bubbles.map((b) =>
          b.id === bubbleId
            ? { ...b, redrawPatch: patch, cleanMode: 'ai_redraw', redrawLoading: false }
            : b
        ),
      }));
      setHasUnsavedChanges(true);
      notify(`Đã AI Redraw xong khung #${bubble.order}!`, 'success');
    } catch (err) {
      updatePage(activePage.id, (p) => ({
        ...p,
        bubbles: p.bubbles.map((b) =>
          b.id === bubbleId ? { ...b, redrawLoading: false } : b
        ),
      }));
      notify(err instanceof Error ? err.message : 'AI Redraw thất bại.', 'error');
    }
  };

  const handleRedrawComplexOnPage = async () => {
    if (!activePage || isBusy) return;
    const targets = activePage.bubbles.filter(
      (b) => b.backgroundType === 'complex_art' && !b.redrawPatch
    );
    if (!targets.length) return;

    setIsBusy(true);
    let done = 0;
    try {
      for (const b of targets) {
        await handleRedrawBubble(b.id);
        done++;
      }
      notify(`Đã xử lý AI Redraw cho ${done} vùng nền phức tạp.`, 'success');
    } finally {
      setIsBusy(false);
    }
  };

  const handleReOcrBubble = async (bubbleId: string) => {
    if (!activePage || isBusy) return;
    const bubble = activePage.bubbles.find((b) => b.id === bubbleId);
    if (!bubble) return;

    setIsBusy(true);
    try {
      const img = await loadImageElement(activePage.imageUrl);
      const res = await analyzeSingleCrop(img, bubble.box, settings, memory);
      commitHistoryForActive();
      updatePage(activePage.id, (p) => ({
        ...p,
        bubbles: p.bubbles.map((b) =>
          b.id === bubbleId
            ? {
                ...b,
                originalText: res.originalText,
                translatedText: res.translatedText,
                kind: res.kind ?? b.kind,
                backgroundType: res.backgroundType ?? b.backgroundType,
              }
            : b
        ),
      }));
      setHasUnsavedChanges(true);
      notify(`Đã OCR & dịch lại khung #${bubble.order}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi OCR khung.', 'error');
    } finally {
      setIsBusy(false);
    }
  };

  const handleUpdateBubble = (id: string, patch: Partial<TextBubble>) => {
    if (!activePageId) return;
    updatePage(activePageId, (p) => ({
      ...p,
      bubbles: p.bubbles.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    }));
    setHasUnsavedChanges(true);
  };

  const handleUpdateBubbleStyle = (id: string, stylePatch: Partial<BubbleStyle>) => {
    if (!activePageId) return;
    updatePage(activePageId, (p) => ({
      ...p,
      bubbles: p.bubbles.map((b) =>
        b.id === id ? { ...b, style: { ...b.style, ...stylePatch } } : b
      ),
    }));
    setHasUnsavedChanges(true);
  };

  const handleUpdateBubbleBox = (id: string, box: BoxRect) => {
    if (!activePageId) return;
    updatePage(activePageId, (p) => ({
      ...p,
      bubbles: p.bubbles.map((b) => (b.id === id ? { ...b, box } : b)),
    }));
    setHasUnsavedChanges(true);
  };

  const handleCreateBox = async (box: BoxRect) => {
    if (!activePageId || !activePage) return;
    commitHistoryForActive();
    const newBubble: TextBubble = {
      id: createId('b'),
      order: activePage.bubbles.length + 1,
      box,
      kind: 'speech',
      backgroundType: 'solid_white',
      cleanMode: 'smart',
      originalText: '',
      translatedText: 'Lời thoại mới',
      style: createDefaultBubbleStyle('speech', 'solid_white', settings.defaultFont),
    };
    updatePage(activePageId, (p) => ({
      ...p,
      bubbles: [...p.bubbles, newBubble],
    }));
    setSelectedBubbleId(newBubble.id);
    setTool('select');
    setInspectorTab('bubbles');
    setHasUnsavedChanges(true);

    if (settings.apiKey.trim()) {
      try {
        const img = await loadImageElement(activePage.imageUrl);
        const res = await analyzeSingleCrop(img, box, settings, memory);
        updatePage(activePageId, (p) => ({
          ...p,
          bubbles: p.bubbles.map((b) =>
            b.id === newBubble.id
              ? {
                  ...b,
                  originalText: res.originalText,
                  translatedText: res.translatedText,
                  kind: res.kind ?? b.kind,
                  backgroundType: res.backgroundType ?? b.backgroundType,
                  cleanMode:
                    res.backgroundType === 'complex_art' ? 'blur_inpaint' : 'smart',
                }
              : b
          ),
        }));
      } catch {
        // Silent fallback: user can edit manually
      }
    }
  };

  const handleDeleteBubble = (id: string) => {
    if (!activePageId) return;
    commitHistoryForActive();
    updatePage(activePageId, (p) => ({
      ...p,
      bubbles: p.bubbles
        .filter((b) => b.id !== id)
        .map((b, i) => ({ ...b, order: i + 1 })),
    }));
    if (selectedBubbleId === id) setSelectedBubbleId(null);
    setHasUnsavedChanges(true);
  };

  const handleDuplicateBubble = (id: string) => {
    if (!activePageId || !activePage) return;
    const orig = activePage.bubbles.find((b) => b.id === id);
    if (!orig) return;
    commitHistoryForActive();
    const copy: TextBubble = {
      ...orig,
      id: createId('b'),
      order: activePage.bubbles.length + 1,
      box: {
        ...orig.box,
        x: Math.min(activePage.width - orig.box.w, orig.box.x + 18),
        y: Math.min(activePage.height - orig.box.h, orig.box.y + 18),
      },
      style: { ...orig.style },
      redrawPatch: undefined,
    };
    updatePage(activePageId, (p) => ({ ...p, bubbles: [...p.bubbles, copy] }));
    setSelectedBubbleId(copy.id);
    setHasUnsavedChanges(true);
  };

  const handleAddBrushStroke = (stroke: BrushStroke) => {
    if (!activePageId) return;
    commitHistoryForActive();
    updatePage(activePageId, (p) => ({
      ...p,
      brushStrokes: [...p.brushStrokes, stroke],
    }));
    setHasUnsavedChanges(true);
  };

  const handleExportCurrent = async (
    format: 'png' | 'jpeg',
    mode: 'translated' | 'clean'
  ) => {
    if (!activePage) return;
    try {
      await exportSinglePage(activePage, format, mode);
      notify(`Đã xuất ảnh ${activePage.name}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi xuất ảnh.', 'error');
    }
  };

  const handleExportZip = async (
    format: 'png' | 'jpeg',
    mode: 'translated' | 'clean'
  ) => {
    if (!pages.length) return;
    setBatchProgress({
      running: true,
      current: 0,
      total: pages.length,
      label: 'Đang nén file ZIP...',
    });
    try {
      await exportChapterZip(pages, format, mode, (done, total) => {
        setBatchProgress({
          running: true,
          current: done,
          total,
          label: `Đang xuất ZIP: ${done}/${total}`,
        });
      });
      notify(`Đã tải về ZIP (${pages.length} trang)!`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi nén ZIP.', 'error');
    } finally {
      setBatchProgress(null);
    }
  };

  // Loading session
  if (authLoading) {
    return (
      <div className="h-screen w-screen bg-[#0b0f19] text-slate-300 flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-7 h-7 animate-spin text-indigo-400" />
        <p className="text-xs">Đang kiểm tra phiên đăng nhập...</p>
      </div>
    );
  }

  // Not logged in -> AuthScreen
  if (!user) {
    return <AuthScreen onAuthenticated={(u) => void handleAuthenticated(u)} />;
  }

  // Logged in -> Dashboard Lobby
  if (screen === 'dashboard') {
    return (
      <>
        <Dashboard
          user={user}
          data={dashboardData}
          loading={dashboardLoading}
          onRefresh={() => void refreshDashboard()}
          onCreateNewTask={handleCreateNewTask}
          onOpenTask={(id) => void handleOpenTask(id)}
          onRenameTask={handleRenameTask}
          onDeleteTask={handleDeleteTask}
          onLogout={() => void handleLogout()}
          onNotify={notify}
        />
        {toast && (
          <div
            className={`fixed bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 rounded-xl text-xs font-medium shadow-2xl border z-50 transition ${
              toast.type === 'error'
                ? 'bg-rose-950/95 border-rose-500/50 text-rose-100'
                : toast.type === 'success'
                  ? 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100'
                  : 'bg-slate-900/95 border-slate-700 text-slate-100'
            }`}
          >
            {toast.msg}
          </div>
        )}
      </>
    );
  }

  const complexCountOnPage =
    activePage?.bubbles.filter(
      (b) => b.backgroundType === 'complex_art' && !b.redrawPatch
    ).length ?? 0;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0f19] text-slate-100 overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleUploadFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <TopHeader
        taskTitle={currentTaskTitle}
        onTaskTitleChange={(title) => {
          setCurrentTaskTitle(title);
          setHasUnsavedChanges(true);
        }}
        hasUnsavedChanges={hasUnsavedChanges}
        isSaving={isSaving}
        onBackToDashboard={handleBackToDashboard}
        onSaveTask={() => void performSaveTask(false)}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        hasActivePage={Boolean(activePage)}
        hasPages={pages.length > 0}
        isBusy={isBusy}
        hasApiKey={Boolean(settings.apiKey.trim())}
        complexCountOnPage={complexCountOnPage}
        onTranslateCurrentPage={handleTranslateCurrentPage}
        onTranslateChapter={handleTranslateChapter}
        onRedrawComplexOnPage={handleRedrawComplexOnPage}
        onOpenSettingsTab={() => setInspectorTab('settings')}
        onExportCurrent={handleExportCurrent}
        onExportZip={handleExportZip}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <PageSidebar
          pages={pages}
          activePageId={activePageId}
          batchProgress={batchProgress}
          onSelectPage={(id) => {
            setActivePageId(id);
            setSelectedBubbleId(null);
          }}
          onUploadFiles={handleUploadFiles}
          onMovePage={handleMovePage}
          onDeletePage={handleDeletePage}
          onCancelBatch={() => {
            cancelBatchRef.current = true;
          }}
        />

        <CanvasEditor
          page={activePage}
          viewMode={viewMode}
          tool={tool}
          brushSize={brushSize}
          brushColor={brushColor}
          showBoxes={showBoxes}
          selectedBubbleId={selectedBubbleId}
          canUndo={Boolean(activePage?.history.length)}
          canRedo={Boolean(activePage?.future.length)}
          onToolChange={setTool}
          onBrushSizeChange={setBrushSize}
          onBrushColorChange={setBrushColor}
          onToggleBoxes={() => setShowBoxes((v) => !v)}
          onSelectBubble={(id) => {
            setSelectedBubbleId(id);
            if (id) setInspectorTab('bubbles');
          }}
          onUpdateBubbleBox={handleUpdateBubbleBox}
          onCreateBox={handleCreateBox}
          onAddBrushStroke={handleAddBrushStroke}
          onCommitHistory={commitHistoryForActive}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onQuickEditText={() => {
            setInspectorTab('bubbles');
            setFocusTextTick((n) => n + 1);
          }}
          onTriggerUpload={() => fileInputRef.current?.click()}
        />

        <RightInspector
          activeTab={inspectorTab}
          onTabChange={setInspectorTab}
          focusTextTick={focusTextTick}
          page={activePage}
          selectedBubble={selectedBubble}
          memory={memory}
          settings={settings}
          isBusy={isBusy}
          onSelectBubble={setSelectedBubbleId}
          onUpdateBubble={handleUpdateBubble}
          onUpdateBubbleStyle={handleUpdateBubbleStyle}
          onDeleteBubble={handleDeleteBubble}
          onDuplicateBubble={handleDuplicateBubble}
          onReOcrBubble={handleReOcrBubble}
          onRedrawBubble={handleRedrawBubble}
          onClearRedrawPatch={(id) => {
            handleUpdateBubble(id, { redrawPatch: undefined, cleanMode: 'blur_inpaint' });
            notify('Đã xóa patch AI Redraw.', 'info');
          }}
          onUpdateMemory={(updater) => {
            setMemory(updater);
            setHasUnsavedChanges(true);
          }}
          onUpdateSettings={(patch) =>
            setSettings((prev) => ({ ...prev, ...patch }))
          }
          onClearApiKey={() => {
            setSettings((prev) => ({ ...prev, apiKey: '', redrawApiKey: '' }));
            sessionStorage.removeItem(SETTINGS_STORAGE_KEY);
            notify('Đã xóa API key khỏi trình duyệt.', 'info');
          }}
          onNotify={notify}
        />
      </div>

      <UnsavedLeaveModal
        open={unsavedLeaveModalOpen}
        saving={isSaving}
        onSaveAndLeave={() => void performSaveTask(true)}
        onLeaveWithoutSaving={() => {
          setUnsavedLeaveModalOpen(false);
          setHasUnsavedChanges(false);
          setScreen('dashboard');
          void refreshDashboard();
        }}
        onStay={() => setUnsavedLeaveModalOpen(false)}
      />

      <MaxTasksModal
        open={editorMaxTasksModalOpen}
        tasks={dashboardData?.tasks ?? []}
        deletingId={deletingTaskId}
        confirmLabel="Xóa & Lưu tác vụ mới"
        onDeleteTask={(id) => void handleDeleteFromEditorMaxModal(id)}
        onClose={() => setEditorMaxTasksModalOpen(false)}
      />

      {toast && (
        <div
          className={`fixed bottom-8 left-1/2 -translate-x-1/2 px-4 py-2 rounded-xl text-xs font-medium shadow-2xl border z-50 transition ${
            toast.type === 'error'
              ? 'bg-rose-950/95 border-rose-500/50 text-rose-100'
              : toast.type === 'success'
                ? 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100'
                : 'bg-slate-900/95 border-slate-700 text-slate-100'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
};

export default App;
