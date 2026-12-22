import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

const MAX_TASKS_PER_USER = 3;
const MAX_PAGES_PER_TASK = 200;
const SESSION_COOKIE_NAME = 'msw_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const LOCAL_SECRET = 'manga-studio-web-local-dev-secret-v1';

interface LocalUser {
  id: string;
  username: string;
  usernameLower: string;
  passwordHash: string;
  createdAt: string;
}

interface LocalTask {
  id: string;
  userId: string;
  title: string;
  coverUrl: string | null;
  pageCount: number;
  translatedCount: number;
  pages: unknown[];
  memory: unknown;
  blobUrls: string[];
  createdAt: string;
  updatedAt: string;
}

interface LocalHistory {
  id: string;
  userId: string;
  taskId: string | null;
  title: string;
  pageCount: number;
  translatedCount: number;
  status: 'active' | 'deleted';
  createdAt: string;
  lastTranslatedAt: string;
}

interface LocalDb {
  users: LocalUser[];
  tasks: LocalTask[];
  history: LocalHistory[];
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const expected = Buffer.from(parts[2], 'hex');
  const actual = crypto.scryptSync(password, parts[1], expected.length);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function signToken(uid: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', LOCAL_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token: string): string | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', LOCAL_SECRET).update(payload).digest('base64url');
  if (sig !== expected) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
    };
    if (!parsed.uid || !parsed.exp || parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    return parsed.uid;
  } catch {
    return null;
  }
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve((raw ? JSON.parse(raw) : {}) as Record<string, unknown>);
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function collectLocalBlobUrls(pages: unknown[]): string[] {
  const set = new Set<string>();
  for (const raw of pages) {
    const p = raw as { imageUrl?: string; bubbles?: Array<{ redrawPatch?: { dataUrl?: string } }> };
    if (typeof p.imageUrl === 'string' && p.imageUrl.startsWith('/_local_blobs/')) {
      set.add(p.imageUrl);
    }
    if (Array.isArray(p.bubbles)) {
      for (const b of p.bubbles) {
        const u = b?.redrawPatch?.dataUrl;
        if (typeof u === 'string' && u.startsWith('/_local_blobs/')) {
          set.add(u);
        }
      }
    }
  }
  return Array.from(set);
}

