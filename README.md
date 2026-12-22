# Manga Studio Web — Clean, Redraw & Dịch Truyện 100% Cloud AI

Ứng dụng Web gọn nhẹ giúp **đăng nhập tài khoản → quản lý tối đa 3 tác vụ dịch dở tại Sảnh Dashboard → tải tối đa 200 ảnh / tác vụ → Clean giữ viền → Cloud AI Redraw vùng khó → Dịch nhớ mạch chương & xưng hô → Chỉnh sửa trực tiếp trên Canvas → Xuất PNG/JPG/ZIP**.

- **0% gánh nặng GPU/CPU máy tính**: Không cần Python, không cần PyTorch, không cần tải model nặng nhiều GB.
- **Tài khoản & Sảnh Dashboard**: Đăng ký / Đăng nhập / Đăng xuất / Đổi mật khẩu, xem lịch sử dịch các chương truyện, lưu tối đa **3 tác vụ đang dịch dở** (tự động xóa cứng khỏi Database & Blob Storage khi xóa bớt để tiết kiệm dung lượng), tối đa **200 ảnh / tác vụ**.
- **Giao diện Editor tối ưu diện tích**: Thanh header thu gọn một dòng (`h-10`), thanh công cụ chỉnh sửa nằm dọc sát mép phải vùng ảnh, popover chỉnh cỡ/màu cọ nổi gọn, và không có dữ liệu demo sẵn.
- **Nhớ mạch cả chương (Glossary & Xưng hô)**: Tự trích xuất tên nhân vật, thuật ngữ, cách xưng hô và tóm tắt trang trước để dịch liền mạch toàn chương.

## Chạy thử trên máy (Dev)

```bash
npm install
npm run dev
```

Mở trình duyệt tại `http://localhost:5173`.
*(Ở môi trường dev trên máy, ứng dụng tự dùng kho dữ liệu tạm `.local-dev-db/` để bạn thử đầy đủ Đăng ký / Đăng nhập / Lưu 3 tác vụ mà chưa cần tạo Database).*

## Deploy lên Vercel + Bật Database (Chỉ 3 bước, hoàn toàn miễn phí)

1. **Đẩy repo `Manga-Studio-Web` lên GitHub và import vào Vercel** (Vercel tự nhận Vite `npm run build` và 4 serverless routes trong `api/`).
2. **Tạo Database & Storage ngay trong project Vercel** (mở tab **Storage** như bạn đã thấy trên dashboard):
   - Bấm **Create Database** → chọn **Neon Postgres** (hoặc Postgres provider có gói Free) → Connect vào project. Vercel tự gắn biến môi trường `DATABASE_URL` (bảng `users`, `translation_tasks`, `translation_history` sẽ **tự động được tạo** ở lần gọi đầu tiên, không cần chạy SQL tay!).
   - Bấm **Create Database** → chọn **Blob** → Connect vào project. Vercel tự gắn biến môi trường `BLOB_READ_WRITE_TOKEN` để lưu trữ ảnh đã nén WebP (và tự xóa file khi bạn xóa tác vụ).
   - *(Tùy chọn)* Vào **Settings → Environment Variables** thêm `AUTH_SECRET` là 1 chuỗi ngẫu nhiên dài (nếu bỏ trống code vẫn tự suy ra từ `DATABASE_URL`).
3. **Bấm Redeploy** trong tab **Deployments** để Vercel nạp các biến môi trường mới → Xong!

## Cấu hình API Key AI

Sau khi đăng nhập và mở tác vụ, bấm tab **Cài đặt AI** ở góc phải:
1. Chọn **Google Gemini** (khuyên dùng — `gemini-4-hydrogen`), **OpenAI**, **OpenRouter**, hoặc **OpenAI-Compatible**.
2. Nếu dùng server trung gian bị lỗi CORS trên Vercel, tick bật **Dùng Vercel Proxy (`/api/proxy`)**.
3. Mặc định API key chỉ lưu trong `sessionStorage` của tab hiện tại để an toàn khi dùng web công khai.

## Phím tắt tiện dụng

- `V`: Chọn / Kéo khung thoại
- `B`: Thêm khung thoại mới (tự OCR & dịch nếu đã gắn API key)
- `C`: Cọ Clean tô xóa nét thừa
- `R`: Cọ Khôi phục ảnh gốc
- `Ctrl + Z` / `Ctrl + Y`: Hoàn tác / Làm lại
- `Delete`: Xóa khung đang chọn
- Nháy đúp vào khung thoại: Sửa nhanh lời thoại
