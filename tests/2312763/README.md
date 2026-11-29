# Thành viên 1 — Xác thực và định danh

Thư mục này chứa test tự động cho ba kịch bản xác thực Directus.

| Test case | Input                                                      | Điều kiện trước                            | Kết quả/invariant                                                                              |
| --------- | ---------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| AUTH-01   | Email và mật khẩu Admin hợp lệ                             | Directus local sẵn sàng; Admin đã được tạo | HTTP 200; trả access token; không lộ lỗi nội bộ                                                |
| AUTH-02   | Email QA hợp lệ và mật khẩu sai                            | QA Tester đang active                      | HTTP 401; không trả access token hoặc stack trace                                              |
| AUTHZ-01  | Token Admin/QA hợp lệ, thiếu token, token giả hoặc hết hạn | Admin và QA đăng nhập được                 | Token hợp lệ chỉ trả danh tính được phép; token thiếu/giả/hết hạn bị từ chối bằng HTTP 401/403 |

## Chuẩn bị

Yêu cầu Node.js 22, pnpm `10.27.0`, Docker Engine và Docker Compose v2. Hướng dẫn tạo `.env`, `.env.dast`, khởi chạy
Directus, tạo tài khoản và cấu hình dữ liệu mồi nằm tại [hướng dẫn chạy lại](../../docs/section-h-reproducibility.md).
Chỉ dùng instance local; test từ chối target không phải localhost.

Sau khi Directus sẵn sàng, có thể tạo QA Tester và post fixture bằng script ở thư mục gốc:

```powershell
node scripts/provision-all.mjs
```

Script cập nhật tài khoản QA và cấu hình collection trong `.env.dast`; không đưa mật khẩu hay token vào log.

## Chạy test

Chạy riêng ba test của Thành viên 1 hoặc toàn bộ 9 test từ thư mục gốc repo:

```powershell
pnpm test:dast:member1
pnpm test:dast
```

Để lưu log/report, chạy OWASP ZAP OpenAPI scan:

```powershell
New-Item -ItemType Directory -Force artifacts | Out-Null
pnpm test:dast 2>&1 | Tee-Object artifacts/node-dast.log
./scripts/run-zap-all.ps1
```

Log và báo cáo được giữ trong `artifacts/`, thư mục này bị Git ignore. Không commit `.env.dast` hoặc bất kỳ file nào
chứa credential hay token.
