# Thành viên 2: Phân quyền và truy vấn động

Bộ test dùng `node:test` để kiểm tra ba kịch bản DAST được giao: AUTHZ-02, QUERY-01 và QUERY-02. Các test chỉ gửi
request đọc sau bước đăng nhập; không tạo hoặc xóa dữ liệu.

## Test model và dữ liệu

| Mã       | Input                                                                 | Precondition                                                                                                        | Expected result / invariant                                                                                                                                 | Dữ liệu test                                                                                             |
| -------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| AUTHZ-02 | `GET /collections` lần lượt bằng admin token, QA token và không token | Directus healthy; admin và QA Tester hoạt động; QA chỉ được phép xem các collection trong `DAST_TESTER_COLLECTIONS` | Admin nhận HTTP 200 và tối thiểu số collection cấu hình; QA nhận HTTP 200 và danh sách collection khớp chính xác cấu hình; anonymous nhận HTTP 401 hoặc 403 | Danh sách collection thực tế trong `.env.dast`; permission metadata cần thiết gồm `directus_collections` |
| QUERY-01 | `GET /items/posts?filter[title][_eq]=DAST sample post` bằng QA token  | Collection `posts` tồn tại; QA có quyền read; fixture có tiêu đề đã cấu hình                                        | HTTP 200; trả ít nhất một item; tất cả item có `title` khớp tuyệt đối                                                                                       | Bài viết `DAST sample post`                                                                              |
| QUERY-02 | Cùng endpoint với giá trị `DAST harmless' OR '1'='1`                  | Như QUERY-01; dữ liệu thử nghiệm có thể đọc                                                                         | HTTP 200 hoặc 400, không phải 5xx; không lộ lỗi PostgreSQL/Knex/stack trace; nếu 200 thì mọi item vẫn phải khớp đúng chuỗi lọc                              | Chuỗi SQLi chỉ là giá trị filter, không thực thi SQL tùy ý                                               |

## Chuẩn bị và dependency

- Docker Engine và Docker Compose; Directus chạy tại `http://localhost:8055` (hoặc cổng local đã cấu hình, hiện là 8056
  cho stack `directus-dast`).
- Node.js 22; không cần thư viện npm bổ sung. Test dùng `node:test`, `fetch`, `URLSearchParams` tích hợp sẵn.
- Tài khoản admin có `admin_access=true`.
- Collection `posts` có field `title` và bài viết fixture `DAST sample post`.

Tạo file cấu hình cục bộ từ mẫu:

```powershell
Copy-Item .\.env.dast.example .\.env.dast
```

Điền email và mật khẩu admin local trong `.env.dast`, sau đó khởi tạo fixture, role và tài khoản QA giới hạn quyền bằng:

```powershell
node .\scripts\provision-member2.mjs
```

Script tạo hoặc xác nhận bài viết fixture, cấp quyền read cho `posts` và metadata cần thiết để gọi `/collections`, rồi
tạo/cập nhật `qa.tester@example.com`. Mật khẩu QA được sinh ngẫu nhiên và lưu trong `.env.dast`; file này bị Git bỏ qua.
Không commit mật khẩu hoặc token. Script cập nhật `DAST_TESTER_COLLECTIONS` theo danh sách Directus thực sự trả về cho
QA.

## Chạy test và lưu log

Chạy từ thư mục gốc repository:

```powershell
New-Item -ItemType Directory -Force .\artifacts | Out-Null
pnpm test:dast:member2 2>&1 | Tee-Object .\artifacts\member-2-node-test.log
```

Lệnh Node.js trực tiếp tương đương:

```powershell
node --test --test-reporter=spec .\tests\member-2\directus-dast.test.mjs
```

Để tạo báo cáo JUnit cho CI:

```powershell
node --test --test-reporter=junit .\tests\member-2\directus-dast.test.mjs > .\artifacts\member-2-junit.xml
```

Đính kèm log đầu ra và báo cáo JUnit vào Phần G. Bộ test này bao phủ 3/3 test case của Thành viên 2; không dùng kết quả
của nó để khẳng định các test của thành viên khác đã đạt.

Từ thư mục gốc repository, `pnpm test:dast` chạy tường minh ba bộ Node DAST, tổng cộng 9 test. Không dùng `node --test`
trần ở repo root: Node tự dò thêm các file `.test.ts` của Vitest vốn cần resolver của Vitest. Test E2E filename/path
hiện có thể chạy riêng bằng `pnpm test:e2e:files`; test này cần `pnpm install`, `pnpm build` và Docker theo
[hướng dẫn E2E](../e2e/readme.md).

### Kết quả lần chạy hiện tại

Ngày 2026-11-28, ba test chạy bằng Node.js `22.23.3` trong container `directus-dast`: AUTHZ-02, QUERY-01 và QUERY-02 đều
đạt (`3 passed, 0 failed`). Execution log: [member-2-node-test.log](../../artifacts/member-2-node-test.log). Máy host
hiện dùng Node.js `24.13.0`, vì vậy lệnh `pnpm test:dast:member2` yêu cầu chạy trên Node.js 22.

## Quét OpenAPI bằng OWASP ZAP

Script chạy ZAP API Scanner trên OpenAPI tại `/server/specs/oas`, xuất báo cáo HTML và JSON vào `artifacts/`:

```powershell
$env:DAST_BASE_URL = 'http://localhost:8055'
.\scripts\run-zap-member2.ps1
docker image inspect ghcr.io/zaproxy/zaproxy:stable --format '{{index .RepoDigests 0}}'
```

ZAP API Scanner gửi probe chủ động. Chỉ quét instance local cô lập với dữ liệu thử nghiệm có thể khôi phục; không dùng
trên production hoặc instance dùng chung. Ghi digest image ZAP cùng báo cáo vì tag `stable` có thể thay đổi.

### Kết quả đã ghi nhận

Lần quét ngày 2026-11-28 trên stack local `directus-dast` (cổng 8056) nhập 19 URL và kiểm tra 71 URL. ZAP ghi nhận 116
rule pass, 0 `FAIL`, 4 nhóm `WARN` và 0 lỗi chạy scan. Các cảnh báo là thiếu `Cross-Origin-Resource-Policy`, thiếu
`X-Content-Type-Options`, lộ header `X-Powered-By` trên một số phản hồi, và content type bất ngờ ở hai URL. Xem
[HTML report](../../artifacts/zap-member-2.html), [JSON report](../../artifacts/zap-member-2.json),
[execution log](../../artifacts/zap-member-2-scan.log) và
[thông tin lần chạy](../../artifacts/member-2-zap-context.txt).

Đây là kết quả trên bề mặt có trong OpenAPI của instance tại thời điểm quét; nó không thay thế các test xác thực phân
quyền và truy vấn. Node test suite chưa được chạy vì thiếu cấu hình admin/QA hợp lệ trong `.env.dast`.

## Tái lập

Repository ghim Node.js major version 22 và pnpm `10.27.0` trong `package.json`; lockfile được quản lý bởi
`pnpm-lock.yaml`. Compose triển khai dùng Directus image tag `directus-local:12.5.0` và PostgreSQL `17-alpine`. Ghi
commit đã kiểm thử bằng `git rev-parse HEAD`; trên máy sạch dùng `git checkout <commit-sha>`, cấu hình `.env.dast`, khởi
chạy Docker Compose theo [hướng dẫn cài đặt](../../docs/docker-installation.md), rồi chạy lại lệnh test và ZAP ở trên.
