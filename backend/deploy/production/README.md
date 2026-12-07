# HANDY GO — Production Backend

## Cụm production

| Host | WireGuard | Thành phần |
| --- | --- | --- |
| VPS1 | 10.77.0.1 | Nginx, API Gateway, Auth, User Trust, Notification |
| VPS2 | 10.77.0.2 | Order, Bidding, Matching, Tracking |
| VPS3 | 10.77.0.3 | Catalog, Payment, Wallet |
| VPS4 | 10.77.0.4 | Message |

Nginx trên VPS1 phục vụ HTTPS cho `API_DOMAIN`. Service cùng VPS dùng Docker DNS. Service khác VPS dùng WireGuard IP. Shared ENV khai báo URL WireGuard cho caller xuyên VPS. Compose ghi đè các URL nội bộ cần thiết, ví dụ Gateway gọi Auth qua `http://auth-service:3001`. Dùng URL gốc để client tự nối đường dẫn API. [Registry service](services.json) · [Compose production](compose.production.yml) · [Nginx routes](nginx/handygo.conf)

## Chuẩn bị hạ tầng

- Cả bốn VPS cần x86_64, Python 3.10+, Docker Engine chạy rootful, Compose 2.30+ và WireGuard. Dùng `azureuser` với quyền chạy Docker và ghi `/opt/handygo/releases`. Workflow gửi bundle và kéo image đã build. [Cài Docker trên Ubuntu](https://docs.docker.com/engine/install/ubuntu/)
- Tạo `/opt/handygo/host.json` với owner `azureuser`, mode `0600` và đúng cặp role/IP trong bảng. Ví dụ VPS1 dùng `{"role":"vps1","private_ip":"10.77.0.1"}`.
- Dùng template WireGuard tương ứng, kiểm tra cả host lẫn container kết nối được tới peer và cấu hình Docker khởi động sau `wg-quick@wg0.service`. Chỉ cho phép SSH từ nguồn quản trị/CI tin cậy, UDP 51820 giữa các peer và TCP 80/443 public trên VPS1. Cổng ứng dụng bind vào IP WireGuard. Kiểm tra cả provider firewall và Docker forwarding. [Template WireGuard](wireguard/) · [Provision VPS4](../../../docs/message-service/VPS4-PROVISIONING.md)
- Đăng nhập GHCR trên mỗi VPS bằng `azureuser`, dùng PAT có `read:packages`. Mỗi VPS có một cặp SSH key riêng cho Actions, với public key trong `authorized_keys` của `azureuser`. Workflow dùng `accept-new` với file known hosts mới cho mỗi job.
- Preflight kiểm tra disk trống tối thiểu 2 GiB và ngân sách RAM theo Compose, cộng 280 MiB cho host và phần bộ nhớ dành cho kiểm tra ENV. Khi dùng swap để đủ ngân sách, xác nhận swap đã bật và Docker hỗ trợ swap limit.

### TLS trên VPS1

- Trỏ DNS của `API_DOMAIN` về VPS1. Cài certificate đúng domain ở `/opt/handygo/tls/fullchain.pem` và key ở `/opt/handygo/tls/privkey.pem`. Tạo `/opt/handygo/acme` để phục vụ ACME webroot. Workflow triển khai Nginx và chạy `nginx -t` trong preflight.
- Với Docker rootful đã xác nhận UID/GID container 101 được ánh xạ trực tiếp, đặt thư mục TLS `azureuser:101` mode `0750` và hai file `root:101` mode `0640`. Kiểm tra mapping và quyền đọc trước khi đổi metadata.
- Cấp certificate lần đầu qua Certbot standalone nếu cổng 80 đang trống. Sau deploy, chạy renewal qua webroot `/var/www/certbot` với mount `/opt/handygo/acme`. Cài lại cả certificate và key với đúng quyền, chạy `nginx -t` rồi reload Nginx. Việc cấp và gia hạn certificate do VPS1 quản lý. [Certbot](https://eff-certbot.readthedocs.io/en/stable/using.html)

## GitHub Environment và ENV ứng dụng

Tạo Environment `production` cho nhánh `release`. Khai báo các secret sau cho cả bốn VPS.

| Secret | Giá trị |
| --- | --- |
| `VPS1_HOST` … `VPS4_HOST` | Public IP hoặc hostname tương ứng |
| `VPS1_SSH_KEY` … `VPS4_SSH_KEY` | Private SSH key đầy đủ, không passphrase |
| `BACKEND_PRODUCTION_ENV` | Toàn bộ nội dung production ENV đã điền theo template |

`API_DOMAIN` là Environment variable tùy chọn, mặc định `handygo.duyaivy.id.vn`. Dùng hostname, không kèm scheme hoặc path. Điền JWT RSA production và credentials thật cho các dependency đang bật. Giữ file ENV ngoài Git. Mỗi dòng theo dạng raw `KEY=value`, không quote bao quanh, không inline comment và không trùng key. Percent-encode username/password trong URL. Compose đặt `PORT` cho từng container. [Template production ENV](env/production.env.example)

### PostgreSQL

| Biến | Cách cấu hình |
| --- | --- |
| `DATABASE_URL_<SERVICE>` | Bắt buộc cho 11 service sở hữu DB. Dùng đúng schema, role runtime có `USAGE` và quyền thao tác dữ liệu cần thiết. Khuyến nghị dùng role có quyền tối thiểu. |
| `DIRECT_URL_<SERVICE>` | URL migration ưu tiên, trỏ vào cùng database. Khuyến nghị dùng role DDL riêng. Khi biến này trống, Prisma dùng `DATABASE_URL_<SERVICE>`. Endpoint được dùng để chạy migration phải hỗ trợ DDL qua kết nối trực tiếp hoặc session pooler. |
| `DB_DDL_VERIFIED_<SERVICE>` | Đặt `true` cho các migration được chạy sau khi xác minh database đích, loại endpoint và quyền DDL. |
| `DB_POOL_*` | Đặt giới hạn pool và số replica theo quota đã xác minh, có phần dự phòng. |

Release mới dùng URL theo service. Khi đổi từ cấu hình cũ, đối chiếu database của release stable và giữ credentials còn cần cho rollback. Preflight xác minh database đích khi đổi URL hoặc dùng URL migration khác. Chuyển dữ liệu sang database khác cần kế hoạch riêng.

Preflight và verifier ghi cảnh báo bảo mật khi role runtime có quyền `CREATE` trên database/schema của service, có đặc quyền cấp hệ thống hoặc không kiểm tra được quyền. Cảnh báo này cho phép rollout tiếp tục. ENV bắt buộc, định dạng URL, schema, kết nối, danh tính database, truy vấn bảng ứng dụng và các điều kiện migration vẫn phải qua kiểm tra.

## Triển khai và kiểm tra

1. Merge PR có Backend CI thành công vào `main`, rồi đưa `main` vào `release` bằng fast-forward hoặc merge để giữ ancestry. Workflow xác minh bằng chứng PR CI trước khi build. `bypass_pr_ci` chỉ dành cho admin dispatch theo quyền đã được workflow xác minh.
2. Push thay đổi backend/workflow lên `release` để deploy thông thường. Với bootstrap hoặc khi migration hash thay đổi, review tính tương thích, kiểm tra backup/PITR rồi dispatch trên `release` với `run_migrations=true`. Để `rollback_release` trống cho deploy mới.
3. Workflow stage và prepare cả bốn host trước khi apply theo thứ tự VPS4 → VPS3 → VPS2 → VPS1. Rollout có migration sẽ dừng container trên host tương ứng trước khi chạy migration. Workflow kiểm tra container, SQL, dependency và public HTTPS trước khi commit stable.
4. Xác nhận trạng thái `STABLE` và không còn `unlock_pending`. Xem artifact `backend-release-<run_id>-<attempt>` để lấy `manifest.json`, `execution.json`, `summary.md` và `deploy.log`. Thực hiện smoke nghiệp vụ theo tính năng đã phát hành. [Backend production workflow](../../../.github/workflows/backend-production.yml) · [Message smoke test](../../../docs/message-service/PRODUCTION-SMOKE-TEST.md)

Thay riêng ENV bằng **Backend production - refresh ENV only** trên `release`, với `mode=refresh` và `confirm=REFRESH_ALL`. Cả bốn host phải có cùng stable release hỗ trợ ENV theo service. Workflow giữ image và Compose đang deploy, không chạy migration. Nếu cần chạy lại recovery của refresh, chọn `mode=recover`, `confirm=RECOVER_ENV` và nhập `recovery_run_id`, `recovery_attempt` của lần chạy gốc. [ENV refresh workflow](../../../.github/workflows/backend-env-refresh.yml)

### Onboarding VPS4

Khi thêm VPS4 lần đầu vào cụm VPS1–VPS3 đã stable, chuẩn bị VPS4 sạch với `host.json`, SSH, WireGuard và ENV Message theo template. VPS4 phải chưa có stable, pending hoặc container thuộc dự án. Dispatch **Backend production** trên `release` với `onboard_vps4=true`, `run_migrations=true` và `rollback_release` trống. Scope migration onboarding gồm Message, Notification, Order và Tracking. Sau khi VPS4 đã stable, dùng luồng deploy thường. [Provision VPS4](../../../docs/message-service/VPS4-PROVISIONING.md)

## Rollback và recovery

Rollback chủ động dùng **Backend production** trên `release` với `rollback_release=<id>` và `run_migrations=false`. Workflow dùng lại digest và ENV snapshot của release đã lưu. DB giữ schema và dữ liệu hiện tại, nên rollback cần migration history tương thích.

- `FAILED_BEFORE_ROLLOUT` — đọc lỗi chuẩn bị bundle hoặc runner trong artifact trước khi chạy lại.
- `FAILED_ROLLBACK_SUCCESS` — bản trước đã được khôi phục và qua các kiểm tra.
- `FAILED_NEEDS_INTERVENTION`, `RECOVERY_REQUIRED` hoặc `unlock_pending` — kiểm tra transaction trước khi deploy tiếp.

Trên mỗi VPS, `/opt/handygo/stable.json` trỏ đến bản stable và `/opt/handygo/pending.json` ghi transaction đang giữ khóa. Bundle đã pin nằm ở `/opt/handygo/releases/<id>/`. Khi còn pending, giữ journal để phục hồi đúng transaction.

Trong **Backend production transaction recovery**, chạy `mode=inspect` với `original_run_id`, `original_attempt`, `transaction` và `target` lấy từ lần chạy gốc. Nếu kế hoạch cho phép khôi phục, chạy lại với `mode=recover` và `confirm=RECOVER_PRODUCTION`. Chế độ `abort-untouched` dùng `confirm=ABORT_UNTOUCHED_SNAPSHOT` và chỉ áp dụng cho snapshot chưa chạm runtime. `migration compatibility not proven` hoặc bootstrap đã chạm runtime mà chưa có bản stable cần operator đối chiếu trạng thái DB, container và journal trước khi can thiệp. [Recovery workflow](../../../.github/workflows/backend-production-recovery.yml)

## Tra lỗi nhanh

| Log hoặc triệu chứng | Kiểm tra |
| --- | --- |
| `database SQL` ở release cũ | Container có thể đã healthy. Kiểm tra kết nối, quyền role runtime và quyền đọc bảng ứng dụng. Với Message, bảng probe là `message.conversations`. |
| `Security warning: PostgreSQL runtime role` | Cảnh báo không chặn deploy. Kiểm tra quyền của role trong `DATABASE_URL_<SERVICE>` khi rà soát bảo mật. |
| `PostgreSQL application table read` | Kiểm tra schema, migration đã áp dụng và quyền `USAGE` trên schema, `SELECT` trên bảng mà verifier đọc. |
| Lỗi Nginx trong prepare | Kiểm tra domain, ngày hết hạn certificate và quyền đọc TLS của user Nginx. |
| Lỗi SSH hoặc gọi service khác VPS | Đọc lỗi theo host trong `deploy.log`. Kiểm tra SSH key, WireGuard, IP đích và firewall từ đúng máy gọi. |
| OOM, timeout hoặc restart | Đối chiếu Docker state, RAM/swap và log container trước khi chạy recovery. |

Smoke public có thể kiểm tra `/health`, `/api/v1/categories` và `/docs` qua domain production. `/api/v1/users/me` thiếu token phải trả `401`. Dùng `compose config --quiet` và chỉ đọc các trường cần thiết của `docker inspect` để tránh ghi ENV hoặc credentials vào log.
