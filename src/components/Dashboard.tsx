import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Home,
  Settings,
  Plus,
  Trash2,
  Play,
  LogOut,
  KeyRound,
  Loader2,
  Calendar,
  BookOpen,
  FileImage,
  Pencil,
  Check,
  X,
  Clock,
  RefreshCw,
} from 'lucide-react';
import {
  MAX_PAGES_PER_TASK,
  MAX_TASKS_PER_USER,
  type AuthUser,
  type DashboardData,
  type SavedTaskSummary,
} from '../types/account';
import { ChangePasswordModal, MaxTasksModal } from './Modals';

interface DashboardProps {
  user: AuthUser;
  data: DashboardData | null;
  loading: boolean;
  onRefresh: () => void;
  onCreateNewTask: () => void;
  onOpenTask: (taskId: string) => void;
  onRenameTask: (taskId: string, title: string) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onLogout: () => void;
  onNotify: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

function getAvatarInitials(username: string): string {
  const cleaned = username.trim();
  if (!cleaned) return 'U';
  return cleaned.slice(0, 2).toUpperCase();
}

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function formatDateOnly(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export const Dashboard: React.FC<DashboardProps> = ({
  user,
  data,
  loading,
  onRefresh,
  onCreateNewTask,
  onOpenTask,
  onRenameTask,
  onDeleteTask,
  onLogout,
  onNotify,
}) => {
  const [activeNav, setActiveNav] = useState<'home' | 'settings'>('home');
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [maxTasksModalOpen, setMaxTasksModalOpen] = useState(false);

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const avatarMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (avatarMenuRef.current && !avatarMenuRef.current.contains(e.target as Node)) {
        setAvatarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const tasks = data?.tasks ?? [];
  const history = data?.history ?? [];
  const stats = data?.stats ?? {
    totalTasksTranslated: 0,
    totalPagesTranslated: 0,
    activeTaskCount: tasks.length,
    maxTasks: MAX_TASKS_PER_USER,
    maxPagesPerTask: MAX_PAGES_PER_TASK,
  };

  const handleDeleteWithConfirm = async (task: SavedTaskSummary) => {
    const ok = window.confirm(
      `Xóa vĩnh viễn tác vụ "${task.title}"? Toàn bộ ảnh và dữ liệu của tác vụ này sẽ bị xóa khỏi Database & Storage để giải phóng dung lượng.`
    );
    if (!ok) return;
    setDeletingId(task.id);
    try {
      await onDeleteTask(task.id);
      onNotify(`Đã xóa vĩnh viễn "${task.title}".`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Xóa tác vụ thất bại.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleModalDelete = async (taskId: string) => {
    setDeletingId(taskId);
    try {
      await onDeleteTask(taskId);
      setMaxTasksModalOpen(false);
      onNotify('Đã xóa tác vụ cũ. Bạn có thể tạo và lưu tác vụ mới!', 'success');
      onCreateNewTask();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Xóa tác vụ thất bại.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleStartRename = (task: SavedTaskSummary) => {
    setRenamingId(task.id);
    setRenameValue(task.title);
  };

  const handleSubmitRename = async (taskId: string) => {
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenamingId(null);
      return;
    }
    try {
      await onRenameTask(taskId, trimmed);
      setRenamingId(null);
      onNotify('Đã đổi tên tác vụ.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Đổi tên thất bại.', 'error');
    }
  };

  const handleCreateClick = () => {
    if (tasks.length >= MAX_TASKS_PER_USER) {
      setMaxTasksModalOpen(true);
      return;
    }
    onCreateNewTask();
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0f19] text-slate-100 overflow-hidden">
      {/* Top Header: Logo top-left, User avatar top-right */}
      <header className="h-12 shrink-0 border-b border-slate-800/90 bg-[#0f1523]/95 px-4 flex items-center justify-between z-30">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/25">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <span className="text-sm font-bold text-white tracking-tight">
            Manga Studio Web
          </span>
        </div>

        <div className="relative" ref={avatarMenuRef}>
          <button
            type="button"
            onClick={() => setAvatarOpen((v) => !v)}
            className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-700/80 transition cursor-pointer"
          >
            <div className="w-7 h-7 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-xs font-bold text-white">
              {getAvatarInitials(user.username)}
            </div>
            <span className="text-xs font-semibold text-slate-200 max-w-32 truncate">
              {user.username}
            </span>
          </button>

          {avatarOpen && (
            <div className="absolute right-0 mt-1.5 w-48 rounded-xl bg-slate-900 border border-slate-700/80 shadow-2xl p-1.5 z-50">
              <div className="px-2.5 py-1.5 border-b border-slate-800 mb-1">
                <p className="text-xs font-semibold text-white truncate">{user.username}</p>
                <p className="text-[10px] text-slate-400">
                  Tham gia {formatDateOnly(user.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAvatarOpen(false);
                  setPasswordModalOpen(true);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
                Đổi mật khẩu
              </button>
              <button
                type="button"
                onClick={() => {
                  setAvatarOpen(false);
                  onLogout();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-rose-300 hover:bg-rose-500/15 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Đăng xuất
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Body: Left sidebar + Main content */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <aside className="w-56 shrink-0 border-r border-slate-800/90 bg-[#0d1321] p-3 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => setActiveNav('home')}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeNav === 'home'
                ? 'bg-indigo-600/20 text-indigo-200 border border-indigo-500/40'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
            }`}
          >
            <Home className="w-4 h-4" />
            <span>Trang chủ</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveNav('settings')}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeNav === 'settings'
                ? 'bg-indigo-600/20 text-indigo-200 border border-indigo-500/40'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
            }`}
          >
            <Settings className="w-4 h-4" />
            <span>Cài đặt</span>
          </button>

          <div className="mt-auto p-3 rounded-xl bg-slate-900/70 border border-slate-800/80 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Slot lưu sảnh</span>
              <span
                className={`font-bold ${
                  tasks.length >= MAX_TASKS_PER_USER ? 'text-amber-400' : 'text-emerald-400'
                }`}
              >
                {tasks.length}/{MAX_TASKS_PER_USER}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all ${
                  tasks.length >= MAX_TASKS_PER_USER ? 'bg-amber-500' : 'bg-indigo-500'
                }`}
                style={{ width: `${Math.min(100, (tasks.length / MAX_TASKS_PER_USER) * 100)}%` }}
              />
            </div>
            <p className="text-[10px] text-slate-500">
              Tối đa {MAX_PAGES_PER_TASK} ảnh / tác vụ
            </p>
          </div>
        </aside>

        <main className="flex-1 overflow-y-auto p-6 bg-[#080c14]">
          {activeNav === 'home' && (
            <div className="max-w-5xl mx-auto space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold text-white">Sảnh tác vụ dịch</h1>
                  <p className="text-xs text-slate-400 mt-1">
                    Lưu tối đa <strong className="text-slate-200">{MAX_TASKS_PER_USER} tác vụ đang dịch dở</strong> (mỗi tác vụ tối đa <strong className="text-slate-200">{MAX_PAGES_PER_TASK} ảnh</strong>).
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onRefresh}
                    disabled={loading}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700/80 disabled:opacity-45 cursor-pointer"
                    title="Làm mới danh sách"
                  >
                    <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateClick}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-900/40 transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Tạo tác vụ mới</span>
                  </button>
                </div>
              </div>

              {loading && !data ? (
                <div className="py-20 flex flex-col items-center gap-3 text-slate-400 text-xs">
                  <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
                  <span>Đang tải danh sách tác vụ...</span>
                </div>
              ) : tasks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-700/80 bg-[#0d1321]/70 p-12 text-center space-y-4">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center">
                    <BookOpen className="w-6 h-6 text-indigo-400" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-sm font-bold text-white">
                      Chưa có tác vụ dịch dở nào
                    </h2>
                    <p className="text-xs text-slate-400">
                      Bấm nút bên dưới để tải ảnh truyện của bạn lên và bắt đầu clean / redraw / dịch.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onCreateNewTask}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Tạo tác vụ dịch mới
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {tasks.map((task) => {
                    const isDeleting = deletingId === task.id;
                    const isRenaming = renamingId === task.id;
                    return (
                      <div
                        key={task.id}
                        className="rounded-2xl border border-slate-800/90 bg-[#0f1626] overflow-hidden flex flex-col hover:border-indigo-500/50 transition shadow-lg"
                      >
                        <div className="relative h-48 bg-slate-900 overflow-hidden">
                          {task.coverUrl ? (
                            <img
                              src={task.coverUrl}
                              alt={task.title}
                              className="w-full h-full object-cover object-top"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-slate-500">
                              <FileImage className="w-8 h-8 opacity-40" />
                              <span className="text-[11px]">Chưa có ảnh bìa</span>
                            </div>
                          )}
                          <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full bg-black/75 backdrop-blur text-[10px] font-semibold text-white">
                            {task.translatedCount}/{task.pageCount} trang đã dịch
                          </span>
                        </div>

                        <div className="p-3.5 flex-1 flex flex-col gap-3">
                          {isRenaming ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={renameValue}
                                onChange={(e) => setRenameValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void handleSubmitRename(task.id);
                                  if (e.key === 'Escape') setRenamingId(null);
                                }}
                                autoFocus
                                className="flex-1 rounded-lg bg-slate-950 border border-indigo-500 px-2 py-1 text-xs text-white focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => void handleSubmitRename(task.id)}
                                className="p-1 rounded bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingId(null)}
                                className="p-1 rounded bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-2">
                              <h3
                                className="text-sm font-bold text-white line-clamp-2"
                                title={task.title}
                              >
                                {task.title}
                              </h3>
                              <button
                                type="button"
                                onClick={() => handleStartRename(task)}
                                className="p-1 rounded text-slate-500 hover:text-slate-200 hover:bg-slate-800 shrink-0 cursor-pointer"
                                title="Đổi tên"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}

                          <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                            <Clock className="w-3 h-3" />
                            <span>Cập nhật: {formatDateTime(task.updatedAt)}</span>
                          </p>

                          <div className="mt-auto flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => onOpenTask(task.id)}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5" />
                              Dịch tiếp
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => void handleDeleteWithConfirm(task)}
                              className="px-2.5 py-2 rounded-xl text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 disabled:opacity-45 transition cursor-pointer"
                              title="Xóa vĩnh viễn khỏi Database"
                            >
                              {isDeleting ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeNav === 'settings' && (
            <div className="max-w-5xl mx-auto space-y-6">
              <div>
                <h1 className="text-xl font-bold text-white">Cài đặt &amp; Lịch sử tài khoản</h1>
                <p className="text-xs text-slate-400 mt-1">
                  Thông tin tài khoản và lịch sử các chương truyện bạn đã dịch.
                </p>
              </div>

              {/* Account Stats Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="p-4 rounded-2xl border border-slate-800 bg-[#0f1626] space-y-1">
                  <span className="text-[11px] font-medium text-slate-400">Tên tài khoản</span>
                  <p className="text-base font-bold text-white truncate">{user.username}</p>
                </div>
                <div className="p-4 rounded-2xl border border-slate-800 bg-[#0f1626] space-y-1">
                  <span className="text-[11px] font-medium text-slate-400 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-indigo-400" />
                    Ngày tạo tài khoản
                  </span>
                  <p className="text-base font-bold text-white">
                    {formatDateOnly(user.createdAt)}
                  </p>
                </div>
                <div className="p-4 rounded-2xl border border-slate-800 bg-[#0f1626] space-y-1">
                  <span className="text-[11px] font-medium text-slate-400">
                    Số truyện / chương đã dịch
                  </span>
                  <p className="text-base font-bold text-indigo-300">
                    {stats.totalTasksTranslated}
                  </p>
                </div>
                <div className="p-4 rounded-2xl border border-slate-800 bg-[#0f1626] space-y-1">
                  <span className="text-[11px] font-medium text-slate-400">
                    Tổng số trang đã dịch
                  </span>
                  <p className="text-base font-bold text-emerald-300">
                    {stats.totalPagesTranslated}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPasswordModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/80 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
                  Đổi mật khẩu
                </button>
              </div>

              {/* Translation History Table */}
              <div className="rounded-2xl border border-slate-800 bg-[#0f1626] overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-white">
                    Lịch sử dịch các chương truyện ({history.length})
                  </h2>
                </div>
                {history.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Chưa có lịch sử dịch chương truyện nào.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-900/70 text-[11px] text-slate-400 uppercase tracking-wider">
                        <tr>
                          <th className="px-4 py-2.5">Tên chương / tác vụ</th>
                          <th className="px-4 py-2.5">Tiến độ</th>
                          <th className="px-4 py-2.5">Ngày tạo</th>
                          <th className="px-4 py-2.5">Ngày dịch gần nhất</th>
                          <th className="px-4 py-2.5">Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80">
                        {history.map((item) => (
                          <tr key={item.id} className="hover:bg-slate-800/30">
                            <td className="px-4 py-2.5 font-medium text-white">
                              {item.title}
                            </td>
                            <td className="px-4 py-2.5 text-slate-300">
                              {item.translatedCount}/{item.pageCount} trang
                            </td>
                            <td className="px-4 py-2.5 text-slate-400">
                              {formatDateTime(item.createdAt)}
                            </td>
                            <td className="px-4 py-2.5 text-slate-300">
                              {formatDateTime(item.lastTranslatedAt)}
                            </td>
                            <td className="px-4 py-2.5">
                              {item.status === 'active' ? (
                                <span className="inline-flex whitespace-nowrap px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                  Đang lưu ở sảnh
                                </span>
                              ) : (
                                <span className="inline-flex whitespace-nowrap px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-400 border border-slate-700">
                                  Đã xóa khỏi sảnh
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      <ChangePasswordModal
        open={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
        onSuccess={(msg) => onNotify(msg, 'success')}
      />

      <MaxTasksModal
        open={maxTasksModalOpen}
        tasks={tasks}
        deletingId={deletingId}
        confirmLabel="Xóa để tạo mới"
        onDeleteTask={(id) => void handleModalDelete(id)}
        onClose={() => setMaxTasksModalOpen(false)}
      />
    </div>
  );
};
