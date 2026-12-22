# HG-100: Rà soát API/Service sử dụng Verifier dùng chung (`TokenVerifierService`)

- **Jira Ticket:** `PBL6 / HG-100` — `[Bảo mật] Access token không kiểm tra session đã thu hồi`
- **Mã phát hiện:** `HG-SEC-002` (`Medium` / `P1`)
- **Ngày kiểm kê:** `22/12/2026`
- **Phạm vi:** Toàn bộ 12 microservice NestJS trong `backend/apps/` (**74 controller** + WebSocket Socket.IO tại `message-service`), thư viện dùng chung `@app/auth` (`backend/libs/auth/`), tuyến proxy `ai-service` (FastAPI) qua `api-gateway`, và cấu hình triển khai (`backend/docker-compose.yml`, `backend/deploy/production/compose.production.yml`, `backend/deploy/production/nginx/handygo.conf`).
- **Mục đích:** Đáp ứng Tiêu chí nghiệm thu #3 của `HG-100` (*"Có danh sách rà soát các API/service dùng verifier dùng chung, ghi rõ API nào đã có session revocation check và API nào chưa"*) và làm đầu vào triển khai cho các bước tích hợp session revocation (ưu tiên **Admin, KYC, Payment, Wallet**).

---

## 1. Tóm tắt kết quả rà soát

