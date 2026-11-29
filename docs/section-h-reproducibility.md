# Phần H — Ghim phiên bản và chạy lại bộ DAST

## Phiên bản mã nguồn

Mã nguồn kiểm thử được lưu trong repository `https://github.com/BaoThw05/KTPM_Nhom8_R6_K8`, nhánh `feature/test`.
Phiên bản bộ kiểm thử được ghim bằng tag `dast-suite-2026-11-29`, trỏ tới commit
`ee3b011c672e62568c6dfff9af5aa112d50360c7`. Trên máy mới, checkout tag này (không dùng nhánh đang thay đổi):

```powershell
git clone https://github.com/BaoThw05/KTPM_Nhom8_R6_K8.git
cd KTPM_Nhom8_R6_K8
git fetch --tags origin
git checkout dast-suite-2026-11-29
git status --short
```

Xác nhận tag trỏ đúng commit bằng `git rev-parse 'dast-suite-2026-11-29^{commit}'`. SHA được in phải là
`ee3b011c672e62568c6dfff9af5aa112d50360c7`.

## Phiên bản công cụ và cấu hình

- Node.js: nhánh 22; bản đã dùng trong môi trường phát triển là `22.23.5`.
- pnpm: `10.27.0` (được khai báo trong `package.json`); dùng `pnpm-lock.yaml` để cài dependency đúng phiên bản.
- Docker Engine và Docker Compose v2.
- PostgreSQL: image `postgres:17-alpine`; Directus được build từ Dockerfile tại commit đã ghim, tag image local
  `directus-local:12.5.0`.
- Bộ test đọc cấu hình kiểm thử từ `.env.dast` tại thư mục gốc. File này chỉ dành cho test runner; Docker Compose đọc
  cấu hình dịch vụ từ `.env`. Hai file đều là cấu hình local và không được commit.
- Mặc định `DAST_BASE_URL` là `http://localhost:8055`; chỉ chạy bộ DAST với instance local.
- ZAP chạy trong Docker qua `scripts/run-zap-member2.ps1`, nhập OpenAPI từ
  `/server/specs/oas`; output được ghi trong `artifacts/`. Script hiện dùng tag image `stable`, tag này có thể thay đổi;
  để đối chiếu một lần scan cũ, giữ lại version/digest image ZAP cùng báo cáo của lần chạy đó.
- `.gitignore` bỏ qua `.env.dast` và toàn bộ `artifacts/`; log/HTML/JSON là bằng chứng local, không được tải lên repo.

## Chạy lại trên Windows PowerShell

1. Cài Node.js 22 và pnpm 10.27.0, sau đó xác nhận phiên bản:

   ```powershell
   node --version
   pnpm --version
   ```

2. Tạo `.env.dast` từ file mẫu, rồi tạo `.env` ở thư mục gốc cho Docker Compose. Dùng cùng email/mật khẩu Admin ở cả
   hai file. `.env` cần có các biến `SECRET`, `PUBLIC_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `DB_CLIENT=pg`,
   `DB_HOST=db`, `DB_PORT=5432`, `DB_DATABASE`, `DB_USER` và `DB_PASSWORD`. Đặt một `SECRET` ngẫu nhiên dài ít nhất
   32 ký tự và mật khẩu database local; không dùng thông tin production. Khởi động stack:

   ```powershell
   docker compose --env-file .env -f docker-compose.deploy.yml up --build -d
   docker compose --env-file .env -f docker-compose.deploy.yml ps
   ```

   Đợi Directus sẵn sàng:

   ```powershell
   Invoke-RestMethod http://localhost:8055/server/health
   ```

   Lần chạy đầu sẽ khởi tạo database và tài khoản Admin. Tạo QA Tester bằng email/mật khẩu trong `.env.dast`, gán
   policy/role phù hợp để đăng nhập và chỉ xem collection trong `DAST_TESTER_COLLECTIONS`. Tạo một post trong
   `posts` có tiêu đề bằng `DAST_POST_TITLE` nếu chưa có. Không dùng dữ liệu hoặc thông tin đăng nhập production.

3. Tại thư mục gốc repo, cài dependencies và chạy toàn bộ 9 test Node.js:

   ```powershell
   corepack enable
   pnpm install --frozen-lockfile
   pnpm test:dast
   ```

   Lưu log nếu cần nộp minh chứng:

   ```powershell
   New-Item -ItemType Directory -Force artifacts | Out-Null
   pnpm test:dast 2>&1 | Tee-Object artifacts/node-dast.log
   if ($LASTEXITCODE -ne 0) { throw 'Bộ DAST thất bại' }
   ```

4. Quét OpenAPI bằng ZAP khi ứng dụng local đang chạy:

   ```powershell
   ./scripts/run-zap-member2.ps1
   ```

   Báo cáo HTML/JSON và log được tạo dưới `artifacts/`. Xem các cảnh báo trong báo cáo; ZAP là kiểm tra DAST trên bề
   mặt OpenAPI, không thay thế các test xác thực/phân quyền.

5. Có thể dừng stack theo lệnh Docker Compose tương ứng với cấu hình nhóm. Chỉ xóa volume khi chấp nhận xóa database
   và file upload dùng cho kiểm thử.

## Kiểm tra tính tái lập

Sau khi commit bộ test cuối cùng, trên máy sạch checkout SHA đã ghi, chạy các lệnh ở trên và lưu lại phiên bản công cụ,
log Node, log ZAP và báo cáo HTML/JSON. So sánh số test chạy, trạng thái pass/fail và các finding ZAP với báo cáo đã nộp.
Không đưa `.env.dast` hoặc `artifacts/` vào commit; chia sẻ chúng riêng nếu giảng viên yêu cầu và đã loại bỏ thông tin
nhạy cảm.
