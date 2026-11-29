# Phần H — Ghim phiên bản và chạy lại bộ DAST

Tài liệu này hướng dẫn dựng môi trường local và chạy 9 test case: AUTH-01, AUTH-02, AUTHZ-01, AUTHZ-02, QUERY-01,
QUERY-02, FILE-01, FILE-02 và API-01. Các lệnh dành cho Windows PowerShell.

## 1. Ghim phiên bản mã nguồn

- Repo: `https://github.com/BaoThw05/KTPM_Nhom8_R6_K8`
- Nhánh: `main`
- Commit đã ghim, chứa test và lệnh chạy đủ 9 ca: `4e76504b8b67381e028694cad2bfd1f22bbe250d`

Trên máy mới, clone repo và checkout đúng commit:

```powershell
git clone https://github.com/BaoThw05/KTPM_Nhom8_R6_K8.git
cd KTPM_Nhom8_R6_K8
git checkout 4e76504b8b67381e028694cad2bfd1f22bbe250d
git rev-parse HEAD
```

Lệnh cuối phải in đúng SHA ở trên. Checkout SHA sẽ đưa repo vào trạng thái detached HEAD để giữ nguyên phiên bản kiểm
thử.

## 2. Công cụ cần cài

- Node.js 22; bộ test đã chạy với Node.js `22.23.5`.
- pnpm `10.27.0`, phiên bản khai báo trong `package.json`.
- Docker Engine và Docker Compose v2. Trên Windows có thể dùng Docker Desktop.

Kiểm tra và bật pnpm:

```powershell
node --version
corepack enable
corepack prepare pnpm@10.27.0 --activate
pnpm --version
docker --version
docker compose version
```

## 3. Tạo cấu hình local

Docker Compose đọc cấu hình ứng dụng từ `.env`; test runner đọc thông tin tài khoản và dữ liệu từ `.env.dast`. Cả hai
file đều chứa cấu hình local và không được commit.

Tạo `.env` trong thư mục gốc với các giá trị thử nghiệm riêng:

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

Tạo file cấu hình test từ mẫu:

```powershell
Copy-Item .env.dast.example .env.dast
notepad .env.dast
```

Trong `.env.dast`, điền cùng `ADMIN_EMAIL` và `ADMIN_PASSWORD` như `.env`, sau đó đặt mật khẩu cho `DAST_TEST_EMAIL` và
`DAST_TEST_PASSWORD`. Kiểm tra các giá trị `DAST_BASE_URL=http://localhost:8055`, `DAST_TESTER_COLLECTIONS=posts` và
`DAST_POST_TITLE`. Các tài khoản mẫu trong file không được tạo sẵn.

Không dùng credential production. Không commit `.env` hoặc `.env.dast`.

## 4. Khởi chạy ứng dụng và chuẩn bị fixture

Tại thư mục gốc repo, dựng Directus và PostgreSQL:

```powershell
docker compose --env-file .env -f docker-compose.deploy.yml up --build -d
docker compose --env-file .env -f docker-compose.deploy.yml ps
```

Đợi API sẵn sàng:

```powershell
Invoke-RestMethod http://localhost:8055/server/health
```

Lần chạy đầu tạo tài khoản Admin theo `.env`. Đăng nhập Directus tại `http://localhost:8055`, tạo QA Tester đang active
theo `.env.dast`, rồi cấp quyền đăng nhập và quyền đọc collection `posts`. Tạo ít nhất một post có `title` khớp
`DAST_POST_TITLE`. Các test upload sẽ tự tạo và xóa file fixture.

## 5. Cài dependency và chạy đủ 9 test

Tại thư mục gốc repo:

```powershell
pnpm install --frozen-lockfile
pnpm test:dast
```

Lệnh này dùng `node:test` và chạy ba file test:

- `tests/directus-dast-suite/directus-dast.test.mjs` — AUTH-01, AUTH-02, AUTHZ-01.
- `tests/2312794/directus-dast.test.mjs` — AUTHZ-02, QUERY-01, QUERY-02.
- `tests/2312779/file-api.test.mjs` — FILE-01, FILE-02, API-01.

## 6. Giữ log và báo cáo ở máy local

Thư mục `artifacts/` bị Git ignore. Lưu log test tại đây và kiểm tra mã thoát:

```powershell
New-Item -ItemType Directory -Force artifacts | Out-Null
pnpm test:dast 2>&1 | Tee-Object -FilePath artifacts/node-dast.log
$testExitCode = $LASTEXITCODE
if ($testExitCode -ne 0) { throw "Bộ test DAST thất bại với mã $testExitCode" }
```

Để quét OpenAPI bằng OWASP ZAP, giữ Directus local đang chạy và dùng Docker:

```powershell
./scripts/run-zap-member2.ps1
```

Script ghi log và báo cáo HTML/JSON trong `artifacts/`. Image ZAP dùng tag `stable`, có thể thay đổi theo thời gian; lưu
digest image cùng báo cáo nếu cần đối chiếu chính xác giữa các lần quét.

Xác nhận log bị Git bỏ qua:

```powershell
git check-ignore artifacts/node-dast.log
```

Không commit hoặc push `artifacts/`, `.env` hay `.env.dast`.

## 7. Dừng môi trường

Dừng container và giữ lại dữ liệu local:

```powershell
docker compose --env-file .env -f docker-compose.deploy.yml stop
```

Khi không cần database và file fixture nữa, xóa stack cùng volume:

```powershell
docker compose --env-file .env -f docker-compose.deploy.yml down --volumes
```