- **Nguyên nhân gốc (`HG-SEC-002`):**
  - [`TokenVerifierService.verifyAccessToken`](../../backend/libs/auth/src/token-verifier.service.ts#L35-L65) hiện chỉ xác thực chữ ký `RS256`, `issuer`, `audience`, `exp` và `tokenType` (chặn `refresh`), **chưa kiểm tra trạng thái session (`sid`) đã bị thu hồi hay chưa**.
  - [`JwtAuthGuard.canActivate`](../../backend/libs/auth/src/jwt-auth.guard.ts#L19-L57) và [`GatewayAuthMiddleware.use`](../../backend/apps/api-gateway/src/auth/gateway-auth.middleware.ts#L40-L148) đều phụ thuộc vào `TokenVerifierService.verifyAccessToken` mà không có bước kiểm tra revocation.
- **Hiện trạng áp dụng Session Revocation Check trên toàn hệ thống:**
  - **Đã có (1/12 service — 6 endpoint):** `message-service` (**5 HTTP REST** `/api/v1/conversations*` + **1 Socket.IO WS** `/api/v1/chat/socket.io/`), xác thực qua [`IdentityService.authenticate`](../../backend/apps/message-service/src/identity.ts#L12-L32) → [`AuthorityClient.active`](../../backend/apps/message-service/src/authority.ts#L169-L198) → `POST /api/v1/internal/auth/chat-session` tại `auth-service` ([`SessionService.inspectChatSession`](../../backend/apps/auth-service/src/common/session/session.service.ts#L65-L94)).
  - **Chưa có (11/12 service — 182 endpoint bảo vệ [gồm 4 endpoint Wallet Admin nội bộ] + 2 nhóm tuyến proxy AI KYC/OCR):** Toàn bộ các route bảo vệ tại `api-gateway`, `auth-service`, `user-trust-service`, `payment-service`, `wallet-service`, `catalog-service`, `matching-service`, `order-service`, `bidding-service`, `notification-service`, `tracking-service`.
  - **Nhóm nhạy cảm ưu tiên P1 (80 endpoint + 2 nhóm AI KYC/OCR):**
    - **Admin:** 52 endpoint trên 7 service (`api-gateway`, `user-trust-service`, `payment-service`, `wallet-service`, `catalog-service`, `order-service`, `notification-service`).
    - **KYC:** 3 endpoint user (`user-trust-service`) + 3 endpoint KYC Admin (tính trong nhóm Admin) + 2 nhóm tuyến AI (`/api/v1/identity/verify`, `/api/v1/ocr`).
    - **Payment:** 15 endpoint user + 13 endpoint Payment Admin (tính trong nhóm Admin).
    - **Wallet & Bank Accounts:** 7 endpoint Wallet user (`wallet-service`) + 4 endpoint Wallet Admin nội bộ (tính trong nhóm Admin) + 3 endpoint tài khoản ngân hàng rút tiền (`user-trust-service`).

---

## 2. Kiểm kê các điểm sử dụng `TokenVerifierService`, `JwtAuthGuard` và `AuthModule`

### 2.1. 7 service sử dụng trực tiếp `@app/auth` (loại trừ `*.spec.ts`)

| Service / Lib | Vị trí mã nguồn | Cách thức đăng ký / sử dụng | Đã có Session Revocation Check? |
| :--- | :--- | :--- | :---: |
| `@app/auth` | [token-verifier.service.ts](../../backend/libs/auth/src/token-verifier.service.ts), [jwt-auth.guard.ts](../../backend/libs/auth/src/jwt-auth.guard.ts), [auth.module.ts](../../backend/libs/auth/src/auth.module.ts) | `AuthModule` đăng ký global `APP_GUARD` gồm `JwtAuthGuard` + `PermissionsGuard`. | **Chưa** |
| `api-gateway` | [api-gateway.module.ts](../../backend/apps/api-gateway/src/api-gateway.module.ts), [gateway-auth.middleware.ts](../../backend/apps/api-gateway/src/auth/gateway-auth.middleware.ts) | Provide trực tiếp `TokenVerifierService`; áp dụng `GatewayAuthMiddleware` cho `{*path}` (trừ `POST internal/media/chat/verify`). | **Chưa** |
| `auth-service` | [auth-common.module.ts](../../backend/apps/auth-service/src/common/auth-common.module.ts), [session.service.ts](../../backend/apps/auth-service/src/common/session/session.service.ts) | Import `AuthModule` (global `APP_GUARD`) bảo vệ 4 route `/api/v1/auth/me`, `change-password`, `change-email/*`; `SessionService` chỉ gọi `verifyRefreshToken` trong `rotateSession`. | **Chưa** (với access token) |
| `user-trust-service` | [user-trust-service.module.ts](../../backend/apps/user-trust-service/src/user-trust-service.module.ts), [kyc.module.ts](../../backend/apps/user-trust-service/src/kyc/kyc.module.ts), [reviews.module.ts](../../backend/apps/user-trust-service/src/reviews/reviews.module.ts) | Import `AuthModule` (global `APP_GUARD`) **đồng thời** khai báo lặp `@UseGuards(JwtAuthGuard, PermissionsGuard)` tại các controller (riêng `DELETE /api/v1/workers/me/service-registrations/:id` dựa vào global guard). | **Chưa** |
| `payment-service` | 7 feature module (`commission-rules`, `payment-orders`, `payment-query`, `payouts`, `reconciliation`, `refunds`, `topups`) | Không import `AuthModule` toàn cục; mỗi module tự provide `JwtAuthGuard`, `TokenVerifierService` và gắn `@UseGuards(JwtAuthGuard)` trên controller. | **Chưa** |
| `catalog-service` | [catalog-service.module.ts](../../backend/apps/catalog-service/src/catalog-service.module.ts) | Import `AuthModule` (global `APP_GUARD`) bảo vệ 8 route Admin ghi/xóa (`categories`, `services`). | **Chưa** |
| `matching-service` | [matching-service.module.ts](../../backend/apps/matching-service/src/matching-service.module.ts), [customer-matching.controller.ts](../../backend/apps/matching-service/src/controllers/customer-matching.controller.ts) | Provide trực tiếp `TokenVerifierService`, `JwtAuthGuard` + gắn `@UseGuards(JwtAuthGuard)` trên 2 endpoint. | **Chưa** |
| `message-service` | [main.ts](../../backend/apps/message-service/src/main.ts), [message.module.ts](../../backend/apps/message-service/src/message.module.ts), [identity.ts](../../backend/apps/message-service/src/identity.ts), [authority.ts](../../backend/apps/message-service/src/authority.ts) | Khởi tạo `TokenVerifierService` trực tiếp; `IdentityService.authenticate` kiểm tra RS256 + `tokenType === 'access'` + UUID (`sub`, `userId`, `sid`) + `authority.active(sub, userId, sid)`. | **Có** (Mẫu tham chiếu) |

### 2.2. 5 service không dùng `TokenVerifierService` / `JwtAuthGuard` trực tiếp

| Service | Cơ chế xác thực tại downstream | Ghi chú bảo mật |
| :--- | :--- | :--- |
| `wallet-service` | Kiểm tra `x-internal-secret` (timing-safe) trong mọi handler người dùng/admin/S2S ([trusted-request.util.ts](../../backend/apps/wallet-service/src/common/utils/trusted-request.util.ts), `wallet-query`, `withdrawal`, ...) + đọc `x-user-id`, `x-user-roles`, `x-user-permissions`. | Phụ thuộc hoàn toàn vào `GatewayAuthMiddleware` cho 7 route `/api/v1/wallets/me*`. 4 route Admin (`internal/wallets/:userId/adjustments\|audit-logs`, `internal/dead-letters*`) hiện chưa được proxy ra ngoài Gateway. |
| `order-service` | Admin routes (`admin-orders`, `dashboard`) dùng `TrustedGatewayGuard` + `AdminGuard`; internal dùng `InternalSecretGuard`. 3 controller user (`orders`, `service-requests`, `booking-proposals` — 37 route) chỉ dùng `@CurrentUser()` đọc `x-user-id`/`x-user-roles`, chưa gắn `TrustedGatewayGuard`. | Phụ thuộc hoàn toàn vào `GatewayAuthMiddleware` và ranh giới mạng nội bộ; cần lưu ý hardening bổ sung `TrustedGatewayGuard` cho 3 controller user (ngoài phạm vi trực tiếp HG-SEC-002). |
| `bidding-service` | Các route ghi, `bids/me`, SSE và internal kiểm tra `x-internal-secret`; các route `GET` danh sách/chi tiết bid kiểm tra `isTrustedGateway` trong `BidsService` để mask sealed-bid. 2 route `bidding-status` không kiểm tra secret nội bộ. | Import `@Public()` nhưng không import `AuthModule` (no-op); xác thực hoàn toàn phụ thuộc `GatewayAuthMiddleware`. |
| `notification-service` | Toàn bộ 3 controller người dùng & admin gắn `@UseGuards(TrustedGatewayGuard)`; `POST /api/v1/notifications/admin/broadcast` thêm `@UseGuards(AdminGuard)`. | Phụ thuộc `GatewayAuthMiddleware`, có xác thực `x-internal-secret` đầy đủ. |
| `tracking-service` | Toàn bộ 2 controller (`summary`, `timeline` gồm SSE) gắn `@UseGuards(TrustedGatewayGuard)`. | Phụ thuộc `GatewayAuthMiddleware`, có xác thực `x-internal-secret` đầy đủ. |

---

## 3. Rà soát `PUBLIC_ROUTE_RULES` và Ranh giới mạng / Port trực tiếp

### 3.1. Đánh giá [`PUBLIC_ROUTE_RULES`](../../backend/apps/api-gateway/src/auth/gateway-auth-route.policy.ts)

- **Không mở nhầm route nhạy cảm:** Không có tuyến nào thuộc nhóm **Admin, KYC, Payment, Wallet** bị mở công khai sai quy định (chỉ mở 2 callback VNPAY `GET /api/v1/payments/topups/vnpay/ipn` có xác thực HMAC và `GET /api/v1/payments/topups/vnpay/return` read-only).
- **Các nhóm public hợp lệ:**
  - Auth lifecycle (`POST` exact): `/api/v1/auth/(login|register|verify-email|resend-otp|refresh|logout|forgot-password|verify-reset-otp|reset-password)`.
  - Public catalog (`GET`/`HEAD` prefix): `/api/v1/catalog`, `/api/v1/categories`, `/api/v1/services` (mọi method `POST`/`PUT`/`PATCH`/`DELETE` vẫn bắt buộc JWT).
  - Guest worker discovery (`GET`/`HEAD` exact/regex): 5 tuyến `/api/v1/public/services/*` và `/api/v1/public/workers/*`.
  - Liveness & Docs: `GET`/`HEAD` exact `/health` (subroute `/health/ai` và `POST /health/ai/probe` vẫn bắt buộc JWT + `AdminRoleGuard`), `/docs`, `/docs-json`, `/favicon.ico`, `/dev`.
- **3 điểm ghi nhận thêm:**
  1. `GET /api/v1/services/auth/health` ([api-gateway.controller.ts](../../backend/apps/api-gateway/src/api-gateway.controller.ts)) khớp prefix public `GET /api/v1/services` (chỉ trả trạng thái health `auth-service`).
  2. Prefix `/dev` được chặn 2 lớp trên production: Nginx trả `404` cho `^/dev(/|-|$)` ([handygo.conf](../../backend/deploy/production/nginx/handygo.conf#L64)) và [`DevVideoUploadController`](../../backend/apps/api-gateway/src/dev/dev-video-upload.controller.ts#L19) trả `404` khi `isProduction === true`.
  3. `POST /api/v1/internal/media/chat/verify` được exclude khỏi `GatewayAuthMiddleware` ([api-gateway.module.ts](../../backend/apps/api-gateway/src/api-gateway.module.ts#L74-L77)) nhưng tự kiểm tra `x-internal-secret` bằng `timingSafeEqual` và Nginx ghi đè trắng `X-Internal-Secret`.

### 3.2. Khả năng gọi trực tiếp bỏ qua `api-gateway` (`payment-service`, `user-trust-service`, `wallet-service`)

- **Production ([compose.production.yml](../../backend/deploy/production/compose.production.yml) & [handygo.conf](../../backend/deploy/production/nginx/handygo.conf)):**
  - Chỉ **Nginx** mở cổng công khai `80`/`443` và chủ động xóa trắng toàn bộ header `X-Internal-Secret`, `X-User-*` từ Internet.
  - Nginx chỉ định tuyến thẳng `/api/v1/conversations` và `/api/v1/chat/socket.io/` tới `message-service` (`10.77.0.4:3009`), nơi đã có session revocation check. Mọi traffic khác đi qua `api-gateway:3000`.
  - Toàn bộ 12 container dịch vụ chỉ publish cổng trên **WireGuard private IP** (`${PRIVATE_IP}:<port>:<port>`).
- **Mạng nội bộ / Local Dev ([docker-compose.yml](../../backend/docker-compose.yml)):**
  - Local dev mở toàn bộ cổng `3000`–`3011` lên `localhost`.
  - **`payment-service` (`:3007`) và `user-trust-service` (`:3002`):** Các controller user/admin chỉ dùng `JwtAuthGuard` và **không kiểm tra `x-internal-secret`**. Nếu chỉ kiểm tra session revocation tại `GatewayAuthMiddleware` mà bỏ qua `JwtAuthGuard`, request gọi trực tiếp trong mạng nội bộ/local với access token đã thu hồi vẫn vượt qua được `JwtAuthGuard`. → **Bắt buộc triển khai phòng vệ 2 lớp ở cả `GatewayAuthMiddleware` và `JwtAuthGuard`.**
  - **`wallet-service` (`:3009`):** Toàn bộ route user/admin/S2S kiểm tra `x-internal-secret` (timing-safe) nên chặn được gọi trực tiếp không có secret (trừ 2 route trạng thái tĩnh `GET /api/v1/` và `GET /api/v1/internal/wallets/topups/health`).

---

## 4. Tổng hợp định lượng theo Service

| # | Service | Controller | Route bảo vệ JWT/Auth | Nhóm ưu tiên P1 (Admin/KYC/Payment/Wallet) | Public | Internal S2S | Health / Root / Infra | Session Revocation (Trước) |
| :-: | :--- | :-: | :-: | :-: | :-: | :-: | :-: | :---: |
| 1 | `api-gateway` | 8 | 5 (+2 nhóm AI proxy) | 2 Admin (+2 nhóm AI KYC/OCR) | 3 | 1 | 2 | **Chưa** |
| 2 | `auth-service` | 7 | 4 | 0 (3 route đổi mật khẩu/email nhạy cảm cao) | 9 | 3 | 1 | **Chưa** |
| 3 | `user-trust-service` | 7 | 50 | 19 (13 Admin + 3 KYC + 3 Bank Account) | 5 | 9 | 1 | **Chưa** |
| 4 | `payment-service` | 11 | 28 | 28 (13 Admin + 15 Payment User) | 2 | 2 | 2 | **Chưa** |
| 5 | `wallet-service` | 12 | 11 (7 User + 4 Admin internal) | 11 (7 Wallet User + 4 Wallet Admin) | 0 | 13 | 3 | **Chưa** |
| 6 | `catalog-service` | 4 | 8 | 8 (Admin) | 4 | 2 | 1 | **Chưa** |
| 7 | `matching-service` | 4 | 2 | 0 | 0 | 2 | 2 | **Chưa** |
| 8 | `order-service` | 8 | 48 | 11 (Admin) | 0 | 8 | 2 | **Chưa** |
| 9 | `bidding-service` | 5 | 11 | 0 | 0 | 5 | 1 | **Chưa** |
| 10 | `notification-service` | 4 | 10 | 1 (Admin) | 0 | 0 | 1 | **Chưa** |
| 11 | `tracking-service` | 3 | 5 | 0 | 0 | 0 | 1 | **Chưa** |
| 12 | `message-service` | 1 (+WS) | 6 (5 REST + 1 WS) | 0 (Chat) | 0 | 0 | 1 | **Có** |
| — | **Tổng cộng** | **74 (+WS)** | **188 (+2 nhóm AI proxy)** | **80 (+2 nhóm AI KYC/OCR)** | **23** | **45** | **18** | **6 Có / 182 Chưa** |

---

## 5. Danh sách kiểm kê chi tiết cấp API / Endpoint

### 5.1. Đã có Session Revocation Check (`message-service` — Mẫu tham chiếu)

| Service | Method & Path | Cơ chế Auth hiện tại | Nhóm | Trước | Sau | Ghi chú |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `message-service` | `POST /api/v1/conversations` | `TokenVerifierService` + `IdentityService.authenticate` → `authority.active` | Chat | **Có** | **Có** | Giữ nguyên hành vi |
| `message-service` | `GET /api/v1/conversations` | `TokenVerifierService` + `IdentityService.authenticate` → `authority.active` | Chat | **Có** | **Có** | Giữ nguyên hành vi |
| `message-service` | `GET /api/v1/conversations/:id` | `TokenVerifierService` + `IdentityService.authenticate` → `authority.active` | Chat | **Có** | **Có** | Giữ nguyên hành vi |
| `message-service` | `GET /api/v1/conversations/:id/messages` | `TokenVerifierService` + `IdentityService.authenticate` → `authority.active` | Chat | **Có** | **Có** | Giữ nguyên hành vi |
| `message-service` | `PATCH /api/v1/conversations/:id/read` | `TokenVerifierService` + `IdentityService.authenticate` → `authority.active` | Chat | **Có** | **Có** | Giữ nguyên hành vi |
| `message-service` | `WS /api/v1/chat/socket.io/` | `TokenVerifierService` + `IdentityService.authenticate` → `authority.active` | Chat | **Có** | **Có** | Kiểm tra handshake + timer `exp` |

### 5.2. Chưa có — Nhóm ưu tiên P1: Admin (52 endpoints)

| Service | Method & Path | Cơ chế Auth hiện tại | Nhóm nhạy cảm | Trước | Sau | Ghi chú |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `api-gateway` | `GET /health/ai` | `GatewayAuthMiddleware` + `AdminRoleGuard` | Admin (P1) | Chưa | _(chờ Task 3)_ | Không thuộc `/health` public |
| `api-gateway` | `POST /health/ai/probe` | `GatewayAuthMiddleware` + `AdminRoleGuard` | Admin (P1) | Chưa | _(chờ Task 3)_ | Probe AI thủ công |
| `user-trust-service` | `GET /api/v1/admin/kyc-cases` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`user:manage`) | Admin / KYC (P1) | Chưa | _(chờ Task 3)_ | `kyc-admin.controller.ts` |
| `user-trust-service` | `GET /api/v1/admin/kyc-cases/:id` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`user:manage`) | Admin / KYC (P1) | Chưa | _(chờ Task 3)_ | Dữ liệu CCCD, selfie, OCR |
| `user-trust-service` | `POST /api/v1/admin/kyc-cases/:id/review` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`user:manage`) | Admin / KYC (P1) | Chưa | _(chờ Task 3)_ | Phê duyệt/từ chối KYC |
| `user-trust-service` | `GET /api/v1/admin/reviews` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`user:manage`) | Admin (P1) | Chưa | _(chờ Task 3)_ | `reviews-admin.controller.ts` |
| `user-trust-service` | `GET /api/v1/admin/reviews/stats` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`user:manage`) | Admin (P1) | Chưa | _(chờ Task 3)_ | `reviews-admin.controller.ts` |
| `user-trust-service` | `POST /api/v1/admin/reviews/analyze` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`user:manage`) | Admin (P1) | Chưa | _(chờ Task 3)_ | `reviews-admin.controller.ts` |
| `user-trust-service` | `GET /api/v1/admin/reviews/:id` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`user:manage`) | Admin (P1) | Chưa | _(chờ Task 3)_ | `reviews-admin.controller.ts` |
| `user-trust-service` | `PATCH /api/v1/admin/reviews/:id/moderate` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`user:manage`) | Admin (P1) | Chưa | _(chờ Task 3)_ | Kiểm duyệt đánh giá |
| `user-trust-service` | `GET /api/v1/users` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`user:read`) | Admin (P1) | Chưa | _(chờ Task 3)_ | Danh sách người dùng |
| `user-trust-service` | `GET /api/v1/admin/users` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`user:read`) | Admin (P1) | Chưa | _(chờ Task 3)_ | URL alias của `GET /api/v1/users` |
| `user-trust-service` | `GET /api/v1/admin/worker-registrations` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`user:manage`) | Admin (P1) | Chưa | _(chờ Task 3)_ | Danh sách đăng ký thợ |
| `user-trust-service` | `GET /api/v1/admin/worker-registrations/:id` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`user:manage`) | Admin (P1) | Chưa | _(chờ Task 3)_ | Chi tiết đăng ký thợ |
| `user-trust-service` | `POST /api/v1/admin/worker-registrations/:id/review` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`user:manage`) | Admin (P1) | Chưa | _(chờ Task 3)_ | Duyệt đăng ký thợ |
| `payment-service` | `GET /api/v1/payments/admin/commission-rules` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `requireAdminPermission(commission:manage)` | Admin / Payment (P1) | Chưa | _(chờ Task 3)_ | `commission-rules-admin.controller.ts` |
| `payment-service` | `POST /api/v1/payments/admin/commission-rules` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `requireAdminPermission(commission:manage)` | Admin / Payment (P1) | Chưa | _(chờ Task 3)_ | Tạo quy tắc hoa hồng |
| `payment-service` | `GET /api/v1/payments/admin/records` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `requireAdminPermission(payment:read:all)` | Admin / Payment (P1) | Chưa | _(chờ Task 3)_ | `payment-query.controller.ts` |
| `payment-service` | `GET /api/v1/payments/admin/records/:id` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `requireAdminPermission(payment:read:all)` | Admin / Payment (P1) | Chưa | _(chờ Task 3)_ | `payment-query.controller.ts` |
| `payment-service` | `POST /api/v1/payments/admin/operations/payouts/:id/resolve-sandbox` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `requireAdminPermission(payment:reconcile)` | Admin / Payment (P1) | Chưa | _(chờ Task 3)_ | `payout-admin.controller.ts` (chỉ sandbox) |
| `payment-service` | `GET /api/v1/payments/admin/operations/dead-letters` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `requireAdminPermission(payment:dlq:replay)` | Admin / Payment (P1) | Chưa | _(chờ Task 3)_ | `payment-operations.controller.ts` |
| `payment-service` | `POST /api/v1/payments/admin/operations/replay` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `requireAdminPermission(payment:dlq:replay)` | Admin / Payment (P1) | Chưa | _(chờ Task 3)_ | Replay sự kiện lỗi |
| `payment-service` | `GET /api/v1/payments/admin/operations/reports` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `requireAdminPermission(payment:reconcile)` | Admin / Payment (P1) | Chưa | _(chờ Task 3)_ | Báo cáo đối soát |
| `payment-service` | `POST /api/v1/payments/admin/operations/reconcile` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `requireAdminPermission(payment:reconcile)` | Admin / Payment (P1) | Chưa | _(chờ Task 3)_ | Chạy đối soát thủ công |
| `payment-service` | `GET /api/v1/payments/admin/refunds` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `requireAdminPermission(refund:read:all)` | Admin / Payment (P1) | Chưa | _(chờ Task 3)_ | `refunds.controller.ts` |
| `payment-service` | `POST /api/v1/payments/admin/:id/refunds` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `requireAdminPermission(refund:create)` | Admin / Payment (P1) | Chưa | _(chờ Task 3)_ | Admin khởi tạo hoàn tiền |
| `payment-service` | `GET /api/v1/payments/admin/:id/refunds` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `requireAdminPermission(refund:read:all)` | Admin / Payment (P1) | Chưa | _(chờ Task 3)_ | Lịch sử hoàn tiền |
| `payment-service` | `POST /api/v1/payments/admin/refunds/:id/decision` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `requireAdminPermission(refund:approve)` | Admin / Payment (P1) | Chưa | _(chờ Task 3)_ | Duyệt/từ chối hoàn tiền |
| `wallet-service` | `POST /api/v1/internal/wallets/:userId/adjustments` | `x-internal-secret` + `requireAdminPermission(wallet:adjust)` | Admin / Wallet (P1) | Chưa | _(chờ Task 3)_ | Chưa mở proxy qua Gateway |
| `wallet-service` | `GET /api/v1/internal/wallets/:userId/audit-logs` | `x-internal-secret` + `requireAdminPermission(wallet:audit:read)` | Admin / Wallet (P1) | Chưa | _(chờ Task 3)_ | Chưa mở proxy qua Gateway |
| `wallet-service` | `GET /api/v1/internal/dead-letters` | `x-internal-secret` + `requireAdminPermission(wallet:dlq:read)` | Admin / Wallet (P1) | Chưa | _(chờ Task 3)_ | Chưa mở proxy qua Gateway |
| `wallet-service` | `POST /api/v1/internal/dead-letters/:id/replay` | `x-internal-secret` + `requireAdminPermission(wallet:dlq:replay)` | Admin / Wallet (P1) | Chưa | _(chờ Task 3)_ | Chưa mở proxy qua Gateway |
| `catalog-service` | `POST /api/v1/categories` | `GatewayAuthMiddleware` + Global `JwtAuthGuard` + `PermissionsGuard` (`catalog:create`) | Admin (P1) | Chưa | _(chờ Task 3)_ | `categories.controller.ts` |
| `catalog-service` | `PATCH /api/v1/categories/:id` | `GatewayAuthMiddleware` + Global `JwtAuthGuard` + `PermissionsGuard` (`catalog:update`) | Admin (P1) | Chưa | _(chờ Task 3)_ | `categories.controller.ts` |
| `catalog-service` | `PATCH /api/v1/categories/:id/status` | `GatewayAuthMiddleware` + Global `JwtAuthGuard` + `PermissionsGuard` (`catalog:update`) | Admin (P1) | Chưa | _(chờ Task 3)_ | `categories.controller.ts` |
| `catalog-service` | `DELETE /api/v1/categories/:id` | `GatewayAuthMiddleware` + Global `JwtAuthGuard` + `PermissionsGuard` (`catalog:delete`) | Admin (P1) | Chưa | _(chờ Task 3)_ | `categories.controller.ts` |
| `catalog-service` | `POST /api/v1/services` | `GatewayAuthMiddleware` + Global `JwtAuthGuard` + `PermissionsGuard` (`catalog:create`) | Admin (P1) | Chưa | _(chờ Task 3)_ | `services.controller.ts` |
| `catalog-service` | `PATCH /api/v1/services/:id` | `GatewayAuthMiddleware` + Global `JwtAuthGuard` + `PermissionsGuard` (`catalog:update`) | Admin (P1) | Chưa | _(chờ Task 3)_ | `services.controller.ts` |
| `catalog-service` | `PATCH /api/v1/services/:id/status` | `GatewayAuthMiddleware` + Global `JwtAuthGuard` + `PermissionsGuard` (`catalog:update`) | Admin (P1) | Chưa | _(chờ Task 3)_ | `services.controller.ts` |
| `catalog-service` | `DELETE /api/v1/services/:id` | `GatewayAuthMiddleware` + Global `JwtAuthGuard` + `PermissionsGuard` (`catalog:delete`) | Admin (P1) | Chưa | _(chờ Task 3)_ | `services.controller.ts` |
| `order-service` | `GET /api/v1/admin/orders` | `GatewayAuthMiddleware` + `TrustedGatewayGuard` + `AdminGuard` | Admin (P1) | Chưa | _(chờ Task 3)_ | `admin-orders.controller.ts` |
| `order-service` | `GET /api/v1/admin/orders/disputes` | `GatewayAuthMiddleware` + `TrustedGatewayGuard` + `AdminGuard` | Admin (P1) | Chưa | _(chờ Task 3)_ | Hàng đợi tranh chấp |
| `order-service` | `POST /api/v1/admin/orders/:id/resolve-dispute` | `GatewayAuthMiddleware` + `TrustedGatewayGuard` + `AdminGuard` | Admin (P1) | Chưa | _(chờ Task 3)_ | Phân xử tranh chấp |
| `order-service` | `GET /api/v1/admin/orders/dispute-reconciliations` | `GatewayAuthMiddleware` + `TrustedGatewayGuard` + `AdminGuard` | Admin (P1) | Chưa | _(chờ Task 3)_ | Đối soát hoàn tiền tranh chấp |
| `order-service` | `POST /api/v1/admin/orders/dispute-reconciliations/:eventId/replay` | `GatewayAuthMiddleware` + `TrustedGatewayGuard` + `AdminGuard` | Admin (P1) | Chưa | _(chờ Task 3)_ | Replay đối soát tranh chấp |
| `order-service` | `GET /api/v1/admin/orders/dispute-resolutions/:resolutionId` | `GatewayAuthMiddleware` + `TrustedGatewayGuard` + `AdminGuard` | Admin (P1) | Chưa | _(chờ Task 3)_ | Chi tiết quyết định tranh chấp |
| `order-service` | `GET /api/v1/admin/dashboard/overview` | `GatewayAuthMiddleware` + `TrustedGatewayGuard` + `AdminGuard` | Admin (P1) | Chưa | _(chờ Task 3)_ | `dashboard.controller.ts` |
| `order-service` | `GET /api/v1/admin/dashboard/order-trend` | `GatewayAuthMiddleware` + `TrustedGatewayGuard` + `AdminGuard` | Admin (P1) | Chưa | _(chờ Task 3)_ | `dashboard.controller.ts` |
| `order-service` | `GET /api/v1/admin/dashboard/order-status` | `GatewayAuthMiddleware` + `TrustedGatewayGuard` + `AdminGuard` | Admin (P1) | Chưa | _(chờ Task 3)_ | `dashboard.controller.ts` |
| `order-service` | `GET /api/v1/admin/dashboard/top-workers` | `GatewayAuthMiddleware` + `TrustedGatewayGuard` + `AdminGuard` | Admin (P1) | Chưa | _(chờ Task 3)_ | `dashboard.controller.ts` |
| `order-service` | `GET /api/v1/admin/dashboard/top-services` | `GatewayAuthMiddleware` + `TrustedGatewayGuard` + `AdminGuard` | Admin (P1) | Chưa | _(chờ Task 3)_ | `dashboard.controller.ts` |
| `notification-service` | `POST /api/v1/notifications/admin/broadcast` | `GatewayAuthMiddleware` + `TrustedGatewayGuard` + `AdminGuard` | Admin (P1) | Chưa | _(chờ Task 3)_ | Phát thông báo toàn hệ thống |

