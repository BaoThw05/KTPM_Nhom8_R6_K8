# Hướng dẫn cài đặt và chạy Directus bằng Docker

Tài liệu này hướng dẫn build Directus từ source của repository, chạy cùng PostgreSQL bằng Docker Compose và khởi tạo
database lần đầu.

## 1. Môi trường

- Docker Engine và Docker Compose v2 (Docker Desktop trên Windows/macOS hoặc Docker Engine trên Linux).
- Clone repository và chạy lệnh từ thư mục gốc.
- Cấp cho Docker tối thiểu khoảng 8 GB RAM khi build. `Dockerfile` đặt `NODE_OPTIONS=--max-old-space-size=8192` trong
  giai đoạn build.
- Máy host không cần cài Node.js hoặc pnpm để chạy các bước Docker bên dưới. Image được build bằng Node.js 22; build
  stage dùng pnpm 10 theo `package.json`.
- Runtime image dùng `node:22-alpine`, chạy bằng user `node`; API được expose ở port `8055` và được giám sát bằng
  `pm2-runtime`.

Kiểm tra Docker:

```sh
docker version
docker compose version
```

## 2. Cấu hình môi trường

Tạo file `.env` ở thư mục gốc repository. File này đã được `.gitignore` loại trừ; không commit file hoặc giá trị bí mật
vào Git.

```dotenv
# URL mà trình duyệt dùng để truy cập Directus
PUBLIC_URL=http://localhost:8055

# Bắt buộc: chuỗi bí mật ngẫu nhiên, tối thiểu 32 byte
SECRET=thay-bang-chuoi-ngau-nhien-dai-it-nhat-32-byte

# Tài khoản quản trị tạo khi bootstrap một database mới
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=thay-bang-mat-khau-manh

# Kết nối PostgreSQL trong mạng Docker Compose
DB_CLIENT=pg
DB_HOST=db
DB_PORT=5432
DB_DATABASE=directus
DB_USER=directus
DB_PASSWORD=thay-bang-mat-khau-database-manh
```

Thay toàn bộ giá trị mẫu trước khi chạy. Tạo `SECRET` và mật khẩu mạnh bằng password manager hoặc nguồn ngẫu nhiên an
toàn; nên dùng giá trị dạng hex để tránh lỗi ký tự đặc biệt trong file `.env`. `SECRET` phải ổn định qua các lần khởi
động để token không bị mất hiệu lực.

Các biến chính:

| Biến                                    | Mục đích                                                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`                            | URL công khai của Directus; dùng `http://localhost:8055` khi chạy thử cục bộ.                             |
| `SECRET`                                | Bí mật dùng cho bảo mật/token; phải giữ kín và dài ít nhất 32 byte.                                       |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`         | Tạo tài khoản admin ban đầu khi database chưa được cài đặt.                                               |
| `DB_CLIENT`                             | Driver database; cấu hình này dùng `pg` cho PostgreSQL.                                                   |
| `DB_HOST`, `DB_PORT`                    | Host và port trong mạng Compose; host là tên service `db`, không phải `localhost`.                        |
| `DB_DATABASE`, `DB_USER`, `DB_PASSWORD` | Database và thông tin đăng nhập PostgreSQL. Mật khẩu cũng được Compose dùng để khởi tạo PostgreSQL.       |
| `HOST`, `PORT`                          | Địa chỉ và port Directus lắng nghe trong container; Compose bên dưới đặt lần lượt là `0.0.0.0` và `8055`. |

Các biến `DB_*` khác nhau tùy database driver. Không dùng `DB_HOST=localhost` khi Directus và database là hai container
riêng.

## 3. Tạo Docker Compose file

Repository đã có [docker-compose.yml](../docker-compose.yml), nhưng file đó dành cho debug và khởi chạy nhiều dịch vụ
phụ trợ/database vendor; không dùng làm cấu hình triển khai thông thường. Tạo file mới `docker-compose.deploy.yml` tại
thư mục gốc với nội dung:

```yaml
services:
  db:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: directus
      POSTGRES_USER: directus
      POSTGRES_PASSWORD: ${DB_PASSWORD:?Set DB_PASSWORD in .env}
    volumes:
      - database_data:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U directus -d directus']
      interval: 5s
      timeout: 5s
      retries: 10
      start_period: 10s

  directus:
    image: directus-local:12.5.0
    build:
      context: .
      dockerfile: Dockerfile
    restart: unless-stopped
    env_file:
      - .env
    environment:
      HOST: 0.0.0.0
      PORT: 8055
    ports:
      - '8055:8055'
    volumes:
      - uploads_data:/directus/uploads
      - extensions_data:/directus/extensions
    depends_on:
      db:
        condition: service_healthy

