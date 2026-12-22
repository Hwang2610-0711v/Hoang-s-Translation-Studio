import {
  MAX_PAGES_PER_TASK,
  type AuthUser,
  type DashboardData,
  type SavedTaskDetail,
  type SavedTaskSummary,
  type SerializedPage,
} from '../types/account';
import type { ChapterMemory, MangaPage } from '../types/manga';
import { loadImageElement } from './aiProvider';

export class CloudApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'CloudApiError';
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new CloudApiError(
      typeof data.error === 'string' ? data.error : `Lỗi HTTP ${res.status}`,
      res.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }
  return data as T;
}

export async function getMe(): Promise<AuthUser | null> {
  const data = await apiFetch<{ user: AuthUser | null }>('/api/auth?action=me', {
    method: 'GET',
  });
  return data.user ?? null;
}

export async function registerAccount(username: string, password: string): Promise<AuthUser> {
  const data = await apiFetch<{ user: AuthUser }>('/api/auth?action=register', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  return data.user;
}

export async function loginAccount(username: string, password: string): Promise<AuthUser> {
  const data = await apiFetch<{ user: AuthUser }>('/api/auth?action=login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  return data.user;
}

export async function logoutAccount(): Promise<void> {
  await apiFetch<{ ok: boolean }>('/api/auth?action=logout', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function changePassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  await apiFetch<{ ok: boolean }>('/api/auth?action=change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function fetchDashboard(): Promise<DashboardData> {
  return apiFetch<DashboardData>('/api/tasks', { method: 'GET' });
}

export async function loadTaskDetail(taskId: string): Promise<SavedTaskDetail> {
  const data = await apiFetch<{ task: SavedTaskDetail }>(
    `/api/tasks?id=${encodeURIComponent(taskId)}`,
    { method: 'GET' }
  );
  return data.task;
}

export async function renameSavedTask(taskId: string, title: string): Promise<SavedTaskSummary> {
  const data = await apiFetch<{ task: SavedTaskSummary }>(
    `/api/tasks?id=${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    }
  );
  return data.task;
}

export async function deleteSavedTask(taskId: string): Promise<void> {
  await apiFetch<{ ok: boolean }>(`/api/tasks?id=${encodeURIComponent(taskId)}`, {
    method: 'DELETE',
  });
}

function isAlreadyUploadedUrl(url: string): boolean {
  return url.startsWith('https://') || url.startsWith('http://') || url.startsWith('/_local_blobs/');
}

async function compressImageToWebpBase64(
  imageUrl: string,
  maxSide = 2200,
  quality = 0.86
): Promise<{ base64: string; contentType: string }> {
  const img = await loadImageElement(imageUrl);
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ Canvas 2D để nén ảnh.');
  ctx.drawImage(img, 0, 0, w, h);

  let dataUrl = canvas.toDataURL('image/webp', quality);
  let contentType = 'image/webp';
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    contentType = 'image/jpeg';
  }
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return { base64, contentType };
}

async function uploadSingleImage(
  sourceUrl: string,
  filename: string
): Promise<string> {
  const { base64, contentType } = await compressImageToWebpBase64(sourceUrl);
  const ext = contentType === 'image/webp' ? '.webp' : '.jpg';
  const finalName = filename.replace(/\.[^.]+$/, '') + ext;

  const data = await apiFetch<{ url: string }>('/api/upload', {
    method: 'POST',
    body: JSON.stringify({ base64, filename: finalName, contentType }),
  });
  return data.url;
}

export interface SaveTaskResult {
  task: SavedTaskSummary;
  uploadedUrlMap: Map<string, string>;
}

/**
 * Incrementally uploads only local blob:/data: images to Vercel Blob (max 3 concurrent)
 * and persists the task JSON in Vercel Neon Postgres.
 */
export async function saveTaskToCloud(params: {
  id: string | null;
  title: string;
  pages: MangaPage[];
  memory: ChapterMemory;
  onProgress?: (done: number, total: number, label: string) => void;
}): Promise<SaveTaskResult> {
  const { id, title, pages, memory, onProgress } = params;

  if (pages.length > MAX_PAGES_PER_TASK) {
    throw new CloudApiError(
      `Mỗi tác vụ chỉ được tải lên tối đa ${MAX_PAGES_PER_TASK} ảnh (hiện tại ${pages.length} ảnh).`,
      400,
      'MAX_PAGES_EXCEEDED'
    );
  }

  // Collect unique local URLs that need uploading
  const pendingUploads: Array<{ localUrl: string; filename: string }> = [];
  const seen = new Set<string>();

  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    if (p.imageUrl && !isAlreadyUploadedUrl(p.imageUrl) && !seen.has(p.imageUrl)) {
      seen.add(p.imageUrl);
      pendingUploads.push({ localUrl: p.imageUrl, filename: p.name || `page_${i + 1}.webp` });
    }
    for (const b of p.bubbles) {
      const patchUrl = b.redrawPatch?.dataUrl;
      if (patchUrl && !isAlreadyUploadedUrl(patchUrl) && !seen.has(patchUrl)) {
        seen.add(patchUrl);
        pendingUploads.push({ localUrl: patchUrl, filename: `patch_${b.id}.webp` });
      }
    }
  }

  const uploadedUrlMap = new Map<string, string>();
  const totalUploads = pendingUploads.length;

  if (totalUploads > 0) {
    let completed = 0;
    let cursor = 0;
    const concurrency = Math.min(3, totalUploads);

    const worker = async () => {
      while (cursor < totalUploads) {
        const currentIdx = cursor++;
        const item = pendingUploads[currentIdx];
        onProgress?.(completed, totalUploads, `Đang tải ảnh lên Cloud (${completed + 1}/${totalUploads})...`);
        const remoteUrl = await uploadSingleImage(item.localUrl, item.filename);
        uploadedUrlMap.set(item.localUrl, remoteUrl);
        completed++;
        onProgress?.(completed, totalUploads, `Đang tải ảnh lên Cloud (${completed}/${totalUploads})...`);
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
  }

  onProgress?.(totalUploads, totalUploads, 'Đang lưu tiến trình vào Database...');

  const serializedPages: SerializedPage[] = pages.map((p) => ({
    id: p.id,
    name: p.name,
    imageUrl: uploadedUrlMap.get(p.imageUrl) ?? p.imageUrl,
    width: p.width,
    height: p.height,
    status: p.status === 'analyzing' ? 'idle' : p.status,
    error: p.error,
    bubbles: p.bubbles.map((b) => ({
      ...b,
      redrawLoading: false,
      redrawPatch: b.redrawPatch
        ? {
            ...b.redrawPatch,
            dataUrl: uploadedUrlMap.get(b.redrawPatch.dataUrl) ?? b.redrawPatch.dataUrl,
          }
        : undefined,
    })),
    brushStrokes: p.brushStrokes,
    summary: p.summary,
  }));

  const data = await apiFetch<{ task: SavedTaskSummary }>('/api/tasks', {
    method: 'POST',
    body: JSON.stringify({
      id: id ?? undefined,
      title,
      pages: serializedPages,
      memory,
    }),
  });

  return { task: data.task, uploadedUrlMap };
}