### 5.3. Chưa có — Nhóm ưu tiên P1: KYC (User + AI Proxy)

| Service | Method & Path | Cơ chế Auth hiện tại | Nhóm nhạy cảm | Trước | Sau | Ghi chú |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `user-trust-service` | `POST /api/v1/users/me/kyc` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`profile:update`) | KYC (P1) | Chưa | _(chờ Task 3)_ | Nộp hồ sơ KYC |
| `user-trust-service` | `GET /api/v1/users/me/kyc` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`profile:read`) | KYC (P1) | Chưa | _(chờ Task 3)_ | Xem trạng thái KYC |
| `user-trust-service` | `GET /api/v1/users/me/kyc/jobs/:jobId` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`profile:read`) | KYC (P1) | Chưa | _(chờ Task 3)_ | Trạng thái job AI KYC |
| `api-gateway` → `ai-service` | `ALL /api/v1/identity/verify` | `GatewayAuthMiddleware` (`pathRewrite` theo `x-user-id`) | KYC / AI (P1) | Chưa | _(chờ Task 3)_ | Xác minh danh tính/khuôn mặt |
| `api-gateway` → `ai-service` | `ALL /api/v1/ocr/*`, `/ocr/*` | `GatewayAuthMiddleware` | KYC / OCR (P1) | Chưa | _(chờ Task 3)_ | OCR CCCD |

