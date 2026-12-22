import React, { useState } from 'react';
import { X, Loader2, Trash2, AlertTriangle, KeyRound, Save } from 'lucide-react';
import { MAX_TASKS_PER_USER, type SavedTaskSummary } from '../types/account';
import { changePassword } from '../services/cloudApi';

interface ChangePasswordModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  open,
  onClose,
  onSuccess,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const resetAndClose = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!currentPassword) {
      setError('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }
    if (newPassword.length < 6) {
      setError('Mật khẩu mới phải có ít nhất 6 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setLoading(true);
    try {
      await changePassword(currentPassword, newPassword);
      resetAndClose();
      onSuccess('Đã đổi mật khẩu thành công!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đổi mật khẩu thất bại.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-700/80 bg-[#111827] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <KeyRound className="w-4 h-4 text-indigo-400" />
            <span>Đổi mật khẩu</span>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">Mật khẩu hiện tại</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-xl bg-slate-950 border border-slate-700/80 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">Mật khẩu mới</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Ít nhất 6 ký tự"
              className="w-full rounded-xl bg-slate-950 border border-slate-700/80 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">Xác nhận mật khẩu mới</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-xl bg-slate-950 border border-slate-700/80 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={resetAndClose}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Cập nhật
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface MaxTasksModalProps {
  open: boolean;
  tasks: SavedTaskSummary[];
  deletingId: string | null;
  confirmLabel?: string;
  onDeleteTask: (taskId: string) => void;
  onClose: () => void;
}

export const MaxTasksModal: React.FC<MaxTasksModalProps> = ({
  open,
  tasks,
  deletingId,
  confirmLabel = 'Xóa để giải phóng chỗ',
  onDeleteTask,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-amber-500/40 bg-[#111827] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-amber-950/20">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Đã đạt giới hạn {MAX_TASKS_PER_USER} tác vụ lưu ở sảnh</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-xs text-slate-300 leading-relaxed">
            Mỗi tài khoản chỉ được lưu tối đa <strong className="text-white">{MAX_TASKS_PER_USER} tác vụ dịch dở</strong>.
            Hãy xóa bớt 1 tác vụ bên dưới (dữ liệu và ảnh của tác vụ đó sẽ bị <strong className="text-rose-300">xóa vĩnh viễn khỏi Database &amp; Storage</strong>) để lưu tác vụ mới.
          </p>

          <div className="space-y-2 max-h-72 overflow-y-auto">
            {tasks.map((task) => {
              const isDeleting = deletingId === task.id;
              return (
                <div
                  key={task.id}
                  className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-900/90 border border-slate-800"
                >
                  <div className="w-11 h-14 rounded-lg overflow-hidden bg-slate-800 shrink-0">
                    {task.coverUrl ? (
                      <img
                        src={task.coverUrl}
                        alt={task.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-500">
                        N/A
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-white truncate">{task.title}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {task.translatedCount}/{task.pageCount} trang đã dịch ·{' '}
                      {new Date(task.updatedAt).toLocaleString('vi-VN')}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(deletingId)}
                    onClick={() => onDeleteTask(task.id)}
                    className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/35 disabled:opacity-45 transition cursor-pointer"
                  >
                    {isDeleting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>{confirmLabel}</span>
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface UnsavedLeaveModalProps {
  open: boolean;
  saving: boolean;
  onSaveAndLeave: () => void;
  onLeaveWithoutSaving: () => void;
  onStay: () => void;
}

export const UnsavedLeaveModal: React.FC<UnsavedLeaveModalProps> = ({
  open,
  saving,
  onSaveAndLeave,
  onLeaveWithoutSaving,
  onStay,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-700/80 bg-[#111827] shadow-2xl p-5 space-y-4">
        <div className="space-y-1.5">
          <h3 className="text-sm font-bold text-white">Bạn có thay đổi chưa lưu</h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            Bạn muốn lưu tiến trình chương truyện này về sảnh Dashboard trước khi rời khỏi trình chỉnh sửa không?
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onSaveAndLeave}
            className="w-full py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Lưu &amp; Về sảnh
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onLeaveWithoutSaving}
            className="w-full py-2 rounded-xl text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 cursor-pointer"
          >
            Về sảnh không lưu
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onStay}
            className="w-full py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
          >
            Ở lại chỉnh sửa tiếp
          </button>
        </div>
      </div>
    </div>
  );
};
