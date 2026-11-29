# Báo cáo kiến trúc và kiểm thử DAST

> Phạm vi: repository Directus, cấu hình chạy cục bộ trong `docker-compose.deploy.yml` và các kiểm thử E2E trong
> `tests/e2e`. Báo cáo tách biệt bằng chứng quan sát được khỏi các kịch bản mới chỉ được khai báo trong mã nguồn.

## A. Mục tiêu, actor, module, dependency và luồng dữ liệu

### Mục tiêu hệ thống

Directus cung cấp lớp API và giao diện quản trị cho cơ sở dữ liệu SQL có sẵn. Người vận hành có thể khai báo
collection/field, quản lý dữ liệu và tệp, cấu hình người dùng/chính sách truy cập, đồng thời tích hợp các dịch vụ và
extension. API cung cấp REST, GraphQL và realtime; schema và dữ liệu nghiệp vụ phụ thuộc vào database/schema mà từng
triển khai cấu hình, không bị cố định vào một bộ bảng nghiệp vụ duy nhất.

### Actor và use case chính

| Actor                                 | Use case tiêu biểu                                                                                              |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Quản trị viên                         | Khởi tạo dự án; quản lý schema, collection, field, user, role/policy và cấu hình hệ thống                       |
| Người biên tập/người dùng đã xác thực | Đăng nhập; đọc/tạo/sửa/xóa item trong phạm vi policy; quản lý nội dung/tệp được cấp quyền                       |
| Người dùng công khai/khách            | Truy cập API hoặc trang chia sẻ chỉ khi được cấu hình public permission/share; thao tác bị giới hạn theo policy |
| Hệ thống tích hợp/extension           | Gọi REST/GraphQL bằng credential được cấp; nhận/gửi sự kiện realtime hoặc thực thi hook/flow theo cấu hình      |

### Cây thư mục/module liên quan

```text
.
├── api/src/
│   ├── auth/                 # local, LDAP, OAuth2, OpenID, SAML
│   ├── controllers/          # HTTP/GraphQL endpoints, gồm auth và items
│   ├── middleware/           # xác thực, kiểm tra quyền, validation, response
│   ├── services/             # nghiệp vụ và truy cập dữ liệu
│   ├── database/             # khởi tạo DB, schema, migrations
│   └── websocket/            # realtime, xác thực socket
├── app/src/
│   ├── routes/               # setup/login/register/reset-password
│   ├── modules/              # các module giao diện quản trị
│   ├── stores/               # trạng thái app, server, user
│   └── components/           # thành phần UI dùng chung
├── sdk/src/                  # SDK REST/auth/realtime dùng bởi client và test
├── packages/                 # types, errors, schema, storage, utils, validation...
└── tests/
    ├── e2e/tests/            # auth, endpoints/items, permissions...
    └── sandbox/              # tạo API/database cô lập cho E2E
```

### Dependency và luồng dữ liệu

- `app` là SPA Vue 3; router xác định trang public/private, session và chuyển hướng đăng nhập. UI gọi Directus API qua
  HTTP/SDK.
- `api` chạy trên Node.js/Express. Request đi qua controller và middleware xác thực, validation, kiểm tra
  collection/policy trước khi vào service.
- Service (ví dụ `AuthenticationService`, `ItemsService`) thực hiện nghiệp vụ và truy vấn qua Knex đến database SQL.
  Driver DB được cấu hình theo triển khai; cấu hình compose tại repo dùng PostgreSQL 17.
- File được chuyển qua storage abstraction/driver (local, S3-compatible, Azure, GCS, Cloudinary, Supabase); realtime
  dùng WebSocket khi được bật. Extension/hooks/flows được thực thi theo cấu hình runtime.
- Kết quả đi ngược từ database/service qua response middleware về client; lỗi quyền/xác thực được chuyển thành lỗi API
  thay vì trả dữ liệu bị cấm.

## B. Sơ đồ component/container và module liên quan kiểm thử

