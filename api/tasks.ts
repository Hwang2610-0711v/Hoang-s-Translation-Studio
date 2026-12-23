import crypto from 'node:crypto';
import { del } from '@vercel/blob';
import {
  getAuthenticatedUser,
  getQueryParam,
  readJsonBody,
  type ApiRequestLike,
  type ApiResponseLike,
} from './_lib/auth.js';
import { ensureSchema, getSql } from './_lib/db.js';

export const MAX_TASKS_PER_USER = 3;
export const MAX_PAGES_PER_TASK = 200;

interface StoredPageLike {
  imageUrl?: string;
  status?: string;
  bubbles?: Array<{
    redrawPatch?: {
      dataUrl?: string;
    };
  }>;
}

function collectBlobUrls(pages: StoredPageLike[]): string[] {
  const urls = new Set<string>();
  for (const page of pages) {
    if (typeof page.imageUrl === 'string' && page.imageUrl.startsWith('https://')) {
      urls.add(page.imageUrl);
    }
    if (Array.isArray(page.bubbles)) {
      for (const b of page.bubbles) {
        const patchUrl = b?.redrawPatch?.dataUrl;
        if (typeof patchUrl === 'string' && patchUrl.startsWith('https://')) {
          urls.add(patchUrl);
        }
      }
    }
  }
  return Array.from(urls);
}