### 5.4. Chưa có — Nhóm ưu tiên P1: Payment (User — 15 endpoints)

| Service | Method & Path | Cơ chế Auth hiện tại | Nhóm nhạy cảm | Trước | Sau | Ghi chú |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `payment-service` | `POST /api/v1/payments` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Khởi tạo thanh toán |
| `payment-service` | `POST /api/v1/payments/:id/confirm-cash` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Xác nhận tiền mặt |
| `payment-service` | `POST /api/v1/payments/:id/pay-with-points` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Trừ Point thanh toán đơn |
| `payment-service` | `POST /api/v1/payments/:id/extra-costs/:extraCostId/pay-with-points` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Trừ Point chi phí phát sinh |
| `payment-service` | `GET /api/v1/payments/me` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Lịch sử thanh toán |
| `payment-service` | `GET /api/v1/payments/me/escrow-summary` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Tổng tiền ký quỹ thợ |
| `payment-service` | `GET /api/v1/payments/order/:orderId` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Tra cứu theo đơn |
| `payment-service` | `GET /api/v1/payments/:id/attempts` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Lịch sử lần thử thanh toán |
| `payment-service` | `GET /api/v1/payments/:id` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Chi tiết giao dịch |
| `payment-service` | `POST /api/v1/payments/:id/refunds` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Tạo yêu cầu hoàn tiền |
| `payment-service` | `GET /api/v1/payments/:id/refunds` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Xem yêu cầu hoàn tiền |
| `payment-service` | `POST /api/v1/payments/topups` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Tạo yêu cầu nạp tiền VNPAY |
| `payment-service` | `GET /api/v1/payments/topups` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Lịch sử nạp tiền |
| `payment-service` | `GET /api/v1/payments/topups/:id` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Chi tiết nạp tiền |
| `payment-service` | `POST /api/v1/payments/topups/:id/simulate` | `GatewayAuthMiddleware` + `JwtAuthGuard` | Payment (P1) | Chưa | _(chờ Task 3)_ | Giả lập nạp tiền (sandbox/dev) |