```mermaid
flowchart LR
    Admin["Quản trị viên / Editor / Client tích hợp"]
    Browser["Browser: Vue 3 Admin App"]
    API["Directus API: Node.js + Express\nREST / GraphQL / Auth / Realtime"]
    MW["Middleware\nAuth · validation · policy"]
    SVC["Services\nAuthentication · Items · Users · Files"]
    DB["SQL database\nPostgreSQL / SQLite / MySQL / ..."]
    Storage["Storage drivers\nLocal / S3 / Azure / ..."]
    Ext["Extensions · Hooks · Flows"]
    Test["Vitest E2E + Directus SDK"]
    Sandbox["Sandbox cô lập\nAPI + DB kiểm thử"]

    Admin --> Browser
    Browser -->|"HTTP / REST / GraphQL"| API
    Browser -->|"WebSocket (nếu bật)"| API
    API --> MW --> SVC
    SVC -->|"Knex"| DB
    SVC --> Storage
    API -. "hook / flow / extension" .-> Ext
    Test -->|"HTTP + assertions"| Sandbox
    Sandbox --> API
    Sandbox --> DB
```

Trong cấu hình triển khai của repository, Directus API/Admin được đóng gói trong service `directus` và database ở
service `db`; trình duyệt là client bên ngoài. Sơ đồ cũng thể hiện sandbox E2E như một môi trường kiểm thử riêng, không
phải thành phần của production.

### Module liên quan trực tiếp đến kiểm thử

1. **`app/src/router.ts` và `app/src/routes/`** — điều hướng setup/login và route private. Kiểm thử UI cần phân biệt
   trang public, trạng thái chưa xác thực và route yêu cầu đăng nhập.
2. **`api/src/controllers/auth.ts` cùng `api/src/auth/`** — endpoint login/refresh/logout và driver đăng nhập. E2E kiểm
   tra token/cookie, lỗi thông tin sai và vô hiệu hóa session.
3. **`api/src/controllers/items.ts`** — nhận REST CRUD/batch, từ chối thao tác trực tiếp trên system collection và gọi
   service item. Là điểm vào chính của kiểm thử CRUD.
4. **`api/src/services/` và middleware quyền truy cập** — xử lý accountability, policy, giới hạn bản ghi/field; cần kiểm
   thử cả quyền được phép và bị từ chối.
5. **`tests/e2e/` + `tests/sandbox/`** — Vitest chạy qua SDK/HTTP trên API và database tách biệt; tạo schema snapshot và
   fixtures để kiểm thử tích hợp mà không ghi vào database đang dùng.

## C. Môi trường, lệnh và bằng chứng

### Phiên bản và dịch vụ

| Thành phần                         | Giá trị quan sát/cấu hình                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------------- |
| Node.js yêu cầu bởi repository     | 22                                                                                          |
| Node.js đã dùng cho kiểm thử       | 22.23.3, tải từ bản phân phối chính thức và xác minh SHA-256; chỉ đặt trong thư mục session |
| pnpm                               | 10.27.0 (`packageManager` tại root)                                                         |
| Docker Engine / Compose            | 29.4.1 / 5.1.3                                                                              |
| Directus source packages           | `@directus/api` 40.0.0; `@directus/app` 18.1.0                                              |
| Image tag trong compose triển khai | `directus-local:12.5.0` (tag cấu hình local; không đồng nhất với phiên bản package source)  |
| Database trong compose triển khai  | PostgreSQL 17 Alpine, volume bền vững                                                       |
| Cổng API/Admin                     | `8055`                                                                                      |

Không đưa nội dung `.env`, token, mật khẩu database hoặc thông tin cá nhân vào báo cáo. Cấu hình triển khai lấy từ
`.env`; biến bắt buộc gồm `DB_PASSWORD`. Thông tin tài khoản QA local được lưu riêng trong
[test-seed-data.md](./test-seed-data.md); không dùng credentials đó ngoài instance local phục vụ kiểm thử.

### Lệnh cài đặt, build và chạy

Chạy từ thư mục gốc repository trên Windows PowerShell:

```powershell
pnpm install --frozen-lockfile
pnpm run build
docker compose -f docker-compose.deploy.yml up --build -d
```

