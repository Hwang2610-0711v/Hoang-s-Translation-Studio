import { put } from '@vercel/blob';
import {
  getAuthenticatedUser,
  readJsonBody,
  type ApiRequestLike,
  type ApiResponseLike,
} from './_lib/auth.js';

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB safety guard under Vercel 4.5 MB body cap

function getBlobToken(): string | undefined {
  if (process.env.BLOB_READ_WRITE_TOKEN) return process.env.BLOB_READ_WRITE_TOKEN;
  const fallbackKey = Object.keys(process.env).find(
    (k) => k.endsWith('_READ_WRITE_TOKEN') && Boolean(process.env[k])
  );
  return fallbackKey ? process.env[fallbackKey] : undefined;
}

function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 64);
  return cleaned || 'image.webp';
}

export default async function handler(req: ApiRequestLike, res: ApiResponseLike): Promise<void> {
  try {
    if ((req.method || '').toUpperCase() !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const user = await getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Bạn cần đăng nhập để tải ảnh lên Cloud.' });
      return;
    }

    const blobToken = getBlobToken();
    if (!blobToken) {
      res.status(500).json({
        error:
          'Chưa tìm thấy biến môi trường Vercel Blob (BLOB_READ_WRITE_TOKEN). Nếu bạn vừa mới kết nối Blob trong Vercel Storage, hãy vào Deployments → Redeploy bản mới nhất và đảm bảo biến môi trường đã bật cho Production.',
      });
      return;
    }

    const body = await readJsonBody<{
      base64?: string;
      filename?: string;
      contentType?: string;
    }>(req);

    const base64 = typeof body.base64 === 'string' ? body.base64 : '';
    if (!base64) {
      res.status(400).json({ error: 'Thiếu dữ liệu ảnh (base64).' });
      return;
    }

    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
      res.status(400).json({
        error: 'Kích thước ảnh vượt quá giới hạn (tối đa 4 MB mỗi ảnh sau nén).',
      });
      return;
    }

    const contentType =
      typeof body.contentType === 'string' && body.contentType.startsWith('image/')
        ? body.contentType
        : 'image/webp';
    const safeName = sanitizeFilename(typeof body.filename === 'string' ? body.filename : 'page.webp');
    const pathname = `users/${user.id}/${safeName}`;

    const blob = await put(pathname, buffer, {
      access: 'public',
      addRandomSuffix: true,
      contentType,
      token: blobToken,
    });

    res.status(200).json({ url: blob.url });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi tải ảnh lên Cloud.';
    res.status(500).json({ error: message });
  }
}