export function createDevApiPlugin(): Plugin {
  return {
    name: 'manga-studio-dev-api',
    apply: 'serve',
    configureServer(server) {
      if (process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.NEON_DATABASE_URL) {
        return;
      }

      const rootDir = path.resolve(process.cwd(), '.local-dev-db');
      const blobDir = path.join(rootDir, 'blobs');
      const dbFile = path.join(rootDir, 'db.json');

      const ensureDirs = () => {
        fs.mkdirSync(blobDir, { recursive: true });
      };

      const readDb = (): LocalDb => {
        ensureDirs();
        if (!fs.existsSync(dbFile)) {
          return { users: [], tasks: [], history: [] };
        }
        try {
          return JSON.parse(fs.readFileSync(dbFile, 'utf8')) as LocalDb;
        } catch {
          return { users: [], tasks: [], history: [] };
        }
      };

      const writeDb = (db: LocalDb) => {
        ensureDirs();
        fs.writeFileSync(dbFile, JSON.stringify(db, null, 2), 'utf8');
      };

      const deleteBlobFiles = (urls: string[]) => {
        for (const u of urls) {
          if (!u.startsWith('/_local_blobs/')) continue;
          const name = path.basename(u);
          const full = path.join(blobDir, name);
          try {
            if (fs.existsSync(full)) fs.unlinkSync(full);
          } catch {
            // ignore
          }
        }
      };

      const getAuthUser = (req: IncomingMessage, db: LocalDb): LocalUser | null => {
        const token = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
        if (!token) return null;
        const uid = verifyToken(token);
        if (!uid) return null;
        return db.users.find((u) => u.id === uid) ?? null;
      };

      const setCookie = (res: ServerResponse, uid: string) => {
        res.setHeader(
          'Set-Cookie',
          `${SESSION_COOKIE_NAME}=${encodeURIComponent(signToken(uid))}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`
        );
      };

      const clearCookie = (res: ServerResponse) => {
        res.setHeader(
          'Set-Cookie',
          `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`
        );
      };

      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || '';
        const urlObj = new URL(rawUrl, 'http://localhost');
        const pathname = urlObj.pathname;

        // Serve local mock uploaded blobs
        if (pathname.startsWith('/_local_blobs/')) {
          const name = path.basename(pathname);
          const full = path.join(blobDir, name);
          if (!fs.existsSync(full)) {
            res.statusCode = 404;
            res.end('Not found');
            return;
          }
          const ext = path.extname(name).toLowerCase();
          const mime =
            ext === '.png'
              ? 'image/png'
              : ext === '.jpg' || ext === '.jpeg'
                ? 'image/jpeg'
                : 'image/webp';
          res.setHeader('Content-Type', mime);
          fs.createReadStream(full).pipe(res);
          return;
        }

        if (!pathname.startsWith('/api/auth') && !pathname.startsWith('/api/tasks') && !pathname.startsWith('/api/upload')) {
          next();
          return;
        }

        const method = (req.method || 'GET').toUpperCase();
        const db = readDb();

        try {
          if (pathname === '/api/auth') {
            const action = urlObj.searchParams.get('action') || '';
            if (method === 'GET' && action === 'me') {
              const user = getAuthUser(req, db);
              sendJson(res, 200, {
                user: user ? { id: user.id, username: user.username, createdAt: user.createdAt } : null,
              });
              return;
            }
            if (method !== 'POST') {
              sendJson(res, 405, { error: 'Method not allowed' });
              return;
            }
            const body = await readJson(req);
            if (action === 'logout') {
              clearCookie(res);
              sendJson(res, 200, { ok: true });
              return;
            }
            if (action === 'register') {
              const username = typeof body.username === 'string' ? body.username.trim() : '';
              const password = typeof body.password === 'string' ? body.password : '';
              if (username.length < 3 || username.length > 32 || !/^[a-zA-Z0-9_.-]+$/.test(username)) {
                sendJson(res, 400, { error: 'Tên tài khoản phải từ 3–32 ký tự và chỉ gồm chữ, số, "_", "-", ".".' });
                return;
              }
              if (password.length < 6) {
                sendJson(res, 400, { error: 'Mật khẩu phải có ít nhất 6 ký tự.' });
                return;
              }
              if (db.users.some((u) => u.usernameLower === username.toLowerCase())) {
                sendJson(res, 409, { error: 'Tên tài khoản này đã được sử dụng.' });
                return;
              }
              const user: LocalUser = {
                id: `u_${crypto.randomUUID().replace(/-/g, '')}`,
                username,
                usernameLower: username.toLowerCase(),
                passwordHash: hashPassword(password),
                createdAt: new Date().toISOString(),
              };
              db.users.push(user);
              writeDb(db);
              setCookie(res, user.id);
              sendJson(res, 201, { user: { id: user.id, username: user.username, createdAt: user.createdAt } });
              return;
            }
            if (action === 'login') {
              const username = typeof body.username === 'string' ? body.username.trim() : '';
              const password = typeof body.password === 'string' ? body.password : '';
              const user = db.users.find((u) => u.usernameLower === username.toLowerCase());
              if (!user || !verifyPassword(password, user.passwordHash)) {
                sendJson(res, 401, { error: 'Sai tên tài khoản hoặc mật khẩu.' });
                return;
              }
              setCookie(res, user.id);
              sendJson(res, 200, { user: { id: user.id, username: user.username, createdAt: user.createdAt } });
              return;
            }
            if (action === 'change-password') {
              const user = getAuthUser(req, db);
              if (!user) {
                sendJson(res, 401, { error: 'Bạn cần đăng nhập.' });
                return;
              }
              const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
              const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
              if (!verifyPassword(currentPassword, user.passwordHash)) {
                sendJson(res, 401, { error: 'Mật khẩu hiện tại không đúng.' });
                return;
              }
              if (newPassword.length < 6) {
                sendJson(res, 400, { error: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
                return;
              }
              user.passwordHash = hashPassword(newPassword);
              writeDb(db);
              sendJson(res, 200, { ok: true });
              return;
            }
            sendJson(res, 400, { error: 'Hành động không hợp lệ.' });
            return;
          }

          if (pathname === '/api/upload') {
            const user = getAuthUser(req, db);
            if (!user) {
              sendJson(res, 401, { error: 'Bạn cần đăng nhập.' });
              return;
            }
            if (method !== 'POST') {
              sendJson(res, 405, { error: 'Method not allowed' });
              return;
            }
            const body = await readJson(req);
            const base64 = typeof body.base64 === 'string' ? body.base64 : '';
            const filename = typeof body.filename === 'string' ? body.filename : 'page.webp';
            const ext = path.extname(filename).toLowerCase() || '.webp';
            const safeName = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
            ensureDirs();
            fs.writeFileSync(path.join(blobDir, safeName), Buffer.from(base64, 'base64'));
            sendJson(res, 200, { url: `/_local_blobs/${safeName}` });
            return;
          }

          if (pathname === '/api/tasks') {
            const user = getAuthUser(req, db);
            if (!user) {
              sendJson(res, 401, { error: 'Bạn cần đăng nhập.' });
              return;
            }
            const idParam = urlObj.searchParams.get('id');

            if (method === 'GET') {
              if (idParam) {
                const task = db.tasks.find((t) => t.id === idParam && t.userId === user.id);
                if (!task) {
                  sendJson(res, 404, { error: 'Không tìm thấy tác vụ.' });
                  return;
                }
                sendJson(res, 200, { task });
                return;
              }
              const tasks = db.tasks
                .filter((t) => t.userId === user.id)
                .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
                .map(({ pages: _p, memory: _m, blobUrls: _b, userId: _u, ...summary }) => summary);
              const history = db.history
                .filter((h) => h.userId === user.id)
                .sort((a, b) => b.lastTranslatedAt.localeCompare(a.lastTranslatedAt));
              const totalPagesTranslated = history.reduce((sum, h) => sum + h.translatedCount, 0);
              sendJson(res, 200, {
                tasks,
                history,
                stats: {
                  totalTasksTranslated: history.length,
                  totalPagesTranslated,
                  activeTaskCount: tasks.length,
                  maxTasks: MAX_TASKS_PER_USER,
                  maxPagesPerTask: MAX_PAGES_PER_TASK,
                },
              });
              return;
            }

            if (method === 'POST') {
              const body = await readJson(req);
              const pages = Array.isArray(body.pages) ? body.pages : [];
              if (pages.length > MAX_PAGES_PER_TASK) {
                sendJson(res, 400, {
                  error: `Mỗi tác vụ chỉ được tải lên tối đa ${MAX_PAGES_PER_TASK} ảnh (hiện tại ${pages.length} ảnh).`,
                });
                return;
              }
              const title =
                (typeof body.title === 'string' && body.title.trim()) ||
                `Chương truyện ${new Date().toLocaleDateString('vi-VN')}`;
              const translatedCount = pages.filter(
                (p) => (p as { status?: string })?.status === 'translated'
              ).length;
              const coverRaw = (pages[0] as { imageUrl?: string } | undefined)?.imageUrl;
              const coverUrl =
                typeof coverRaw === 'string' &&
                (coverRaw.startsWith('https://') || coverRaw.startsWith('/_local_blobs/'))
                  ? coverRaw
                  : null;
              const blobUrls = collectLocalBlobUrls(pages);
              const now = new Date().toISOString();
              const existingId = typeof body.id === 'string' ? body.id : '';

              const existing = existingId
                ? db.tasks.find((t) => t.id === existingId && t.userId === user.id)
                : undefined;

              if (existing) {
                const nextSet = new Set(blobUrls);
                deleteBlobFiles(existing.blobUrls.filter((u) => !nextSet.has(u)));
                existing.title = title;
                existing.coverUrl = coverUrl;
                existing.pageCount = pages.length;
                existing.translatedCount = translatedCount;
                existing.pages = pages;
                existing.memory = body.memory ?? null;
                existing.blobUrls = blobUrls;
                existing.updatedAt = now;

                const h = db.history.find((item) => item.taskId === existing.id && item.userId === user.id);
                if (h) {
                  h.title = title;
                  h.pageCount = pages.length;
                  h.translatedCount = translatedCount;
                  h.status = 'active';
                  h.lastTranslatedAt = now;
                }
                writeDb(db);
                const { pages: _p, memory: _m, blobUrls: _b, userId: _u, ...summary } = existing;
                sendJson(res, 200, { task: summary });
                return;
              }

              const activeCount = db.tasks.filter((t) => t.userId === user.id).length;
              if (activeCount >= MAX_TASKS_PER_USER) {
                sendJson(res, 409, {
                  code: 'MAX_TASKS_REACHED',
                  error: `Mỗi tài khoản chỉ được lưu tối đa ${MAX_TASKS_PER_USER} tác vụ dịch dở. Hãy xóa bớt 1 tác vụ cũ trước khi lưu mới.`,
                });
                return;
              }

              const task: LocalTask = {
                id: `t_${crypto.randomUUID().replace(/-/g, '')}`,
                userId: user.id,
                title,
                coverUrl,
                pageCount: pages.length,
                translatedCount,
                pages,
                memory: body.memory ?? null,
                blobUrls,
                createdAt: now,
                updatedAt: now,
              };
              db.tasks.push(task);
              db.history.push({
                id: `h_${crypto.randomUUID().replace(/-/g, '')}`,
                userId: user.id,
                taskId: task.id,
                title,
                pageCount: pages.length,
                translatedCount,
                status: 'active',
                createdAt: now,
                lastTranslatedAt: now,
              });
              writeDb(db);
              const { pages: _p, memory: _m, blobUrls: _b, userId: _u, ...summary } = task;
              sendJson(res, 201, { task: summary });
              return;
            }

            if (method === 'PATCH') {
              if (!idParam) {
                sendJson(res, 400, { error: 'Thiếu mã tác vụ.' });
                return;
              }
              const body = await readJson(req);
              const title = typeof body.title === 'string' ? body.title.trim() : '';
              if (!title) {
                sendJson(res, 400, { error: 'Tên tác vụ không được để trống.' });
                return;
              }
              const task = db.tasks.find((t) => t.id === idParam && t.userId === user.id);
              if (!task) {
                sendJson(res, 404, { error: 'Không tìm thấy tác vụ.' });
                return;
              }
              task.title = title;
              task.updatedAt = new Date().toISOString();
              const h = db.history.find((item) => item.taskId === task.id && item.userId === user.id);
              if (h) h.title = title;
              writeDb(db);
              const { pages: _p, memory: _m, blobUrls: _b, userId: _u, ...summary } = task;
              sendJson(res, 200, { task: summary });
              return;
            }

            if (method === 'DELETE') {
              if (!idParam) {
                sendJson(res, 400, { error: 'Thiếu mã tác vụ.' });
                return;
              }
              const idx = db.tasks.findIndex((t) => t.id === idParam && t.userId === user.id);
              if (idx < 0) {
                sendJson(res, 404, { error: 'Không tìm thấy tác vụ.' });
                return;
              }
              const [removed] = db.tasks.splice(idx, 1);
              deleteBlobFiles(removed.blobUrls);
              const h = db.history.find((item) => item.taskId === idParam && item.userId === user.id);
              if (h) h.status = 'deleted';
              writeDb(db);
              sendJson(res, 200, { ok: true });
              return;
            }

            sendJson(res, 405, { error: 'Method not allowed' });
            return;
          }
        } catch (err) {
          sendJson(res, 500, { error: err instanceof Error ? err.message : 'Lỗi dev API.' });
        }
      });
    },
  };
}
