import crypto from 'node:crypto';
import {
  clearSessionCookie,
  getAuthenticatedUser,
  getQueryParam,
  hashPassword,
  readJsonBody,
  setSessionCookie,
  validatePassword,
  validateUsername,
  verifyPassword,
  type ApiRequestLike,
  type ApiResponseLike,
} from './_lib/auth.js';
import { ensureSchema, getSql } from './_lib/db.js';

export default async function handler(req: ApiRequestLike, res: ApiResponseLike): Promise<void> {
  try {
    const method = (req.method || 'GET').toUpperCase();
    const queryAction = getQueryParam(req, 'action');
    const body =
      method === 'POST'
        ? await readJsonBody<Record<string, unknown>>(req).catch(() => null)
        : null;

    if (method === 'POST' && body === null) {
      res.status(400).json({ error: 'Dữ liệu JSON không hợp lệ.' });
      return;
    }

    const action = queryAction || (typeof body?.action === 'string' ? body.action : '');

    if (method === 'GET' && action === 'me') {
      const user = await getAuthenticatedUser(req);
      res.status(200).json({ user });
      return;
    }

    if (method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    if (action === 'logout') {
      clearSessionCookie(req, res);
      res.status(200).json({ ok: true });
      return;
    }

    await ensureSchema();
    const sql = getSql();

    if (action === 'register') {
      const username = validateUsername(body?.username);
      const password = validatePassword(body?.password);

      if (!username) {
        res.status(400).json({
          error: 'Tên tài khoản phải từ 3–32 ký tự và chỉ gồm chữ, số, "_", "-", ".".',
        });
        return;
      }
      if (!password) {
        res.status(400).json({
          error: 'Mật khẩu phải có ít nhất 6 ký tự.',
        });
        return;
      }

      const usernameLower = username.toLowerCase();
      const existing = (await sql`
        SELECT id FROM users WHERE username_lower = ${usernameLower} LIMIT 1
      `) as Array<{ id: string }>;

      if (existing.length > 0) {
        res.status(409).json({ error: 'Tên tài khoản này đã được sử dụng.' });
        return;
      }

      const id = `u_${crypto.randomUUID().replace(/-/g, '')}`;
      const passwordHash = hashPassword(password);
      const inserted = (await sql`
        INSERT INTO users (id, username, username_lower, password_hash)
        VALUES (${id}, ${username}, ${usernameLower}, ${passwordHash})
        RETURNING id, username, created_at
      `) as Array<{ id: string; username: string; created_at: string | Date }>;

      const row = inserted[0];
      setSessionCookie(req, res, row.id);
      res.status(201).json({
        user: {
          id: row.id,
          username: row.username,
          createdAt:
            row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
        },
      });
      return;
    }

    if (action === 'login') {
      const username = typeof body?.username === 'string' ? body.username.trim() : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!username || !password) {
        res.status(400).json({ error: 'Vui lòng nhập tên tài khoản và mật khẩu.' });
        return;
      }

      const rows = (await sql`
        SELECT id, username, password_hash, created_at
        FROM users
        WHERE username_lower = ${username.toLowerCase()}
        LIMIT 1
      `) as Array<{
        id: string;
        username: string;
        password_hash: string;
        created_at: string | Date;
      }>;

      if (!rows.length || !verifyPassword(password, rows[0].password_hash)) {
        res.status(401).json({ error: 'Sai tên tài khoản hoặc mật khẩu.' });
        return;
      }

      const row = rows[0];
      setSessionCookie(req, res, row.id);
      res.status(200).json({
        user: {
          id: row.id,
          username: row.username,
          createdAt:
            row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
        },
      });
      return;
    }

    if (action === 'change-password') {
      const user = await getAuthenticatedUser(req);
      if (!user) {
        res.status(401).json({ error: 'Bạn cần đăng nhập để thực hiện thao tác này.' });
        return;
      }

      const currentPassword =
        typeof body?.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = validatePassword(body?.newPassword);

      if (!currentPassword) {
        res.status(400).json({ error: 'Vui lòng nhập mật khẩu hiện tại.' });
        return;
      }
      if (!newPassword) {
        res.status(400).json({ error: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
        return;
      }

      const rows = (await sql`
        SELECT password_hash FROM users WHERE id = ${user.id} LIMIT 1
      `) as Array<{ password_hash: string }>;

      if (!rows.length || !verifyPassword(currentPassword, rows[0].password_hash)) {
        res.status(401).json({ error: 'Mật khẩu hiện tại không đúng.' });
        return;
      }

      const nextHash = hashPassword(newPassword);
      await sql`
        UPDATE users SET password_hash = ${nextHash} WHERE id = ${user.id}
      `;
      res.status(200).json({ ok: true });
      return;
    }

    res.status(400).json({ error: 'Hành động không hợp lệ.' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi máy chủ.';
    res.status(500).json({ error: message });
  }
}