volumes:
  database_data:
  uploads_data:
  extensions_data:
```

Trong ví dụ này, PostgreSQL không publish port ra máy host; Directus kết nối qua mạng riêng của Compose. Port `8055`
được publish để truy cập giao diện và API tại `http://localhost:8055`.

## 4. Build và chạy

Chạy từ thư mục gốc repository:

```sh
docker compose -f docker-compose.deploy.yml config
docker compose -f docker-compose.deploy.yml up -d --build
```

`Dockerfile` tự thực hiện cài dependency, build các workspace cần thiết và tạo production image. Không cần chạy riêng
`pnpm install` hoặc lệnh build trên máy host.

Theo dõi trạng thái và log:

```sh
docker compose -f docker-compose.deploy.yml ps
docker compose -f docker-compose.deploy.yml logs -f directus
```

Khi container đã chạy, mở `http://localhost:8055` và đăng nhập bằng `ADMIN_EMAIL` cùng `ADMIN_PASSWORD`. Có thể kiểm tra
endpoint health từ PowerShell:

```powershell
Invoke-WebRequest http://localhost:8055/server/ping
```

Để đăng nhập bằng tài khoản kiểm thử giới hạn quyền đã tạo trên instance local hiện tại, xem
[thông tin seed QA](./test-seed-data.md). Tài khoản này không có quyền admin hoặc quyền CRUD collection.

## 5. Khởi tạo database và seed data

Entrypoint trong [docker-entrypoint.cjs](../docker-entrypoint.cjs) chạy `directus bootstrap` trước khi khởi động server.
Ở lần chạy đầu trên database rỗng, bootstrap tự động:

1. Chờ kết nối database.
2. Tạo các bảng hệ thống từ seed definitions trong `api/src/database/seeds/`.
3. Chạy migrations mới nhất.
4. Tạo tài khoản admin từ `ADMIN_EMAIL` và `ADMIN_PASSWORD` nếu cả hai được cấu hình.

Khi database đã được khởi tạo, các lần khởi động tiếp theo bỏ qua cài bảng ban đầu và chạy migrations còn thiếu. Seed
definitions trên là cấu trúc bảng hệ thống Directus; chúng **không** tạo sẵn dữ liệu nghiệp vụ mẫu như bài viết, sản
phẩm hoặc khách hàng.

Để nạp dữ liệu nghiệp vụ, hãy tạo fixture/script riêng cho collections của dự án và chạy sau khi Directus sẵn sàng, ví
dụ thông qua REST API/SDK hoặc quy trình import dữ liệu của ứng dụng. Nếu cần tái lập database từ đầu, hãy đảm bảo
script seed nghiệp vụ có thể chạy lặp an toàn hoặc chỉ chạy sau khi database mới được tạo.

## 6. Dừng, khởi động lại và lưu dữ liệu

```sh
# Dừng container, giữ nguyên database và uploads
docker compose -f docker-compose.deploy.yml down

# Khởi động lại
docker compose -f docker-compose.deploy.yml up -d
```

Database, uploads và extensions được lưu trong named volumes nên tồn tại qua việc recreate container. Lệnh sau xóa cả
các volume và làm mất dữ liệu database/uploads; chỉ chạy khi thực sự muốn reset toàn bộ môi trường:

```sh
docker compose -f docker-compose.deploy.yml down -v
```

## 7. Một số lỗi thường gặp

- **Compose báo thiếu `DB_PASSWORD`:** kiểm tra `.env` nằm ở thư mục gốc và khai báo `DB_PASSWORD`.
- **Directus không kết nối được database:** kiểm tra `DB_HOST=db`, `DB_PORT=5432`, tên database/user/password trong
  `.env` trùng với phần cấu hình `db` trong Compose; xem thêm `docker compose -f docker-compose.deploy.yml logs db`.
- **Không đăng nhập được bằng thông tin admin:** `ADMIN_EMAIL` và `ADMIN_PASSWORD` chỉ tạo admin trong lần bootstrap đầu
  trên database trống. Đổi các biến này sau đó không tự thay mật khẩu người dùng đã tồn tại.
- **Build image thiếu bộ nhớ:** tăng memory cấp cho Docker Desktop, đóng bớt tiến trình nặng rồi chạy lại lệnh build.
- **Đổi cấu hình nhưng container chưa nhận:** recreate service bằng
  `docker compose -f docker-compose.deploy.yml up -d --force-recreate directus`.

> Compose mẫu này phù hợp để chạy cục bộ hoặc làm điểm khởi đầu. Khi đưa lên production, cần đặt `PUBLIC_URL` theo
> domain HTTPS, cấu hình reverse proxy/TLS, dùng secret an toàn, backup các volume/database định kỳ và giới hạn quyền
> truy cập mạng.
