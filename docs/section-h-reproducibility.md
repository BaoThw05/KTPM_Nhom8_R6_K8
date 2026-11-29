# Phần H — Ghim phiên bản và chạy lại bộ DAST

## Phiên bản mã nguồn

Mã nguồn kiểm thử được lưu trong repository `https://github.com/BaoThw05/KTPM_Nhom8_R6_K8`, nhánh `feature/test`.
Sau khi lấy commit cuối của bộ test, ghi SHA đầy đủ bằng `git rev-parse HEAD` vào báo cáo nộp. Trên máy mới, checkout
đúng SHA đó (không dùng nhánh đang thay đổi):

```powershell
git clone https://github.com/BaoThw05/KTPM_Nhom8_R6_K8.git
cd KTPM_Nhom8_R6_K8
git fetch origin feature/test
git checkout <SHA-đầy-đủ-đã-ghim>
git status --short
```

SHA nền đã có trước khi đóng gói thay đổi hiện tại là
`e97f235651f80e5f2f4e5c7c90e50b194ead8db7`. SHA này **chưa chứa** các thay đổi chưa commit của bộ test 9 ca. Vì thế,
không dùng SHA nền để tái lập phiên bản cuối; thay placeholder ở trên bằng SHA commit được tạo sau khi merge/commit các
file test thành viên 2 và 3. Lệnh lấy SHA chính xác ngay sau commit là `git rev-parse HEAD`.

## Phiên bản công cụ và cấu hình

- Node.js: nhánh 22; bản đã dùng trong môi trường phát triển là `22.23.5`.
- pnpm: `10.27.0` (được khai báo trong `package.json`); dùng `pnpm-lock.yaml` để cài dependency đúng phiên bản.
- Docker Engine và Docker Compose v2.
- PostgreSQL: image `postgres:17-alpine`; Directus được build từ Dockerfile tại commit đã ghim, tag image local
  `directus-local:12.5.0`.
- Bộ test đọc cấu hình kiểm thử từ `.env.dast` tại thư mục gốc. Tạo file này từ `.env.dast.example`, rồi điền thông tin
  tài khoản Admin, QA Tester, collection `posts`, tiêu đề fixture và số collection tối thiểu. Không commit `.env.dast`,
  mật khẩu, token, hoặc file báo cáo.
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

2. Tạo `.env.dast` từ file mẫu và nhập thông tin tài khoản thử nghiệm local. Khởi chạy Directus và PostgreSQL bằng
   Docker Compose theo cấu hình môi trường của nhóm. Đảm bảo Directus sẵn sàng trước khi chạy test:

   ```powershell
   Invoke-RestMethod http://localhost:8055/server/health
   ```

   Tài khoản Admin, QA Tester và quyền đọc collection `posts` phải tồn tại. Tạo một post fixture có tiêu đề bằng
   `DAST_POST_TITLE` nếu chưa có. Không dùng dữ liệu hoặc thông tin đăng nhập production.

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
