# Tài khoản seed kiểm thử Directus

Tài liệu này ghi nhận tài khoản QA đã tạo trên instance Directus local được cấu hình bằng `docker-compose.deploy.yml`.
Tài khoản đã được xác minh đăng nhập thành công vào `http://localhost:8055` ngày 2026-10-13.

## Thông tin đăng nhập

| Trường     | Giá trị                            |
| ---------- | ---------------------------------- |
| URL        | `http://localhost:8055/admin/`     |
| Email      | `qa.tester@example.com`            |
| Mật khẩu   | `7GrIo0Ar6Gc8Yx0YH1gLMvPLECs7jGiK` |
| Trạng thái | Active                             |
| Role       | `QA Tester Local`                  |

Nhập email và mật khẩu trên ở trang đăng nhập Admin App. Mật khẩu phân biệt chữ hoa/chữ thường.

## Quyền và phạm vi sử dụng

Role `QA Tester Local` có `app_access` bật và `admin_access` tắt. Đây là tài khoản không phải admin để xác nhận luồng
đăng nhập và truy cập ứng dụng; tài khoản không được cấp quyền CRUD trên các collection. Dùng tài khoản admin riêng để
quản trị schema hoặc thiết lập permission cho dữ liệu thử nghiệm. Không dùng seed này làm tài khoản production, tài
khoản dùng chung bên ngoài nhóm, hoặc credential cho DAST trên hệ thống không được phép.

Thông tin này được tạo cho môi trường local phục vụ kiểm thử. Trước khi public repository, chia sẻ ra ngoài, hoặc chuyển
instance ra khỏi máy cá nhân, hãy đổi mật khẩu bằng secret riêng hoặc xóa user và role trong Admin App tại **User
Directory → Users** và **User Directory → Roles**. Dữ liệu user/role được lưu trong PostgreSQL named volume, nên vẫn còn
sau khi restart/recreate container.

## Tái tạo trên một database Directus mới

1. Khởi chạy stack và bootstrap database theo [hướng dẫn cài đặt Docker](./docker-installation.md).
2. Đặt một mật khẩu local mới mạnh trong password manager; không commit secret production vào repository.
3. Tạo role app-only và ghi lại UUID CLI trả về:

   ```powershell
   docker compose -f docker-compose.deploy.yml exec -T directus node cli.js roles create --role "QA Tester Local" --app
   ```

4. Tạo user gắn với role ID vừa nhận:

   ```powershell
   docker compose -f docker-compose.deploy.yml exec -T directus node cli.js users create --email qa.tester@example.com --password "<LOCAL_TEST_PASSWORD>" --role "<ROLE_ID>"
   ```

Lệnh tạo user không idempotent: chỉ chạy khi email chưa tồn tại. Không đưa mật khẩu thật vào script được commit. Lệnh
trên nhận mật khẩu qua tham số tiến trình; trên máy dùng chung hãy thay bằng cơ chế cấp credential được tổ chức phê
duyệt và xóa/rotate mật khẩu sau kiểm thử.

## Bằng chứng xác minh

Đã gọi `POST /auth/login` với credential ở trên và dùng access token nhận được gọi `GET /users/me`; xác nhận đăng nhập
thành công. Role trong database được xác nhận là `admin_access=false`, `app_access=true`. Access token không được ghi
vào tài liệu.

Tài khoản này là seed user để kiểm tra xác thực, không phải seed nội dung nghiệp vụ. Việc này không tạo collection, item
hay dữ liệu demo; hãy dùng schema/fixture riêng khi cần kiểm thử CRUD.