function parseBlobUrls(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((u): u is string => typeof u === 'string');
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((u): u is string => typeof u === 'string')
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toIso(v: string | Date): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

function getBlobToken(): string | undefined {
  if (process.env.BLOB_READ_WRITE_TOKEN) return process.env.BLOB_READ_WRITE_TOKEN;
  const fallbackKey = Object.keys(process.env).find(
    (k) => k.endsWith('_READ_WRITE_TOKEN') && Boolean(process.env[k])
  );
  return fallbackKey ? process.env[fallbackKey] : undefined;
}

async function safeDeleteBlobs(urls: string[]): Promise<void> {
  const token = getBlobToken();
  if (!urls.length || !token) return;
  try {
    await del(urls, { token });
  } catch {
    // Best effort cleanup
  }
}

export default async function handler(req: ApiRequestLike, res: ApiResponseLike): Promise<void> {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Bạn cần đăng nhập để truy cập tác vụ.' });
      return;
    }

    await ensureSchema();
    const sql = getSql();
    const method = (req.method || 'GET').toUpperCase();
    const idParam = getQueryParam(req, 'id');

    // GET single task or Dashboard overview
    if (method === 'GET') {
      if (idParam) {
        const rows = (await sql`
          SELECT id, title, cover_url, page_count, translated_count, data_json, created_at, updated_at
          FROM translation_tasks
          WHERE id = ${idParam} AND user_id = ${user.id}
          LIMIT 1
        `) as Array<{
          id: string;
          title: string;
          cover_url: string | null;
          page_count: number;
          translated_count: number;
          data_json: Record<string, unknown>;
          created_at: string | Date;
          updated_at: string | Date;
        }>;

        if (!rows.length) {
          res.status(404).json({ error: 'Không tìm thấy tác vụ này.' });
          return;
        }
        const row = rows[0];
        const payload =
          typeof row.data_json === 'string'
            ? (JSON.parse(row.data_json) as Record<string, unknown>)
            : row.data_json;

        res.status(200).json({
          task: {
            id: row.id,
            title: row.title,
            coverUrl: row.cover_url,
            pageCount: row.page_count,
            translatedCount: row.translated_count,
            createdAt: toIso(row.created_at),
            updatedAt: toIso(row.updated_at),
            pages: Array.isArray(payload?.pages) ? payload.pages : [],
            memory: payload?.memory ?? null,
          },
        });
        return;
      }

      const taskRows = (await sql`
        SELECT id, title, cover_url, page_count, translated_count, created_at, updated_at
        FROM translation_tasks
        WHERE user_id = ${user.id}
        ORDER BY updated_at DESC
      `) as Array<{
        id: string;
        title: string;
        cover_url: string | null;
        page_count: number;
        translated_count: number;
        created_at: string | Date;
        updated_at: string | Date;
      }>;

      const historyRows = (await sql`
        SELECT id, task_id, title, page_count, translated_count, status, created_at, last_translated_at
        FROM translation_history
        WHERE user_id = ${user.id}
        ORDER BY last_translated_at DESC
        LIMIT 100
      `) as Array<{
        id: string;
        task_id: string | null;
        title: string;
        page_count: number;
        translated_count: number;
        status: string;
        created_at: string | Date;
        last_translated_at: string | Date;
      }>;

      const totalPagesTranslatedRows = (await sql`
        SELECT COALESCE(SUM(translated_count), 0)::int AS total_pages,
               COUNT(*)::int AS total_tasks
        FROM translation_history
        WHERE user_id = ${user.id}
      `) as Array<{ total_pages: number; total_tasks: number }>;

      res.status(200).json({
        tasks: taskRows.map((r) => ({
          id: r.id,
          title: r.title,
          coverUrl: r.cover_url,
          pageCount: r.page_count,
          translatedCount: r.translated_count,
          createdAt: toIso(r.created_at),
          updatedAt: toIso(r.updated_at),
        })),
        history: historyRows.map((h) => ({
          id: h.id,
          taskId: h.task_id,
          title: h.title,
          pageCount: h.page_count,
          translatedCount: h.translated_count,
          status: h.status === 'deleted' ? 'deleted' : 'active',
          createdAt: toIso(h.created_at),
          lastTranslatedAt: toIso(h.last_translated_at),
        })),
        stats: {
          totalTasksTranslated: Number(totalPagesTranslatedRows[0]?.total_tasks ?? 0),
          totalPagesTranslated: Number(totalPagesTranslatedRows[0]?.total_pages ?? 0),
          activeTaskCount: taskRows.length,
          maxTasks: MAX_TASKS_PER_USER,
          maxPagesPerTask: MAX_PAGES_PER_TASK,
        },
      });
      return;
    }

    // POST create or update saved task
    if (method === 'POST') {
      const body = await readJsonBody<{
        id?: string;
        title?: string;
        pages?: StoredPageLike[];
        memory?: unknown;
      }>(req);

      const pages = Array.isArray(body.pages) ? body.pages : [];
      if (pages.length > MAX_PAGES_PER_TASK) {
        res.status(400).json({
          error: `Mỗi tác vụ chỉ được tải lên tối đa ${MAX_PAGES_PER_TASK} ảnh (hiện tại ${pages.length} ảnh).`,
        });
        return;
      }

      const title =
        (typeof body.title === 'string' && body.title.trim()) ||
        `Chương truyện ${new Date().toLocaleDateString('vi-VN')}`;
      const cleanTitle = title.slice(0, 120);
      const pageCount = pages.length;
      const translatedCount = pages.filter((p) => p?.status === 'translated').length;
      const coverUrl =
        typeof pages[0]?.imageUrl === 'string' && pages[0].imageUrl.startsWith('https://')
          ? pages[0].imageUrl
          : null;
      const blobUrls = collectBlobUrls(pages);
      const dataJson = JSON.stringify({ pages, memory: body.memory ?? null });
      const blobUrlsJson = JSON.stringify(blobUrls);

      const existingId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : null;

      if (existingId) {
        const existingRows = (await sql`
          SELECT id, blob_urls
          FROM translation_tasks
          WHERE id = ${existingId} AND user_id = ${user.id}
          LIMIT 1
        `) as Array<{ id: string; blob_urls: unknown }>;

        if (existingRows.length > 0) {
          const oldUrls = parseBlobUrls(existingRows[0].blob_urls);
          const nextSet = new Set(blobUrls);
          const orphaned = oldUrls.filter((u) => !nextSet.has(u));

          const updated = (await sql`
            UPDATE translation_tasks
            SET title = ${cleanTitle},
                cover_url = ${coverUrl},
                page_count = ${pageCount},
                translated_count = ${translatedCount},
                data_json = ${dataJson}::jsonb,
                blob_urls = ${blobUrlsJson}::jsonb,
                updated_at = NOW()
            WHERE id = ${existingId} AND user_id = ${user.id}
            RETURNING id, title, cover_url, page_count, translated_count, created_at, updated_at
          `) as Array<{
            id: string;
            title: string;
            cover_url: string | null;
            page_count: number;
            translated_count: number;
            created_at: string | Date;
            updated_at: string | Date;
          }>;

          const updatedHist = (await sql`
            UPDATE translation_history
            SET title = ${cleanTitle},
                page_count = ${pageCount},
                translated_count = ${translatedCount},
                status = 'active',
                last_translated_at = NOW()
            WHERE task_id = ${existingId} AND user_id = ${user.id}
            RETURNING id
          `) as Array<{ id: string }>;

          if (!updatedHist.length) {
            const histId = `h_${crypto.randomUUID().replace(/-/g, '')}`;
            await sql`
              INSERT INTO translation_history (id, user_id, task_id, title, page_count, translated_count, status)
              VALUES (${histId}, ${user.id}, ${existingId}, ${cleanTitle}, ${pageCount}, ${translatedCount}, 'active')
            `;
          }

          await safeDeleteBlobs(orphaned);

          const row = updated[0];
          res.status(200).json({
            task: {
              id: row.id,
              title: row.title,
              coverUrl: row.cover_url,
              pageCount: row.page_count,
              translatedCount: row.translated_count,
              createdAt: toIso(row.created_at),
              updatedAt: toIso(row.updated_at),
            },
          });
          return;
        }
      }

      // Creating a brand-new task: enforce hard max 3 limit
      const countRows = (await sql`
        SELECT COUNT(*)::int AS cnt FROM translation_tasks WHERE user_id = ${user.id}
      `) as Array<{ cnt: number }>;

      if (Number(countRows[0]?.cnt ?? 0) >= MAX_TASKS_PER_USER) {
        res.status(409).json({
          code: 'MAX_TASKS_REACHED',
          error: `Mỗi tài khoản chỉ được lưu tối đa ${MAX_TASKS_PER_USER} tác vụ dịch dở. Hãy xóa bớt 1 tác vụ cũ trước khi lưu mới.`,
        });
        return;
      }

      const newId = `t_${crypto.randomUUID().replace(/-/g, '')}`;
      const inserted = (await sql`
        INSERT INTO translation_tasks (id, user_id, title, cover_url, page_count, translated_count, data_json, blob_urls)
        VALUES (${newId}, ${user.id}, ${cleanTitle}, ${coverUrl}, ${pageCount}, ${translatedCount}, ${dataJson}::jsonb, ${blobUrlsJson}::jsonb)
        RETURNING id, title, cover_url, page_count, translated_count, created_at, updated_at
      `) as Array<{
        id: string;
        title: string;
        cover_url: string | null;
        page_count: number;
        translated_count: number;
        created_at: string | Date;
        updated_at: string | Date;
      }>;

      const histId = `h_${crypto.randomUUID().replace(/-/g, '')}`;
      await sql`
        INSERT INTO translation_history (id, user_id, task_id, title, page_count, translated_count, status)
        VALUES (${histId}, ${user.id}, ${newId}, ${cleanTitle}, ${pageCount}, ${translatedCount}, 'active')
      `;

      const row = inserted[0];
      res.status(201).json({
        task: {
          id: row.id,
          title: row.title,
          coverUrl: row.cover_url,
          pageCount: row.page_count,
          translatedCount: row.translated_count,
          createdAt: toIso(row.created_at),
          updatedAt: toIso(row.updated_at),
        },
      });
      return;
    }

    // PATCH rename task
    if (method === 'PATCH') {
      if (!idParam) {
        res.status(400).json({ error: 'Thiếu mã tác vụ.' });
        return;
      }
      const body = await readJsonBody<{ title?: string }>(req);
      const title = (typeof body.title === 'string' ? body.title.trim() : '').slice(0, 120);
      if (!title) {
        res.status(400).json({ error: 'Tên tác vụ không được để trống.' });
        return;
      }

      const updated = (await sql`
        UPDATE translation_tasks
        SET title = ${title}, updated_at = NOW()
        WHERE id = ${idParam} AND user_id = ${user.id}
        RETURNING id, title, cover_url, page_count, translated_count, created_at, updated_at
      `) as Array<{
        id: string;
        title: string;
        cover_url: string | null;
        page_count: number;
        translated_count: number;
        created_at: string | Date;
        updated_at: string | Date;
      }>;

      if (!updated.length) {
        res.status(404).json({ error: 'Không tìm thấy tác vụ.' });
        return;
      }

      await sql`
        UPDATE translation_history
        SET title = ${title}
        WHERE task_id = ${idParam} AND user_id = ${user.id}
      `;

      const row = updated[0];
      res.status(200).json({
        task: {
          id: row.id,
          title: row.title,
          coverUrl: row.cover_url,
          pageCount: row.page_count,
          translatedCount: row.translated_count,
          createdAt: toIso(row.created_at),
          updatedAt: toIso(row.updated_at),
        },
      });
      return;
    }

    // DELETE hard delete task from DB + delete all Vercel Blobs
    if (method === 'DELETE') {
      if (!idParam) {
        res.status(400).json({ error: 'Thiếu mã tác vụ.' });
        return;
      }

      const rows = (await sql`
        SELECT blob_urls FROM translation_tasks
        WHERE id = ${idParam} AND user_id = ${user.id}
        LIMIT 1
      `) as Array<{ blob_urls: unknown }>;

      if (!rows.length) {
        res.status(404).json({ error: 'Không tìm thấy tác vụ.' });
        return;
      }

      const blobUrls = parseBlobUrls(rows[0].blob_urls);

      await sql`
        DELETE FROM translation_tasks
        WHERE id = ${idParam} AND user_id = ${user.id}
      `;

      await sql`
        UPDATE translation_history
        SET status = 'deleted'
        WHERE task_id = ${idParam} AND user_id = ${user.id}
      `;

      await safeDeleteBlobs(blobUrls);

      res.status(200).json({ ok: true });
      return;
    }

    res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi máy chủ.';
    res.status(500).json({ error: message });
  }
}