Theo dõi và dừng stack:

```powershell
docker compose -f docker-compose.deploy.yml ps
docker compose -f docker-compose.deploy.yml logs -f directus
docker compose -f docker-compose.deploy.yml down
```

`docker-compose.deploy.yml` yêu cầu `DB_PASSWORD` trong `.env`, chờ healthcheck PostgreSQL thành công rồi mới khởi chạy
Directus. Lần chạy đầu tiên cần hoàn tất quy trình setup Directus; compose này không khai báo bộ seed nội dung nghiệp
vụ. Không chạy `down -v` nếu cần giữ database/uploads/extensions.

Lệnh dev theo scripts hiện có:

```powershell
$env:NODE_ENV = 'development'
$env:SERVE_APP = 'true'
pnpm --filter @directus/api exec tsx watch --ignore extensions --clear-screen=false src/start.ts
pnpm --filter @directus/app test
pnpm --filter @directus/api test
```

Lệnh dev trên đặt biến môi trường theo cú pháp PowerShell; cần có database/configuration phù hợp. E2E sandbox dùng
database riêng, bootstrap schema và fixtures:

```powershell
pnpm --filter e2e build
$env:CONFIG_PATH = Join-Path $env:TEMP 'directus-e2e-no-env'
$env:DB_FILENAME = './e2e-validation.sqlite'
pnpm --filter e2e exec vitest run --project sqlite `
  tests/auth/rest.test.ts `
  tests/endpoints/items/crud.test.ts `
  tests/permissions/permissions.test.ts
```

`CONFIG_PATH` phải trỏ tới file không tồn tại để sandbox không nạp `.env` của stack triển khai; đặt `DB_FILENAME` riêng
để không dùng database của ứng dụng. Trong lần xác minh dưới đây, sandbox bật license mock để kiểm thử policy có
entitlement; không bật các service tùy chọn không liên quan đến ba luồng này.

Trên Docker host hiện tại, lệnh test với cấu hình harness mặc định chưa chạy được do container RustFS tùy chọn không
khởi động. Kết quả PASS dưới đây được thu khi tạm thu hẹp `extras` của `tests/e2e/setup/global-setup-one.ts` còn license
mock; file này đã được khôi phục nguyên trạng. Để lặp lại đúng kết quả trên host này, cần tạm tắt các extras không liên
quan theo cách tương tự hoặc khắc phục image RustFS trước khi chạy; không giữ thay đổi harness tạm thời trong commit.

### Các luồng nghiệp vụ cần có bằng chứng E2E

| Luồng                 | Kịch bản E2E trong repository                                                                                | Điều kiện pass                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Đăng nhập và xác thực | `tests/e2e/tests/auth/rest.test.ts` — đăng nhập email/password rồi đọc `users/me`                            | Login thành công; endpoint xác thực trả đúng user; token sai bị từ chối  |
| CRUD nội dung         | `tests/e2e/tests/endpoints/items/crud.test.ts` — tạo, đọc, cập nhật, xóa item trên collection tạm            | Giá trị đọc/cập nhật khớp; bản ghi đã xóa không còn đọc được             |
| Kiểm soát quyền       | `tests/e2e/tests/permissions/permissions.test.ts` — user policy không quyền / chỉ create / chỉ read / update | Hành động được cấp quyền thành công; hành động không được cấp bị từ chối |

Các test trên chạy trên sandbox E2E và schema/records tạm. Kết quả của chúng không được suy ra từ việc test file tồn
tại; trạng thái thực thi được ghi nhận riêng bên dưới.

### Bằng chứng runtime thu thập được

Ngày **2026-10-11**, trên `http://localhost:8055`, các request GET an toàn sau trả:

| Probe                              |            Kết quả | Diễn giải                                                                         |
| ---------------------------------- | -----------------: | --------------------------------------------------------------------------------- |
| `GET /server/ping`                 | `200`, body `pong` | API nhận request và trả health response                                           |
| `GET /server/info`                 |              `200` | Endpoint thông tin server trả lời                                                 |
| `GET /admin/`                      |              `200` | Admin UI shell được phục vụ                                                       |
| `GET /users/me` không kèm xác thực |              `401` | Endpoint người dùng không công khai; từ chối unauthenticated request đúng kỳ vọng |