### 5.5. Chưa có — Nhóm ưu tiên P1: Wallet & Tài khoản ngân hàng (10 endpoints)

| Service | Method & Path | Cơ chế Auth hiện tại | Nhóm nhạy cảm | Trước | Sau | Ghi chú |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `wallet-service` | `GET /api/v1/wallets/me` | `GatewayAuthMiddleware` + `x-internal-secret` + `x-user-id` | Wallet (P1) | Chưa | _(chờ Task 3)_ | Số dư ví |
| `wallet-service` | `GET /api/v1/wallets/me/transactions` | `GatewayAuthMiddleware` + `x-internal-secret` + `x-user-id` | Wallet (P1) | Chưa | _(chờ Task 3)_ | Lịch sử giao dịch ví |
| `wallet-service` | `GET /api/v1/wallets/me/transactions/:id` | `GatewayAuthMiddleware` + `x-internal-secret` + `x-user-id` | Wallet (P1) | Chưa | _(chờ Task 3)_ | Chi tiết giao dịch ví |
| `wallet-service` | `POST /api/v1/wallets/me/withdrawals` | `GatewayAuthMiddleware` + `x-internal-secret` + `x-user-id` | Wallet (P1) | Chưa | _(chờ Task 3)_ | Tạo yêu cầu rút tiền |
| `wallet-service` | `GET /api/v1/wallets/me/withdrawals` | `GatewayAuthMiddleware` + `x-internal-secret` + `x-user-id` | Wallet (P1) | Chưa | _(chờ Task 3)_ | Danh sách yêu cầu rút tiền |
| `wallet-service` | `GET /api/v1/wallets/me/withdrawals/:id` | `GatewayAuthMiddleware` + `x-internal-secret` + `x-user-id` | Wallet (P1) | Chưa | _(chờ Task 3)_ | Chi tiết rút tiền |
| `wallet-service` | `POST /api/v1/wallets/me/withdrawals/:id/cancel` | `GatewayAuthMiddleware` + `x-internal-secret` + `x-user-id` | Wallet (P1) | Chưa | _(chờ Task 3)_ | Hủy yêu cầu rút tiền |
| `user-trust-service` | `GET /api/v1/users/me/bank-accounts` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`profile:read`) | Wallet / Bank (P1) | Chưa | _(chờ Task 3)_ | Danh sách ngân hàng rút tiền |
| `user-trust-service` | `POST /api/v1/users/me/bank-accounts` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`profile:update`) | Wallet / Bank (P1) | Chưa | _(chờ Task 3)_ | Thêm tài khoản ngân hàng |
| `user-trust-service` | `DELETE /api/v1/users/me/bank-accounts/:id` | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` (`profile:update`) | Wallet / Bank (P1) | Chưa | _(chờ Task 3)_ | Xóa tài khoản ngân hàng |

### 5.6. Chưa có — Các nhóm API bảo vệ còn lại (102 endpoints trên 8 service)

| Service | Nhóm Route (Số lượng) | Cơ chế Auth hiện tại | Nhóm | Trước | Sau |
| :--- | :--- | :--- | :---: | :---: | :---: |
| `auth-service` | `GET /api/v1/auth/me`, `POST /api/v1/auth/change-password`, `POST /api/v1/auth/change-email/(request\|confirm)` (4) | `GatewayAuthMiddleware` + Global `JwtAuthGuard` + `PermissionsGuard` (`auth:me`) | Tài khoản (Cao) | Chưa | _(chờ Task 3)_ |
| `api-gateway` | `GET /api/v1/requests/:requestId/candidates`, `POST /api/v1/uploads/(image\|video/init)` (3) | `GatewayAuthMiddleware` | BFF / Upload | Chưa | _(chờ Task 3)_ |
| `user-trust-service` | Profile user (6), Worker registrations/offerings/profile/evidence/geocode (14), Reviews user (11) (tổng 31) | `GatewayAuthMiddleware` + `JwtAuthGuard` + `PermissionsGuard` | Hồ sơ / Thợ / Review | Chưa | _(chờ Task 3)_ |
| `matching-service` | `GET /api/v1/matching/requests/:id/recommendations`, `GET /api/v1/matching/me/requests` (2) | `GatewayAuthMiddleware` + `@UseGuards(JwtAuthGuard)` | Matching | Chưa | _(chờ Task 3)_ |
| `order-service` | `orders` (19), `service-requests` (10), `booking-proposals` (8) (tổng 37) | `GatewayAuthMiddleware` → header `x-user-id`, `x-user-roles` | Đơn hàng / Yêu cầu | Chưa | _(chờ Task 3)_ |
| `bidding-service` | `bids` CRUD/list/me (8), `bidding-status` (2), SSE `bids/requests/:requestId/events` (1) (tổng 11) | `GatewayAuthMiddleware` + `x-internal-secret` (ngoại trừ 2 route `bidding-status`) | Đấu giá | Chưa | _(chờ Task 3)_ |
| `notification-service` | `notifications` (5), `devices` (2), `preferences` (2) (tổng 9) | `GatewayAuthMiddleware` + `TrustedGatewayGuard` | Thông báo | Chưa | _(chờ Task 3)_ |
| `tracking-service` | `summary` (1), `timeline` + SSE `requests/:id/live` (4) (tổng 5) | `GatewayAuthMiddleware` + `TrustedGatewayGuard` | Theo dõi | Chưa | _(chờ Task 3)_ |

### 5.7. Các route Public & Internal S2S (N/A đối với Access Token Session Revocation)

- **Public (23 routes):** 9 route `auth-service` (`register`, `login`, `refresh`, `logout`, `verify-email`, `resend-otp`, `forgot-password`, `verify-reset-otp`, `reset-password`); 2 route VNPAY `payment-service` (`vnpay/ipn`, `vnpay/return`); 4 route `GET` `catalog-service` (`categories`, `services`); 5 route `GET /api/v1/public/*` (`user-trust-service`); 3 route hạ tầng (`GET /health`, `GET /docs/specs/:serviceName`, `GET /dev/video-upload` chỉ dev).
- **Internal S2S (45 routes):** Toàn bộ endpoint `/api/v1/internal/*` trên 9 service bảo vệ bằng `x-internal-secret` (timing-safe) và bị Nginx xóa trắng header từ Internet.

---

## 6. Đầu vào kỹ thuật cho các bước triển khai tiếp theo

1. **Đồng bộ thu hồi session & Redis invalidation (`auth-service`):**
   - `SessionService.revokeSession(refreshToken)` hiện dùng `updateMany` theo `refreshTokenHash` và không thu lại `id` (`sid`); cần đọc/trả về `sid` (và `accountId`) để invalidate cache ngay lập tức.
   - `SessionService.revokeAllSessions(accountId, client)` chạy được bên trong Prisma transaction (`changePassword`, `resetPassword`); cần đảm bảo đồng bộ invalidation sau commit và tránh race condition.
   - Giữ nguyên tuyệt đối contract `POST /api/v1/internal/auth/chat-session` cho `message-service`.
2. **Tích hợp phòng vệ 2 lớp (`api-gateway` + `JwtAuthGuard`):**
   - Tích hợp tại `GatewayAuthMiddleware` bảo vệ đồng loạt toàn bộ route đi qua Gateway (gồm `wallet-service`, `order-service`, `bidding-service`, `notification-service`, `tracking-service`, `ai-service` KYC/OCR và toàn bộ nhóm Admin/KYC/Payment).
   - Tích hợp tại `JwtAuthGuard` bảo vệ defense-in-depth cho `payment-service`, `user-trust-service`, `auth-service`, `catalog-service`, `matching-service`.
   - Lưu ý DI: 7 feature module của `payment-service` và `matching-service.module.ts` hiện tự provide `JwtAuthGuard` + `TokenVerifierService` (không import `AuthModule`), và `user-trust-service` khai báo lặp `@UseGuards(JwtAuthGuard, PermissionsGuard)` trên global `APP_GUARD` (cần tránh double session check trên cùng 1 request).
