# Thành viên 3 - Cụm FILE/API

## Phạm vi

- FILE-01: upload file hợp lệ, kiểm tra metadata và nội dung đọc lại.
- FILE-02: upload không token, xác nhận `401` và không tạo file record.
- API-01: preflight CORS cho origin cho phép/bị từ chối và response lỗi không lộ thông tin nội bộ.

## Test tự động

```powershell
$nodeHome = 'C:\path\to\portable-node-v22'
$env:PATH = "$nodeHome;$env:PATH"
pnpm --filter e2e exec vitest run --project sqlite tests/endpoints/files/files.security.test.ts
```

Test nằm tại [files.security.test.ts](../../tests/e2e/tests/endpoints/files/files.security.test.ts). Repo yêu cầu Node
22 và pnpm `>=10 <11`; `packageManager` đang pin pnpm 10.27.0. Lệnh trên phải chạy từ thư mục gốc repo, với Docker
Engine đang hoạt động.

## Postman

Import [member3-file-api.postman_collection.json](postman/member3-file-api.postman_collection.json). Tạo environment
riêng:

- `baseUrl`: URL instance test, ví dụ `http://localhost:8055`.
- `testToken`: static token dành riêng cho môi trường test.

Không lưu token thật trong collection, environment, log hoặc ảnh. Dùng fixture text không chứa dữ liệu cá nhân.

## Bằng chứng

Tài liệu chỉ ghi trạng thái PASS/FAIL sau khi request hoặc Vitest thực sự trả kết quả. Mọi log hiện có phải được lưu
cùng timestamp, lệnh chạy, hostname và phiên bản công cụ; che token, cookie, mật khẩu và thông tin cá nhân.

Các thư mục bằng chứng thực thi:

- `execution/`: log CLI và kết quả Docker.
- `postman/`: collection và log/ảnh sau khi chạy thực tế.
- `screenshots/`: ảnh chụp response Postman sau khi test chạy.