Docker cho thấy service Directus và PostgreSQL đang chạy; PostgreSQL báo healthy. Các probe này xác nhận service đang
hoạt động và ranh giới unauthenticated cơ bản, nhưng **không thay thế kết quả ba luồng nghiệp vụ E2E**.

### Kết quả thực thi E2E

**PASS — 3 file, 32/32 test** với Node 22.23.3 và SQLite sandbox cô lập:

```text
Test Files  3 passed (3)
Tests       32 passed (32)
Exit code   0
```

Bao gồm login/refresh/logout, item CRUD và các trường hợp permission. Trong lần chạy này, `extras` của harness tạm chỉ
bật license mock vì image RustFS tùy chọn `rustfs/rustfs:1.0.0-rc.6` trên Docker host không khởi động được
(`unable to find user rustfs`); cấu hình test harness đã được khôi phục sau khi chạy. Do đó kết quả trên không xác nhận
tích hợp RustFS/Redis/MailDev/SAML. Sandbox sử dụng `CONFIG_PATH` không tồn tại và file SQLite riêng; database trên cổng
`8055` không được dùng để ghi test. File SQLite tạm đã được dọn sau khi chạy.

Build nền tảng trước kiểm thử: `pnpm run build` thành công trên 39 workspace projects; `pnpm --filter e2e build` cũng
thành công. Có cảnh báo deprecated `res.clearCookie` khi chạy auth tests; cảnh báo không làm test fail và chưa thuộc
phạm vi thay đổi tài liệu này.

## D. Kỹ thuật DAST: phạm vi, giả định, rủi ro và tiêu chí

### Nguyên lý và lý do chọn

DAST (Dynamic Application Security Testing) gửi request đến ứng dụng đang chạy, quan sát HTTP response, headers,
cookies, lỗi và hành vi điều hướng để phát hiện vấn đề có thể khai thác từ góc nhìn bên ngoài. DAST bổ sung cho unit/E2E
và static analysis: nó kiểm tra ứng dụng đã được cấu hình và khởi chạy thật, nhưng không chứng minh mọi nhánh code an
toàn.

Chọn **OWASP ZAP Baseline Scan** làm bước đầu vì đây là passive scan, thích hợp cho smoke security test trên ứng dụng
đang chạy và không chủ động gửi payload tấn công. Với nhu cầu kiểm tra sâu hơn, chỉ chạy active scan trên clone có
DB/fixture cô lập và được phê duyệt riêng.

**Trạng thái scan:** chưa chạy ZAP trong lượt này. Các HTTP probe ở mục C là health/smoke checks, không phải kết quả
DAST; command, phạm vi và tiêu chí bên dưới là quy trình thực hiện dự kiến.

### Phạm vi và giả định

- Target mặc định: `http://localhost:8055`; chỉ quét instance do nhóm sở hữu/được phép kiểm thử.
- Endpoint trọng tâm: Admin UI, `/server/*`, `/auth/*`, `/users/me`, REST/GraphQL và các collection kiểm thử đã tạo.
- Dùng test account tối thiểu quyền; cấu hình authenticated context riêng nếu cần quét sau đăng nhập. Không đưa token
  hoặc mật khẩu vào tham số dòng lệnh/báo cáo.
- Giả định app, DB, schema và dữ liệu có thể khôi phục; test account không phải tài khoản production.
- Baseline passive scan không đủ để kết luận kiểm soát authorization; kiểm tra quyền của các luồng vẫn phải được xác
  nhận bằng E2E/kiểm thử phân quyền.

### Cách chạy an toàn

Chỉ chạy baseline khi target thuộc quyền kiểm soát của nhóm. Tạo thư mục output trước, sau đó từ PowerShell:

```powershell
New-Item -ItemType Directory -Force .\artifacts | Out-Null
docker run --rm -t `
  -v "${PWD}\artifacts:/zap/wrk/:rw" `
  ghcr.io/zaproxy/zaproxy:stable `
  zap-baseline.py -t http://host.docker.internal:8055 -m 5 `
  -r zap-baseline.html -J zap-baseline.json
```

Lưu HTML/JSON làm bằng chứng, loại bỏ cookie/token/PII trước khi chia sẻ. Không chạy active scan, fuzzing, brute force
hoặc tải cao lên database/instance dùng chung. Nếu baseline cần xác thực, cấp session test qua cơ chế ZAP context thay
vì nhúng credential vào lệnh.

### Pass/fail

**Pass** khi tất cả điều kiện sau được thỏa mãn:

1. Target và phiên bản build được ghi nhận; scan kết thúc đầy đủ, report được lưu.
2. Không có phát hiện Critical/High đã xác nhận.
3. Phát hiện Medium được sửa hoặc có ghi nhận triage, lý do chấp nhận, người phê duyệt và thời hạn xử lý; không có
   Medium chưa triage.
4. Request chưa xác thực không đọc được dữ liệu/capability chỉ dành cho user đã đăng nhập; không lộ token, secret, stack
   trace hoặc dữ liệu nhạy cảm.
5. App/API vẫn healthy sau scan; dữ liệu kiểm thử và dịch vụ không bị hỏng.

**Fail** nếu có Critical/High đã xác nhận, lộ dữ liệu/secret, vượt quyền, lỗi khiến app không khả dụng, report không đầy
đủ, hoặc còn Medium chưa được xử lý/triage. Báo cáo ZAP không có alert không đồng nghĩa đã chứng minh ứng dụng không có
lỗ hổng. Ghi lại tag/digest image ZAP thực tế vì tag `stable` có thể thay đổi theo thời gian.

### Rủi ro và giới hạn

- Spider có thể bỏ sót route yêu cầu đăng nhập, route sinh động, GraphQL operation hoặc tính năng chỉ xuất hiện trong UI
  sau setup.
- False positive cần xác minh bằng request/response; false negative vẫn có thể tồn tại do giới hạn coverage.
- Active scan có thể sửa/xóa dữ liệu, gửi thông báo hoặc kích hoạt flow; chỉ chạy trên bản sao cô lập.
- Các dịch vụ tích hợp (SSO, mail, object storage) có thể phát sinh side effect; mặc định loại khỏi active scan.
- Kết quả DAST gắn với cấu hình và thời điểm chạy; cần chạy lại sau thay đổi về auth, permission, middleware, routes
  hoặc exposure ra Internet.

## E. Cụm 1 — Quản lý tệp và Cổng API

> **Trạng thái:** đặc tả và ba test tự động đã được bổ sung; chưa có kết quả chạy test, kiểm tra Postman hoặc log/ảnh
> minh chứng. Yêu cầu ban đầu gọi nhóm nội dung này là “Cụm 3”; tài liệu giữ tên **Cụm 3 — FILE/API**.

Các request phải nhắm tới instance local/được nhóm cho phép kiểm thử. Dùng test account và collection/file fixture
riêng; không đưa token, mật khẩu hoặc dữ liệu cá nhân vào log/ảnh chia sẻ.

| Test case                               | Input                                                                                                                                                                                                                               | Precondition                                                                                                                                                                    | Invariant / kỳ vọng                                                                                                                                                                                                                                                              |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **FILE-01 — Upload file hợp lệ**        | `POST /files`, `Authorization: Bearer <test-token>`, `Content-Type: multipart/form-data`, trường file `file` chứa fixture hợp lệ theo loại/kích thước được cấu hình.                                                                | Directus và storage test đang healthy; token còn hiệu lực có quyền tạo file; fixture không chứa dữ liệu nhạy cảm; giới hạn upload được ghi nhận.                                | Response thành công trả metadata và ID file hợp lệ; metadata khớp fixture; file được lưu ở storage test và có thể đọc lại theo quyền. Không tạo bản ghi/file trùng ngoài thao tác được gửi.                                                                                      |
| **FILE-02 — Chặn upload không token**   | Cùng request multipart hợp lệ như FILE-01 nhưng bỏ `Authorization` (không gửi token/cookie xác thực).                                                                                                                               | Dùng instance/storage test cô lập; endpoint yêu cầu xác thực và không cấu hình public upload; ghi nhận trạng thái file trước request hoặc dùng fixture có thể đối chiếu.        | Request bị từ chối (`401` trong test sandbox); không trả ID thành công; không tạo metadata hay object trong storage. Không phản hồi token, secret hoặc stack trace.                                                                                                              |
| **API-01 — Kiểm tra CORS và rò rỉ lỗi** | Gửi `OPTIONS` preflight tới endpoint API với `Origin` được phép, `Access-Control-Request-Method`/`Headers` phù hợp; lặp lại với Origin không được phép. Gửi thêm request lỗi đầu vào vô hại tới route kiểm thử để xem response lỗi. | Đã xác định `CORS_ORIGIN`/allowlist kỳ vọng và route hợp lệ trên instance; dùng Origin kiểm thử, không thay đổi cấu hình production; bật ghi nhận response headers/status/body. | Origin được phép chỉ nhận `Access-Control-Allow-Origin` đúng policy; Origin không được phép không được cấp quyền CORS. Response lỗi không lộ stack trace, đường dẫn nội bộ, secret, token hay thông tin nhạy cảm; lỗi vẫn dùng status/body phù hợp và không làm API mất healthy. |

### Các hàm test tự động

- [x] FILE-01: kiểm tra metadata và nội dung upload đọc lại được trong storage test.
- [x] FILE-02: kiểm tra request thiếu token bị từ chối và không tạo metadata.
- [x] API-01: kiểm tra preflight với Origin cho phép/không cho phép và response lỗi không chứa dấu hiệu stack/path nội
      bộ.
- [ ] Ghi rõ tên file, lệnh chạy, môi trường và kết quả thật; không đánh dấu PASS chỉ vì test đã được khai báo.

Ba test nằm trong `tests/e2e/tests/endpoints/files/files.sb.test.ts`, chạy trong sandbox riêng; FILE-01 dọn file đã
upload trong hook cleanup của suite. Từ thư mục gốc repo, chạy bằng
`pnpm --filter e2e exec vitest run --project sqlite-sb tests/endpoints/files/files.sb.test.ts`.

**Validation:** Đã tải Node.js v22.23.5 portable vào thư mục phiên làm việc, dùng pnpm v10.27.0 theo cấu hình repo, khôi
phục dependency bằng `pnpm install --frozen-lockfile` và build sandbox, SDK cùng các workspace dependency cần thiết.
Vitest tìm thấy 19 test trong file, nhưng toàn bộ bị skip vì sandbox setup thất bại: Docker Desktop báo không thể khởi
động; WSL chưa được cài đặt. Không có test case FILE/API nào được thực thi hoặc đánh dấu PASS/FAIL. Chưa gửi Postman
request vì không có instance test đang chạy.

### Kiểm tra thủ công bằng Postman

- [ ] Tạo request `POST {{baseUrl}}/files`, chọn `form-data`, thêm key `file` kiểu **File**, đính kèm fixture an toàn.
- [ ] Gửi một lần với token test có quyền (FILE-01), rồi gửi lại không có Authorization (FILE-02); đối chiếu status,
      response body và việc file có/không tồn tại.
- [ ] Gửi `OPTIONS` tới route API với Origin nằm trong allowlist và một Origin ngoài allowlist; kiểm tra
      `Access-Control-Allow-Origin`, method và headers được cho phép.
- [ ] Gửi request lỗi đầu vào vô hại; kiểm tra status/body không lộ stack trace hoặc dữ liệu nhạy cảm.
- [ ] Lưu Postman collection/environment đã loại bỏ credential, request/response log đã che token/PII, và ảnh chụp minh
      chứng vào `artifacts/cluster-1/`. Chỉ ghi nhận kết quả sau khi request thực sự chạy; không lưu secret trong
      collection hoặc ảnh.

**Bằng chứng hiện có:** [Postman collection](../artifacts/cluster-1/postman/member3-file-api.postman_collection.json) và
[log thực thi BLOCKED](../artifacts/cluster-1/execution/member3-cli-blocked.log) đã được tạo. Collection cần import và
điền environment không chứa credential trước khi chạy; ảnh Postman chưa thể tạo khi instance test không chạy.

## F. Hướng dẫn tổng hợp findings cấu hình

Tài liệu hiện ghi nhận ZAP Baseline **chưa chạy** và chưa có nội dung chi tiết cho Finding #01/#02. Vì vậy chưa thể kết
luận nguyên nhân gốc rễ cụ thể mà không suy đoán. Khi có report ZAP và cấu hình liên quan, điền từng finding theo mẫu:

| Finding | Cảnh báo / bằng chứng cụ thể              | Cấu hình gây ra | Root cause đã xác minh                                                            | Ảnh hưởng     | Khuyến nghị / trạng thái                                        |
| ------- | ----------------------------------------- | --------------- | --------------------------------------------------------------------------------- | ------------- | --------------------------------------------------------------- |
| #01     | Chưa có report hoặc alert ID để đối chiếu | Chưa xác minh   | Chưa kết luận — cần alert đầy đủ, request/response và cấu hình tại thời điểm scan | Chưa đánh giá | Bổ sung bằng chứng; xác minh trên instance local rồi mới triage |
| #02     | Chưa có report hoặc alert ID để đối chiếu | Chưa xác minh   | Chưa kết luận — cần alert đầy đủ, request/response và cấu hình tại thời điểm scan | Chưa đánh giá | Bổ sung bằng chứng; xác minh trên instance local rồi mới triage |

Root cause chỉ được ghi là đã xác minh khi nêu được cấu hình/giá trị thực tế, đường đi tạo ra cảnh báo, và bằng chứng
phân biệt lỗi cấu hình với false positive. Không đưa giá trị secret vào báo cáo; có thể nêu tên biến/cấu hình và đã che
giá trị. Sau khi sửa, chạy lại probe/scan phù hợp và liên kết kết quả xác minh.

## G. Metrics / Coverage — tổng hợp ba cụm

Điền số liệu từ kết quả thực thi và bằng chứng của từng cụm. `Chưa có dữ liệu` không tương đương với 0% hoặc PASS.

| Cụm              | Test case đã đặc tả          | Test đã chạy        | PASS                | FAIL                | BLOCKED / chưa chạy | Coverage (đã chạy / đã đặc tả) | Bằng chứng                           |
| ---------------- | ---------------------------- | ------------------- | ------------------- | ------------------- | ------------------- | ------------------------------ | ------------------------------------ |
| Cụm 3 — FILE/API | 3 (FILE-01, FILE-02, API-01) | 0 được xác nhận     | 0 được xác nhận     | 0 được xác nhận     | 3 BLOCKED           | 0/3 đã xác nhận                | Log Docker; chưa có Postman log/ảnh  |
| Cụm 2            | Chưa có dữ liệu              | Chưa có dữ liệu     | —                   | —                   | Chưa có dữ liệu     | Chưa tính được                 | Chưa cung cấp                        |
| **Tổng**         | **Chưa đủ dữ liệu**          | **Chưa đủ dữ liệu** | **Chưa đủ dữ liệu** | **Chưa đủ dữ liệu** | **Chưa đủ dữ liệu** | **Chưa tính được**             | **Cần bổ sung bằng chứng cả ba cụm** |

Coverage theo test case = số test case đã chạy có kết quả lưu được / tổng số test case đã đặc tả. Báo cáo riêng tỷ lệ
PASS trên số đã chạy để không làm các test chưa chạy biến mất khỏi mẫu số. Cập nhật bảng sau khi nhập kết quả của Cụm 1,
Cụm 2, test tự động FILE/API và kiểm tra Postman; liên kết log/ảnh đã loại credential, PII.
