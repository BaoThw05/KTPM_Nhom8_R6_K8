# Phần H — Ghim phiên bản và chạy lại bộ DAST

Tài liệu này hướng dẫn dựng môi trường local và chạy lại 9 test case: AUTH-01, AUTH-02, AUTHZ-01, AUTHZ-02, QUERY-01,
QUERY-02, FILE-01, FILE-02 và API-01. Các lệnh bên dưới dành cho Windows PowerShell.

## 1. Ghim phiên bản mã nguồn

- Repo: `https://github.com/BaoThw05/KTPM_Nhom8_R6_K8`
- Nhánh: `feature/test`
- Commit chứa test Thành viên 1/2/3 và lệnh chạy gộp: `2f31178dec585c28a5de9d808aadd604249b976b`

Clone và checkout đúng commit để kết quả không phụ thuộc vào các thay đổi mới hơn trên nhánh:

```powershell
git clone https://github.com/BaoThw05/KTPM_Nhom8_R6_K8.git
cd KTPM_Nhom8_R6_K8
git fetch origin feature/test
git checkout 2f31178dec585c28a5de9d808aadd604249b976b
git rev-parse HEAD
```

Lệnh cuối phải in đúng SHA ở trên. Repo checkout sẽ ở chế độ detached HEAD; đó là trạng thái mong muốn khi chạy phiên
bản đã ghim.

## 2. Công cụ cần cài

- Node.js 22; bộ test đã chạy với Node.js `22.23.5`.
- pnpm `10.27.0`, phiên bản được khai báo trong `package.json`.
- Docker Engine và Docker Compose v2. Docker Desktop là lựa chọn trên Windows.

Kiểm tra phiên bản:

```powershell
node --version
corepack enable
corepack prepare pnpm@10.27.0 --activate
pnpm --version
docker --version
docker compose version
```

## 3. Cấu hình môi trường local

Có hai file cấu hình riêng:

- `.env`: cấu hình Directus và PostgreSQL mà Docker Compose sử dụng.
- `.env.dast`: email/mật khẩu và fixture mà test runner sử dụng.

Tạo `.env` ở thư mục gốc với các giá trị local sau. Dùng mật khẩu riêng cho lần chạy này; không dùng credential
production:

```dotenv
SECRET=replace-with-a-random-secret-at-least-32-characters
PUBLIC_URL=http://localhost:8055
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=replace-with-a-local-admin-password
DB_CLIENT=pg
DB_HOST=db
DB_PORT=5432
DB_DATABASE=directus
DB_USER=directus
DB_PASSWORD=replace-with-a-local-database-password
```

Tạo cấu hình test từ mẫu:

```powershell
Copy-Item .env.dast.example .env.dast
notepad .env.dast
```

Trong `.env.dast`, điền cùng `ADMIN_EMAIL` và `ADMIN_PASSWORD` như `.env`, đặt mật khẩu cho `DAST_TEST_EMAIL` và
`DAST_TEST_PASSWORD`, và kiểm tra `DAST_BASE_URL=http://localhost:8055`, `DAST_TESTER_COLLECTIONS=posts` cùng
`DAST_POST_TITLE`. Các giá trị mẫu trong file không phải tài khoản đã được tạo sẵn.

Không commit `.env` hoặc `.env.dast`. Hai file có thể chứa mật khẩu và đã được Git ignore.

## 4. Dựng ứng dụng và dữ liệu thử

Tại thư mục gốc repo, khởi chạy Directus và PostgreSQL:

```powershell
docker compose --env-file .env -f docker-compose.deploy.yml up --build -d
docker compose --env-file .env -f docker-compose.deploy.yml ps
```

Đợi API khỏe mạnh:

```powershell
Invoke-RestMethod http://localhost:8055/server/health
```

Ở lần khởi chạy đầu, Directus tạo Admin theo `.env`. Đăng nhập Admin UI tại `http://localhost:8055`, tạo một QA Tester
đang active theo thông tin trong `.env.dast`, rồi cấp quyền đăng nhập và quyền đọc collection `posts`. Tạo ít nhất một
post có `title` đúng bằng `DAST_POST_TITLE`. Các test tải file sẽ tự tạo và xóa file fixture.

## 5. Cài dependency và chạy đủ 9 test

Tại thư mục gốc:

```powershell
pnpm install --frozen-lockfile
pnpm test:dast
```

Lệnh này dùng `node:test` để chạy ba nhóm test từ các file `tests/2312763/directus-dast.test.mjs`,
`tests/2312794/directus-dast.test.mjs` và `tests/2312779/file-api.test.mjs`.

## 6. Lưu log và báo cáo chỉ trên máy local

`artifacts/` được `.gitignore` bỏ qua. Tạo log test và giữ nguyên mã thoát của lệnh để phát hiện lần chạy thất bại:

```powershell
New-Item -ItemType Directory -Force artifacts | Out-Null
pnpm test:dast 2>&1 | Tee-Object -FilePath artifacts/node-dast.log
$testExitCode = $LASTEXITCODE
if ($testExitCode -ne 0) { throw "Bộ test DAST thất bại với mã $testExitCode" }
```

Để tạo báo cáo quét OpenAPI bằng OWASP ZAP, đảm bảo Docker và Directus local vẫn đang chạy rồi thực thi:

```powershell
./scripts/run-zap-member2.ps1
```

Script ghi log, báo cáo HTML và JSON trong `artifacts/`. ZAP dùng image tag `stable`, vì vậy tag có thể trỏ tới phiên
bản khác theo thời gian; ghi lại digest image cùng báo cáo nếu cần so sánh chính xác giữa các lần quét.

Không commit hoặc push `artifacts/`, `.env` hay `.env.dast`. Xác nhận một file log bị bỏ qua bởi Git bằng:

```powershell
git check-ignore artifacts/node-dast.log
```

## 7. Dừng môi trường

Dừng container nhưng giữ database local:

```powershell
docker compose --env-file .env -f docker-compose.deploy.yml stop
```

Sau khi không cần database/file fixture nữa, xóa stack và volume local:

```powershell
docker compose --env-file .env -f docker-compose.deploy.yml down --volumes
```
